import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { guildDir } from "../../config/paths";
import { withFileLock } from "../../utils/fileLock";
import { createEmptyJournalState, NoelJournalState } from "./noelJournalProgress";

/**
 * Pages du journal trouvées sur un serveur, par qui et quand. Sous
 * `data/guilds/` (non versionné). Les textes, eux, restent dans
 * `data/noel-journal.json` : ce fichier ne contient que des numéros de page.
 */
export function journalStateDb(guildId: string): string {
  return path.join(guildDir(guildId), "noel_journal.json");
}

export async function loadJournalState(guildId: string): Promise<NoelJournalState> {
  try {
    const raw = await readFile(journalStateDb(guildId), "utf-8");
    const parsed = JSON.parse(raw) as Partial<NoelJournalState>;
    return { ...createEmptyJournalState(), ...parsed, pages: { ...(parsed.pages ?? {}) } };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return createEmptyJournalState();
    throw error;
  }
}

async function saveJournalState(guildId: string, state: NoelJournalState): Promise<void> {
  await mkdir(guildDir(guildId), { recursive: true });
  await writeFile(journalStateDb(guildId), JSON.stringify(state, null, 2), "utf-8");
}

/** Lecture, transformation pure et écriture sous verrou (une seule découverte par page). */
export function updateJournalState<T>(
  guildId: string,
  update: (state: NoelJournalState) => { state: NoelJournalState; result: T },
): Promise<T> {
  return withFileLock(journalStateDb(guildId), async () => {
    const before = await loadJournalState(guildId);
    const { state, result } = update(before);
    if (state !== before) await saveJournalState(guildId, state);
    return result;
  });
}
