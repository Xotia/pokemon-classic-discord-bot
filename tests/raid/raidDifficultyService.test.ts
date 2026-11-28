import { beforeEach, describe, expect, it, vi } from "vitest";

let fileContent: string | null = null;
let written: string | null = null;

vi.mock("node:fs/promises", () => ({
  readFile: async () => {
    if (fileContent === null) throw new Error("ENOENT");
    return fileContent;
  },
  writeFile: async (_path: string, content: string) => {
    written = content;
  },
  mkdir: async () => undefined,
}));
vi.mock("../../src/config/paths", () => ({
  guildDir: () => "/fake",
  raidDifficultyDb: () => "/fake/raid_difficulty.json",
  playersDb: () => "/fake/players.json",
}));
vi.mock("../../src/utils/jsonPlayers", () => ({ readPlayers: async () => ({}) }));

import { loadRaidDifficultyState, recordRaidOutcome } from "../../src/features/raid/raidDifficulty.service";

function resolvedState(difficultyMode: "adaptive" | "fixed" | undefined) {
  const team = { hp: 0, attack: 150, specialAttack: 150, defense: 150, specialDefense: 150, speed: 150 };
  const diffs = { hp: 0, attack: 50, specialAttack: 50, defense: 50, specialDefense: 50, speed: 50 };
  return {
    raidId: "raid-1",
    resolvedAt: "2026-11-01T20:00:00.000Z",
    difficultyMode,
    raidPokemon: { difficulty: 4 },
    result: { success: true, participantsCount: 2, teamStats: team, statDiffs: diffs, missingStats: [] },
  } as never;
}

beforeEach(() => {
  fileContent = null;
  written = null;
});

describe("loadRaidDifficultyState", () => {
  it("retombe sur les valeurs par défaut si le fichier manque ou est corrompu", async () => {
    expect((await loadRaidDifficultyState("g")).pressure).toBe(0.85);
    fileContent = "{ pas du json";
    const state = await loadRaidDifficultyState("g");
    expect(state).toMatchObject({ expectedRegistrants: 3, powerPerPlayer: 0.9, pressure: 0.85, history: [] });
  });
});

describe("recordRaidOutcome", () => {
  it("met à jour et sauvegarde l'état pour un raid adaptatif", async () => {
    const outcome = await recordRaidOutcome("g", resolvedState("adaptive"));
    expect(outcome?.after.pressure).toBeCloseTo(0.88);
    expect(JSON.parse(written as string).history[0].raidId).toBe("raid-1");
  });

  it("ne touche à rien pour un raid fixe ou ancien", async () => {
    expect(await recordRaidOutcome("g", resolvedState("fixed"))).toBeNull();
    expect(await recordRaidOutcome("g", resolvedState(undefined))).toBeNull();
    expect(written).toBeNull();
  });
});
