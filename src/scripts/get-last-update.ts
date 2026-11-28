import { execSync } from "child_process";
import * as fs from "fs";
import dotenv from "dotenv";

dotenv.config();

const SCREEN_SESSION = process.env.BOT_SCREEN_SESSION;
if (!SCREEN_SESSION) {
  console.error("Erreur : BOT_SCREEN_SESSION requis dans le .env");
  process.exit(1);
}

const HARDCOPY_PATH = "/tmp/pokemon-bot-start-check.txt";
const START_WAIT_MS = 10_000;
const ERROR_PATTERNS = [
  "Error:",
  "error TS",
  "Cannot find module",
  "UnhandledPromiseRejection",
  "ENOENT",
];

function run(cmd: string): void {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: "inherit" });
}

function bash(cmd: string): string {
  return execSync(cmd, { shell: "/bin/bash", encoding: "utf-8" });
}

/** Identifiant complet (`pid.nom`) de la session réutilisée pour toute la mise à jour. */
let sessionId: string | null = null;

/** Sessions existantes portant exactement le nom BOT_SCREEN_SESSION, sous la forme `pid.nom`. */
function listSessions(): string[] {
  const output = bash("screen -ls || true");
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^\d+\.\S+\s+\(/.test(line))
    .map((line) => line.split(/\s+/)[0])
    .filter((id) => id.slice(id.indexOf(".") + 1) === SCREEN_SESSION);
}

/**
 * Garantit qu'une seule session porte le nom du bot, et la réutilise.
 * Les sessions mortes sont nettoyées, les homonymes en trop sont fermés,
 * et une session shell n'est créée que s'il n'en reste aucune.
 */
function ensureScreenSession(): void {
  bash("screen -wipe > /dev/null 2>&1 || true");

  let sessions = listSessions();

  if (sessions.length > 1) {
    const [kept, ...duplicates] = sessions;
    console.warn(
      `\n⚠️  ${sessions.length} screens nommés "${SCREEN_SESSION}" détectés — fermeture des ${duplicates.length} doublons.`,
    );
    for (const duplicate of duplicates) {
      bash(`screen -S "${duplicate}" -X quit || true`);
    }
    sessions = [kept];
  }

  if (sessions.length === 0) {
    console.log(`\n🖥️  Aucun screen "${SCREEN_SESSION}" — création.`);
    // Session shell (et non session-commande) : un Ctrl+C arrête le bot sans tuer le screen,
    // ce qui permet de réutiliser la même session à chaque mise à jour.
    bash(`screen -dmS "${SCREEN_SESSION}"`);
    sessions = listSessions();
    if (sessions.length === 0) {
      throw new Error(`Impossible de créer le screen "${SCREEN_SESSION}".`);
    }
    sessionId = sessions[0];
    screenRun(`cd ${JSON.stringify(process.cwd())}`);
    return;
  }

  sessionId = sessions[0];
  console.log(`\n🖥️  Réutilisation du screen ${sessionId}.`);
}

function screenExec(args: string): void {
  if (!sessionId) {
    throw new Error("Session screen non initialisée.");
  }
  execSync(`screen -S "${sessionId}" -X ${args}`, { shell: "/bin/bash" });
}

function screenCtrlC(): void {
  screenExec(`stuff $'\\003'`);
}

function screenRun(cmd: string): void {
  screenExec(`stuff $'${cmd}\\n'`);
}

/**
 * Pré-vol .env. `false` = des variables ont été ajoutées, elles portent les
 * valeurs de .env.example : on rend la main pour relecture au lieu d'arrêter
 * le bot. Toute autre erreur reste fatale.
 */
