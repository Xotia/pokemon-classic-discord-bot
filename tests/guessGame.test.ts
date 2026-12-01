import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { rm } from "node:fs/promises";

import { GuessPokemon, getGuessDrawPool, getGuessPokemon } from "../src/features/guess/guessData";
import {
  compareGuess,
  createEmptyGuessState,
  drawTarget,
  ensureDailyTarget,
  getGuessParticipants,
  getGuessPodium,
  GUESS_COOLDOWN_MS,
  getGuessCooldownMs,
  GuessState,
  parisDayKey,
  guessDayKey,
  getGuessPhase,
  playGuess,
  PlayGuessInput,
  rankGuessLeaderboard,
} from "../src/features/guess/guessGame";
import { loadGuessState, updateGuessState } from "../src/features/guess/guessState.service";
import { guildDir } from "../src/config/paths";
import { buildOutcomeReply, formatDuration } from "../src/commands/guessCommand";

function mon(id: number, over: Partial<GuessPokemon> = {}): GuessPokemon {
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
    heightM: 1,
    weightKg: 10,
    ...over,
  };
}

const TARGET = mon(1, { types: ["fire", "flying"], heightM: 1.7, weightKg: 90.5, evolutionStage: 3 });
const OTHER = mon(2);
const THIRD = mon(3);
const DATA = new Map([TARGET, OTHER, THIRD].map((p) => [p.id, p]));
const lookup = (id: number) => DATA.get(id);

// En plein évènement : 10 décembre 2026, 12h Paris (11h UTC).
const DURING = new Date("2026-12-10T11:00:00Z");
const AFTER = new Date("2026-12-27T11:00:00Z");
const BEFORE = new Date("2026-11-29T11:00:00Z");
const MIN = 60 * 1000;

/** Le tirage choisit toujours TARGET. */
const pickTarget = () => 0;

function input(over: Partial<PlayGuessInput> & Pick<PlayGuessInput, "userId" | "guess" | "now">): PlayGuessInput {
  return { name: over.userId, pool: [TARGET], lookup, random: pickTarget, ...over };
}

function play(state: GuessState, over: Parameters<typeof input>[0]) {
  return playGuess(state, input(over));
}

const savedDebug = process.env.CHRISTMAS_EVENT_DEBUG;
beforeEach(() => {
  delete process.env.CHRISTMAS_EVENT_DEBUG;
});
afterEach(() => {
  if (savedDebug === undefined) delete process.env.CHRISTMAS_EVENT_DEBUG;
  else process.env.CHRISTMAS_EVENT_DEBUG = savedDebug;
});

describe("compareGuess", () => {
  it("dit égal ou différent pour chaque critère, plus grand ou plus petit pour taille et poids", () => {
    const guess = mon(5, {
      types: ["fire"],
      generation: 2,
      habitat: "mountain",
      color: "blue",
      evolutionStage: 3,
      heightM: 2,
      weightKg: 50,
    });
    expect(compareGuess(guess, TARGET)).toEqual({
      type1: "equal",
      type2: "different",
      generation: "different",
      habitat: "equal",
      color: "different",
      evolutionStage: "equal",
      height: "lower",
      weight: "higher",
    });
  });

  it("compte un type 2 absent des deux côtés comme égal, et des valeurs identiques comme égales", () => {
    const a = mon(10, { types: ["water"] });
    const b = mon(11, { types: ["water"] });
    const c = compareGuess(a, b);
    expect(c.type2).toBe("equal");
    expect(c.height).toBe("equal");
    expect(c.weight).toBe("equal");
  });

  it("ne confond pas un type 2 avec un type 1", () => {
    const c = compareGuess(mon(12, { types: ["flying", "fire"] }), TARGET);
    expect(c.type1).toBe("different");
    expect(c.type2).toBe("different");
  });

  it("traite un habitat inconnu (gen 4+) comme différent d'un habitat connu", () => {
    expect(compareGuess(mon(13, { habitat: null }), TARGET).habitat).toBe("different");
  });
});

