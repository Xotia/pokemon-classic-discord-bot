import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pokemon-classic-zarbi-"));
const guildDirOf = (guildId: string) => path.join(tmpRoot, guildId);

vi.mock("../src/config/paths", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/config/paths")>()),
  playersDb: (guildId: string) => path.join(guildDirOf(guildId), "players.json"),
  guildDir: (guildId: string) => guildDirOf(guildId),
  zonesUnlockedDb: (guildId: string) => path.join(guildDirOf(guildId), "zones_unlocked.json"),
}));
vi.mock("../src/config/guilds", () => ({ ensureGuildDataFiles: vi.fn() }));
vi.mock("../src/config/guildSettings", () => ({
  getCooldownMs: () => 30 * 60 * 1000,
  getShinyRate: () => 1_000_000,
}));
vi.mock("../src/utils/logger", () => ({
  default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
  getLoggerForGuild: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}));
vi.mock("../src/methods/pokemon/getCapturedPokemonHp", () => ({ getCapturedPokemonHp: () => 48 }));
vi.mock("../src/methods/pokemon/isThePokemonGonnaBeShiny", () => ({ isThePokemonGonnaBeShiny: () => false }));
vi.mock("../src/methods/zones/resolveCaptureLocation", () => ({
  resolveCaptureLocation: vi.fn(async () => ({
    generation: "gen2",
    zone: "archaeological-ruins",
    isGenerationChosenByUser: false,
    isGenerationInferredFromZone: true,
    isGenerationRandom: false,
    isZoneRandom: false,
  })),
}));
vi.mock("../src/methods/zones/logCaptureLocationSelection", () => ({ logCaptureLocationSelection: vi.fn() }));
vi.mock("../src/methods/pokemon/tryCatchPokemon", () => ({
  tryCatchPokemon: vi.fn(async () => ({ pokemonCatched: null, rarity: "common" })),
}));
vi.mock("../src/methods/pokemon/handleNoPokemonFound", () => ({ handleNoPokemonFound: vi.fn(async () => {}) }));
vi.mock("../src/methods/pokemon/handleSuccessfulCapture", () => ({ handleSuccessfulCapture: vi.fn(async () => {}) }));
vi.mock("../src/methods/message/displayCannotCatchMessage", () => ({ displayCannotCatchMessage: vi.fn(async () => {}) }));

import { Player } from "../src/types/Player";
import { readPlayers, writePlayers } from "../src/utils/jsonPlayers";
import { createProfileIfNeeded } from "../src/methods/player/createProfileIfNeeded";
import { captureCommand } from "../src/commands/captureCommand";
import { inventaireCommand } from "../src/commands/inventaireCommand";
import { tryCatchPokemon } from "../src/methods/pokemon/tryCatchPokemon";
import { resolveCaptureLocation } from "../src/methods/zones/resolveCaptureLocation";
import {
  ensureUnownLetters,
  getOwnedUnownLetters,
  getReleasedLetterCount,
  getUnlockedUnownLetters,
  getUnownCaptureKey,
  getUnownSpriteUrl,
  hasUsedUnownDailyCapture,
  isUnownDailyAccessActive,
  migrateUnownLettersInRecord,
  normalizeUnownLetters,
  pickMissingUnownLetter,
  UNOWN_ORDERED_LETTERS,
} from "../src/features/christmasEvent/unownLetters";
import {
  getSealedUnownZoneSuggestion,
  grantUnownLetter,
  migrateUnownLettersForGuild,
  UNOWN_ALL_OWNED_MESSAGE,
  UNOWN_ALREADY_USED_MESSAGE,
} from "../src/features/christmasEvent/unownCapture";

const GUILD = "zarbi-guild";
const USER = "u1";
// Ordre factice (data/noel-secret.example.json) : alphabétique.
const ORDER = UNOWN_ORDERED_LETTERS;
const DEC_3_NOON = new Date("2026-12-03T11:00:00Z");

