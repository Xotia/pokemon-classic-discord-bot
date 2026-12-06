import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { guildDir } from "../../config/paths";
import { withFileLock } from "../../utils/fileLock";
import { createEmptyGuessState, GuessState, normalizeGuessState } from "./guessGame";

/**
 * État de `/guess` d'un serveur : mystère en cours, manches, propositions et
 * classement de l'évènement. Sous `data/guilds/` (non versionné) : le mystère
 * et les propositions secrètes ne sont jamais visibles dans le dépôt public.
 */
export function guessStateDb(guildId: string): string {
  return path.join(guildDir(guildId), "noel_guess.json");
}

export async function loadGuessState(guildId: string): Promise<GuessState> {
  try {
    const raw = await readFile(guessStateDb(guildId), "utf-8");
    // normalizeGuessState lit aussi l'ancien format (avant les manches) sans perte.
    return normalizeGuessState(JSON.parse(raw));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return createEmptyGuessState();
    throw error;
  }
}

async function saveGuessState(guildId: string, state: GuessState): Promise<void> {
  await mkdir(guildDir(guildId), { recursive: true });
  await writeFile(guessStateDb(guildId), JSON.stringify(state, null, 2), "utf-8");
}

/**
 * Lecture, transformation et écriture sous verrou : deux propositions
 * simultanées ne s'écrasent pas. `update` doit être pur
 * (aucun appel Discord dedans).
 */
export function updateGuessState<T>(
  guildId: string,
  update: (state: GuessState) => { state: GuessState; result: T },
): Promise<T> {
  return withFileLock(guessStateDb(guildId), async () => {
    const before = await loadGuessState(guildId);
    const { state, result } = update(before);
    if (state !== before) await saveGuessState(guildId, state);
    return result;
  });
}