describe("tirage quotidien", () => {
  it("change de jour à minuit, heure de Paris", () => {
    expect(parisDayKey(new Date("2026-12-09T22:59:59Z"))).toBe("2026-12-09");
    expect(parisDayKey(new Date("2026-12-09T23:00:00Z"))).toBe("2026-12-10");
  });

  it("le jour de jeu change à 10h, heure de Paris (minuit à 10h = jour de la veille)", () => {
    expect(guessDayKey(new Date("2026-12-10T08:59:59Z"))).toBe("2026-12-09"); // 10 déc 9h59 Paris
    expect(guessDayKey(new Date("2026-12-10T09:00:00Z"))).toBe("2026-12-10"); // 10 déc 10h00 Paris
    expect(guessDayKey(new Date("2026-12-09T23:30:00Z"))).toBe("2026-12-09"); // 10 déc 0h30 Paris
    expect(guessDayKey(new Date("2027-01-01T08:00:00Z"))).toBe("2026-12-31"); // changement d'année
    expect(guessDayKey(new Date("2027-07-01T07:59:59Z"))).toBe("2027-06-30"); // été (UTC+2) : 9h59
    expect(guessDayKey(new Date("2027-07-01T08:00:00Z"))).toBe("2027-07-01"); // été : 10h00
  });

  it("garde le même mystère toute la journée et en tire un nouveau le lendemain à 10h", () => {
    const random = () => 0;
    const pool = [TARGET, OTHER];
    const s1 = ensureDailyTarget(createEmptyGuessState(), new Date("2026-12-10T09:00:00Z"), pool, random);
    const s2 = ensureDailyTarget(s1, new Date("2026-12-11T08:59:59Z"), pool, random);
    expect(s2).toBe(s1);
    const s3 = ensureDailyTarget(s2, new Date("2026-12-11T09:00:00Z"), pool, random);
    expect(s3.current!.day).toBe("2026-12-11");
    expect(s3.previous).toEqual(s1.current);
    expect(s3.current!.targetId).not.toBe(s1.current!.targetId);
  });

  it("ne repropose pas un mystère déjà tiré avant d'avoir fait le tour", () => {
    const pool = [TARGET, OTHER, THIRD];
    const first = drawTarget(pool, [1, 2], () => 0);
    expect(first.targetId).toBe(3);
    const reset = drawTarget(pool, [1, 2, 3], () => 1);
    expect(reset).toEqual({ targetId: 2, drawnIds: [2] });
  });

  it("tire uniquement dans les gen 1 à 3, sans formes custom", () => {
    const pool = getGuessDrawPool();
    expect(pool.length).toBe(386);
    expect(pool.every((p) => p.generation <= 3 && p.id === p.speciesId && p.habitat !== null)).toBe(true);
  });
});

