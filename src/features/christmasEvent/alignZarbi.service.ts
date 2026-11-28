import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { guildDir } from "../../config/paths";
import { withFileLock } from "../../utils/fileLock";
import { readPlayers, updatePlayer } from "../../utils/jsonPlayers";
import { NoelSecret, getNoelSecret, isMysteryWord, normalizeMysteryWord } from "./noelSecret";
import { isUnownDailyAccessActive } from "./unownLetters";
import {
  AlignZarbiReward,
  AlignZarbiState,
  UNOWN_DECIPHERER_TITLE,
  addPlayerTitle,
  createEmptyAlignZarbiState,
  getAlignZarbiCooldownRemaining,
  getMissingLettersForWord,
  registerAlignZarbiSolver,
} from "./alignZarbi";

/** Sous `data/guilds/` (non versionné). Ne contient jamais le mot. */
export function alignZarbiStateDb(guildId: string): string {
  return path.join(guildDir(guildId), "noel_align_zarbi.json");
}

export async function loadAlignZarbiState(guildId: string): Promise<AlignZarbiState> {
  try {
    const raw = await readFile(alignZarbiStateDb(guildId), "utf-8");
    return { ...createEmptyAlignZarbiState(), ...(JSON.parse(raw) as Partial<AlignZarbiState>) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return createEmptyAlignZarbiState();
    throw error;
  }
}

/** Lecture, transformation pure et écriture sous verrou. */
export function updateAlignZarbiState<T>(
  guildId: string,
  update: (state: AlignZarbiState) => { state: AlignZarbiState; result: T },
): Promise<T> {
  return withFileLock(alignZarbiStateDb(guildId), async () => {
    const before = await loadAlignZarbiState(guildId);
    const { state, result } = update(before);
    if (state !== before) {
      await mkdir(guildDir(guildId), { recursive: true });
      await writeFile(alignZarbiStateDb(guildId), JSON.stringify(state, null, 2), "utf-8");
    }
    return result;
  });
}

/**
 * Le fichier d'exemple a un mot factice public : il ne doit jamais servir en
 * production, même hors évènement (où `getNoelSecret` s'y replie).
 */
function isExampleSecretAllowed(): boolean {
  return process.env.NOEL_EXAMPLE_FALLBACK === "1" || process.env.VITEST === "true";
}

/** Secret utilisable par /align-zarbi, ou undefined si indisponible. */
export function getAlignZarbiSecret(): NoelSecret | undefined {
  try {
    // D22 : pas de date de fin, on exige le vrai fichier comme pendant l'évènement.
    const secret = getNoelSecret({ eventActive: true });
    if (secret.isExample && !isExampleSecretAllowed()) return undefined;
    return secret;
  } catch {
    return undefined;
  }
}

export type AlignZarbiAttempt =
  | { kind: "inactive" }
  | { kind: "empty" }
  | { kind: "already-solved" }
  | { kind: "missing-letters"; missing: string[] }
  | { kind: "cooldown"; remainingMs: number }
  | { kind: "wrong" }
  | { kind: "solved"; reward: AlignZarbiReward };

export interface AlignZarbiOptions {
  now?: Date;
  /** Injection pour les tests ; par défaut `getAlignZarbiSecret()`. */
  secret?: Pick<NoelSecret, "mysteryWordSha256"> | undefined;
}

/**
 * Une tentative de /align-zarbi. Ordre des contrôles : commande ouverte, mot
 * vide, déjà trouvé, lettres manquantes, cooldown (D23), puis comparaison du
 * hash. Le cooldown n'est consommé que par une tentative comparée.
 *
 * Le mot proposé n'est stocké ni dans le profil ni dans l'état du serveur.
 * La commande l'écrit dans le journal admin des essais (alignZarbiLog.ts),
 * sauf s'il est juste.
 */
export async function attemptAlignZarbi(
  guildId: string,
  userId: string,
  name: string,
  rawWord: string,
  options: AlignZarbiOptions = {},
): Promise<AlignZarbiAttempt> {
  const now = options.now ?? new Date();
  const secret = "secret" in options ? options.secret : getAlignZarbiSecret();
  if (!secret || !isUnownDailyAccessActive(now)) return { kind: "inactive" };

  const word = normalizeMysteryWord(rawWord);
  if (word.length === 0) return { kind: "empty" };

  const snapshot = (await readPlayers(guildId))[userId];
  if (!snapshot) return { kind: "inactive" };

  let attempt: AlignZarbiAttempt = { kind: "wrong" };
  await updatePlayer(guildId, userId, (fresh) => {
    if (fresh.unownWordFoundAt) {
      attempt = { kind: "already-solved" };
      return;
    }
    const missing = getMissingLettersForWord(word, fresh);
    if (missing.length > 0) {
      attempt = { kind: "missing-letters", missing };
      return;
    }
    const remainingMs = getAlignZarbiCooldownRemaining(fresh, now);
    if (remainingMs > 0) {
      attempt = { kind: "cooldown", remainingMs };
      return;
    }
    fresh.lastAlignZarbiAt = now.getTime();
    if (isMysteryWord(word, secret)) {
      fresh.unownWordFoundAt = now.toISOString();
      attempt = { kind: "solved", reward: "follower" };
    } else {
      attempt = { kind: "wrong" };
    }
  });

  const result = attempt as AlignZarbiAttempt;
  if (result.kind !== "solved") return result;

  // D21 : le premier du serveur est décidé sous le verrou de l'état du serveur.
  const outcome = await updateAlignZarbiState(guildId, (state) => {
    const registered = registerAlignZarbiSolver(state, userId, name, now);
    return { state: registered.state, result: registered.outcome };
  });
  if (outcome === "already") return { kind: "already-solved" };

  if (outcome === "first") {
    await updatePlayer(guildId, userId, (fresh) => {
      addPlayerTitle(fresh, UNOWN_DECIPHERER_TITLE);
    });
  }
  return { kind: "solved", reward: outcome };
}