function seedPlayers(players: Record<string, Partial<Player>>) {
  fs.mkdirSync(guildDirOf(GUILD), { recursive: true });
  return writePlayers(GUILD, players as Record<string, Player>);
}

function seedZones(ruinsUnlocked: boolean) {
  fs.mkdirSync(guildDirOf(GUILD), { recursive: true });
  const gen2 = [{ id: "icy-track", label: "Piste givrée" }];
  if (ruinsUnlocked) gen2.push({ id: "archaeological-ruins", label: "Ruines archéologiques" });
  fs.writeFileSync(
    path.join(guildDirOf(GUILD), "zones_unlocked.json"),
    JSON.stringify({ gen1: [], gen2, gen3: [] }),
  );
}

function base(extra: Partial<Player> = {}): Partial<Player> {
  return { name: "Ash", xp: 0, level: 1, pityCounter: 0, researchData: 0, captureList: {}, ...extra };
}

function makeInteraction(zone: string | null = "archaeological-ruins") {
  return {
    guildId: GUILD,
    user: { id: USER, username: "Ash", globalName: "Ash", tag: "Ash#0001" },
    options: { getString: (name: string) => (name === "zone" ? zone : null) },
    deferReply: vi.fn().mockResolvedValue(undefined),
    editReply: vi.fn().mockResolvedValue(undefined),
    reply: vi.fn().mockResolvedValue(undefined),
  };
}

async function player(): Promise<Player> {
  return (await readPlayers(GUILD))[USER];
}

beforeEach(() => {
  delete process.env.CHRISTMAS_EVENT_DEBUG;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(DEC_3_NOON);
  vi.mocked(tryCatchPokemon).mockClear();
  vi.mocked(resolveCaptureLocation).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(guildDirOf(GUILD), { recursive: true, force: true });
});

afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

describe("migration des lettres", () => {
  it("normalise : A toujours présente, sans doublon ni valeur invalide, ordre alphabétique", () => {
    expect(normalizeUnownLetters(undefined)).toEqual(["A"]);
    expect(normalizeUnownLetters(["Q", "C", "C", "!", 3, "z", "A"])).toEqual(["A", "C", "Q"]);
  });

  it("ensureUnownLetters pose A sur un ancien profil et ne retouche pas un profil à jour", () => {
    const old: Partial<Player> = {};
    expect(ensureUnownLetters(old)).toBe(true);
    expect(old.unownLetters).toEqual(["A"]);
    expect(ensureUnownLetters(old)).toBe(false);
  });

  it("migre tous les profils d'un serveur en conservant les lettres existantes", async () => {
    await seedPlayers({ a: base(), b: base({ unownLetters: ["A", "D"] }), c: base({ unownLetters: ["D"] }) });
    expect(migrateUnownLettersInRecord(await readPlayers(GUILD))).toBe(2);
    expect(await migrateUnownLettersForGuild(GUILD)).toBe(2);
    const players = await readPlayers(GUILD);
    expect(players.a.unownLetters).toEqual(["A"]);
    expect(players.b.unownLetters).toEqual(["A", "D"]);
    expect(players.c.unownLetters).toEqual(["A", "D"]);
  });

  it("createProfileIfNeeded : nouveau profil avec A, profil existant migré", async () => {
    await seedPlayers({ old: base() });
    createProfileIfNeeded({ user: { id: "new", username: "Misty" } }, GUILD);
    createProfileIfNeeded({ user: { id: "old", username: "Ash" } }, GUILD);
    const players = await readPlayers(GUILD);
    expect(players.new.unownLetters).toEqual(["A"]);
    expect(players.old.unownLetters).toEqual(["A"]);
  });

  it("les lettres ne touchent pas au Pokédex", () => {
    const p = base({ unownLetters: ["A", "B", "C"] }) as Player;
    expect(Object.keys(p.captureList ?? {})).toHaveLength(0);
    expect(getOwnedUnownLetters(p)).toHaveLength(3);
  });
});