describe("playGuess", () => {
  it("refuse de jouer avant le début de l'évènement, sans rien enregistrer", () => {
    const state = createEmptyGuessState();
    const r = play(state, { userId: "u1", guess: OTHER, now: BEFORE });
    expect(r.outcome.kind).toBe("not-started");
    expect(r.state).toBe(state);
  });

  it("donne les indices d'un mauvais essai et compte la participation", () => {
    const r = play(createEmptyGuessState(), { userId: "u1", guess: OTHER, now: DURING });
    expect(r.outcome.kind).toBe("wrong");
    if (r.outcome.kind !== "wrong") return;
    expect(r.outcome.comparison).toEqual(compareGuess(OTHER, TARGET));
    expect(r.state.current!.attempts).toHaveLength(1);
    expect(r.state.leaderboard.u1).toMatchObject({ points: 0, eventGuessCount: 1 });
  });

  describe("cooldown de 20 minutes", () => {
    it("bloque un deuxième essai avant 20 minutes, sans le compter", () => {
      const s1 = play(createEmptyGuessState(), { userId: "u1", guess: OTHER, now: DURING }).state;
      const r = play(s1, { userId: "u1", guess: TARGET, now: new Date(DURING.getTime() + 19 * MIN) });
      expect(r.outcome).toEqual({ kind: "cooldown", remainingMs: MIN });
      expect(r.state.current!.attempts).toHaveLength(1);
      expect(r.state.current!.solvedBy).toBeNull();
    });

    it("autorise l'essai à 20 minutes pile", () => {
      const s1 = play(createEmptyGuessState(), { userId: "u1", guess: OTHER, now: DURING }).state;
      const r = play(s1, { userId: "u1", guess: OTHER, now: new Date(DURING.getTime() + GUESS_COOLDOWN_MS) });
      expect(r.outcome.kind).toBe("wrong");
    });

    it("est propre à chaque joueur", () => {
      const s1 = play(createEmptyGuessState(), { userId: "u1", guess: OTHER, now: DURING }).state;
      const r = play(s1, { userId: "u2", guess: OTHER, now: new Date(DURING.getTime() + MIN) });
      expect(r.outcome.kind).toBe("wrong");
    });

    it("CHRISTMAS_EVENT_DEBUG=1 : 10 s au lieu de 20 minutes", () => {
      process.env.CHRISTMAS_EVENT_DEBUG = "1";
      expect(getGuessCooldownMs()).toBe(10_000);
      const s1 = play(createEmptyGuessState(), { userId: "u1", guess: OTHER, now: DURING }).state;
      const early = play(s1, { userId: "u1", guess: OTHER, now: new Date(DURING.getTime() + 4_000) });
      expect(early.outcome).toEqual({ kind: "cooldown", remainingMs: 6_000 });
      const later = play(s1, { userId: "u1", guess: OTHER, now: new Date(DURING.getTime() + 10_000) });
      expect(later.outcome.kind).toBe("wrong");
    });
  });

  it("ouvre le 1er décembre à 10h (Paris), pas à minuit ; tout de suite en répétition", () => {
    expect(getGuessPhase(new Date("2026-11-30T23:30:00Z"))).toBe("before"); // 1er déc 0h30
    expect(getGuessPhase(new Date("2026-12-01T08:59:59Z"))).toBe("before"); // 1er déc 9h59
    expect(getGuessPhase(new Date("2026-12-01T09:00:00Z"))).toBe("during"); // 1er déc 10h00
    expect(getGuessPhase(new Date("2026-12-25T22:59:59Z"))).toBe("during");
    expect(getGuessPhase(new Date("2026-12-25T23:00:00Z"))).toBe("after");
    process.env.CHRISTMAS_EVENT_DEBUG = "1";
    expect(getGuessPhase(new Date("2026-11-28T12:00:00Z"))).toBe("during");
  });

  describe("après l'évènement : ni Noël ni points dans les messages", () => {
    const text = (reply: any) =>
      typeof reply.content === "string" ? reply.content : JSON.stringify(reply.embeds.map((e: any) => e.toJSON()));

    it("mystère trouvé : pas de ligne de points ni de message d'évènement terminé", () => {
      const s1 = play(createEmptyGuessState(), { userId: "u1", guess: TARGET, now: AFTER });
      const reply = buildOutcomeReply("guess-guild", "Bob", TARGET, s1.outcome, "after");
      expect(text(reply)).not.toMatch(/point|pièce|chocolat|classement|Noël|évènement/i);
      expect(text(reply)).toContain("nouveau mystère à 10h");
    });

    it("pendant : la ligne de points reste", () => {
      const s1 = play(createEmptyGuessState(), { userId: "u1", guess: TARGET, now: DURING });
      const reply = buildOutcomeReply("guess-guild", "Bob", TARGET, s1.outcome, "during");
      expect(text(reply)).toContain("+1 pièce en chocolat ! Total : **1 pièce en chocolat**.");
    });

    it("déjà trouvé : sapin pendant l'évènement, plus après", () => {
      const s1 = play(createEmptyGuessState(), { userId: "u1", guess: TARGET, now: AFTER }).state;
      const after = play(s1, { userId: "u2", guess: OTHER, now: AFTER }).outcome;
      expect(after.kind).toBe("already-solved");
      const afterReply = buildOutcomeReply("guess-guild", "Bob", OTHER, after, "after") as any;
      expect(afterReply.content.startsWith("Le mystère du jour a déjà été trouvé")).toBe(true);
      expect(afterReply.content).toContain("Nouveau tirage à 10h");
      const duringReply = buildOutcomeReply("guess-guild", "Bob", OTHER, after, "during") as any;
      expect(duringReply.content.startsWith("🎄 ")).toBe(true);
    });

    it("essai raté : pied sans mention de points", () => {
      const wrong = play(createEmptyGuessState(), { userId: "u1", guess: OTHER, now: AFTER }).outcome;
      const reply = buildOutcomeReply("guess-guild", "Bob", OTHER, wrong, "after");
      expect(text(reply)).not.toMatch(/point|pièce|chocolat|évènement/i);
    });
  });

  it("durée du cooldown affichée en secondes sous une minute", () => {
    expect(formatDuration(6_000)).toBe("6 secondes");
    expect(formatDuration(500)).toBe("1 seconde");
    expect(formatDuration(60_000)).toBe("1 minute");
    expect(formatDuration(19 * MIN + 1)).toBe("20 minutes");
  });

  describe("bonne réponse", () => {
    it("donne 1 point au premier qui trouve et finit la journée pour tout le monde", () => {
      const s1 = play(createEmptyGuessState(), { userId: "u1", guess: TARGET, now: DURING });
      expect(s1.outcome).toMatchObject({ kind: "correct", pointAwarded: true, newScore: 1 });
      expect(s1.state.current!.solvedBy).toMatchObject({ userId: "u1", pointAwarded: true });

      const later = new Date(DURING.getTime() + 2 * GUESS_COOLDOWN_MS);
      const r = play(s1.state, { userId: "u2", guess: TARGET, now: later });
      expect(r.outcome.kind).toBe("already-solved");
      expect(r.state).toBe(s1.state);
      expect(r.state.leaderboard.u2).toBeUndefined();
      expect(r.state.lastGuessAt.u2).toBeUndefined();
    });

    it("relance le jeu le lendemain avec un nouveau mystère", () => {
      const s1 = play(createEmptyGuessState(), { userId: "u1", guess: TARGET, now: DURING }).state;
      const tomorrow = new Date(DURING.getTime() + 24 * 60 * MIN);
      const r = playGuess(s1, {
        ...input({ userId: "u2", guess: TARGET, now: tomorrow }),
        pool: [TARGET, OTHER],
        random: (n) => n - 1,
      });
      expect(r.state.current!.day).toBe("2026-12-11");
      expect(r.state.current!.targetId).toBe(OTHER.id);
      expect(r.outcome.kind).toBe("wrong");
    });

    it("ne donne aucun point après la fin de l'évènement, mais le jeu continue (D9)", () => {
      const r = play(createEmptyGuessState(), { userId: "u1", guess: TARGET, now: AFTER });
      expect(r.outcome).toMatchObject({ kind: "correct", pointAwarded: false, newScore: 0 });
      expect(r.state.current!.solvedBy!.pointAwarded).toBe(false);
      expect(r.state.leaderboard.u1).toBeUndefined();
    });

    it("garde les points de l'évènement et ne compte pas les essais d'après comme participation", () => {
      const during = play(createEmptyGuessState(), { userId: "u1", guess: TARGET, now: DURING }).state;
      const after = play(during, { userId: "u1", guess: TARGET, now: AFTER });
      expect(after.outcome).toMatchObject({ kind: "correct", pointAwarded: false, newScore: 1 });
      expect(after.state.leaderboard.u1).toMatchObject({ points: 1, eventGuessCount: 1 });
    });

    it("compte la borne de fin (25 décembre 23h59:59 Paris) dans l'évènement", () => {
      const r = play(createEmptyGuessState(), {
        userId: "u1",
        guess: TARGET,
        now: new Date("2026-12-25T22:59:59Z"),
      });
      expect(r.outcome).toMatchObject({ kind: "correct", pointAwarded: true });
      const r2 = play(createEmptyGuessState(), {
        userId: "u1",
        guess: TARGET,
        now: new Date("2026-12-25T23:00:00Z"),
      });
      expect(r2.outcome).toMatchObject({ kind: "correct", pointAwarded: false });
    });
  });

  it("rappelle le mystère non trouvé de la veille au premier essai du jour", () => {
    const s1 = play(createEmptyGuessState(), { userId: "u1", guess: OTHER, now: DURING }).state;
    const tomorrow = new Date(DURING.getTime() + 24 * 60 * MIN);
    const r = play(s1, { userId: "u2", guess: OTHER, now: tomorrow });
    expect(r.outcome.kind === "wrong" && r.outcome.previous?.targetId).toBe(TARGET.id);
    const r2 = play(r.state, { userId: "u3", guess: OTHER, now: tomorrow });
    expect(r2.outcome.kind === "wrong" && r2.outcome.previous).toBeNull();
  });
});

