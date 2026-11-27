import { NoelJournal, NoelJournalPage } from "./noelJournal";

// Progression du journal du chercheur sur un serveur (D31 à D34). Pur, sans
// I/O : l'état vit dans `data/guilds/<guildId>/noel_journal.json` (voir
// noelJournalState.service.ts).

/** D32 : chance de trouver la page à chaque capture réussie dans sa zone. */
export const NOEL_JOURNAL_PAGE_DROP_CHANCE = 0.1;

/** D34 : données de recherche offertes au découvreur d'une page. */
export const NOEL_JOURNAL_PAGE_REWARD = 2000;

export interface JournalPageFind {
  userId: string;
  name: string;
  /** ISO 8601 (UTC). */
  foundAt: string;
}

export interface NoelJournalState {
  /** Pages trouvées, indexées par numéro de page. */
  pages: Record<string, JournalPageFind>;
}

export function createEmptyJournalState(): NoelJournalState {
  return { pages: {} };
}

export function isJournalPageFound(state: NoelJournalState, page: number): boolean {
  return Boolean(state.pages[String(page)]);
}

/**
 * Prochaine page à trouver : la première non trouvée, dans l'ordre du
 * journal. Les pages s'enchaînent : une page n'est jamais la prochaine tant
 * que la précédente manque (D31).
 */
export function getNextJournalPage(journal: Pick<NoelJournal, "pages">, state: NoelJournalState): NoelJournalPage | undefined {
  return journal.pages.find((p) => !isJournalPageFound(state, p.page));
}

/** Date de la page atteinte (heure de Paris) ; toujours vrai avec CHRISTMAS_EVENT_DEBUG=1 (répétition). */
export function isJournalPageAvailable(page: NoelJournalPage, now: Date): boolean {
  if (process.env.CHRISTMAS_EVENT_DEBUG === "1") return true;
  return now.getTime() >= page.availableAt.getTime();
}

/**
 * Page qu'une capture réussie dans `zone` peut faire tomber, sans tirage :
 * la prochaine page du serveur, si elle est dans cette zone et disponible.
 * Pas de repli sur une autre zone (D33).
 */
export function getDroppableJournalPage(
  journal: Pick<NoelJournal, "pages">,
  state: NoelJournalState,
  zone: string,
  now: Date,
): NoelJournalPage | undefined {
  const next = getNextJournalPage(journal, state);
  if (!next || next.zone !== zone || !isJournalPageAvailable(next, now)) return undefined;
  return next;
}

/**
 * Chance en vigueur : 10 %, ou 100 % en répétition (`CHRISTMAS_EVENT_DEBUG=1`).
 * L'ordre des pages et leur zone restent imposés.
 */
export function getJournalPageDropChance(): number {
  return process.env.CHRISTMAS_EVENT_DEBUG === "1" ? 1 : NOEL_JOURNAL_PAGE_DROP_CHANCE;
}

/** `random()` est dans [0, 1). Strictement sous le seuil = page trouvée. */
export function rollJournalPage(random: () => number = Math.random, chance = getJournalPageDropChance()): boolean {
  return random() < chance;
}

export type RecordJournalFindResult =
  | { status: "recorded"; state: NoelJournalState; find: JournalPageFind }
  | { status: "already-found"; state: NoelJournalState }
  | { status: "not-next"; state: NoelJournalState };

/**
 * Inscrit la découverte de `page`, si c'est toujours la prochaine page du
 * serveur. À appeler sous verrou, sur l'état relu : deux captures simultanées
 * ne peuvent pas trouver la même page.
 */
export function recordJournalPageFind(
  journal: Pick<NoelJournal, "pages">,
  state: NoelJournalState,
  page: number,
  finder: { userId: string; name: string },
  now: Date,
): RecordJournalFindResult {
  if (isJournalPageFound(state, page)) return { status: "already-found", state };
  if (getNextJournalPage(journal, state)?.page !== page) return { status: "not-next", state };
  const find: JournalPageFind = { userId: finder.userId, name: finder.name, foundAt: now.toISOString() };
  return { status: "recorded", state: { ...state, pages: { ...state.pages, [String(page)]: find } }, find };
}

/** Pages trouvées, dans l'ordre du journal, avec leur découvreur. */
export function listFoundJournalPages(
  journal: Pick<NoelJournal, "pages">,
  state: NoelJournalState,
): { page: NoelJournalPage; find: JournalPageFind }[] {
  return journal.pages
    .filter((p) => isJournalPageFound(state, p.page))
    .map((p) => ({ page: p, find: state.pages[String(p.page)] }));
}
