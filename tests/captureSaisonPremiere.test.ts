import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

// Toute l'I/O joueur est isolée dans un dossier temporaire.
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pokemon-classic-saison-"));
const guildDirOf = (guildId: string) => path.join(tmpRoot, guildId);

vi.mock("../src/config/paths", () => ({
  playersDb: (guildId: string) => path.join(guildDirOf(guildId), "players.json"),
  guildDir: (guildId: string) => guildDirOf(guildId),
  statsDb: (guildId: string) => path.join(guildDirOf(guildId), "stats.json"),
}));
vi.mock("../src/config/guilds", () => ({ ensureGuildDataFiles: vi.fn() }));
vi.mock("../src/config/guildSettings", () => ({ getCooldownMs: () => 30 * 60 * 1000 }));
vi.mock("../src/utils/logger", () => ({
  default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
  getLoggerForGuild: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}));

const SALAMECHE = { id: 4, name: "Salamèche", rarity: "common", generation: 1, types: ["fire"] };

vi.mock("../src/utils/pokemonCatalog", () => ({ getPokemonCatalog: () => [SALAMECHE] }));
vi.mock("../src/methods/zones/getZonePokemonIndex", () => ({
  getZonePokemonIds: () => new Set([4]),
}));
vi.mock("../src/methods/zones/getGenerationByZone", () => ({
  getGenerationByZone: () => "gen1",
}));
vi.mock("../src/methods/pokemon/isThisPokemonSameAsLastCapture", () => ({
  isThisPokemonSameAsLastCapture: async () => false,
}));
vi.mock("../src/methods/pokemon/isThePokemonGonnaBeShiny", () => ({
  isThePokemonGonnaBeShiny: () => false,
}));
vi.mock("../src/methods/pokemon/getCapturedPokemonHp", () => ({ getCapturedPokemonHp: () => 100 }));
vi.mock("../src/methods/xp/computeCaptureXp", () => ({ computeCaptureXp: () => 100 }));
vi.mock("../src/methods/stats/addAllStats", () => ({ addAllStats: vi.fn(async () => {}) }));
vi.mock("../src/methods/player/createProfileIfNeeded", () => ({ createProfileIfNeeded: vi.fn() }));
vi.mock("../src/methods/pokemon/getPokemonByName", () => ({
  getPokemonByName: async () => SALAMECHE,
}));
vi.mock("../src/methods/pokemon/getPokemonName", () => ({ getPokemonName: () => "Salamèche" }));
vi.mock("../src/utils/loadUnlockedZones", () => ({ loadUnlockedZones: () => ({}) }));
vi.mock("../src/methods/zones/findZoneById", () => ({ findZoneById: () => null }));
vi.mock("../src/methods/pokemon/getPokemonSpriteUrl", () => ({ getPokemonSpriteUrl: () => "http://x/s.png" }));
vi.mock("../src/features/halloweenEvent/halloweenSprites", () => ({ getEventSprite: () => null }));

import { writePlayers } from "../src/utils/jsonPlayers";
import { Player } from "../src/types/Player";
import { buildCapturedPokemonEmbed } from "../src/methods/embed/buildCapturedPokemonEmbed";
import { captureCibleCommand } from "../src/commands/captureCibleCommand";
import { cheatCommand } from "../src/commands/cheatCommand";

const GUILD = "saison-guild";
const PLAYER_ID = "player-1";
const ADMIN_ID = "admin-1";
const LINE = "🎯 Première capture de Salamèche cette saison pour Ash !";
const NEW_LINE = "🆕 C'est la première fois que Ash capture un Salamèche.";

type Entry = { total: number; shiny: number; capturedInCurrentSeason: boolean };

function playerWith(entry?: Entry): Player {
  return { name: "Ash", captureList: entry ? { "4": entry } : {} } as unknown as Player;
}

function description(player: Player, extra: Record<string, unknown> = {}): string {
  const { embed } = buildCapturedPokemonEmbed({
    guildId: GUILD,
    player,
    playerId: PLAYER_ID,
    pokemon: SALAMECHE,
    isShiny: false,
    trainerName: "Ash",
    ...extra,
  });
  return (embed as any).data.description as string;
}

