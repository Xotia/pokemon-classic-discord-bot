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
    expect(text).toContain("🥇 <@a> (2 pièces en chocolat)");
    expect(text).toContain(GUESS_MASTER_TITLE);
    expect(text).not.toContain("🥈");
    expect(text).toContain("Les 2 participants");
    expect(text).toContain("seront remises par l'administrateur");
    expect(text).not.toMatch(/\bbons?\b|capture-cible/);
  });
});

describe("planClosure : vrais ex aequo (D23)", () => {
  const same = "2026-12-12T10:00:00Z";

  it("deux 1ers ex aequo : podium de 3 avec rangs 1, 1, 3, plus de 3 joueurs si besoin", () => {
    const plan = planClosure({
      a: entry(4, same, 1, "A"),
      b: entry(4, same, 1, "B"),
      c: entry(2, "2026-12-05T10:00:00Z", 1, "C"),
      d: entry(2, "2026-12-06T10:00:00Z", 1, "D"),
      e: entry(1, "2026-12-07T10:00:00Z", 1, "E"),
    });
    expect(plan.podium.map((p) => [p.rank, p.userId])).toEqual([[1, "a"], [1, "b"], [3, "c"]]);
    expect(plan.participants).toEqual(["a", "b", "c", "d", "e"]);

    const four = planClosure({
      a: entry(4, same, 1, "A"),
      b: entry(3, same, 1, "B"),
      c: entry(3, same, 1, "C"),
      d: entry(3, same, 1, "D"),
    });
    expect(four.podium.map((p) => [p.rank, p.userId])).toEqual([[1, "a"], [2, "b"], [2, "c"], [2, "d"]]);
  });

  it("l'annonce regroupe les ex aequo sur une ligne, sans rang 2 quand deux joueurs sont 1ers", () => {
    const text = buildClosureAnnouncement(
      planClosure({ a: entry(4, same, 1, "A"), b: entry(4, same, 1, "B"), c: entry(2, "2026-12-05T10:00:00Z", 1, "C") }),
    )!;
    expect(text).toContain("🥇 <@a> et <@b> (ex aequo, 4 pièces en chocolat chacun) : chacun une capture ciblée **non chromatique**");
    expect(text).toContain(GUESS_MASTER_TITLE);
    expect(text).not.toContain("🥈");
    expect(text).toContain("🥉 <@c> (2 pièces en chocolat)");
    expect(text).toContain("seront remises par l'administrateur");
  });

  it("le titre est remis aux deux 1ers, les données à tous", async () => {
    await seed(
      { a: profile(), b: profile(), c: profile() },
      { a: entry(4, same, 1, "A"), b: entry(4, same, 1, "B"), c: entry(2, "2026-12-05T10:00:00Z", 1, "C") },
    );
    await rewardNoelClosure(GUILD, NOW);
    const after = await readPlayers(GUILD);
    expect(after.a.titles).toEqual([GUESS_MASTER_TITLE]);
    expect(after.b.titles).toEqual([GUESS_MASTER_TITLE]);
    expect(after.c.titles).toBeUndefined();
    for (const id of ["a", "b", "c"]) expect(after[id].researchData).toBe(100 + GUESS_PARTICIPANT_REWARD);
  });
});

describe("récompenses automatiques (D11, D13) : titre et données, pas de capture", () => {
  it("applyClosureReward : 5 000 données et titre du 1er, une seule fois", () => {
    const p = profile();
    expect(applyClosureReward(p, 1)).toBe(true);
    expect(applyClosureReward(p, 1)).toBe(false);
    expect(p.researchData).toBe(100 + GUESS_PARTICIPANT_REWARD);
    expect(p.titles).toEqual([GUESS_MASTER_TITLE]);
    expect(p.grantedRewards).toEqual([NOEL_CLOSURE_REWARD_KEY]);
    expect(p.captureList).toBeUndefined(); // les captures du podium sont remises par l'admin
  });

  it("2e et 3e : seulement les données, pas de titre", () => {
    const p = profile();
    applyClosureReward(p, 2);
    expect(p.researchData).toBe(100 + GUESS_PARTICIPANT_REWARD);
    expect(p.titles).toBeUndefined();
  });

  it("le titre de l'étape 4 est conservé à côté du nouveau", () => {
    const p = profile({ titles: ["Déchiffreur des Zarbi"] });
    applyClosureReward(p, 1);
    expect(p.titles).toEqual(["Déchiffreur des Zarbi", GUESS_MASTER_TITLE]);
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
    expect(after.p1.titles).toEqual([GUESS_MASTER_TITLE]);
    expect(after.p2.titles).toBeUndefined();
  });

  it("arrêt entre l'écriture des joueurs et celle de l'état : pas de double remise", async () => {
    await seed(players(), board());
    await rewardNoelClosure(GUILD, NOW);
    fs.rmSync(path.join(guildDirOf(GUILD), "noel_closure.json")); // état perdu, profils déjà marqués
    await rewardNoelClosure(GUILD, NOW);
    const after = await readPlayers(GUILD);
    expect(after.p1.researchData).toBe(100 + GUESS_PARTICIPANT_REWARD);
    expect(after.p1.titles).toEqual([GUESS_MASTER_TITLE]);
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

describe("définitions de commandes", () => {
  it("expose /noel-force-cloture ; /capture-cible n'a pas d'option bon", () => {
    const names = commands.map((c: any) => c.name);
    expect(names).toContain("noel-force-cloture");
    const cible = commands.find((c: any) => c.name === "capture-cible") as any;
    expect(cible.options.map((o: any) => o.name)).not.toContain("bon");
  });
});

describe("rewardNoelClosure : manche échue non résolue (bot arrêté la nuit)", () => {
  async function seedOpenRound(endsAt: string) {
    const day = {
      day: "2026-12-25",
      targetId: 25,
      drawnAt: "2026-12-25T09:00:00Z",
      rounds: [
        {
          number: 1,
          startedAt: "2026-12-25T20:00:00Z",
          endsAt,
          proposals: [
            { userId: "a", name: "A", pokemonId: 25, firstAt: "2026-12-25T20:00:00Z", at: "2026-12-25T20:00:00Z" },
            { userId: "b", name: "B", pokemonId: 1, firstAt: "2026-12-25T20:10:00Z", at: "2026-12-25T20:10:00Z" },
          ],
        },
      ],
      winners: [],
    };
    fs.mkdirSync(guildDirOf(GUILD), { recursive: true });
    await writePlayers(GUILD, { a: profile(), b: profile() });
    fs.writeFileSync(
      guessStateDb(GUILD),
      JSON.stringify({ ...createEmptyGuessState(), current: day, leaderboard: { a: entry(0, null, 1, "A"), b: entry(0, null, 1, "B") } }),
    );
  }

  it("compte la pièce d'une manche finie pendant l'évènement mais résolue au moment de la clôture", async () => {
    await seedOpenRound("2026-12-25T22:00:00Z");
    const { state } = await rewardNoelClosure(GUILD, NOW);
    expect(state.podium).toEqual([{ rank: 1, userId: "a", name: "A", points: 1 }]);
    const after = await readPlayers(GUILD);
    expect(after.a.titles).toEqual([GUESS_MASTER_TITLE]);
    expect(after.b.titles).toBeUndefined();
  });

  it("ne donne pas de pièce pour une manche finie après le 25", async () => {
    await seedOpenRound("2026-12-26T00:30:00Z");
    const { state } = await rewardNoelClosure(GUILD, NOW);
    expect(state.podium).toEqual([]);
    expect(state.participants).toEqual(["a", "b"]);
  });
});
