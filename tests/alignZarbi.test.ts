import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

// Toute l'I/O joueur et serveur est isolée dans un dossier temporaire.
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pokemon-classic-align-"));
const guildDirOf = (guildId: string) => path.join(tmpRoot, guildId);

vi.mock("../src/config/paths", async (importActual) => ({
  ...(await importActual<typeof import("../src/config/paths")>()),
  playersDb: (guildId: string) => path.join(guildDirOf(guildId), "players.json"),
  guildDir: (guildId: string) => guildDirOf(guildId),
  statsDb: (guildId: string) => path.join(guildDirOf(guildId), "stats.json"),
}));

vi.mock("../src/config/guilds", () => ({ ensureGuildDataFiles: vi.fn() }));
vi.mock("../src/utils/logger", () => ({
  default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
  getLoggerForGuild: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}));

// Mot de test : jamais le vrai mot (qui n'existe que sous forme de hash, hors dépôt).
const TEST_WORD = "ZEBU";

vi.mock("../src/features/christmasEvent/noelSecret", async (importActual) => {
  const actual = await importActual<typeof import("../src/features/christmasEvent/noelSecret")>();
  return {
    ...actual,
    getNoelSecret: vi.fn(() => ({
      mysteryWordSha256: actual.hashMysteryWord("ZEBU"),
      letterOrder: [],
      loreMessages: [],
      isExample: false,
      sourceFile: "test",
    })),
  };
});

const CATALOG = [
  { id: 151, name: "Mew", rarity: "mythic", generation: 1 },
  { id: 251, name: "Celebi", rarity: "mythic", generation: 2 },
  { id: 385, name: "Jirachi", rarity: "legendary", generation: 3 },
  { id: 493, name: "Arceus", rarity: "mythic", generation: 4 },
  { id: 25, name: "Pikachu", rarity: "rare", generation: 1 },
];
vi.mock("../src/utils/pokemonCatalog", () => ({ getPokemonCatalog: () => CATALOG }));
vi.mock("../src/methods/pokemon/getCapturedPokemonHp", () => ({ getCapturedPokemonHp: () => 100 }));
vi.mock("../src/methods/xp/computeCaptureXp", () => ({ computeCaptureXp: () => 100 }));
vi.mock("../src/methods/stats/addAllStats", () => ({ addAllStats: vi.fn(async () => {}) }));
vi.mock("../src/methods/embed/buildCapturedPokemonEmbed", async () => {
  const { EmbedBuilder } = await import("discord.js");
  return {
    buildCapturedPokemonEmbed: ({ pokemon, isShiny }: any) => ({
      embed: new EmbedBuilder().setTitle(`${pokemon.name}${isShiny ? " ✨" : ""}`),
      isInPokedex: false,
    }),
  };
});

import { readPlayers, writePlayers } from "../src/utils/jsonPlayers";
import { Player } from "../src/types/Player";
import { getNoelSecret, hashMysteryWord } from "../src/features/christmasEvent/noelSecret";
import {
  ALIGN_ZARBI_COOLDOWN_MS,
  UNOWN_DECIPHERER_TITLE,
  addPlayerTitle,
  getAlignZarbiCooldownMs,
  getAlignZarbiCooldownRemaining,
  getMissingLettersForWord,
  pickFollowerRewardPokemon,
  registerAlignZarbiSolver,
  createEmptyAlignZarbiState,
} from "../src/features/christmasEvent/alignZarbi";
import {
  attemptAlignZarbi,
  getAlignZarbiSecret,
  loadAlignZarbiState,
} from "../src/features/christmasEvent/alignZarbi.service";
import { ALIGN_ZARBI_MESSAGES, alignZarbiCommand } from "../src/commands/alignZarbiCommand";
import {
  ALIGN_ZARBI_SOLVED_PLACEHOLDER,
  alignZarbiAttemptsLog,
  formatAlignZarbiAttemptLine,
} from "../src/features/christmasEvent/alignZarbiLog";
import { commands } from "../src/commandDefinitions";

const GUILD = "align-guild";
const NOW = new Date("2026-12-10T12:00:00Z");
const SECRET = { mysteryWordSha256: hashMysteryWord(TEST_WORD) };
const ALL_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function player(overrides: Partial<Player> = {}): Player {
  return {
    name: "Joueur",
    captureList: {},
    pityCounter: 0,
    xp: 0,
    level: 1,
    researchData: 500,
    unownLetters: ["A"],
    ...overrides,
  };
}

