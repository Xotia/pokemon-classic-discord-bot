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
import { NoelSecret, hashMysteryWord, validateNoelSecret } from "../src/features/christmasEvent/noelSecret";
import {
  UNOWN_ORDERED_LETTERS,
  getReleasedLetterCount,
  getUnlockedUnownLetters,
  isUnownDailyAccessActive,
} from "../src/features/christmasEvent/unownLetters";
import { GuessPokemon } from "../src/features/guess/guessData";
import {
  GuessState,
  advanceGuessState,
  createEmptyGuessState,
  getGuessPhase,
  getPendingAnnouncements,
  proposeGuess,
} from "../src/features/guess/guessGame";
import { buildRoundRevealMessages } from "../src/features/guess/guessRoundMessages";
import { updateGuessState } from "../src/features/guess/guessState.service";
import { buildOutcomeReply, buildParticipationAnnouncement } from "../src/commands/guessCommand";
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
  const r = proposeGuess(guess, { userId, name: userId, guess: pokemon, now, pool: POOL, lookup, random: () => 0 });
  guess = r.state;
  return r.outcome;
}
/** Ce que fait le scheduler de manches à chaque minute : résolution et changement de mystère. */
function tick(now: Date) {
  guess = advanceGuessState(guess, now, POOL, () => 0);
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
    expect(sent).toEqual([]);
  });

  it("1er déc 00h00 : patchnote de Noël publié, 1re lettre, bonus ×2, /guess encore fermé", async () => {
    const now = paris("2026-12-01T00:00:05");
    expect(isChristmasEventActive(now)).toBe(true);
    expect(getGlobalEventXpMultiplier(now)).toBe(2);
    expect(getUnlockedUnownLetters(secret.letterOrder, now)).toEqual(["A", "B"]);
    expect(getGuessPhase(now)).toBe("before");

    await runNoelPatchnoteTick(READY, guild, now);
    expect(sent.map((m) => m.channelId)).toEqual(["dev"]);
    expect(sent[0].title).toBe("🎄 Évènement de Noël — Les nuits de décembre");

    // Une minute plus tard : rien n'est republié.
    await runNoelPatchnoteTick(READY, guild, paris("2026-12-01T00:01:00"));
    expect(sent).toHaveLength(1);
  });

  it("1er déc 9h58 → 10h00 : /guess refusé, puis ouvert (une manche de 6 h démarre)", () => {
    expect(play("u1", mon(2), paris("2026-12-01T09:58:00")).kind).toBe("not-started");
    const outcome = play("u1", mon(2), paris("2026-12-01T10:00:00"));
    expect(outcome).toMatchObject({ kind: "proposed", roundNumber: 1, startedRound: true });
    expect(guess.current).toMatchObject({ day: "2026-12-01", targetId: 1 });
    expect(guess.current!.rounds[0].endsAt).toBe(paris("2026-12-01T16:00:00").toISOString());
  });

  it("2 déc 9h58 : même mystère ; une manche en cours à 10h continue, puis le non trouvé change le mystère", () => {
    play("u2", mon(3), paris("2026-12-02T09:58:00")); // la manche 1 (finie à 16h hier) est révélée d'abord
    expect(guess.current).toMatchObject({ day: "2026-12-01", targetId: 1 });
    expect(guess.current!.rounds.map((r) => r.number)).toEqual([1, 2]);

    // 10h00 : la manche 2 est en cours, u1 la rejoint ; le mystère de la veille reste en jeu.
    expect(play("u1", mon(3), paris("2026-12-02T10:00:00")).kind).toBe("proposed");
    expect(guess.current).toMatchObject({ day: "2026-12-01", targetId: 1 });
    tick(paris("2026-12-02T10:01:00"));
    expect(guess.current!.day).toBe("2026-12-01");

    // Fin de la manche 2 (u1 a divisé le temps restant) : non trouvé, jour dépassé : réponse révélée, nouveau mystère.
    tick(paris("2026-12-02T13:30:00"));
    expect(guess.current!.day).toBe("2026-12-02");
    expect(guess.current!.targetId).toBe(2);
    expect(guess.previous!.targetId).toBe(1);
    expect(getPendingAnnouncements(guess).map((a) => a.kind)).toEqual(["round", "round", "unsolved"]);

    // u2 trouve le mystère du 2 en manche 1 ; la révélation donne 1 pièce, et le podium de la clôture aura quelqu'un.
    expect(play("u2", lookup(2)!, paris("2026-12-02T14:00:00")).kind).toBe("proposed");
    tick(paris("2026-12-02T20:01:00"));
    expect(guess.current!.winners.map((w) => w.userId)).toEqual(["u2"]);
    expect(guess.leaderboard.u2.points).toBe(1);
  });

  it("25 déc : une manche révélée avant 23h59:59 rapporte la pièce, une manche révélée le 26 non (ni 🎄 ni pièce)", () => {
    let s = createEmptyGuessState();
    const open = (state: GuessState, userId: string, now: Date) =>
      proposeGuess(state, { userId, name: userId, guess: mon(1), now, pool: POOL, lookup, random: () => 0 });

    // Manche ouverte à 17h30, finie à 23h30 : avant minuit.
    s = open(s, "u3", paris("2026-12-25T17:30:00")).state;
    s = advanceGuessState(s, paris("2026-12-25T23:31:00"), POOL, () => 0);
    expect(s.current!.winners).toEqual([{ userId: "u3", name: "u3", pointAwarded: true }]);
    const day = s.current!;
    const winText = JSON.stringify(
      buildRoundRevealMessages(GUILD, day, day.rounds[0], getGuessPhase(paris("2026-12-25T23:31:00"))).map((m) =>
        m.embeds.map((e) => e.toJSON()),
      ),
    );
    expect(winText).toContain("+1 pièce en chocolat");

    // Manche ouverte à 23h58, révélée le 26 : le bonus ×2 est coupé à minuit, pas de pièce.
    expect(getGlobalEventXpMultiplier(paris("2026-12-25T23:59:59"))).toBe(2);
    const afterMidnight = paris("2026-12-26T00:00:30");
    expect(getGlobalEventXpMultiplier(afterMidnight)).toBe(1);
    let late = createEmptyGuessState();
    late = open(late, "u1", paris("2026-12-25T23:58:00")).state;
    late = advanceGuessState(late, paris("2026-12-26T06:00:00"), POOL, () => 0);
    expect(late.current!.winners).toEqual([{ userId: "u1", name: "u1", pointAwarded: false }]);
    expect(late.leaderboard.u1.points).toBe(0);
    const lateDay = late.current!;
    const text = JSON.stringify(
      buildRoundRevealMessages(GUILD, lateDay, lateDay.rounds[0], getGuessPhase(paris("2026-12-26T06:00:00"))).map((m) => [
        m.content,
        ...m.embeds.map((e) => e.toJSON()),
      ]),
    );
    expect(text).not.toMatch(/pièce|chocolat|🎄|Noël/);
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
    const proposed = mon(2);
    const outcome = play("u2", proposed, now);
    expect(outcome.kind).toBe("proposed");
    expect(replyText(buildOutcomeReply(proposed, outcome, getGuessPhase(now)))).not.toMatch(
      /pièce|chocolat|🎄|Noël|évènement/,
    );
    expect(buildParticipationAnnouncement("u2", outcome)).not.toMatch(/pièce|chocolat|🎄|❄️|Noël|évènement/);

    expect(isUnownDailyAccessActive(now)).toBe(true);
    expect(getReleasedLetterCount(now)).toBe(25);
    const attempt = await attemptAlignZarbi(GUILD, "u1", "u1", "CHAT", { now, secret });
    expect(attempt.kind).toBe("wrong"); // commande ouverte : le mot est comparé
  });
});