describe("classement (D8)", () => {
  const entry = (points: number, reachedAt: string | null, eventGuessCount = 1) => ({
    name: "x",
    points,
    reachedAt,
    eventGuessCount,
    firstEventGuessAt: "2026-12-01T00:00:00.000Z",
  });

  it("trie par points, puis par celui qui a atteint son score en premier", () => {
    const ranking = rankGuessLeaderboard({
      late: entry(2, "2026-12-08T10:00:00.000Z"),
      early: entry(2, "2026-12-05T10:00:00.000Z"),
      top: entry(3, "2026-12-09T10:00:00.000Z"),
      zero: entry(0, null),
    });
    expect(ranking.map((e) => [e.userId, e.rank])).toEqual([
      ["top", 1],
      ["early", 2],
      ["late", 3],
    ]);
  });

  it("expose le podium et les participants pour l'étape 8", () => {
    const board = {
      a: entry(1, "2026-12-02T10:00:00.000Z"),
      b: entry(0, null),
      c: entry(0, null, 0),
    };
    expect(getGuessPodium(board).map((e) => e.userId)).toEqual(["a"]);
    expect(getGuessParticipants(board).sort()).toEqual(["a", "b"]);
  });

  it("départage via playGuess : à score égal, le premier arrivé passe devant", () => {
    const day1 = new Date("2026-12-02T11:00:00Z");
    const day2 = new Date("2026-12-03T11:00:00Z");
    let s = play(createEmptyGuessState(), { userId: "b", guess: TARGET, now: day1 }).state;
    s = play(s, { userId: "a", guess: TARGET, now: day2 }).state;
    expect(rankGuessLeaderboard(s.leaderboard).map((e) => e.userId)).toEqual(["b", "a"]);
  });
});

describe("état par serveur", () => {
  const guildId = `test-guess-${process.pid}-${Date.now()}`;
  afterAll(async () => {
    await rm(guildDir(guildId), { recursive: true, force: true });
  });

  it("ne laisse gagner qu'un seul joueur quand deux bonnes réponses arrivent en même temps", async () => {
    const target = getGuessPokemon(25)!;
    const realLookup = (id: number) => getGuessPokemon(id);
    const run = (userId: string) =>
      updateGuessState(guildId, (state) => {
        const r = playGuess(state, {
          userId,
          name: userId,
          guess: target,
          now: DURING,
          pool: [target],
          lookup: realLookup,
        });
        return { state: r.state, result: r.outcome.kind };
      });
    const results = await Promise.all([run("u1"), run("u2")]);
    expect(results.sort()).toEqual(["already-solved", "correct"]);
    const saved = await loadGuessState(guildId);
    expect(rankGuessLeaderboard(saved.leaderboard)).toHaveLength(1);
  });
});

