import { beforeEach, describe, expect, it, vi } from "vitest";

const players: Record<string, any> = {};

vi.mock("../../src/utils/logger", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  getLoggerForGuild: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));
vi.mock("../../src/utils/jsonPlayers", () => ({
  readPlayers: vi.fn(async () => players),
  updatePlayers: vi.fn(async (_guildId: string, mutate: (p: any) => void) => mutate(players)),
}));
vi.mock("../../src/methods/stats/addAllStats", () => ({ addAllStats: vi.fn(async () => undefined) }));
vi.mock("../../src/methods/pokemon/getPokemonById", () => ({ getPokemonById: () => undefined }));
vi.mock("../../src/methods/player/markPokemonAsCapturedInCurrentSeason", () => ({
  markPokemonAsCapturedInCurrentSeason: vi.fn(),
}));

import { applyRaidRewards } from "../../src/features/raid/applyRaidRewards";
import { createEmptyRaidState } from "../../src/features/raid/createEmptyRaidState";
import { METEORITE_XP_MULTIPLIER } from "../../src/features/meteoriteEvent/meteoriteEventConfig";
import type { RaidState } from "../../src/types/raid/RaidState";

const STATS = { hp: 80, attack: 80, defense: 80, specialAttack: 80, specialDefense: 80, speed: 80 };
/** PV de base × 10. */
const BASE_XP = 80 * 10;
const CHRISTMAS_DAY = new Date("2026-12-12T12:00:00Z");
const NORMAL_DAY = new Date("2026-06-01T12:00:00Z");
const METEORITE_DAY = new Date("2026-08-11T12:00:00Z");

function wonRaid(generation: number | null = 1): RaidState {
  return {
    ...createEmptyRaidState(),
    raidId: "raid-1",
    status: "resolved",
    generation,
    raidPokemon: {
      id: 6,
      name: "Dracaufeu",
      difficulty: 1,
      types: ["fire"],
      attackType: "fire",
      baseStats: STATS,
      finalStats: STATS,
      defenseEffectiveness: {},
      zone: "volcano",
    },
    defenders: [{ userId: "u1" } as any],
    result: { success: true } as any,
  };
}

beforeEach(() => {
  delete process.env.CHRISTMAS_EVENT_DEBUG;
  delete process.env.METEORITE_EVENT_DEBUG;
  for (const key of Object.keys(players)) delete players[key];
  players.u1 = { name: "Sacha", pityCounter: 0, xp: 0, level: 1, researchData: 0 };
});

describe("applyRaidRewards pendant Noël (D12)", () => {
  it("double XP et données de recherche dans la fenêtre", async () => {
    const reward = await applyRaidRewards(wonRaid(), "g1", CHRISTMAS_DAY);

    expect(reward.xp).toBe(BASE_XP * 2);
    expect(players.u1.researchData).toBe(BASE_XP * 2);
  });

  it("ne double rien hors fenêtre", async () => {
    const reward = await applyRaidRewards(wonRaid(), "g1", NORMAL_DAY);

    expect(reward.xp).toBe(BASE_XP);
    expect(players.u1.researchData).toBe(BASE_XP);
  });

  it("se cumule avec le bonus de la Météorite", async () => {
    process.env.CHRISTMAS_EVENT_DEBUG = "1";
    const reward = await applyRaidRewards(wonRaid(null), "g1", METEORITE_DAY);

    expect(reward.xp).toBe(BASE_XP * METEORITE_XP_MULTIPLIER * 2);
  });

  it("ne donne rien sur un raid perdu, même à Noël", async () => {
    const state = { ...wonRaid(), result: { success: false } as any };
    const reward = await applyRaidRewards(state, "g1", CHRISTMAS_DAY);

    expect(reward.xp).toBe(0);
    expect(players.u1.researchData).toBe(0);
  });
});