async function seed(players: Record<string, Player>) {
  fs.rmSync(guildDirOf(GUILD), { recursive: true, force: true });
  fs.mkdirSync(guildDirOf(GUILD), { recursive: true });
  await writePlayers(GUILD, players);
}

const attempt = (userId: string, word: string, now = NOW) =>
  attemptAlignZarbi(GUILD, userId, userId, word, { now, secret: SECRET });

afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

describe("alignZarbi : logique pure", () => {
  it("liste les lettres manquantes du mot, sans doublon", () => {
    expect(getMissingLettersForWord("BALLON", { unownLetters: ["A", "B"] })).toEqual(["L", "N", "O"]);
    expect(getMissingLettersForWord("ABBA", { unownLetters: ["A", "B"] })).toEqual([]);
  });

  it("calcule le cooldown d'une heure", () => {
    const at = NOW.getTime();
    expect(getAlignZarbiCooldownRemaining({}, NOW)).toBe(0);
    expect(getAlignZarbiCooldownRemaining({ lastAlignZarbiAt: at }, NOW)).toBe(ALIGN_ZARBI_COOLDOWN_MS);
    expect(getAlignZarbiCooldownRemaining({ lastAlignZarbiAt: at }, new Date(at + ALIGN_ZARBI_COOLDOWN_MS))).toBe(0);
  });

  it("inscrit un premier, puis des suivants, sans réinscription", () => {
    let state = createEmptyAlignZarbiState();
    const a = registerAlignZarbiSolver(state, "u1", "U1", NOW);
    expect(a.outcome).toBe("first");
    state = a.state;
    const b = registerAlignZarbiSolver(state, "u2", "U2", NOW);
    expect(b.outcome).toBe("follower");
    expect(registerAlignZarbiSolver(b.state, "u1", "U1", NOW).outcome).toBe("already");
  });

  it("tire un mythique de gen 1 à 3, non capturé de préférence", () => {
    const pool = CATALOG as any;
    expect(pickFollowerRewardPokemon(pool, new Set([151]), () => 0)?.id).toBe(251);
    expect(pickFollowerRewardPokemon(pool, new Set([151, 251]), () => 0.99)?.id).toBeOneOf([151, 251]);
    expect(pickFollowerRewardPokemon(pool.filter((p: any) => p.rarity !== "mythic"), new Set())).toBeNull();
  });

  it("n'ajoute un titre qu'une fois", () => {
    const p: Pick<Player, "titles"> = {};
    expect(addPlayerTitle(p, UNOWN_DECIPHERER_TITLE)).toBe(true);
    expect(addPlayerTitle(p, UNOWN_DECIPHERER_TITLE)).toBe(false);
    expect(p.titles).toEqual([UNOWN_DECIPHERER_TITLE]);
  });
});