describe("déblocage par date (heure de Paris)", () => {
  it("rien avant le 1er décembre, une lettre par jour ensuite, toutes après le 25", () => {
    expect(getReleasedLetterCount(new Date("2026-11-30T22:59:59Z"))).toBe(0);
    expect(getReleasedLetterCount(new Date("2026-11-30T23:00:00Z"))).toBe(1); // 1er déc 00h Paris
    expect(getReleasedLetterCount(new Date("2026-12-18T12:00:00Z"))).toBe(18);
    expect(getReleasedLetterCount(new Date("2026-12-25T22:59:59Z"))).toBe(25);
    expect(getReleasedLetterCount(new Date("2027-03-01T12:00:00Z"))).toBe(25);
  });

  it("suit l'ordre du fichier secret, A comprise", () => {
    const order = ["Z", "Y", ...ORDER.filter((l) => l !== "Z" && l !== "Y")];
    expect(getUnlockedUnownLetters(order, new Date("2026-12-02T12:00:00Z"))).toEqual(["A", "Z", "Y"]);
    expect(getUnlockedUnownLetters(order, new Date("2026-11-15T12:00:00Z"))).toEqual(["A"]);
    expect(getUnlockedUnownLetters(order, new Date("2027-01-10T12:00:00Z"))).toHaveLength(26);
  });

  it("accès quotidien aux Ruines dès le 1er décembre, sans fin (D27)", () => {
    expect(isUnownDailyAccessActive(new Date("2026-11-30T22:00:00Z"))).toBe(false);
    expect(isUnownDailyAccessActive(new Date("2026-12-01T00:00:00Z"))).toBe(true);
    expect(isUnownDailyAccessActive(new Date("2027-06-01T00:00:00Z"))).toBe(true);
  });

  it("sprites Showdown, unown.gif pour A, xyani-shiny en chromatique", () => {
    expect(getUnownSpriteUrl("A")).toBe("https://play.pokemonshowdown.com/sprites/xyani/unown.gif");
    expect(getUnownSpriteUrl("Q", true)).toBe("https://play.pokemonshowdown.com/sprites/xyani-shiny/unown-q.gif");
  });
});

describe("répétition (CHRISTMAS_EVENT_DEBUG=1) : une journée de Zarbi dure 10 s", () => {
  const START = new Date("2026-11-28T12:00:00Z").getTime();
  const at = (seconds: number) => new Date(START + seconds * 1000);

  it("une lettre au démarrage, une de plus toutes les 10 s, 25 au plus, quelle que soit la date", () => {
    process.env.CHRISTMAS_EVENT_DEBUG = "1";
    expect(getReleasedLetterCount(at(0), START)).toBe(1);
    expect(getReleasedLetterCount(at(9.999), START)).toBe(1);
    expect(getReleasedLetterCount(at(10), START)).toBe(2);
    expect(getReleasedLetterCount(at(35), START)).toBe(4);
    expect(getReleasedLetterCount(at(240), START)).toBe(25);
    expect(getReleasedLetterCount(at(10_000), START)).toBe(25);
    expect(getReleasedLetterCount(new Date("2026-12-18T12:00:00Z"), new Date("2026-12-18T11:59:30Z").getTime())).toBe(4);
  });

  it("la capture de Zarbi se renouvelle toutes les 10 s", () => {
    process.env.CHRISTMAS_EVENT_DEBUG = "1";
    const t0 = new Date(Math.floor(START / 10_000) * 10_000);
    const p = { lastUnownCaptureDay: getUnownCaptureKey(t0) };
    expect(p.lastUnownCaptureDay).toMatch(/^debug-\d+$/);
    expect(hasUsedUnownDailyCapture(p, new Date(t0.getTime() + 9_999))).toBe(true);
    expect(hasUsedUnownDailyCapture(p, new Date(t0.getTime() + 10_000))).toBe(false);
  });

  it("sans le flag : clé = jour de Paris, comme avant", () => {
    expect(getUnownCaptureKey(DEC_3_NOON)).toBe("2026-12-03");
    expect(getReleasedLetterCount(new Date("2026-11-15T12:00:00Z"), START)).toBe(0);
  });
});

