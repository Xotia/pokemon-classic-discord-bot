import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  NOEL_JOURNAL_FILE,
  NOEL_SECRET_EXAMPLE_FILE,
  NOEL_SECRET_FILE,
} from "../../features/christmasEvent/noelDataFiles";
import { loadNoelJournal } from "../../features/christmasEvent/noelJournal";
import { loadNoelSecret, readExampleMysteryHash } from "../../features/christmasEvent/noelSecret";
import {
  EMPTY_INPUT,
  HiddenInputState,
  applyKeystrokes,
  buildNoelSecretContent,
  checkJournalBoldLetters,
  verifyNoelSecretWord,
} from "./lib/noelSecretSetup";

// Prépare data/noel-secret.json (non versionné) sur la machine de l'admin.
//
//   npm run noel:secret                 saisit le mot, écrit son hash
//   npm run noel:secret verifier        vérifie le fichier existant avec un mot saisi
//   (aussi : -- --verifier ; sous PowerShell le -- est retiré et npm garde
//   l'option, d'où le repli sur npm_config_verifier)
//
// Le mot est lu au clavier sans écho, jamais affiché, jamais écrit : seul son
// hash SHA-256 l'est. Si data/noel-secret.json existe déjà, son ordre des
// lettres et son lore sont conservés ; sinon ils sont copiés de l'exemple.

function readLine(prompt: string, hidden: boolean): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    return Promise.reject(new Error("Lance ce script dans un vrai terminal (saisie masquée impossible)."));
  }
  process.stdout.write(prompt);
  return new Promise((resolve, reject) => {
    let state: HiddenInputState = EMPTY_INPUT;
    const finish = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");
    };
    const onData = (data: Buffer) => {
      const before = state.value;
      state = applyKeystrokes(state, data.toString("utf8"));
      if (!hidden && !state.cancelled) {
        // Écho simple pour les réponses non secrètes (o/N).
        if (state.value.length > before.length) process.stdout.write(state.value.slice(before.length));
      }
      if (state.cancelled) {
        finish();
        reject(new Error("Saisie annulée."));
      } else if (state.done) {
        finish();
        resolve(state.value);
      }
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf-8"));
}

function printList(title: string, lines: string[]): void {
  if (lines.length === 0) return;
  console.log(title);
  for (const line of lines) console.log(`  - ${line}`);
}

/** Vérifie que git ignore bien le fichier secret (dépôt public). */
function checkIgnoredByGit(file: string): void {
  try {
    execFileSync("git", ["check-ignore", "-q", file], { cwd: path.dirname(file), stdio: "ignore" });
    console.log(`✔ ${path.basename(file)} est bien ignoré par git.`);
  } catch {
    console.warn(
      `⚠️  git n'ignore PAS ${file} (ou git est absent). Le dépôt est public : vérifie le .gitignore avant tout commit.`,
    );
  }
}

async function verify(): Promise<number> {
  if (!existsSync(NOEL_SECRET_FILE)) {
    console.error(`❌ ${NOEL_SECRET_FILE} n'existe pas : lance d'abord \`npm run noel:secret\`.`);
    return 1;
  }
  const word = await readLine("Mot mystère (saisie masquée) : ", true);
  const { matches, problems } = verifyNoelSecretWord(readJson(NOEL_SECRET_FILE), word, undefined, {
    exampleHash: readExampleMysteryHash(),
  });
  if (!matches || problems.length > 0) {
    printList("❌ Problèmes :", problems);
    return 1;
  }
  console.log("✔ Le mot correspond au hash, et toutes ses lettres sortent à temps.");
  checkIgnoredByGit(NOEL_SECRET_FILE);
  return verifyJournalBoldLetters(word);
}

/** Les lettres du mot en gras dans le journal : une fois chacune, sans nommer de lettre. */
function verifyJournalBoldLetters(word: string): number {
  if (!existsSync(NOEL_JOURNAL_FILE)) {
    console.log(`ℹ ${NOEL_JOURNAL_FILE} absent : lettres en gras du journal non vérifiées.`);
    return 0;
  }
  let pages;
  try {
    pages = loadNoelJournal({ eventActive: true }).pages;
  } catch (error) {
    console.error(`❌ Journal illisible : ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  const { problems, perPage } = checkJournalBoldLetters(word, pages);
  console.log(`Lettres en gras par page : ${perPage.map((p) => `p${p.page}=${p.count}`).join("  ")}`);
  if (problems.length === 0) {
    console.log("✔ Journal : chaque lettre du mot est en gras une seule fois, au bon endroit.");
    checkIgnoredByGit(NOEL_JOURNAL_FILE);
    return 0;
  }
  printList("❌ Journal :", problems);
  return 1;
}

async function create(): Promise<number> {
  const sourceIsExample = !existsSync(NOEL_SECRET_FILE);
  const sourceFile = sourceIsExample ? NOEL_SECRET_EXAMPLE_FILE : NOEL_SECRET_FILE;
  console.log(`Source : ${path.basename(sourceFile)} (ordre des lettres et lore repris tels quels).`);

  const word = await readLine("Mot mystère (saisie masquée) : ", true);
  const confirmation = await readLine("Encore une fois, pour confirmer : ", true);
  if (word !== confirmation) {
    console.error("❌ Les deux saisies diffèrent. Rien n'a été écrit.");
    return 1;
  }

  const result = buildNoelSecretContent(readJson(sourceFile), word, { sourceIsExample });
  if (!result.content) {
    printList("❌ Rien n'a été écrit :", result.problems);
    return 1;
  }

  if (!sourceIsExample) {
    const answer = await readLine(`Remplacer le hash dans ${path.basename(NOEL_SECRET_FILE)} ? (o/N) `, false);
    if (!/^o(ui)?$/i.test(answer.trim())) {
      console.log("Rien n'a été écrit.");
      return 1;
    }
  }

  writeFileSync(NOEL_SECRET_FILE, `${JSON.stringify(result.content, null, 2)}\n`, "utf-8");
  // Le lore et l'ordre viennent peut-être encore de l'exemple (avertissement plus bas) :
  // on ne fait ici que relire le fichier, sans le refuser comme gabarit.
  const reloaded = loadNoelSecret({ file: NOEL_SECRET_FILE, allowExampleFallback: true });
  console.log(
    `✔ ${NOEL_SECRET_FILE} écrit et validé : ${reloaded.letterOrder.length} lettres, ${reloaded.loreMessages.length} message(s) de lore.`,
  );
  printList("⚠️  À faire :", result.warnings);
  checkIgnoredByGit(NOEL_SECRET_FILE);
  return 0;
}

const wantsVerify =
  process.argv.includes("--verifier") ||
  process.argv.includes("verifier") ||
  process.env.npm_config_verifier === "true";
const run = wantsVerify ? verify : create;
run()
  .then((code) => process.exit(code))
  .catch((error: Error) => {
    console.error(`❌ ${error.message}`);
    process.exit(1);
  });