describe("attemptAlignZarbi", () => {
  beforeEach(async () => {
    await seed({
      full: player({ unownLetters: ALL_LETTERS }),
      full2: player({ unownLetters: ALL_LETTERS }),
      poor: player({ unownLetters: ["A", "B", "E"] }),
    });
  });

  it("refuse sans consommer le cooldown si une lettre manque", async () => {
    expect(await attempt("poor", "zébu")).toEqual({ kind: "missing-letters", missing: ["U", "Z"] });
    expect((await readPlayers(GUILD)).poor.lastAlignZarbiAt).toBeUndefined();
  });

  it("répond « mauvais mot » et applique le cooldown d'une heure", async () => {
    expect(await attempt("full", "CHAT")).toEqual({ kind: "wrong" });
    expect((await readPlayers(GUILD)).full.lastAlignZarbiAt).toBe(NOW.getTime());

    const later = new Date(NOW.getTime() + 30 * 60 * 1000);
    expect(await attempt("full", TEST_WORD, later)).toEqual({ kind: "cooldown", remainingMs: 30 * 60 * 1000 });

    const afterHour = new Date(NOW.getTime() + ALIGN_ZARBI_COOLDOWN_MS);
    expect(await attempt("full", TEST_WORD, afterHour)).toEqual({ kind: "solved", reward: "first" });
  });

  it("le cooldown s'applique aussi au bon mot (aucun indice par contournement)", async () => {
    await attempt("full", "CHAT");
    expect((await attempt("full", TEST_WORD)).kind).toBe("cooldown");
  });

  it("normalise le mot : minuscules et accents", async () => {
    expect(await attempt("full", " zébu ")).toEqual({ kind: "solved", reward: "first" });
  });

  it("premier du serveur : titre ; suivants : sans titre ; une seule victoire", async () => {
    expect(await attempt("full", TEST_WORD)).toEqual({ kind: "solved", reward: "first" });
    expect(await attempt("full2", TEST_WORD)).toEqual({ kind: "solved", reward: "follower" });

    const players = await readPlayers(GUILD);
    expect(players.full.titles).toEqual([UNOWN_DECIPHERER_TITLE]);
    expect(players.full2.titles).toBeUndefined();
    expect(players.full.unownWordFoundAt).toBe(NOW.toISOString());

    const later = new Date(NOW.getTime() + 2 * ALIGN_ZARBI_COOLDOWN_MS);
    expect(await attempt("full", TEST_WORD, later)).toEqual({ kind: "already-solved" });

    const state = await loadAlignZarbiState(GUILD);
    expect(state.solvers.map((s) => [s.userId, s.reward])).toEqual([
      ["full", "first"],
      ["full2", "follower"],
    ]);
    // L'état du serveur ne contient jamais le mot.
    expect(JSON.stringify(state)).not.toContain(TEST_WORD);
  });

  it("deux bonnes réponses simultanées : un seul premier", async () => {
    const results = await Promise.all([attempt("full", TEST_WORD), attempt("full2", TEST_WORD)]);
    expect(results.map((r) => (r.kind === "solved" ? r.reward : r.kind)).sort()).toEqual(["first", "follower"]);
  });

  it("aucun mot stocké dans le profil", async () => {
    await attempt("full", "CHAT");
    await attempt("full2", TEST_WORD);
    const raw = fs.readFileSync(path.join(guildDirOf(GUILD), "players.json"), "utf-8");
    expect(raw).not.toContain("CHAT");
    expect(raw).not.toContain(TEST_WORD);
  });

  it("fermée sans secret, avant décembre, ou pour un mot vide", async () => {
    expect(await attemptAlignZarbi(GUILD, "full", "full", TEST_WORD, { now: NOW, secret: undefined })).toEqual({
      kind: "inactive",
    });
    expect(await attempt("full", TEST_WORD, new Date("2026-11-27T12:00:00Z"))).toEqual({ kind: "inactive" });
    expect(await attempt("full", "123 !")).toEqual({ kind: "empty" });
  });

  it("reste ouverte après décembre (D22)", async () => {
    expect(await attempt("full", TEST_WORD, new Date("2027-03-01T12:00:00Z"))).toEqual({
      kind: "solved",
      reward: "first",
    });
  });
});

describe("getAlignZarbiSecret", () => {
  const original = process.env.VITEST;
  afterEach(() => {
    process.env.VITEST = original;
    vi.mocked(getNoelSecret).mockClear();
  });

  it("refuse le secret d'exemple (mot factice public) en production", () => {
    vi.mocked(getNoelSecret).mockReturnValueOnce({
      mysteryWordSha256: "x",
      letterOrder: [],
      loreMessages: [],
      isExample: true,
      sourceFile: "example",
    });
    delete process.env.VITEST;
    expect(getAlignZarbiSecret()).toBeUndefined();
    expect(getNoelSecret).toHaveBeenCalledWith({ eventActive: true });
  });

  it("renvoie undefined si le fichier secret manque", () => {
    vi.mocked(getNoelSecret).mockImplementationOnce(() => {
      throw new Error("absent");
    });
    expect(getAlignZarbiSecret()).toBeUndefined();
  });
});

