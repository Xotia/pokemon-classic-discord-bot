import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

// Toute l'I/O joueur et serveur est isolée dans un dossier temporaire.
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pokemon-classic-closure-"));
const guildDirOf = (guildId: string) => path.join(tmpRoot, guildId);

vi.mock("../src/config/paths", async (importActual) => ({
  ...(await importActual<typeof import("../src/config/paths")>()),
  playersDb: (guildId: string) => path.join(guildDirOf(guildId), "players.json"),
  guildDir: (guildId: string) => guildDirOf(guildId),
  statsDb: (guildId: string) => path.join(guildDirOf(guildId), "stats.json"),
}));
vi.mock("../src/config/guilds", () => ({
  ensureGuildDataFiles: vi.fn(),
  loadGuildRegistry: () => [],
  getGuildConfig: () => undefined,
}));
vi.mock("../src/config/guildSettings", () => ({ getCooldownMs: () => 30 * 60 * 1000 }));
vi.mock("../src/utils/logger", () => ({
  default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
  getLoggerForGuild: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}));
const sendRaidAnnouncement = vi.fn();
vi.mock("../src/features/raid/raidScheduler", () => ({
  sendRaidAnnouncement: (...args: unknown[]) => sendRaidAnnouncement(...args),
}));

const POKEMON = [
  { id: 1, name: "Bulbizarre", rarity: "common", generation: 1 },
  { id: 151, name: "Mew", rarity: "mythic", generation: 1 },
  { id: 150, name: "Mewtwo", rarity: "legendary", generation: 1 },
];
vi.mock("../src/utils/pokemonCatalog", () => ({ getPokemonCatalog: () => POKEMON }));
vi.mock("../src/methods/zones/getZonePokemonIndex", () => ({
  getZonePokemonIds: () => new Set([1, 151, 150]),
}));
vi.mock("../src/methods/zones/getGenerationByZone", () => ({
  getGenerationByZone: (_g: string, zone: string) => (zone === "pastoral-route" ? "gen1" : undefined),
}));
vi.mock("../src/methods/pokemon/isThisPokemonSameAsLastCapture", () => ({
  isThisPokemonSameAsLastCapture: async () => false,
}));
const naturalShiny = vi.fn(() => false);
vi.mock("../src/methods/pokemon/isThePokemonGonnaBeShiny", () => ({
  isThePokemonGonnaBeShiny: () => naturalShiny(),
}));
vi.mock("../src/methods/pokemon/getCapturedPokemonHp", () => ({ getCapturedPokemonHp: () => 100 }));
vi.mock("../src/methods/xp/computeCaptureXp", () => ({ computeCaptureXp: () => 100 }));
vi.mock("../src/methods/stats/addAllStats", () => ({ addAllStats: vi.fn(async () => {}) }));
vi.mock("../src/methods/embed/buildCapturedPokemonEmbed", () => ({
  buildCapturedPokemonEmbed: ({ pokemon }: any) => ({ embed: { data: { title: pokemon.name } }, isInPokedex: false }),
}));

import { readPlayers, writePlayers } from "../src/utils/jsonPlayers";
import { Player } from "../src/types/Player";
import { GuessLeaderboardEntry, createEmptyGuessState } from "../src/features/guess/guessGame";
import { guessStateDb } from "../src/features/guess/guessState.service";
import {
  GUESS_MASTER_TITLE,
  GUESS_PARTICIPANT_REWARD,
  NOEL_CLOSURE_AT,
  NOEL_CLOSURE_REWARD_KEY,
  applyClosureReward,
  buildClosureAnnouncement,
  buildPodiumVoucher,
  isClosureDue,
  isForcedClosureAllowed,
  planClosure,
} from "../src/features/christmasEvent/noelClosure";
import {
  loadClosureState,
  resetNoelClosureCache,
  rewardNoelClosure,
  runNoelClosure,
  runNoelClosureTick,
} from "../src/features/christmasEvent/noelClosureScheduler";
import {
  LEGENDARY_RARITIES,
  MYTHIC_OR_LOWER_RARITIES,
  findVoucherForRarity,
} from "../src/features/christmasEvent/captureVouchers";
import { captureCibleCommand } from "../src/commands/captureCibleCommand";
import { commands } from "../src/commandDefinitions";

