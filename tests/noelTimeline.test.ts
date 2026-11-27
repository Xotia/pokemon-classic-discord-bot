import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

/**
 * Répétition de l'évènement de Noël sur les vraies dates, sans Discord :
 * chaque étape appelle le code des schedulers et des commandes à l'heure
 * simulée, dans l'ordre du calendrier. Seuls l'envoi des messages et les
 * fichiers (dossier temporaire) sont remplacés. C'est la passe B de
 * docs-noel-admin.md, automatisée.
 */

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pokemon-classic-noel-timeline-"));
const guildDirOf = (guildId: string) => path.join(tmpRoot, guildId);

vi.mock("../src/config/paths", async (importActual) => ({
  ...(await importActual<typeof import("../src/config/paths")>()),
  playersDb: (guildId: string) => path.join(guildDirOf(guildId), "players.json"),
  guildDir: (guildId: string) => guildDirOf(guildId),
}));
vi.mock("../src/config/guilds", () => ({
  ensureGuildDataFiles: vi.fn(),
  loadGuildRegistry: () => [],
  getGuildConfig: () => undefined,
}));
vi.mock("../src/utils/logger", () => ({
  default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
  getLoggerForGuild: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}));
const sent: Array<{ channelId: string; title?: string; description?: string }> = [];
vi.mock("../src/features/raid/raidScheduler", () => ({
  sendRaidAnnouncement: async (_client: unknown, channelId: string, embed: any) => {
    sent.push({ channelId, title: embed?.data?.title, description: embed?.data?.description });
  },
}));

import { writePlayers } from "../src/utils/jsonPlayers";
import { Player } from "../src/types/Player";
import { isChristmasEventActive } from "../src/features/christmasEvent/christmasEventConfig";
import { getGlobalEventXpMultiplier } from "../src/features/events/eventZones";
import { runNoelPatchnoteTick } from "../src/features/christmasEvent/noelPatchnoteScheduler";
import { runNoelLoreTick } from "../src/features/christmasEvent/noelLoreScheduler";
import { NoelSecret, hashMysteryWord, validateNoelSecret } from "../src/features/christmasEvent/noelSecret";
import {
  UNOWN_ORDERED_LETTERS,
  getReleasedLetterCount,
  getUnlockedUnownLetters,
  isUnownDailyAccessActive,
} from "../src/features/christmasEvent/unownLetters";
import { GuessPokemon } from "../src/features/guess/guessData";
import { GuessState, createEmptyGuessState, getGuessPhase, playGuess } from "../src/features/guess/guessGame";
import { updateGuessState } from "../src/features/guess/guessState.service";
import { buildOutcomeReply } from "../src/commands/guessCommand";
import { loadClosureState, resetNoelClosureCache, runNoelClosureTick } from "../src/features/christmasEvent/noelClosureScheduler";
import { attemptAlignZarbi } from "../src/features/christmasEvent/alignZarbi.service";

const GUILD = "timeline-guild";
const READY = { isReady: () => true } as any;
const guild = { guildId: GUILD, mainChannelId: "main", loreChannelId: "lore", devChannelId: "dev" };

/** Heure de Paris en décembre = UTC+1. */
const paris = (iso: string) => new Date(`${iso}+01:00`);

const base = validateNoelSecret({
  motMystereSha256: hashMysteryWord("ZEBU"),
  ordreLettres: UNOWN_ORDERED_LETTERS,
  loreQuotidien: [
    { date: "2026-12-01", texte: "Premier jour, la lettre **B**." },
    { date: "2026-12-02", texte: "Deuxième jour, la lettre **C**." },
  ],
}).secret!;
const secret: NoelSecret = { ...base, isExample: false, sourceFile: "test" };

function mon(id: number): GuessPokemon {
  return {
    id,
    name: `Mon${id}`,
    originalName: `mon${id}`,
    speciesId: id,
    types: ["fire"],
    generation: 1,
    habitat: "mountain",
    color: "red",
    evolutionStage: 1,
    heightM: id,
    weightKg: 10 * id,
  };
}
const POOL = [mon(1), mon(2), mon(3)];
const lookup = (id: number) => POOL.find((p) => p.id === id);