describe("/align-zarbi (commande)", () => {
  function fakeInteraction(userId: string, word: string) {
    return {
      guildId: GUILD,
      user: { id: userId, username: userId, globalName: userId },
      options: { getString: () => word },
      deferReply: vi.fn(async () => {}),
      reply: vi.fn(async () => {}),
      editReply: vi.fn(async (_: unknown) => {}),
      channel: { send: vi.fn(async (_: unknown) => {}) },
    };
  }

  const replyText = (i: ReturnType<typeof fakeInteraction>) => {
    const arg = i.editReply.mock.calls.at(-1)?.[0] as any;
    return typeof arg === "string" ? arg : arg.content;
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const players: Record<string, Player> = {};
    for (let i = 0; i < 6; i++) players[`p${i}`] = player({ unownLetters: ALL_LETTERS, name: `P${i}` });
    players.poor = player({ unownLetters: ["A"] });
    await seed(players);
  });
  afterEach(() => vi.useRealTimers());

  it("répond en éphémère (la commande publique afficherait le mot)", async () => {
    const i = fakeInteraction("p0", "CHAT");
    await alignZarbiCommand(i as any);
    expect(i.deferReply).toHaveBeenCalledWith({ flags: expect.any(Number) });
    expect((i.deferReply.mock.calls[0] as any)[0].flags & 64).toBe(64);
  });

  it("mauvais mot : réponse identique quel que soit le mot, sans le mot", async () => {
    const words = ["CHAT", "ZEB", "ZEBUS", "UBEZ", "Z", "ABCDEFGHIJ"];
    const texts: string[] = [];
    for (const [n, word] of words.entries()) {
      const i = fakeInteraction(`p${n}`, word);
      await alignZarbiCommand(i as any);
      texts.push(replyText(i));
      expect(i.channel.send).not.toHaveBeenCalled();
    }
    expect(new Set(texts).size).toBe(1);
    expect(texts[0]).toBe(ALIGN_ZARBI_MESSAGES.wrong);
    for (const t of texts) expect(t).not.toContain(TEST_WORD);
  });

  it("lettres manquantes : ne cite que les lettres du mot proposé", async () => {
    const i = fakeInteraction("poor", "chat");
    await alignZarbiCommand(i as any);
    expect(replyText(i)).toBe("Il te manque un Zarbi pour former ce mot (**C** · **H** · **T**).");
  });

  it("premier : Jirachi (non chromatique) offert, annonce publique sans le mot", async () => {
    const i = fakeInteraction("p0", "zebu");
    await alignZarbiCommand(i as any);

    expect(replyText(i)).toBe(ALIGN_ZARBI_MESSAGES.first);
    const reply = i.editReply.mock.calls.at(-1)?.[0] as any;
    expect(reply.embeds[0].data.title).toBe("🎁 Capture offerte — Jirachi");

    expect(i.channel.send).toHaveBeenCalledTimes(1);
    const announcement = i.channel.send.mock.calls[0][0] as any;
    expect(announcement.content).toContain("<@p0>");
    expect(announcement.content).toContain(UNOWN_DECIPHERER_TITLE);
    expect(JSON.stringify(announcement)).not.toMatch(/zebu/i);

    const p0 = (await readPlayers(GUILD)).p0;
    expect(p0.captureList?.["385"]).toMatchObject({ total: 1, shiny: 0 });
    expect(p0.researchData).toBe(500); // capture cadeau : ni crédit ni débit
    expect(p0.titles).toEqual([UNOWN_DECIPHERER_TITLE]);
  });

  it("suivant : mythique non chromatique, pas d'annonce ni de titre", async () => {
    await alignZarbiCommand(fakeInteraction("p0", TEST_WORD) as any);
    const i = fakeInteraction("p1", TEST_WORD);
    await alignZarbiCommand(i as any);

    expect(replyText(i)).toBe(ALIGN_ZARBI_MESSAGES.follower);
    expect(i.channel.send).not.toHaveBeenCalled();
    const p1 = (await readPlayers(GUILD)).p1;
    const ids = Object.keys(p1.captureList ?? {});
    expect(ids).toHaveLength(1);
    expect(["151", "251"]).toContain(ids[0]);
    expect(p1.captureList?.[ids[0]].shiny).toBe(0);
    expect(p1.titles).toBeUndefined();
    expect(p1.researchData).toBe(500);

    // Une seule victoire par joueur.
    vi.setSystemTime(new Date(NOW.getTime() + 2 * ALIGN_ZARBI_COOLDOWN_MS));
    const again = fakeInteraction("p1", TEST_WORD);
    await alignZarbiCommand(again as any);
    expect(replyText(again)).toBe(ALIGN_ZARBI_MESSAGES.alreadySolved);
  });

  it("cooldown : message qui ne dépend que du temps restant", async () => {
    await alignZarbiCommand(fakeInteraction("p0", "CHAT") as any);
    vi.setSystemTime(new Date(NOW.getTime() + 20 * 60 * 1000));
    const a = fakeInteraction("p0", TEST_WORD);
    await alignZarbiCommand(a as any);
    expect(replyText(a)).toBe("Les Zarbi sont encore dispersés. Ils se réaligneront dans 40 minutes.");
  });

  describe("répétition (CHRISTMAS_EVENT_DEBUG=1) : cooldown de 10 s", () => {
    afterEach(() => {
      delete process.env.CHRISTMAS_EVENT_DEBUG;
    });

    it("10 s entre deux essais comparés, message adapté", async () => {
      process.env.CHRISTMAS_EVENT_DEBUG = "1";
      expect(getAlignZarbiCooldownMs()).toBe(10_000);

      const first = fakeInteraction("p0", "CHAT");
      await alignZarbiCommand(first as any);
      expect(replyText(first)).toBe(ALIGN_ZARBI_MESSAGES.wrongDebug);

      vi.setSystemTime(new Date(NOW.getTime() + 4_000));
      const early = fakeInteraction("p0", "LUNE");
      await alignZarbiCommand(early as any);
      expect(replyText(early)).toBe("Les Zarbi sont encore dispersés. Ils se réaligneront dans 6 secondes.");

      vi.setSystemTime(new Date(NOW.getTime() + 10_000));
      const later = fakeInteraction("p0", TEST_WORD);
      await alignZarbiCommand(later as any);
      expect(replyText(later)).toBe(ALIGN_ZARBI_MESSAGES.first);
    });

    it("sans le flag : toujours 1 h", () => {
      expect(getAlignZarbiCooldownMs()).toBe(ALIGN_ZARBI_COOLDOWN_MS);
      expect(getAlignZarbiCooldownRemaining({ lastAlignZarbiAt: NOW.getTime() }, new Date(NOW.getTime() + 10_000))).toBe(
        ALIGN_ZARBI_COOLDOWN_MS - 10_000,
      );
    });
  });

  describe("journal admin des essais", () => {
    const logLines = () =>
      fs.existsSync(alignZarbiAttemptsLog(GUILD))
        ? fs.readFileSync(alignZarbiAttemptsLog(GUILD), "utf-8").trimEnd().split("\n")
        : [];

    it("une ligne par essai : date de Paris, joueur, mot proposé, résultat", async () => {
      await alignZarbiCommand(fakeInteraction("p0", "Chat") as any);
      await alignZarbiCommand(fakeInteraction("poor", "chat") as any);
      vi.setSystemTime(new Date(NOW.getTime() + 20 * 60 * 1000));
      await alignZarbiCommand(fakeInteraction("p0", "lune") as any);

      expect(logLines()).toEqual([
        "10/12/2026 13:00:00 | p0 (p0) | Chat | mauvais mot",
        "10/12/2026 13:00:00 | poor (poor) | chat | lettres manquantes : C, H, T",
        "10/12/2026 13:20:00 | p0 (p0) | lune | cooldown (40 min restantes)",
      ]);
    });

    it("le bon mot n'apparaît jamais, même refusé par le cooldown ou déjà trouvé", async () => {
      await alignZarbiCommand(fakeInteraction("p1", "CHAT") as any);
      await alignZarbiCommand(fakeInteraction("p1", "zébu") as any); // cooldown
      await alignZarbiCommand(fakeInteraction("p0", "zebu") as any); // trouvé
      await alignZarbiCommand(fakeInteraction("p0", "ZEBU") as any); // déjà trouvé

      const lines = logLines();
      expect(lines).toHaveLength(4);
      expect(lines[1]).toContain(`| ${ALIGN_ZARBI_SOLVED_PLACEHOLDER} | cooldown`);
      expect(lines[2]).toContain(`| ${ALIGN_ZARBI_SOLVED_PLACEHOLDER} | TROUVÉ (premier du serveur)`);
      expect(lines[3]).toContain(`| ${ALIGN_ZARBI_SOLVED_PLACEHOLDER} | déjà trouvé`);
      expect(lines.join("\n")).not.toMatch(/z[eé]bu/i);
    });

    it("bon mot avec lettres manquantes : ni le mot ni ses lettres", async () => {
      await alignZarbiCommand(fakeInteraction("poor", "zebu") as any);
      expect(logLines()).toEqual([
        `10/12/2026 13:00:00 | poor (poor) | ${ALIGN_ZARBI_SOLVED_PLACEHOLDER} | lettres manquantes (4)`,
      ]);
    });

    it("neutralise le séparateur et les retours à la ligne saisis", () => {
      const line = formatAlignZarbiAttemptLine({
        at: NOW,
        userId: "u",
        name: "Bob|\nle\rmalin",
        word: "a|b",
        attempt: { kind: "wrong" },
      });
      expect(line).toBe("10/12/2026 13:00:00 | Bob le malin (u) | a b | mauvais mot\n");
    });
  });
});

describe("déclaration de /align-zarbi (D37)", () => {
  it("description cryptique, une option « ___ » (aucun nom parlant)", () => {
    const def = commands.find((c) => c.name === "align-zarbi") as any;
    expect(def.description).toBe("…");
    expect(def.options.map((o: any) => o.name)).toEqual(["___"]);
  });

  it("absente de /help", () => {
    const help = fs.readFileSync(path.resolve(__dirname, "../src/commands/helpCommand.ts"), "utf-8");
    expect(help).not.toContain("align-zarbi");
  });
});