const NOW = new Date("2026-12-26T07:00:00Z");
const READY = { isReady: () => true } as any;

function entry(points: number, reachedAt: string | null, eventGuessCount = 1, name = "?"): GuessLeaderboardEntry {
  return { name, points, reachedAt, eventGuessCount, firstEventGuessAt: eventGuessCount > 0 ? "2026-12-01T10:00:00Z" : null };
}

function profile(extra: Partial<Player> = {}): Player {
  return { name: "Joueur", pityCounter: 0, xp: 0, level: 1, researchData: 100, ...extra };
}

let guildCounter = 0;
let GUILD = "";

async function seed(players: Record<string, Player>, leaderboard: Record<string, GuessLeaderboardEntry>) {
  fs.mkdirSync(guildDirOf(GUILD), { recursive: true });
  await writePlayers(GUILD, players);
  fs.writeFileSync(guessStateDb(GUILD), JSON.stringify({ ...createEmptyGuessState(), leaderboard }));
}

beforeEach(() => {
  GUILD = `closure-${++guildCounter}`;
  delete process.env.CHRISTMAS_EVENT_DEBUG;
  sendRaidAnnouncement.mockReset().mockResolvedValue(undefined);
  naturalShiny.mockReset().mockReturnValue(false);
  resetNoelClosureCache();
});
afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

describe("planClosure : podium et participants", () => {
  it("classe par points puis par l'instant où le score a été atteint (D8)", () => {
    const plan = planClosure({
      a: entry(3, "2026-12-10T10:00:00Z"),
      b: entry(5, "2026-12-20T10:00:00Z"),
      c: entry(3, "2026-12-05T10:00:00Z"), // même score que a, atteint avant : devant
      d: entry(1, "2026-12-02T10:00:00Z"),
    });
    expect(plan.podium.map((p) => [p.rank, p.userId])).toEqual([[1, "b"], [2, "c"], [3, "a"]]);
    expect(plan.participants).toEqual(["a", "b", "c", "d"]);
  });

  it("moins de 3 joueurs avec des points : podium court, joueurs à 0 point participants seulement", () => {
    const plan = planClosure({ a: entry(2, "2026-12-10T10:00:00Z"), z: entry(0, null, 4) });
    expect(plan.podium.map((p) => p.userId)).toEqual(["a"]);
    expect(plan.participants).toEqual(["a", "z"]);
  });

  it("aucun participant : ni podium ni annonce", () => {
    const plan = planClosure({ x: entry(0, null, 0) });
    expect(plan).toEqual({ podium: [], participants: [] });
    expect(buildClosureAnnouncement(plan)).toBeNull();
  });

  it("annonce : médailles, mentions, et le montant des participants", () => {
    const text = buildClosureAnnouncement(planClosure({ a: entry(2, "2026-12-10T10:00:00Z"), z: entry(0, null, 1) }))!;
    expect(text).toContain("🥇 <@a> (2 points)");
    expect(text).toContain(GUESS_MASTER_TITLE);
    expect(text).not.toContain("🥈");
    expect(text).toContain("Les 2 participants");
  });
});