const OLD_SEASON: Entry = { total: 3, shiny: 0, capturedInCurrentSeason: false };
const THIS_SEASON: Entry = { total: 3, shiny: 0, capturedInCurrentSeason: true };

describe("buildCapturedPokemonEmbed : première capture de la saison", () => {
  it("entrée d'une saison précédente : ligne 🎯 présente, pas de ligne 🆕", () => {
    const d = description(playerWith(OLD_SEASON));
    expect(d).toContain(LINE);
    expect(d).not.toContain("🆕");
  });

  it("déjà capturé cette saison : aucune des deux lignes", () => {
    const d = description(playerWith(THIS_SEASON));
    expect(d).not.toContain("🎯");
    expect(d).not.toContain("🆕");
  });

  it("jamais capturé : seulement la ligne 🆕", () => {
    const d = description(playerWith());
    expect(d).toContain(NEW_LINE);
    expect(d).not.toContain("🎯");
  });

  it("le drapeau explicite prime sur l'état du joueur", () => {
    const d = description(playerWith(THIS_SEASON), {
      isAlreadyInPokedex: true,
      isFirstCaptureThisSeason: true,
    });
    expect(d).toContain(LINE);
  });
});

describe("chemins d'appel : état calculé avant la capture", () => {
  beforeEach(() => {
    process.env.ADMIN_ID = ADMIN_ID;
    fs.rmSync(guildDirOf(GUILD), { recursive: true, force: true });
    fs.mkdirSync(guildDirOf(GUILD), { recursive: true });
  });
  afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  function interaction(userId: string, opts: Record<string, string | boolean | null>): any {
    const user = { id: userId, username: "u", globalName: "Ash", tag: "Ash#0" };
    return {
      guildId: GUILD,
      user,
      options: {
        getString: (n: string) => (opts[n] as string) ?? null,
        getBoolean: (n: string) => (opts[n] as boolean) ?? null,
        getUser: () => user,
      },
      deferReply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
      reply: vi.fn().mockResolvedValue(undefined),
    };
  }

  function sentDescription(i: any): string {
    const arg = i.editReply.mock.calls.at(-1)[0];
    const embed = arg.embeds[0];
    return (embed.data ?? embed).description as string;
  }

  async function seed(entry?: Entry) {
    await writePlayers(GUILD, {
      [PLAYER_ID]: {
        name: "Ash",
        researchData: 99999,
        xp: 0,
        level: 1,
        captureList: entry ? { "4": entry } : {},
      },
    } as unknown as Record<string, Player>);
  }

  it.each([
    ["saison précédente", OLD_SEASON, true],
    ["déjà cette saison", THIS_SEASON, false],
  ])("/capture-cible (%s)", async (_label, entry, expected) => {
    await seed(entry);
    const i = interaction(PLAYER_ID, { zone: "pastoral-route", rarity: "common" });
    await captureCibleCommand(i);
    const d = sentDescription(i);
    expect(d.includes(LINE)).toBe(expected);
  });

  it("/capture-cible : jamais capturé -> 🆕 seulement", async () => {
    await seed();
    const i = interaction(PLAYER_ID, { zone: "pastoral-route", rarity: "common" });
    await captureCibleCommand(i);
    const d = sentDescription(i);
    expect(d).toContain(NEW_LINE);
    expect(d).not.toContain("🎯");
  });

  it.each([
    ["saison précédente", OLD_SEASON, true],
    ["déjà cette saison", THIS_SEASON, false],
  ])("/cheat (%s) : valeur d'avant capture malgré l'enregistrement préalable", async (_l, entry, expected) => {
    await seed(entry);
    const i = interaction(ADMIN_ID, { player: "Ash", pokemon: "Salamèche", shiny: false });
    await cheatCommand(i);
    const d = sentDescription(i);
    expect(d.includes(LINE)).toBe(expected);
  });

  it("/cheat : jamais capturé -> 🆕 seulement", async () => {
    await seed();
    const i = interaction(ADMIN_ID, { player: "Ash", pokemon: "Salamèche", shiny: false });
    await cheatCommand(i);
    const d = sentDescription(i);
    expect(d).toContain(NEW_LINE);
    expect(d).not.toContain("🎯");
  });
});
