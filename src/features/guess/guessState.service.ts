import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { guildDir } from "../../config/paths";
import { withFileLock } from "../../utils/fileLock";
import { createEmptyGuessState, GuessState } from "./guessGame";

/**
 * État de `/guess` d'un serveur : mystère du jour, essais, cooldowns et
 * classement de l'évènement. Sous `data/guilds/` (non versionné) : le mystère
 * du jour n'est jamais visible dans le dépôt public.
 */
export function guessStateDb(guildId: string): string {
  return path.join(guildDir(guildId), "noel_guess.json");
}

export async function loadGuessState(guildId: string): Promise<GuessState> {
  try {
    const raw = await readFile(guessStateDb(guildId), "utf-8");
    return { ...createEmptyGuessState(), ...(JSON.parse(raw) as Partial<GuessState>) };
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
 * Lecture, transformation et écriture sous verrou : deux bonnes réponses
 * simultanées ne peuvent pas gagner toutes les deux. `update` doit être pur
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