describe("bons du podium (D11)", () => {
  it("1er : légendaire chromatique ; 2e : chromatique mythique ou moins ; 3e : non chromatique mythique ou moins", () => {
    const [v1, v2, v3] = ([1, 2, 3] as const).map((r) => buildPodiumVoucher(r, NOW));
    expect(v1).toMatchObject({ shiny: true, allowedRarities: LEGENDARY_RARITIES });
    expect(v2).toMatchObject({ shiny: true, allowedRarities: MYTHIC_OR_LOWER_RARITIES });
    expect(v3).toMatchObject({ shiny: false, allowedRarities: MYTHIC_OR_LOWER_RARITIES });
    expect(v2.allowedRarities).not.toContain("legendary");
    expect(v2.allowedRarities).toContain("mythic");
  });

  it("applyClosureReward : 5 000 données, bon et titre une seule fois", () => {
    const p = profile();
    expect(applyClosureReward(p, 1, NOW)).toBe(true);
    expect(applyClosureReward(p, 1, NOW)).toBe(false);
    expect(p.researchData).toBe(100 + GUESS_PARTICIPANT_REWARD);
    expect(p.captureVouchers).toHaveLength(1);
    expect(p.titles).toEqual([GUESS_MASTER_TITLE]);
    expect(p.grantedRewards).toEqual([NOEL_CLOSURE_REWARD_KEY]);
  });

  it("le titre de l'étape 4 est conservé à côté du nouveau", () => {
    const p = profile({ titles: ["Déchiffreur des Zarbi"] });
    applyClosureReward(p, 1, NOW);
    expect(p.titles).toEqual(["Déchiffreur des Zarbi", GUESS_MASTER_TITLE]);
  });

  it("findVoucherForRarity choisit le bon le plus restrictif", () => {
    const p = profile({ captureVouchers: [buildPodiumVoucher(2, NOW), buildPodiumVoucher(1, NOW)] });
    expect(findVoucherForRarity(p, "legendary")?.id).toBe("noel2026-guess-podium-1");
    expect(findVoucherForRarity(p, "common")?.id).toBe("noel2026-guess-podium-2");
  });
});

describe("dates", () => {
  it("clôture automatique au plus tôt le 26 à 8h (Paris)", () => {
    expect(isClosureDue(new Date("2026-12-25T23:00:00Z"))).toBe(false);
    expect(isClosureDue(NOEL_CLOSURE_AT)).toBe(true);
  });

  it("clôture forcée : après la fin, ou avec CHRISTMAS_EVENT_DEBUG=1", () => {
    expect(isForcedClosureAllowed(new Date("2026-12-20T10:00:00Z"))).toBe(false);
    expect(isForcedClosureAllowed(new Date("2026-12-25T23:00:00Z"))).toBe(true);
    process.env.CHRISTMAS_EVENT_DEBUG = "1";
    expect(isForcedClosureAllowed(new Date("2026-12-20T10:00:00Z"))).toBe(true);
  });
});