function syncEnv(): boolean {
  try {
    run("npx ts-node src/scripts/sync-env.ts");
    return true;
  } catch (error) {
    if ((error as { status?: number }).status === 10) {
      return false;
    }
    throw error;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Processus enfants directs de `pid` (vide si aucun). */
function childPids(pid: string): string[] {
  return bash(`pgrep -P ${pid} || true`)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Le bot tourne-t-il dans le screen ? Le screen lance un shell ; `npm start`
 * en est un enfant. Shell sans enfant = bot arrêté (après un Ctrl+C, un crash
 * ou une mise à jour précédente qui a échoué).
 */
function isBotRunning(): boolean {
  if (!sessionId) return false;
  const screenPid = sessionId.slice(0, sessionId.indexOf("."));
  return childPids(screenPid).some((shellPid) => childPids(shellPid).length > 0);
}

const STOP_TIMEOUT_MS = 15_000;

/** Ctrl+C dans le screen, puis attente de l'arrêt effectif du bot. */
async function stopBot(): Promise<void> {
  screenCtrlC();
  const deadline = Date.now() + STOP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(500);
    if (!isBotRunning()) return;
  }
  throw new Error(
    `le bot tourne encore ${STOP_TIMEOUT_MS / 1_000}s après le Ctrl+C. Vérifiez avec : screen -r ${SCREEN_SESSION}`,
  );
}

const LOCKFILE = "package-lock.json";
/** Copie du lockfile écrite par npm dans node_modules à chaque installation. */
const INSTALLED_LOCKFILE = "node_modules/.package-lock.json";

/**
 * Dépendances à (ré)installer : jamais installées, ou package-lock.json plus
 * récent que la dernière installation (git pull qui l'a modifié, y compris
 * lors d'une mise à jour précédente interrompue avant l'installation).
 */
function dependenciesOutdated(): boolean {
  if (!fs.existsSync(INSTALLED_LOCKFILE)) return true;
  return fs.statSync(LOCKFILE).mtimeMs > fs.statSync(INSTALLED_LOCKFILE).mtimeMs;
}

async function main(): Promise<void> {
  // 0. Pré-vol : variables d'environnement manquantes.
  // AVANT l'arrêt du bot, pour qu'un abandon ici laisse la prod en marche.
  console.log("🔍 Vérification du .env...");
  if (!syncEnv()) {
    console.log("⏹️  Mise à jour interrompue, le bot tourne toujours.");
    return;
  }

  // 1-2. Message de maintenance puis arrêt (Ctrl+C dans le screen réutilisé).
  // Bot déjà arrêté (ex. mise à jour précédente qui a échoué) : ni message, ni arrêt.
  ensureScreenSession();
  if (isBotRunning()) {
    console.log("\n📢 Envoi du message de maintenance...");
    run("npx ts-node src/scripts/announcements/send-quick-maintenance.ts");

    console.log("\n🛑 Arrêt du bot...");
    await stopBot();
  } else {
    console.log("\n⏸️  Le bot est déjà arrêté : pas de message de maintenance ni d'arrêt.");
  }

  // 3. git pull
  console.log("\n⬇️  Récupération des mises à jour...");
  run("git pull");

  // 3 bis. Dépendances, si package-lock.json a changé depuis la dernière installation
  if (dependenciesOutdated()) {
    console.log("\n📦 Nouvelles dépendances : installation...");
    run("npm ci");
  } else {
    console.log("\n📦 Dépendances à jour.");
  }

  // 4. Build + déploiement des commandes
  console.log("\n🔨 Build...");
  run("npm run build");
  run("npm run deploy");
  run("npm run deploy:dev:clear");

  // 5. Démarrage du bot dans le screen
  // Re-vérification : si la session a été lancée en session-commande par le passé,
  // le Ctrl+C de l'étape 2 l'a tuée — on la recrée plutôt que d'échouer.
  // (isBotRunning voit alors une session absente comme un bot arrêté.)
  ensureScreenSession();
  console.log("\n🚀 Démarrage du bot...");
  screenRun("npm start");

  // 6. Attente puis vérification de la sortie du screen
  console.log(`\n⏳ Attente de ${START_WAIT_MS / 1_000}s pour vérifier le démarrage...`);
  await sleep(START_WAIT_MS);

  try {
    screenExec(`hardcopy "${HARDCOPY_PATH}"`);
    const output = fs.readFileSync(HARDCOPY_PATH, "utf-8");
    const hasError = ERROR_PATTERNS.some((pattern) => output.includes(pattern));

    if (hasError) {
      console.error("\n❌ Des erreurs ont été détectées dans la sortie du bot.");
      console.error(`   Vérifiez avec : screen -r ${SCREEN_SESSION}`);
      process.exit(1);
    }
  } catch {
    console.warn("\n⚠️  Impossible de lire la sortie du bot — vérifiez manuellement.");
    console.warn(`   screen -r ${SCREEN_SESSION}`);
  }

  // 7. Message de retour en ligne
  console.log("\n✅ Bot démarré. Envoi du message de retour en ligne...");
  run("npx ts-node src/scripts/announcements/send-quick-back-online.ts");

  console.log("\n🎉 Mise à jour terminée !");
}

main().catch((err: Error) => {
  console.error("\n❌ Erreur fatale :", err.message);
  process.exit(1);
});
