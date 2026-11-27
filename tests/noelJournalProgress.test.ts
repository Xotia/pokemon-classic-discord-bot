import { afterEach, describe, expect, it } from "vitest";
import { validateNoelJournal } from "../src/features/christmasEvent/noelJournal";
import {
  createEmptyJournalState,
  getDroppableJournalPage,
  getNextJournalPage,
  listFoundJournalPages,
  NOEL_JOURNAL_PAGE_DROP_CHANCE,
  NoelJournalState,
  recordJournalPageFind,
  getJournalPageDropChance,
  rollJournalPage,
} from "../src/features/christmasEvent/noelJournalProgress";

const ZONES = ["zone-a", "zone-b", "zone-c"];

function makeJournal() {
  const { pages, problems } = validateNoelJournal(
    {
      pages: [
        { page: 1, zone: "zone-a", zoneLabel: "A", disponibleLe: "2026-12-01", texte: "Un [[secret]].", renvoi: "Vers B." },
        { page: 2, zone: "zone-b", zoneLabel: "B", disponibleLe: "2026-12-03", texte: "Deux.", renvoi: "Vers C." },
        { page: 3, zone: "zone-c", zoneLabel: "C", disponibleLe: "2026-12-05", texte: "Trois.", renvoi: "Fin." },
      ],
    },
    { knownZoneIds: ZONES },
  );
  expect(problems).toEqual([]);
  return { pages: pages! };
}

const journal = makeJournal();
// 1er décembre 00h00 Paris = 30 novembre 23h00 UTC.
const DEC_1_PARIS = new Date("2026-11-30T23:00:00Z");
const NOV_30_LATE = new Date("2026-11-30T22:59:59Z");
const DEC_3_PARIS = new Date("2026-12-02T23:00:00Z");

function stateWith(...pages: number[]): NoelJournalState {
  const state = createEmptyJournalState();
  for (const p of pages) state.pages[String(p)] = { userId: `u${p}`, name: `Joueur ${p}`, foundAt: DEC_1_PARIS.toISOString() };
  return state;
}

afterEach(() => {
  delete process.env.CHRISTMAS_EVENT_DEBUG;
});

describe("prochaine page du serveur", () => {
  it("est la première page non trouvée, dans l'ordre", () => {
    expect(getNextJournalPage(journal, createEmptyJournalState())?.page).toBe(1);
    expect(getNextJournalPage(journal, stateWith(1))?.page).toBe(2);
    expect(getNextJournalPage(journal, stateWith(1, 2, 3))).toBeUndefined();
  });
});

describe("conditions de tirage (D31, D32, D33)", () => {
  it("tombe dans la zone de la prochaine page une fois sa date atteinte (heure de Paris)", () => {
    expect(getDroppableJournalPage(journal, createEmptyJournalState(), "zone-a", DEC_1_PARIS)?.page).toBe(1);
  });

  it("ne tombe pas avant minuit, heure de Paris, du jour de disponibilité", () => {
    expect(getDroppableJournalPage(journal, createEmptyJournalState(), "zone-a", NOV_30_LATE)).toBeUndefined();
  });

  it("ne tombe pas dans une autre zone, même celle d'une page ultérieure (pas de repli)", () => {
    expect(getDroppableJournalPage(journal, createEmptyJournalState(), "zone-b", DEC_3_PARIS)).toBeUndefined();
    expect(getDroppableJournalPage(journal, createEmptyJournalState(), "zone-inconnue", DEC_3_PARIS)).toBeUndefined();
  });

  it("la page 2 attend la page 1, même si sa date est atteinte", () => {
    expect(getDroppableJournalPage(journal, createEmptyJournalState(), "zone-b", DEC_3_PARIS)).toBeUndefined();
    expect(getDroppableJournalPage(journal, stateWith(1), "zone-b", DEC_3_PARIS)?.page).toBe(2);
  });

  it("la page 2 attend sa date, même si la page 1 est trouvée", () => {
    expect(getDroppableJournalPage(journal, stateWith(1), "zone-b", DEC_1_PARIS)).toBeUndefined();
  });

  it("plus rien ne tombe une fois le journal complet", () => {
    expect(getDroppableJournalPage(journal, stateWith(1, 2, 3), "zone-c", DEC_3_PARIS)).toBeUndefined();
  });

  it("CHRISTMAS_EVENT_DEBUG=1 ignore les dates (répétition), pas l'ordre ni la zone", () => {
    process.env.CHRISTMAS_EVENT_DEBUG = "1";
    const early = new Date("2026-11-01T12:00:00Z");
    expect(getDroppableJournalPage(journal, stateWith(1), "zone-b", early)?.page).toBe(2);
    expect(getDroppableJournalPage(journal, stateWith(1), "zone-c", early)).toBeUndefined();
  });

  it("le tirage réussit strictement sous le taux (10 % par défaut)", () => {
    expect(NOEL_JOURNAL_PAGE_DROP_CHANCE).toBe(0.1);
    expect(rollJournalPage(() => 0.0999)).toBe(true);
    expect(rollJournalPage(() => 0.1)).toBe(false);
    expect(rollJournalPage(() => 0.5)).toBe(false);
  });

  it("CHRISTMAS_EVENT_DEBUG=1 : page trouvée à chaque capture (100 %)", () => {
    process.env.CHRISTMAS_EVENT_DEBUG = "1";
    expect(getJournalPageDropChance()).toBe(1);
    expect(rollJournalPage(() => 0.999)).toBe(true);
    delete process.env.CHRISTMAS_EVENT_DEBUG;
    expect(getJournalPageDropChance()).toBe(0.1);
  });
});

describe("une seule découverte par page et par serveur", () => {
  const finder = { userId: "u42", name: "Sacha" };

  it("inscrit le découvreur et la date", () => {
    const result = recordJournalPageFind(journal, createEmptyJournalState(), 1, finder, DEC_1_PARIS);
    expect(result.status).toBe("recorded");
    expect(result.state.pages["1"]).toEqual({ userId: "u42", name: "Sacha", foundAt: DEC_1_PARIS.toISOString() });
  });

  it("refuse une page déjà trouvée, sans toucher au premier découvreur", () => {
    const state = stateWith(1);
    const result = recordJournalPageFind(journal, state, 1, finder, DEC_3_PARIS);
    expect(result.status).toBe("already-found");
    expect(result.state).toBe(state);
    expect(result.state.pages["1"].userId).toBe("u1");
  });

  it("refuse une page qui n'est pas la prochaine", () => {
    expect(recordJournalPageFind(journal, createEmptyJournalState(), 2, finder, DEC_3_PARIS).status).toBe("not-next");
  });

  it("ne modifie pas l'état d'origine", () => {
    const state = createEmptyJournalState();
    recordJournalPageFind(journal, state, 1, finder, DEC_1_PARIS);
    expect(state.pages).toEqual({});
  });

  it("liste les pages trouvées dans l'ordre du journal", () => {
    expect(listFoundJournalPages(journal, stateWith(2, 1)).map((e) => [e.page.page, e.find.name])).toEqual([
      [1, "Joueur 1"],
      [2, "Joueur 2"],
    ]);
  });
});