describe("rewardNoelClosure / runNoelClosure : idempotence", () => {
  const board = () => ({
    p1: entry(4, "2026-12-10T10:00:00Z"),
    p2: entry(4, "2026-12-12T10:00:00Z"),
    p3: entry(1, "2026-12-03T10:00:00Z"),
    p4: entry(1, "2026-12-04T10:00:00Z"),
    p5: entry(0, null, 2),
  });
  const players = () => Object.fromEntries(["p1", "p2", "p3", "p4", "p5"].map((id) => [id, profile()]));

  it("remet podium et participants une seule fois, même relancée", async () => {
    await seed(players(), board());
    expect((await rewardNoelClosure(GUILD, NOW)).rewardedNow).toBe(true);
    expect((await rewardNoelClosure(GUILD, NOW)).rewardedNow).toBe(false);

    const after = await readPlayers(GUILD);
    for (const id of ["p1", "p2", "p3", "p4", "p5"]) {
      expect(after[id].researchData).toBe(100 + GUESS_PARTICIPANT_REWARD);
    }
    expect(after.p1.captureVouchers?.map((v) => v.id)).toEqual(["noel2026-guess-podium-1"]);
    expect(after.p1.titles).toEqual([GUESS_MASTER_TITLE]);
    expect(after.p2.captureVouchers?.map((v) => v.id)).toEqual(["noel2026-guess-podium-2"]);
    expect(after.p3.captureVouchers?.map((v) => v.id)).toEqual(["noel2026-guess-podium-3"]);
    expect(after.p4.captureVouchers).toBeUndefined();
    expect(after.p2.titles).toBeUndefined();
  });

  it("arrêt entre l'écriture des joueurs et celle de l'état : pas de double remise", async () => {
    await seed(players(), board());
    await rewardNoelClosure(GUILD, NOW);
    fs.rmSync(path.join(guildDirOf(GUILD), "noel_closure.json")); // état perdu, profils déjà marqués
    await rewardNoelClosure(GUILD, NOW);
    const after = await readPlayers(GUILD);
    expect(after.p1.researchData).toBe(100 + GUESS_PARTICIPANT_REWARD);
    expect(after.p1.captureVouchers).toHaveLength(1);
  });

  it("deux clôtures simultanées : une seule remise", async () => {
    await seed(players(), board());
    const results = await Promise.all([rewardNoelClosure(GUILD, NOW), rewardNoelClosure(GUILD, NOW)]);
    expect(results.filter((r) => r.rewardedNow)).toHaveLength(1);
    expect((await readPlayers(GUILD)).p5.researchData).toBe(100 + GUESS_PARTICIPANT_REWARD);
  });

  it("participant sans profil : listé, rien d'autre ne casse", async () => {
    await seed({ p1: profile() }, { p1: entry(1, "2026-12-10T10:00:00Z"), ghost: entry(0, null, 1) });
    const { state } = await rewardNoelClosure(GUILD, NOW);
    expect(state.missingPlayers).toEqual(["ghost"]);
    expect((await readPlayers(GUILD)).p1.researchData).toBe(100 + GUESS_PARTICIPANT_REWARD);
  });

  it("annonce publiée une fois dans le salon de l'évènement, retentée après un échec", async () => {
    await seed(players(), board());
    const guild = { guildId: GUILD, mainChannelId: "main", loreChannelId: "lore" };
    sendRaidAnnouncement.mockRejectedValueOnce(new Error("Discord indisponible"));
    expect((await runNoelClosure(READY, guild, NOW)).kind).toBe("error");
    expect((await loadClosureState(GUILD)).announcedAt).toBeUndefined();

    const ok = await runNoelClosure(READY, guild, NOW);
    expect(ok).toMatchObject({ kind: "done", rewardedNow: false, announcedNow: true });
    const again = await runNoelClosure(READY, guild, NOW);
    expect(again).toMatchObject({ kind: "done", announcedNow: false });

    expect(sendRaidAnnouncement).toHaveBeenCalledTimes(2); // échec + succès
    expect(sendRaidAnnouncement.mock.calls[1][1]).toBe("lore");
    expect((await readPlayers(GUILD)).p1.researchData).toBe(100 + GUESS_PARTICIPANT_REWARD);
  });

  it("aucun participant : clôture marquée, rien n'est annoncé ni écrit dans les profils", async () => {
    await seed({ p1: profile() }, {});
    const outcome = await runNoelClosure(READY, { guildId: GUILD, mainChannelId: "main" }, NOW);
    expect(outcome).toMatchObject({ kind: "done", announcedNow: false });
    expect((await loadClosureState(GUILD)).announcedAt).toBeDefined();
    expect(sendRaidAnnouncement).not.toHaveBeenCalled();
    expect((await readPlayers(GUILD)).p1.researchData).toBe(100);
  });

  it("le tick ne fait rien avant le 26 à 8h, puis clôture", async () => {
    await seed(players(), board());
    const guild = { guildId: GUILD, mainChannelId: "main" };
    await runNoelClosureTick(READY, guild, new Date("2026-12-26T06:59:00Z"));
    expect(await loadClosureState(GUILD)).toEqual({});
    await runNoelClosureTick(READY, guild, NOW);
    await runNoelClosureTick(READY, guild, new Date("2026-12-26T07:01:00Z"));
    expect(sendRaidAnnouncement).toHaveBeenCalledTimes(1);
    expect((await loadClosureState(GUILD)).rewardedAt).toBe(NOW.toISOString());
  });
});

