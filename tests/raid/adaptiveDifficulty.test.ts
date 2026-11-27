import { describe, expect, it } from "vitest";
import {
  buildRaidObservation,
  computeAdaptiveDifficulty,
  computeDifficultyRange,
  computeLimitRatio,
  createDefaultDifficultyState,
  updateDifficultyState,
  type RaidDifficultyState,
  type RaidObservation,
} from "../../src/features/raid/adaptiveDifficulty";
import { countActivePlayersIn } from "../../src/features/raid/raidDifficulty.service";
import { formatRaidDifficulty } from "../../src/features/raid/formatRaidDifficulty";

const MIDDLE = () => 0.5; // alea = 1

function state(overrides: Partial<RaidDifficultyState> = {}): RaidDifficultyState {
  return { ...createDefaultDifficultyState(), ...overrides };
}

function obs(overrides: Partial<RaidObservation> = {}): RaidObservation {
  return { raidId: "r1", resolvedAt: "2026-11-01T20:00:00.000Z", difficulty: 4, participants: 2, success: true, ratio: 1.5, ...overrides };
}

describe("computeAdaptiveDifficulty", () => {
  it("applique N x P x T x alea, arrondi à l'entier le plus proche", () => {
    // 3 x 0,9 x 0,85 = 2,295 -> 2
    expect(computeAdaptiveDifficulty(state(), 10, "available", MIDDLE).difficulty).toBe(2);
  });

  it("alea : bornes basse et haute", () => {
    expect(computeAdaptiveDifficulty(state(), 10, "available", () => 0).difficulty).toBe(2); // 1,95075
    expect(computeAdaptiveDifficulty(state(), 10, "available", () => 1).difficulty).toBe(3); // 2,63925
  });

  it("plafonne N par les joueurs actifs, avec un plancher à 1", () => {
    const s = state({ expectedRegistrants: 6, powerPerPlayer: 2, pressure: 1 });
    expect(computeAdaptiveDifficulty(s, 2, "available", MIDDLE).difficulty).toBe(4);
    expect(computeAdaptiveDifficulty(s, 0, "available", MIDDLE).difficulty).toBe(2);
    expect(computeAdaptiveDifficulty(s, 0, "available", MIDDLE).expectedRegistrants).toBe(1);
  });

  it("applique 0,85 à un raid nouvelle zone", () => {
    const s = state({ expectedRegistrants: 4, powerPerPlayer: 2, pressure: 1 });
    expect(computeAdaptiveDifficulty(s, 10, "available", MIDDLE).difficulty).toBe(8);
    expect(computeAdaptiveDifficulty(s, 10, "next", MIDDLE).difficulty).toBe(7); // 6,8
  });

  it("borne la difficulté entre 1 et 8", () => {
    expect(computeAdaptiveDifficulty(state({ powerPerPlayer: 0.05 }), 10, "available", MIDDLE).difficulty).toBe(1);
    expect(computeAdaptiveDifficulty(state({ expectedRegistrants: 50, powerPerPlayer: 5 }), 100, "available", MIDDLE).difficulty).toBe(8);
  });

  it("un petit serveur qui se met à gagner voit la difficulté remonter (plancher ×1)", () => {
    // Départ type du petit serveur de prod : raids souvent vides, pression au plancher.
    let s = state({ expectedRegistrants: 0.16, powerPerPlayer: 0.96, pressure: 0.6 });
    const difficulties: number[] = [];
    for (let i = 0; i < 20; i++) {
      const d = computeAdaptiveDifficulty(s, 10, "available", MIDDLE).difficulty;
      difficulties.push(d);
      const power = 2.15; // deux joueurs, force exprimée en « boss ×1 »
      s = updateDifficultyState(s, {
        raidId: `r${i}`,
        resolvedAt: new Date(2027, 0, i + 1).toISOString(),
        difficulty: d,
        participants: 2,
        success: power >= d,
        ratio: power / d,
      });
    }
    expect(difficulties[0]).toBe(1);
    expect(Math.max(...difficulties)).toBeGreaterThanOrEqual(2);
    expect(difficulties.slice(-5).every((d) => d >= 2)).toBe(true);
  });

  it("computeDifficultyRange : alea au plus bas et au plus haut", () => {
    const s = state({ expectedRegistrants: 4, powerPerPlayer: 1, pressure: 1 });
    expect(computeDifficultyRange(s, 10, "available")).toEqual({ min: 3, max: 5 }); // 3,4 et 4,6 arrondis
  });
});