describe("tirage d'une lettre", () => {
  it("ne tire que des lettres débloquées que le joueur n'a pas", () => {
    const unlocked = ["A", "B", "C", "D"];
    const p = { unownLetters: ["A", "B", "D"] };
    for (const r of [0, 0.5, 0.999]) expect(pickMissingUnownLetter(p, unlocked, () => r)).toBe("C");
  });

  it("sans doublon : 26 tirages successifs donnent les 26 lettres", () => {
    const p: Partial<Player> = { unownLetters: ["A"] };
    const unlocked = ["A", ...ORDER];
    for (let i = 0; i < 25; i++) {
      const letter = pickMissingUnownLetter(p, unlocked)!;
      expect(p.unownLetters).not.toContain(letter);
      p.unownLetters!.push(letter);
    }
    expect(pickMissingUnownLetter(p, unlocked)).toBeUndefined();
    expect(new Set(p.unownLetters).size).toBe(26);
  });
});

describe("/capture dans les Ruines", () => {
  it("Ruines verrouillées : une lettre, l'XP d'un commun doublée, cooldown consommé, sans Pokédex", async () => {
    seedZones(false);
    await seedPlayers({ [USER]: base() });
    const i = makeInteraction();
    await captureCommand(i);

    const p = await player();
    expect(p.unownLetters).toHaveLength(2);
    expect(["B", "C", "D"]).toContain(p.unownLetters![1]); // 3 déc : B, C, D sortis
    expect(p.lastUnownCaptureDay).toBe("2026-12-03");
    expect(p.lastCapture).toBe(DEC_3_NOON.getTime());
    expect(p.xp).toBe(96); // 48 PV × commun × 2 (bonus de Noël)
    expect(p.researchData).toBe(96);
    expect(p.captureList).toEqual({});
    expect(tryCatchPokemon).not.toHaveBeenCalled();
    expect(resolveCaptureLocation).not.toHaveBeenCalled();
    const embed = i.editReply.mock.calls[0][0].embeds[0].toJSON();
    expect(embed.image.url).toMatch(/sprites\/xyani\/unown-[bcd]\.gif$/);
  });

  it("Ruines verrouillées : une seule fois par jour, de nouveau le lendemain", async () => {
    seedZones(false);
    await seedPlayers({ [USER]: base() });
    await captureCommand(makeInteraction());

    vi.setSystemTime(new Date(DEC_3_NOON.getTime() + 2 * 3600 * 1000)); // cooldown écoulé
    const second = makeInteraction();
    await captureCommand(second);
    expect(second.editReply).toHaveBeenCalledWith(UNOWN_ALREADY_USED_MESSAGE);
    expect((await player()).unownLetters).toHaveLength(2);
    expect(tryCatchPokemon).not.toHaveBeenCalled();

    vi.setSystemTime(new Date("2026-12-04T09:00:00Z"));
    await captureCommand(makeInteraction());
    expect((await player()).unownLetters).toHaveLength(3);
  });

  it("Ruines verrouillées : toutes les lettres sorties déjà possédées, message adapté sans cooldown", async () => {
    seedZones(false);
    await seedPlayers({ [USER]: base({ unownLetters: ["A", "B", "C", "D"] }) });
    const i = makeInteraction();
    await captureCommand(i);
    expect(i.editReply).toHaveBeenCalledWith(UNOWN_ALL_OWNED_MESSAGE);
    expect((await player()).lastCapture).toBeUndefined();
  });

  it("Ruines verrouillées avant décembre : pas d'accès spécial", async () => {
    vi.setSystemTime(new Date("2026-11-27T12:00:00Z"));
    seedZones(false);
    await seedPlayers({ [USER]: base() });
    await captureCommand(makeInteraction());
    expect(resolveCaptureLocation).toHaveBeenCalled();
    expect((await player()).unownLetters).toEqual(["A"]);
  });

  it("Ruines débloquées : la 1re capture du jour donne la lettre, la suivante suit le tirage normal", async () => {
    seedZones(true);
    await seedPlayers({ [USER]: base() });
    await captureCommand(makeInteraction());
    expect((await player()).unownLetters).toHaveLength(2);
    expect(tryCatchPokemon).not.toHaveBeenCalled();

    vi.setSystemTime(new Date(DEC_3_NOON.getTime() + 2 * 3600 * 1000));
    await captureCommand(makeInteraction());
    expect(tryCatchPokemon).toHaveBeenCalledTimes(1);
    expect((await player()).unownLetters).toHaveLength(2);
  });

  it("Ruines débloquées, toutes les lettres déjà là : tirage normal", async () => {
    seedZones(true);
    await seedPlayers({ [USER]: base({ unownLetters: ["A", "B", "C", "D"] }) });
    await captureCommand(makeInteraction());
    expect(tryCatchPokemon).toHaveBeenCalledTimes(1);
  });

  it("grantUnownLetter refuse un second octroi le même jour (sous verrou)", async () => {
    seedZones(true);
    await seedPlayers({ [USER]: base() });
    const [a, b] = await Promise.all([
      grantUnownLetter(GUILD, USER, { now: DEC_3_NOON, isShiny: false }),
      grantUnownLetter(GUILD, USER, { now: DEC_3_NOON, isShiny: false }),
    ]);
    expect([a.status, b.status].sort()).toEqual(["already-used", "granted"]);
    expect((await player()).unownLetters).toHaveLength(2);
  });

  it("autocomplétion : les Ruines scellées sont proposées, pas une fois débloquées", () => {
    seedZones(false);
    expect(getSealedUnownZoneSuggestion(GUILD, DEC_3_NOON)?.id).toBe("archaeological-ruins");
    seedZones(true);
    expect(getSealedUnownZoneSuggestion(GUILD, DEC_3_NOON)).toBeUndefined();
  });
});