let guess: GuessState = createEmptyGuessState();
function play(userId: string, pokemon: GuessPokemon, now: Date) {
  const r = playGuess(guess, { userId, name: userId, guess: pokemon, now, pool: POOL, lookup, random: () => 0 });
  guess = r.state;
  return r.outcome;
}
const replyText = (reply: any) =>
  typeof reply.content === "string" ? reply.content : JSON.stringify(reply.embeds.map((e: any) => e.toJSON()));

function profile(extra: Partial<Player> = {}): Player {
  return { name: "Joueur", pityCounter: 0, xp: 0, level: 1, researchData: 100, ...extra } as Player;
}

beforeAll(async () => {
  delete process.env.CHRISTMAS_EVENT_DEBUG;
  resetNoelClosureCache();
  fs.mkdirSync(guildDirOf(GUILD), { recursive: true });
  await writePlayers(GUILD, {
    u1: profile({ name: "u1", unownLetters: ["A", ...UNOWN_ORDERED_LETTERS] }),
    u2: profile({ name: "u2" }),
  });
});
afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

describe("calendrier de Noël, heure par heure", () => {
  it("30 nov 23h58 : rien n'est ouvert", async () => {
    const now = paris("2026-11-30T23:58:00");
    expect(isChristmasEventActive(now)).toBe(false);
    expect(getGlobalEventXpMultiplier(now)).toBe(1);
    expect(getReleasedLetterCount(now)).toBe(0);
    expect(isUnownDailyAccessActive(now)).toBe(false);
    expect(getGuessPhase(now)).toBe("before");

    await runNoelPatchnoteTick(READY, guild, now);
    await runNoelLoreTick(READY, guild, now, () => secret);
    expect(sent).toEqual([]);
  });

  it("1er déc 00h00 : patchnote de Noël et lore publiés, 1re lettre, bonus ×2, /guess encore fermé", async () => {
    const now = paris("2026-12-01T00:00:05");
    expect(isChristmasEventActive(now)).toBe(true);
    expect(getGlobalEventXpMultiplier(now)).toBe(2);
    expect(getUnlockedUnownLetters(secret.letterOrder, now)).toEqual(["A", "B"]);
    expect(getGuessPhase(now)).toBe("before");

    await runNoelPatchnoteTick(READY, guild, now);
    await runNoelLoreTick(READY, guild, now, () => secret);
    expect(sent.map((m) => m.channelId)).toEqual(["dev", "lore"]);
    expect(sent[0].title).toBe("🎄 Évènement de Noël — Les nuits de décembre");
    expect(sent[1].description).toBe("Premier jour, la lettre **B**.");

    // Une minute plus tard : rien n'est republié.
    await runNoelPatchnoteTick(READY, guild, paris("2026-12-01T00:01:00"));
    await runNoelLoreTick(READY, guild, paris("2026-12-01T00:01:00"), () => secret);
    expect(sent).toHaveLength(2);
  });

  it("1er déc 6h58 → 7h00 : /guess refusé, puis ouvert", () => {
    expect(play("u1", mon(2), paris("2026-12-01T06:58:00")).kind).toBe("not-started");
    const outcome = play("u1", mon(2), paris("2026-12-01T07:00:00"));
    expect(outcome.kind).toBe("wrong");
    expect(guess.current).toMatchObject({ day: "2026-12-01", targetId: 1 });
  });

  it("2 déc 6h58 : même mystère que la veille ; 7h00 : nouveau mystère, la veille annoncée", () => {
    play("u2", mon(3), paris("2026-12-02T06:58:00"));
    expect(guess.current).toMatchObject({ day: "2026-12-01", targetId: 1 });

    const outcome = play("u1", mon(3), paris("2026-12-02T07:00:00"));
    expect(guess.current!.day).toBe("2026-12-02");
    expect(guess.current!.targetId).not.toBe(1);
    expect(outcome.kind === "wrong" && outcome.previous?.targetId).toBe(1);

    // u2 trouve le mystère du 2 : 1 pièce, et le podium de la clôture aura quelqu'un.
    const found = play("u2", lookup(guess.current!.targetId)!, paris("2026-12-02T08:00:00"));
    expect(found.kind === "correct" && found.pointAwarded).toBe(true);
    expect(guess.leaderboard.u2.points).toBe(1);
  });

  it("25 déc 23h58 : une pièce compte ; 26 déc 00h00 : plus de pièce, ni 🎄, bonus ×2 coupé", () => {
    play("u1", mon(1), paris("2026-12-25T07:30:00")); // tirage du 25
    const target = lookup(guess.current!.targetId)!;
    const other = POOL.find((p) => p.id !== target.id)!;

    expect(play("u2", other, paris("2026-12-25T23:58:00")).kind).toBe("wrong");
    expect(getGlobalEventXpMultiplier(paris("2026-12-25T23:59:59"))).toBe(2);

    const afterMidnight = paris("2026-12-26T00:00:30");
    expect(getGlobalEventXpMultiplier(afterMidnight)).toBe(1);
    const late = play("u1", target, afterMidnight);
    expect(late.kind).toBe("correct");
    expect(late.kind === "correct" && late.pointAwarded).toBe(false);
    const text = replyText(buildOutcomeReply(GUILD, "u1", target, late, getGuessPhase(afterMidnight)));
    expect(text).not.toMatch(/pièce|chocolat|🎄|Noël/);
  });

  it("un mystère trouvé avant minuit le 25 rapporte bien sa pièce", () => {
    let s = createEmptyGuessState();
    const at = paris("2026-12-25T23:58:00");
    const first = playGuess(s, { userId: "u3", name: "u3", guess: mon(1), now: at, pool: POOL, lookup, random: () => 0 });
    s = first.state;
    expect(first.outcome.kind === "correct" && first.outcome.pointAwarded).toBe(true);
    const text = replyText(buildOutcomeReply(GUILD, "u3", mon(1), first.outcome, getGuessPhase(at)));
    expect(text).toContain("+1 pièce en chocolat");
  });

  it("26 déc 7h58 : pas encore de clôture ; 8h00 : clôture et annonce, une seule fois", async () => {
    await updateGuessState(GUILD, () => ({ state: guess, result: null }));
    sent.length = 0;

    await runNoelClosureTick(READY, guild, paris("2026-12-26T07:58:00"));
    expect(sent).toEqual([]);
    expect(await loadClosureState(GUILD)).toEqual({});

    await runNoelClosureTick(READY, guild, paris("2026-12-26T08:00:00"));
    await runNoelClosureTick(READY, guild, paris("2026-12-26T08:01:00"));
    expect(sent).toHaveLength(1);
    expect(sent[0].channelId).toBe("lore");
    expect(sent[0].description).toContain("🥇 <@u2> (1 pièce en chocolat)");
    expect(sent[0].description).toContain("seront remises par l'administrateur");
    expect((await loadClosureState(GUILD)).announcedAt).toBeDefined();
  });

  it("27 déc 10h : /guess sans Noël ni pièces, Ruines et /align-zarbi toujours actifs", async () => {
    const now = paris("2026-12-27T10:00:00");
    expect(getGuessPhase(now)).toBe("after");
    const target = lookup(guess.current!.targetId)!;
    const outcome = play("u2", POOL.find((p) => p.id !== target.id) ?? target, now);
    expect(["wrong", "correct"]).toContain(outcome.kind);
    expect(replyText(buildOutcomeReply(GUILD, "u2", target, outcome, getGuessPhase(now)))).not.toMatch(
      /pièce|chocolat|🎄|Noël|évènement/,
    );

    expect(isUnownDailyAccessActive(now)).toBe(true);
    expect(getReleasedLetterCount(now)).toBe(25);
    const attempt = await attemptAlignZarbi(GUILD, "u1", "u1", "CHAT", { now, secret });
    expect(attempt.kind).toBe("wrong"); // commande ouverte : le mot est comparé
  });
});
