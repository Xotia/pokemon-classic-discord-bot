import { describe, expect, it } from "vitest";
import {
  parseRaidLogLines,
  replayRaidHistory,
  summarizeRaids,
} from "../../src/features/raid/raidHistoryAnalysis";

const GUILD = "g1";

function opened(raidId: string, extra: Record<string, unknown> = {}) {
  return JSON.stringify({ time: "2026-11-01T18:00:00.000Z", event: "raid_opened", guildId: GUILD, raidId, zone: "Forêt", difficulty: 3, ...extra });
}

function resolved(raidId: string, time: string, participants: number, success: boolean, extra: Record<string, unknown> = {}) {
  // boss affronté : 100 sur chaque axe ; l'équipe fait 150 (participants > 0) ou 0.
  const team = participants > 0 ? 150 : 0;
  const stats = { hp: 0, attack: team, specialAttack: team, defense: team, specialDefense: team, speed: team };
  const diffs = { hp: 0, attack: team - 100, specialAttack: team - 100, defense: team - 100, specialDefense: team - 100, speed: team - 100 };
  return JSON.stringify({ time, event: "raid_resolved", guildId: GUILD, raidId, success, participants, teamStats: stats, statDiffs: diffs, ...extra });
}

const lines = [
  opened("a", { difficultyMode: "adaptive", zoneType: "available" }),
  resolved("a", "2026-11-01T20:00:00.000Z", 2, true),
  opened("b"),
  // résolution sans guildId (ancien format) : attribuée au serveur du fichier
  JSON.stringify({ time: "2026-11-02T20:00:00.000Z", event: "raid_resolved", raidId: "b", success: false, participants: 0, teamStats: { attack: 0, specialAttack: 0, defense: 0, specialDefense: 0, speed: 0 }, statDiffs: { attack: -100, specialAttack: -100, defense: -100, specialDefense: -100, speed: -100 } }),
  "{ ceci n'est pas du json",
  opened("c", { difficultyMode: "adaptive" }), // jamais résolu
  resolved("d", "2026-11-03T20:00:00.000Z", 3, true), // jamais ouvert
  opened("e", { difficultyMode: "fixed", zone: "Manoir hanté" }),
  resolved("e", "2026-11-04T20:00:00.000Z", 5, true),
  opened("f", { zone: "Cratère de la Météorite" }), // ancien format, zone d'évènement
  resolved("f", "2026-11-05T20:00:00.000Z", 5, true),
  JSON.stringify({ time: "x", event: "raid_resolved", guildId: "autre", raidId: "z", success: true, participants: 1 }),
];

describe("parseRaidLogLines", () => {
  const report = parseRaidLogLines(lines, GUILD);

  it("apparie ouverture et résolution, ligne sans guildId comprise", () => {
    expect(report.raids.map((r) => r.raidId)).toEqual(["a", "b"]);
    expect(report.raids[1].participants).toBe(0);
    expect(report.raids[1].ratio).toBe(0);
  });

  it("calcule le ratio limite et reprend zoneType", () => {
    expect(report.raids[0].ratio).toBeCloseTo(1.5);
    expect(report.raids[0].zoneType).toBe("available");
    expect(report.raids[0].legacy).toBe(false);
    expect(report.raids[1].legacy).toBe(true);
  });

  it("compte lignes illisibles, non appariés et évènements écartés", () => {
    expect(report.malformedLines).toBe(1);
    expect(report.openedWithoutResolution).toBe(1);
    expect(report.resolvedWithoutOpening).toBe(1);
    expect(report.skippedEventRaids).toBe(2);
    expect(report.legacyRaids).toBe(1);
  });

  it("ignore les lignes d'un autre serveur", () => {
    expect(report.raids.some((r) => r.raidId === "z")).toBe(false);
    expect(report.resolvedWithoutOpening).toBe(1); // seulement "d"
  });
});

describe("summarizeRaids", () => {
  it("calcule taux de victoire, paliers et moyennes", () => {
    const summary = summarizeRaids(parseRaidLogLines(lines, GUILD).raids);
    expect(summary.raids).toBe(2);
    expect(summary.wins).toBe(1);
    expect(summary.winRate).toBe(0.5);
    expect(summary.byDifficulty).toEqual([{ difficulty: 3, raids: 2, wins: 1, winRate: 0.5 }]);
    expect(summary.averageParticipants).toBe(1);
    expect(summary.averageLimitRatio).toBeCloseTo(1.5);
  });
});

describe("replayRaidHistory", () => {
  it("rejoue les règles en ordre chronologique et donne la fourchette", () => {
    const { raids } = parseRaidLogLines(lines, GUILD);
    const { state, nextRange } = replayRaidHistory([...raids].reverse(), 10);

    // a : N 3 -> 2,5 ; P 0,9 + 0,25 x (3 x 1,5 / 2 - 0,9) = 1,2375 ; T 0,88
    // b (vide) : N 2,5 -> 1,25 ; P et T inchangés
    expect(state.expectedRegistrants).toBeCloseTo(1.25);
    expect(state.powerPerPlayer).toBeCloseTo(1.2375);
    expect(state.pressure).toBeCloseTo(0.88);
    expect(state.history.map((h) => h.raidId)).toEqual(["a", "b"]);

    const base = 1.25 * 1.2375 * 0.88;
    expect(nextRange.available.min).toBe(Math.round(base * 0.85));
    expect(nextRange.available.max).toBe(Math.round(base * 1.15));
    expect(nextRange.next.max).toBeLessThanOrEqual(nextRange.available.max);
  });

  it("la pression rejouée ne descend pas sous la valeur par défaut (défaites de l'ancien tirage)", () => {
    const losses = Array.from({ length: 10 }, (_, i) => ({
      raidId: `l${i}`,
      resolvedAt: new Date(Date.UTC(2026, 9, i + 1)).toISOString(),
      difficulty: 4,
      participants: 1,
      success: false,
      ratio: 0.15, // force 4 x 0,15 = 0,6 boss x1, sous le P par défaut (0,9)
      zone: "Route",
      zoneType: null,
      legacy: true,
    }));
    const { state } = replayRaidHistory(losses, 10);
    expect(state.pressure).toBe(0.85); // sans plancher : 0,85 - 10 x 0,05 → 0,6
    expect(state.powerPerPlayer).toBeLessThan(0.9); // la force réelle, elle, est apprise
  });
});