describe("computeLimitRatio", () => {
  it("prend le plus petit rapport equipe / boss affronté, boss = teamStats - statDiffs", () => {
    const teamStats = { hp: 0, attack: 200, specialAttack: 150, defense: 120, specialDefense: 300, speed: 100 };
    // boss affronté : 100, 100, 100, 100, 50 -> rapports 2, 1,5, 1,2, 3, 2
    const statDiffs = { hp: 0, attack: 100, specialAttack: 50, defense: 20, specialDefense: 200, speed: 50 };
    expect(computeLimitRatio({ teamStats, statDiffs })).toBeCloseTo(1.2);
  });

  it("vaut 0 pour une équipe vide", () => {
    const teamStats = { attack: 0, specialAttack: 0, defense: 0, specialDefense: 0, speed: 0 };
    const statDiffs = { attack: -100, specialAttack: -100, defense: -100, specialDefense: -100, speed: -100 };
    expect(computeLimitRatio({ teamStats, statDiffs })).toBe(0);
  });

  it("buildRaidObservation met 0 sans participant", () => {
    const o = buildRaidObservation({
      raidId: "x", resolvedAt: "", difficulty: 3, participants: 0, success: false,
      teamStats: { attack: 10 }, statDiffs: { attack: 0 },
    });
    expect(o.ratio).toBe(0);
  });
});

describe("updateDifficultyState", () => {
  it("un raid vide ne change ni P ni T, mais fait baisser N", () => {
    const next = updateDifficultyState(state(), obs({ participants: 0, success: false, ratio: 0 }));
    expect(next.powerPerPlayer).toBe(0.9);
    expect(next.pressure).toBe(0.85);
    expect(next.expectedRegistrants).toBeCloseTo(3 + 0.5 * (0 - 3));
    expect(next.history).toHaveLength(1);
  });

  it("une victoire monte T de 0,03, une défaite le baisse de 0,05", () => {
    expect(updateDifficultyState(state(), obs({ success: true })).pressure).toBeCloseTo(0.88);
    expect(updateDifficultyState(state(), obs({ success: false })).pressure).toBeCloseTo(0.8);
  });

  it("borne T entre 0,6 et 1,2", () => {
    expect(updateDifficultyState(state({ pressure: 1.2 }), obs({ success: true })).pressure).toBe(1.2);
    expect(updateDifficultyState(state({ pressure: 0.6 }), obs({ success: false })).pressure).toBe(0.6);
  });

  it("met P à jour par EMA 0,25 de difficulté x ratio / participants", () => {
    // observation = 4 x 1,5 / 2 = 3 ; P = 0,9 + 0,25 x (3 - 0,9) = 1,425
    expect(updateDifficultyState(state(), obs()).powerPerPlayer).toBeCloseTo(1.425);
  });

  it("plafonne le ratio à 2 pour P, mais garde le ratio brut dans l'historique", () => {
    // ratio 3 plafonné à 2 : observation = 4 x 2 / 2 = 4 ; P = 0,9 + 0,25 x (4 - 0,9) = 1,675
    const next = updateDifficultyState(state(), obs({ ratio: 3 }));
    expect(next.powerPerPlayer).toBeCloseTo(1.675);
    expect(next.history[0].ratio).toBe(3);
  });

  it("met N à jour par EMA 0,5 sur les inscrits", () => {
    expect(updateDifficultyState(state(), obs({ participants: 5 })).expectedRegistrants).toBeCloseTo(4);
  });

  it("ignore un raid déjà enregistré et borne l'historique à 20", () => {
    const once = updateDifficultyState(state(), obs());
    expect(updateDifficultyState(once, obs())).toBe(once);

    let s = state();
    for (let i = 0; i < 25; i++) s = updateDifficultyState(s, obs({ raidId: `r${i}` }));
    expect(s.history).toHaveLength(20);
    expect(s.history[19].raidId).toBe("r24");
  });
});

describe("countActivePlayersIn", () => {
  it("compte les joueurs dont la dernière capture date de moins de 7 jours", () => {
    const now = Date.UTC(2026, 10, 27);
    const day = 24 * 60 * 60 * 1000;
    expect(
      countActivePlayersIn(
        { a: { lastCapture: now - day }, b: { lastCapture: now - 8 * day }, c: {}, d: { lastCapture: now } },
        now,
      ),
    ).toBe(2);
  });
});

describe("formatRaidDifficulty", () => {
  it("affiche un nombre rond précédé de ×", () => {
    expect(formatRaidDifficulty(3)).toBe("×3");
    expect(formatRaidDifficulty(3.4)).toBe("×3");
    expect(formatRaidDifficulty(undefined)).toBe("?");
  });
});