describe("/inventaire", () => {
  it("affiche les lettres possédées, même sans objet", async () => {
    await seedPlayers({ [USER]: base({ unownLetters: ["A", "Q", "C"] }) });
    const i = makeInteraction();
    await inventaireCommand(i);
    const embed = i.editReply.mock.calls[0][0].embeds[0].toJSON();
    expect(embed.fields[0].value).toBe("**A** · **C** · **Q** (3/26)");
    // Pendant l'évènement, les pièces en chocolat (/guess) s'affichent aussi, même à 0.
    expect(embed.fields[1]).toMatchObject({ name: "🪙 Pièces en chocolat", value: "0 pièce en chocolat" });
  });

  it("affiche les pièces en chocolat gagnées à /guess", async () => {
    await seedPlayers({ [USER]: base() });
    const guessFile = path.join(guildDirOf(GUILD), "noel_guess.json");
    const entry = { name: "Joueur", points: 3, reachedAt: null, eventGuessCount: 3, firstEventGuessAt: null };
    fs.writeFileSync(guessFile, JSON.stringify({ leaderboard: { [USER]: entry } }));
    try {
      const i = makeInteraction();
      await inventaireCommand(i);
      const embed = i.editReply.mock.calls[0][0].embeds[0].toJSON();
      expect(embed.fields.find((f: any) => f.name === "🪙 Pièces en chocolat")?.value).toBe("3 pièces en chocolat");
    } finally {
      fs.rmSync(guessFile, { force: true });
    }
  });

  it("avant décembre, avec la seule lettre A : inventaire vide", async () => {
    vi.setSystemTime(new Date("2026-11-27T12:00:00Z"));
    await seedPlayers({ [USER]: base() });
    const i = makeInteraction();
    await inventaireCommand(i);
    expect(i.editReply).toHaveBeenCalledWith("🎒 Ton inventaire est vide pour l'instant.");
  });
});