describe("/capture-cible bon:true", () => {
  function interaction(opts: Record<string, string | boolean | null>): any {
    return {
      guildId: GUILD,
      user: { id: "p1", username: "Joueur", globalName: "Joueur", tag: "Joueur#0" },
      options: {
        getString: (n: string) => (opts[n] as string) ?? null,
        getBoolean: (n: string) => (opts[n] as boolean) ?? null,
      },
      deferReply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
      reply: vi.fn().mockResolvedValue(undefined),
    };
  }

  async function seedWithVouchers(...ranks: (1 | 2 | 3)[]) {
    fs.mkdirSync(guildDirOf(GUILD), { recursive: true });
    await writePlayers(GUILD, { p1: profile({ captureVouchers: ranks.map((r) => buildPodiumVoucher(r, NOW)) }) });
  }

  it("bon du 1er : légendaire chromatique gratuit, consommé une seule fois", async () => {
    await seedWithVouchers(1);
    await captureCibleCommand(interaction({ zone: "pastoral-route", rarity: "legendary", bon: true }));
    let p = (await readPlayers(GUILD)).p1;
    expect(p.captureList?.["150"]).toMatchObject({ total: 1, shiny: 1 });
    expect(p.captureVouchers).toEqual([]);
    expect(p.researchData).toBe(100); // capture cadeau : ni débit ni crédit
    expect(p.lastCapture).toBeUndefined(); // pas de cooldown

    const second = interaction({ zone: "pastoral-route", rarity: "legendary", bon: true });
    await captureCibleCommand(second);
    p = (await readPlayers(GUILD)).p1;
    expect(p.captureList?.["150"]?.total).toBe(1);
    expect(second.editReply).toHaveBeenCalledWith("Tu n'as aucun bon de capture.");
  });

  it("bon du 2e : chromatique forcé, refusé en légendaire", async () => {
    await seedWithVouchers(2);
    const legendary = interaction({ zone: "pastoral-route", rarity: "legendary", bon: true });
    await captureCibleCommand(legendary);
    expect(legendary.editReply.mock.calls[0][0]).toContain("Aucun de tes bons ne couvre cette rareté");
    expect((await readPlayers(GUILD)).p1.captureVouchers).toHaveLength(1);

    await captureCibleCommand(interaction({ zone: "pastoral-route", rarity: "mythic", bon: true }));
    const p = (await readPlayers(GUILD)).p1;
    expect(p.captureList?.["151"]).toMatchObject({ total: 1, shiny: 1 });
    expect(p.captureVouchers).toEqual([]);
  });

  it("bon du 3e : jamais chromatique, même si le tirage naturel l'aurait été", async () => {
    naturalShiny.mockReturnValue(true);
    await seedWithVouchers(3);
    await captureCibleCommand(interaction({ zone: "pastoral-route", rarity: "common", bon: true }));
    const p = (await readPlayers(GUILD)).p1;
    expect(p.captureList?.["1"]).toMatchObject({ total: 1, shiny: 0 });
    expect(p.captureVouchers).toEqual([]);
  });

  it("capture annulée (zone inconnue) : le bon reste dans le profil", async () => {
    await seedWithVouchers(2);
    await captureCibleCommand(interaction({ zone: "nulle-part", rarity: "mythic", bon: true }));
    expect((await readPlayers(GUILD)).p1.captureVouchers).toHaveLength(1);
  });

  it("deux utilisations simultanées du même bon : une seule capture", async () => {
    await seedWithVouchers(3);
    await Promise.all([
      captureCibleCommand(interaction({ zone: "pastoral-route", rarity: "common", bon: true })),
      captureCibleCommand(interaction({ zone: "pastoral-route", rarity: "common", bon: true })),
    ]);
    const p = (await readPlayers(GUILD)).p1;
    expect(p.captureList?.["1"]?.total).toBe(1);
    expect(p.captureVouchers).toEqual([]);
  });
});

describe("définitions de commandes", () => {
  it("expose /noel-force-cloture et l'option bon de /capture-cible", () => {
    const names = commands.map((c: any) => c.name);
    expect(names).toContain("noel-force-cloture");
    const cible = commands.find((c: any) => c.name === "capture-cible") as any;
    expect(cible.options.map((o: any) => o.name)).toContain("bon");
  });
});
