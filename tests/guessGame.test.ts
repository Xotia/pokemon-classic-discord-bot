import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { rm } from "node:fs/promises";
import { MessageFlags } from "discord.js";

import { GuessPokemon, getGuessDrawPool, getGuessPokemon } from "../src/features/guess/guessData";
import {
  advanceGuessState,
  compareGuess,
  createEmptyGuessState,
  drawTarget,
  formatParisTime,
  getGuessParticipants,
  getGuessPodium,
  getGuessRoundDurationMs,
  getPendingAnnouncements,
  GuessState,
  markAnnounced,
  normalizeGuessState,
  parisDayKey,
  guessDayKey,
  getGuessPhase,
  proposeGuess,
  ProposeGuessInput,
  rankGuessLeaderboard,
} from "../src/features/guess/guessGame";
import { guessStateDb, loadGuessState, updateGuessState } from "../src/features/guess/guessState.service";
import { guildDir } from "../src/config/paths";
import { buildOutcomeReply, buildParticipationAnnouncement } from "../src/commands/guessCommand";
import { writeFile, mkdir } from "node:fs/promises";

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

function input(over: Partial<ProposeGuessInput> & Pick<ProposeGuessInput, "userId" | "guess" | "now">): ProposeGuessInput {
  return { name: over.userId, pool: [TARGET], lookup, random: pickTarget, ...over };
}

function play(state: GuessState, over: Parameters<typeof input>[0]) {
  return proposeGuess(state, input(over));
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

  it("garde le même mystère jusqu'à 10h, puis en tire un nouveau quand aucune manche n'est en cours", () => {
    const random = () => 0;
    const pool = [TARGET, OTHER];
    let s1 = play(createEmptyGuessState(), { userId: "u", guess: OTHER, now: new Date("2026-12-10T09:00:00Z"), pool, random }).state;
    s1 = advanceGuessState(s1, new Date("2026-12-10T20:00:00Z"), pool, random); // résout la manche de 10h-16h
    const s2 = advanceGuessState(s1, new Date("2026-12-11T08:59:59Z"), pool, random);
    expect(s2).toBe(s1);
    const s3 = advanceGuessState(s2, new Date("2026-12-11T09:00:00Z"), pool, random);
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

/** Heure de Paris d'un jour de décembre 2026 (UTC+1) : `at(11, 9, 40)` = 11 déc. 9h40. */
function at(day: number, hour: number, minute: number, second = 0): Date {
  return new Date(Date.UTC(2026, 11, day, hour - 1, minute, second));
}

const A = mon(2);
const B = mon(3);
const C = mon(4);
const D = mon(5);
const E = mon(6);
const ALL = [TARGET, A, B, C, D, E];
const ALL_DATA = new Map(ALL.map((p) => [p.id, p]));
const lookupAll = (id: number) => ALL_DATA.get(id);

function playAll(state: GuessState, over: Parameters<typeof input>[0]) {
  return proposeGuess(state, input({ lookup: lookupAll, ...over }));
}

function hhmm(iso: string): string {
  return formatParisTime(iso);
}

describe("proposeGuess : manches", () => {
  it("refuse de jouer avant le début de l'évènement, sans rien enregistrer", () => {
    const state = createEmptyGuessState();
    const r = play(state, { userId: "u1", guess: OTHER, now: BEFORE });
    expect(r.outcome.kind).toBe("not-started");
    expect(r.state).toBe(state);
  });

  it("la première proposition ouvre une manche de 6 h, sans indice ni point", () => {
    const r = play(createEmptyGuessState(), { userId: "u1", guess: OTHER, now: at(10, 9, 10) });
    expect(r.outcome).toMatchObject({ kind: "proposed", roundNumber: 1, isNew: true, startedRound: true });
    const round = r.state.current!.rounds[0];
    expect(round.startedAt).toBe(at(10, 9, 10).toISOString());
    expect(round.endsAt).toBe(at(10, 15, 10).toISOString());
    expect(hhmm(round.endsAt)).toBe("15h10");
    expect(r.state.leaderboard.u1).toMatchObject({ points: 0, eventGuessCount: 1 });
  });

  it("le 2e joueur divise le temps restant : 9h10 -> 15h10, puis 9h30 -> 12h20 exactement", () => {
    let r = play(createEmptyGuessState(), { userId: "gwall", guess: A, now: at(10, 9, 10) });
    r = play(r.state, { userId: "juno", guess: B, now: at(10, 9, 30) });
    expect(r.outcome).toMatchObject({ kind: "proposed", isNew: true, startedRound: false });
    expect(r.state.current!.rounds[0].endsAt).toBe(at(10, 12, 20).toISOString());
    expect(hhmm(r.state.current!.rounds[0].endsAt)).toBe("12h20");
  });

  it("le 3e joueur divise encore par deux, sans arrondi aux 5 minutes", () => {
    let r = play(createEmptyGuessState(), { userId: "gwall", guess: A, now: at(10, 9, 10) });
    r = play(r.state, { userId: "juno", guess: B, now: at(10, 9, 30) });
    r = play(r.state, { userId: "kevin", guess: C, now: at(10, 10, 45) });
    // Restant 1h35 -> 47 min 30 s : 11h32 min 30 s.
    expect(r.state.current!.rounds[0].endsAt).toBe(at(10, 11, 32, 30).toISOString());
    expect(hhmm(r.state.current!.rounds[0].endsAt)).toBe("11h33");
  });

  it("une modification ne change pas le minuteur, est illimitée et seule la dernière est gardée", () => {
    let r = play(createEmptyGuessState(), { userId: "gwall", guess: A, now: at(10, 9, 10) });
    r = play(r.state, { userId: "juno", guess: B, now: at(10, 9, 30) });
    const endsAt = r.state.current!.rounds[0].endsAt;
    for (const [i, guess] of [C, D, E, A, C].entries()) {
      r = play(r.state, { userId: "gwall", guess, now: at(10, 9, 31 + i) });
      expect(r.outcome).toMatchObject({ kind: "proposed", isNew: false, startedRound: false, endsAt });
    }
    const round = r.state.current!.rounds[0];
    expect(round.endsAt).toBe(endsAt);
    expect(round.proposals).toHaveLength(2);
    expect(round.proposals.find((p) => p.userId === "gwall")).toMatchObject({
      pokemonId: C.id,
      firstAt: at(10, 9, 10).toISOString(),
      at: at(10, 9, 35).toISOString(),
    });
  });

  it("la proposition reste invisible avant endsAt : rien de révélé ni à annoncer", () => {
    let r = play(createEmptyGuessState(), { userId: "gwall", guess: A, now: at(10, 9, 10) });
    r = play(r.state, { userId: "juno", guess: B, now: at(10, 9, 30) });
    expect(r.state.current!.rounds[0].resolvedAt).toBeUndefined();
    expect(getPendingAnnouncements(r.state)).toEqual([]);
    // Le même Pokémon n'est pas refusé tant qu'il n'est pas révélé.
    const same = play(r.state, { userId: "kevin", guess: A, now: at(10, 10, 0) });
    expect(same.outcome.kind).toBe("proposed");
    // Et même un tick avant la fin ne révèle rien.
    const tick = advanceGuessState(r.state, at(10, 12, 19), [TARGET], pickTarget);
    expect(tick).toBe(r.state);
  });

  it("participation comptée une fois par manche : pas aux modifications, de nouveau à la manche suivante", () => {
    let r = play(createEmptyGuessState(), { userId: "u1", guess: A, now: at(11, 10, 10) });
    r = play(r.state, { userId: "u1", guess: B, now: at(11, 10, 20) });
    r = play(r.state, { userId: "u1", guess: C, now: at(11, 10, 30) });
    expect(r.state.leaderboard.u1).toMatchObject({ eventGuessCount: 1, firstEventGuessAt: at(11, 10, 10).toISOString() });
    // Manche 2 (la 1re est échue à 16h10).
    r = play(r.state, { userId: "u1", guess: D, now: at(11, 17, 0) });
    expect(r.outcome).toMatchObject({ kind: "proposed", roundNumber: 2 });
    expect(r.state.leaderboard.u1).toMatchObject({ eventGuessCount: 2, firstEventGuessAt: at(11, 10, 10).toISOString() });
  });

  it("proposition après endsAt mais avant le tick : la manche échue est résolue, la proposition ouvre la suivante", () => {
    let r = play(createEmptyGuessState(), { userId: "u1", guess: A, now: at(11, 10, 10) });
    const endsAt = r.state.current!.rounds[0].endsAt; // 16h10
    r = play(r.state, { userId: "u2", guess: B, now: new Date(new Date(endsAt).getTime() + 30_000) });
    const rounds = r.state.current!.rounds;
    expect(rounds).toHaveLength(2);
    expect(rounds[0].resolvedAt).toBe(endsAt);
    expect(rounds[0].proposals.map((p) => p.userId)).toEqual(["u1"]);
    expect(rounds[1].proposals.map((p) => p.userId)).toEqual(["u2"]);
    expect(rounds[1].number).toBe(2);
    expect(rounds[1].resolvedAt).toBeUndefined();
    // La manche résolue paresseusement reste à annoncer par le tick.
    expect(getPendingAnnouncements(r.state).map((a) => a.kind === "round" && a.round.number)).toEqual([1]);
  });

  it("Pokémon déjà révélé lors d'une manche précédente : refusé, sans rien enregistrer de plus", () => {
    let r = play(createEmptyGuessState(), { userId: "u1", guess: A, now: at(11, 10, 10) });
    const later = at(11, 17, 0);
    const refused = play(r.state, { userId: "u2", guess: A, now: later });
    expect(refused.outcome).toEqual({ kind: "already-revealed", roundNumber: 1, pokemonId: A.id });
    expect(refused.state.current!.rounds).toHaveLength(1); // la manche 1 est résolue, aucune manche 2 ouverte
    expect(refused.state.leaderboard.u2).toBeUndefined();
    r = play(refused.state, { userId: "u2", guess: B, now: later });
    expect(r.outcome.kind).toBe("proposed");
  });

  it("modifier sa proposition vers un Pokémon encore secret de la manche en cours est permis", () => {
    let r = play(createEmptyGuessState(), { userId: "u1", guess: A, now: at(11, 10, 10) });
    r = play(r.state, { userId: "u2", guess: B, now: at(11, 10, 20) });
    r = play(r.state, { userId: "u1", guess: B, now: at(11, 10, 30) });
    expect(r.outcome).toMatchObject({ kind: "proposed", isNew: false });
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

  it("CHRISTMAS_EVENT_DEBUG=1 : manche de 2 minutes", () => {
    process.env.CHRISTMAS_EVENT_DEBUG = "1";
    expect(getGuessRoundDurationMs()).toBe(2 * MIN);
    const r = play(createEmptyGuessState(), { userId: "u1", guess: A, now: DURING });
    expect(r.state.current!.rounds[0].endsAt).toBe(new Date(DURING.getTime() + 2 * MIN).toISOString());
  });

  it("durée de manche : 6 h hors répétition", () => {
    expect(getGuessRoundDurationMs()).toBe(6 * 60 * MIN);
  });
});

describe("résolution des manches", () => {
  it("à endsAt, tous les gagnants gagnent 1 point au même instant et partagent le rang 1", () => {
    let r = playAll(createEmptyGuessState(), { userId: "gwall", guess: TARGET, now: at(11, 10, 10) });
    r = playAll(r.state, { userId: "juno", guess: TARGET, now: at(11, 10, 30) });
    r = playAll(r.state, { userId: "kevin", guess: A, now: at(11, 10, 40) });
    const endsAt = r.state.current!.rounds[0].endsAt;

    const resolved = advanceGuessState(r.state, new Date(new Date(endsAt).getTime() + 1000), [TARGET], pickTarget);
    const day = resolved.current!;
    expect(day.winners.map((w) => w.userId).sort()).toEqual(["gwall", "juno"]);
    expect(day.winners.every((w) => w.pointAwarded)).toBe(true);
    expect(day.solvedAt).toBe(endsAt);
    expect(day.solvedRound).toBe(1);
    expect(resolved.leaderboard.gwall).toMatchObject({ points: 1, reachedAt: endsAt });
    expect(resolved.leaderboard.juno).toMatchObject({ points: 1, reachedAt: endsAt });
    expect(resolved.leaderboard.kevin).toMatchObject({ points: 0, reachedAt: null, eventGuessCount: 1 });
    expect(rankGuessLeaderboard(resolved.leaderboard).map((e) => [e.userId, e.rank])).toEqual([
      ["gwall", 1],
      ["juno", 1],
    ]);
    // Résoudre deux fois ne redonne rien.
    expect(advanceGuessState(resolved, at(11, 23, 0), [TARGET], pickTarget)).toBe(resolved);
  });

  it("le mystère trouvé n'accepte plus de proposition avant le prochain mystère (10h)", () => {
    let r = playAll(createEmptyGuessState(), { userId: "u1", guess: TARGET, now: at(11, 10, 10) });
    const after = at(11, 17, 0);
    r = playAll(r.state, { userId: "u2", guess: A, now: after });
    expect(r.outcome.kind).toBe("already-solved");
    expect(r.state.leaderboard.u2).toBeUndefined();
    // Toujours pas de nouveau mystère à 23h.
    expect(advanceGuessState(r.state, at(11, 23, 0), [TARGET, OTHER], pickTarget)).toBe(r.state);
    // À 10h le lendemain : nouveau mystère, rien à annoncer en plus de la manche.
    const next = advanceGuessState(r.state, at(12, 10, 0), [TARGET, OTHER], (n) => n - 1);
    expect(next.current).toMatchObject({ day: "2026-12-12", targetId: OTHER.id, rounds: [], winners: [] });
    expect(next.previous!.winners).toHaveLength(1);
    expect(getPendingAnnouncements(next).map((a) => a.kind)).toEqual(["round"]);
  });

  it("pas de point après la fin de l'évènement (D9), mais le jeu continue", () => {
    let r = play(createEmptyGuessState(), { userId: "u1", guess: TARGET, now: AFTER });
    expect(r.state.leaderboard.u1).toBeUndefined();
    const resolved = advanceGuessState(r.state, new Date(AFTER.getTime() + 7 * 60 * MIN), [TARGET], pickTarget);
    expect(resolved.current!.winners).toEqual([{ userId: "u1", name: "u1", pointAwarded: false }]);
    expect(resolved.leaderboard.u1).toBeUndefined();
  });

  it("garde les points de l'évènement et ne compte pas les manches d'après comme participation", () => {
    let r = play(createEmptyGuessState(), { userId: "u1", guess: TARGET, now: at(10, 12, 0) });
    r = { ...r, state: advanceGuessState(r.state, at(10, 19, 0), [TARGET], pickTarget) };
    expect(r.state.leaderboard.u1).toMatchObject({ points: 1, eventGuessCount: 1 });
    const later = play(r.state, { userId: "u1", guess: TARGET, now: AFTER });
    const resolved = advanceGuessState(later.state, new Date(AFTER.getTime() + 7 * 60 * MIN), [TARGET], pickTarget);
    expect(resolved.leaderboard.u1).toMatchObject({ points: 1, eventGuessCount: 1 });
  });

  it("la phase se juge à la révélation : manche ouverte le 25 à 23h, révélée le 26 = pas de point", () => {
    let r = play(createEmptyGuessState(), { userId: "u1", guess: TARGET, now: at(25, 23, 0) });
    expect(r.state.leaderboard.u1).toMatchObject({ eventGuessCount: 1 });
    const resolved = advanceGuessState(r.state, at(26, 7, 0), [TARGET], pickTarget);
    expect(resolved.current!.winners[0].pointAwarded).toBe(false);
    expect(resolved.leaderboard.u1.points).toBe(0);
  });
});

describe("bascule de 10h (D24)", () => {
  it("manche en cours à 10h : le mystère de la veille reste en jeu, puis non trouvé = réponse révélée et nouveau mystère", () => {
    const pool = [TARGET, OTHER];
    let r = playAll(createEmptyGuessState(), { userId: "u1", guess: A, now: at(12, 9, 30) });
    expect(r.state.current!.day).toBe("2026-12-11");
    const target0 = r.state.current!.targetId;

    // 10h30 : un 2e joueur rejoint la manche du mystère de la veille et réduit le temps.
    r = playAll(r.state, { userId: "u2", guess: B, now: at(12, 10, 30), pool });
    expect(r.state.current!.targetId).toBe(target0);
    expect(r.state.current!.rounds).toHaveLength(1);
    expect(r.state.current!.rounds[0].endsAt).toBe(at(12, 13, 0).toISOString()); // restant 5h -> 2h30
    // Le tick de 10h31 ne change rien.
    expect(advanceGuessState(r.state, at(12, 10, 31), pool, (n) => n - 1)).toBe(r.state);

    // 13h01 : non trouvé, jour dépassé : révélation + nouveau mystère aussitôt.
    const next = advanceGuessState(r.state, at(12, 13, 1), pool, (n) => n - 1);
    expect(next.current).toMatchObject({ day: "2026-12-12", rounds: [], winners: [] });
    expect(next.current!.targetId).not.toBe(target0);
    expect(next.previous!.targetId).toBe(target0);
    expect(getPendingAnnouncements(next).map((a) => a.kind)).toEqual(["round", "unsolved"]);
  });

  it("manche en cours à 10h et mystère trouvé : victoire, pas de nouveau mystère annoncé comme non trouvé", () => {
    const pool = [TARGET, OTHER];
    let r = playAll(createEmptyGuessState(), { userId: "u1", guess: TARGET, now: at(12, 9, 30) });
    const next = advanceGuessState(r.state, at(12, 16, 0), pool, (n) => n - 1);
    // Résolu : le jour de jeu a changé (12-11 -> 12-12) mais le mystère est trouvé, le tick tire le nouveau.
    expect(next.previous!.winners).toHaveLength(1);
    expect(getPendingAnnouncements(next).map((a) => a.kind)).toEqual(["round"]);
  });

  it("sans manche en cours à 10h : mystère non trouvé révélé, nouveau mystère tiré par le tick", () => {
    const pool = [TARGET, OTHER];
    let r = playAll(createEmptyGuessState(), { userId: "u1", guess: A, now: at(11, 20, 0) });
    // La manche finit à 2h du matin (le 12) : jour de jeu encore 12-11, rien ne change.
    const atTwo = advanceGuessState(r.state, at(12, 2, 1), pool, (n) => n - 1);
    expect(atTwo.current!.day).toBe("2026-12-11");
    expect(atTwo.current!.rounds[0].resolvedAt).toBeDefined();
    // 10h00 : nouveau mystère.
    const atTen = advanceGuessState(atTwo, at(12, 10, 0), pool, (n) => n - 1);
    expect(atTen.current!.day).toBe("2026-12-12");
    expect(atTen.previous!.day).toBe("2026-12-11");
    expect(getPendingAnnouncements(atTen).map((a) => a.kind)).toEqual(["round", "unsolved"]);
    // Pas de re-tirage à 10h01.
    expect(advanceGuessState(atTen, at(12, 10, 1), pool, (n) => n - 1)).toBe(atTen);
  });

  it("un mystère que personne n'a tenté est remplacé sans rien annoncer", () => {
    const pool = [TARGET, OTHER];
    const s0 = ensureMystery(at(11, 11, 0), pool);
    const next = advanceGuessState(s0, at(12, 10, 0), pool, (n) => n - 1);
    expect(next.current!.day).toBe("2026-12-12");
    expect(getPendingAnnouncements(next)).toEqual([]);
  });

  it("un mystère jamais tiré n'est pas tiré par le tick", () => {
    const empty = createEmptyGuessState();
    expect(advanceGuessState(empty, at(11, 11, 0), [TARGET], pickTarget)).toBe(empty);
  });
});

describe("annonces idempotentes (D25)", () => {
  it("markAnnounced pose le marqueur une fois, la manche n'est plus à annoncer", () => {
    const r = play(createEmptyGuessState(), { userId: "u1", guess: A, now: at(11, 10, 10) });
    const s = advanceGuessState(r.state, at(11, 17, 0), [TARGET], pickTarget);
    const [first] = getPendingAnnouncements(s);
    expect(first).toMatchObject({ kind: "round" });
    const marked = markAnnounced(s, first, at(11, 17, 1));
    expect(marked.current!.rounds[0].announcedAt).toBe(at(11, 17, 1).toISOString());
    expect(getPendingAnnouncements(marked)).toEqual([]);
    expect(markAnnounced(marked, first, at(11, 17, 5))).toBe(marked);
  });

  it("marquer le « non trouvé » du mystère précédent", () => {
    const pool = [TARGET, OTHER];
    let r = playAll(createEmptyGuessState(), { userId: "u1", guess: A, now: at(11, 20, 0) });
    let s = advanceGuessState(r.state, at(12, 10, 0), pool, (n) => n - 1);
    for (const a of getPendingAnnouncements(s)) s = markAnnounced(s, a, at(12, 10, 1));
    expect(getPendingAnnouncements(s)).toEqual([]);
    expect(s.previous!.unsolvedAnnouncedAt).toBe(at(12, 10, 1).toISOString());
  });
});

describe("scénario complet : trois manches", () => {
  it("Gwall, TheQueenJuno et Kévin ; modification de Gwall ; Gwall et Juno trouvent", () => {
    // Manche 1 : le 11 décembre, après 10h.
    let r = playAll(createEmptyGuessState(), { userId: "gwall", name: "Gwall", guess: A, now: at(11, 10, 10) });
    r = playAll(r.state, { userId: "juno", name: "TheQueenJuno", guess: B, now: at(11, 10, 30) });
    r = playAll(r.state, { userId: "kevin", name: "Kévin", guess: C, now: at(11, 10, 45) });
    expect(r.state.current!.rounds[0].endsAt).toBe(at(11, 12, 2, 30).toISOString());

    // Manche 2 : ouverte à 12h10 par Gwall (la 1re est révélée d'abord), qui se ravise ensuite.
    r = playAll(r.state, { userId: "gwall", name: "Gwall", guess: D, now: at(11, 12, 10) });
    expect(r.state.current!.rounds[0].resolvedAt).toBe(at(11, 12, 2, 30).toISOString());
    expect(r.outcome).toMatchObject({ roundNumber: 2, startedRound: true });
    r = playAll(r.state, { userId: "gwall", name: "Gwall", guess: E, now: at(11, 12, 30) });
    expect(r.outcome).toMatchObject({ roundNumber: 2, isNew: false });
    expect(r.state.current!.rounds[1].proposals).toHaveLength(1);
    expect(r.state.current!.rounds[1].proposals[0].pokemonId).toBe(E.id);

    // Manche 3 : ouverte à 18h20 (la 2e finit à 18h10), Gwall et Juno trouvent le mystère (fin 21h25).
    r = playAll(r.state, { userId: "gwall", name: "Gwall", guess: TARGET, now: at(11, 18, 20) });
    expect(r.outcome).toMatchObject({ roundNumber: 3, startedRound: true });
    r = playAll(r.state, { userId: "juno", name: "TheQueenJuno", guess: TARGET, now: at(11, 18, 30) });
    const endsAt = r.state.current!.rounds[2].endsAt;
    expect(endsAt).toBe(at(11, 21, 25).toISOString());

    const done = advanceGuessState(r.state, at(11, 21, 26), [TARGET], pickTarget);
    expect(done.current!.winners.map((w) => w.name).sort()).toEqual(["Gwall", "TheQueenJuno"]);
    expect(done.current!.solvedRound).toBe(3);
    expect(done.leaderboard.gwall).toMatchObject({ points: 1, reachedAt: endsAt, eventGuessCount: 3 });
    expect(done.leaderboard.juno).toMatchObject({ points: 1, reachedAt: endsAt, eventGuessCount: 2 });
    expect(done.leaderboard.kevin).toMatchObject({ points: 0, eventGuessCount: 1 });
    expect(getGuessParticipants(done.leaderboard).sort()).toEqual(["gwall", "juno", "kevin"]);
    expect(rankGuessLeaderboard(done.leaderboard).map((e) => [e.name, e.rank])).toEqual([
      ["Gwall", 1],
      ["TheQueenJuno", 1],
    ]);
    expect(getPendingAnnouncements(done).map((a) => a.kind === "round" && a.round.number)).toEqual([1, 2, 3]);
  });
});

/** Mystère tiré sans proposition (état de départ). */
function ensureMystery(now: Date, pool: GuessPokemon[]): GuessState {
  const r = proposeGuess(createEmptyGuessState(), input({ userId: "x", guess: OTHER, now, pool }));
  const day = r.state.current!;
  // Efface la manche de test : le mystère n'a été tenté par personne.
  return { ...r.state, current: { ...day, rounds: [] } };
}

describe("après l'évènement : ni Noël ni points dans les messages", () => {
  const text = (reply: any) =>
    typeof reply.content === "string" ? reply.content : JSON.stringify(reply.embeds.map((e: any) => e.toJSON()));

  it("proposition enregistrée : éphémère, avec le Pokémon et l'heure de fin, sans mention de points", () => {
    const r = play(createEmptyGuessState(), { userId: "u1", guess: OTHER, now: AFTER });
    const reply = buildOutcomeReply(OTHER, r.outcome, "after") as any;
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.content).toBe(`Proposition enregistrée : **Mon2**. Fin de manche : ${hhmm(r.state.current!.rounds[0].endsAt)}`);
    expect(text(reply)).not.toMatch(/point|pièce|chocolat|classement|Noël|évènement/i);
  });

  it("annonce publique : sans le Pokémon, avec l'heure de fin ; aucune pour une modification", () => {
    let r = play(createEmptyGuessState(), { userId: "u1", name: "TheQueenJuno", guess: OTHER, now: at(10, 9, 10) });
    const text1 = buildParticipationAnnouncement("TheQueenJuno", r.outcome)!;
    expect(text1).toBe("❄️ TheQueenJuno a fait sa proposition pour le Pokémon mystère du jour (/guess) ! Fin de la manche 1 : 15h10");
    expect(text1).not.toContain("Mon2");
    r = play(r.state, { userId: "u1", guess: THIRD, now: at(10, 9, 20) });
    expect(buildParticipationAnnouncement("TheQueenJuno", r.outcome)).toBeNull();
    const after = play(createEmptyGuessState(), { userId: "u1", guess: OTHER, now: AFTER });
    expect(buildParticipationAnnouncement("Bob", after.outcome)!.startsWith("Bob a fait")).toBe(true);
  });

  it("déjà trouvé : sapin pendant l'évènement, plus après", () => {
    let s = play(createEmptyGuessState(), { userId: "u1", guess: TARGET, now: AFTER }).state;
    const later = new Date(AFTER.getTime() + 7 * 60 * MIN);
    const refused = play(s, { userId: "u2", guess: OTHER, now: later }).outcome;
    expect(refused.kind).toBe("already-solved");
    const afterReply = buildOutcomeReply(OTHER, refused, "after") as any;
    expect(afterReply.content.startsWith("Le mystère a déjà été trouvé")).toBe(true);
    expect(afterReply.content).toContain("Nouveau mystère à 10h");
    const duringReply = buildOutcomeReply(OTHER, refused, "during") as any;
    expect(duringReply.content.startsWith("🎄 ")).toBe(true);
  });

  it("déjà proposé : message éphémère avec le numéro de manche", () => {
    const reply = buildOutcomeReply(OTHER, { kind: "already-revealed", roundNumber: 2, pokemonId: 2 }, "during") as any;
    expect(reply.content).toContain("déjà été proposé à la manche 2");
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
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

  it("départage par manches : à score égal, la manche gagnée la première passe devant", () => {
    let s = play(createEmptyGuessState(), { userId: "b", guess: TARGET, now: at(2, 11, 0) }).state;
    s = advanceGuessState(s, at(2, 20, 0), [TARGET], pickTarget);
    s = play(s, { userId: "a", guess: TARGET, now: at(3, 11, 0) }).state; // nouveau mystère le 3
    s = advanceGuessState(s, at(3, 20, 0), [TARGET], pickTarget);
    expect(rankGuessLeaderboard(s.leaderboard).map((e) => [e.userId, e.rank])).toEqual([
      ["b", 1],
      ["a", 2],
    ]);
  });

  it("vrai ex aequo : même score au même instant = même rang, classement de compétition (1, 1, 3)", () => {
    const t1 = "2026-12-05T10:00:00.000Z";
    const ranking = rankGuessLeaderboard({
      zed: { ...entry(2, t1), name: "Zed" },
      amy: { ...entry(2, t1), name: "Amy" },
      cat: { ...entry(1, "2026-12-01T10:00:00.000Z"), name: "Cat" },
      dan: { ...entry(1, "2026-12-02T10:00:00.000Z"), name: "Dan" },
    });
    expect(ranking.map((e) => [e.name, e.rank])).toEqual([
      ["Amy", 1],
      ["Zed", 1],
      ["Cat", 3],
      ["Dan", 4],
    ]);
  });

  it("l'ordre d'affichage d'un ex aequo est stable : nom, puis id", () => {
    const t1 = "2026-12-05T10:00:00.000Z";
    const board = { b: { ...entry(1, t1), name: "Sam" }, a: { ...entry(1, t1), name: "Sam" } };
    expect(rankGuessLeaderboard(board).map((e) => e.userId)).toEqual(["a", "b"]);
    expect(rankGuessLeaderboard({ b: board.b, a: board.a }).map((e) => e.rank)).toEqual([1, 1]);
  });

  it("le podium inclut tous les joueurs de rang 3 ou mieux (plus de 3 en cas d'ex aequo)", () => {
    const t1 = "2026-12-05T10:00:00.000Z";
    const board = {
      a: entry(3, t1),
      b: entry(3, t1),
      c: entry(2, "2026-12-06T10:00:00.000Z"),
      d: entry(2, "2026-12-07T10:00:00.000Z"),
      e: entry(1, "2026-12-08T10:00:00.000Z"),
    };
    expect(getGuessPodium(board).map((e) => [e.userId, e.rank])).toEqual([
      ["a", 1],
      ["b", 1],
      ["c", 3],
    ]);
  });
});

describe("migration de l'ancien état (D30)", () => {
  const legacyLeaderboard = {
    u1: { name: "Ancien", points: 2, reachedAt: "2026-12-02T10:00:00.000Z", eventGuessCount: 4, firstEventGuessAt: "2026-12-01T10:05:00.000Z" },
    u2: { name: "Autre", points: 0, reachedAt: null, eventGuessCount: 1, firstEventGuessAt: "2026-12-02T11:00:00.000Z" },
  };
  const legacy = {
    current: {
      day: "2026-12-03",
      targetId: 1,
      drawnAt: "2026-12-03T09:00:00.000Z",
      solvedBy: null,
      attempts: [{ userId: "u1", name: "Ancien", pokemonId: 2, at: "2026-12-03T09:30:00.000Z" }],
    },
    previous: { day: "2026-12-02", targetId: 7, drawnAt: "2026-12-02T09:00:00.000Z", solvedBy: null, attempts: [] },
    drawnIds: [7, 1],
    lastGuessAt: { u1: "2026-12-03T09:30:00.000Z" },
    leaderboard: legacyLeaderboard,
  };
  const guildId = `test-guess-legacy-${process.pid}-${Date.now()}`;
  afterAll(async () => {
    await rm(guildDir(guildId), { recursive: true, force: true });
  });

  it("charge l'ancien JSON sans perte : classement intact, rounds vide, champs hérités gardés", async () => {
    await mkdir(guildDir(guildId), { recursive: true });
    await writeFile(guessStateDb(guildId), JSON.stringify(legacy));
    const state = await loadGuessState(guildId);
    expect(state.leaderboard).toEqual(legacyLeaderboard);
    expect(state.drawnIds).toEqual([7, 1]);
    expect(state.current).toMatchObject({ day: "2026-12-03", targetId: 1, rounds: [], winners: [] });
    expect(state.current!.attempts).toHaveLength(1);
    expect(state.lastGuessAt).toEqual(legacy.lastGuessAt);
    // Le mystère de la veille avait déjà été révélé par l'ancien jeu : rien à re-annoncer.
    expect(getPendingAnnouncements(state)).toEqual([]);
  });

  it("solvedBy ancien : le joueur devient gagnant, mystère considéré résolu", () => {
    const solved = normalizeGuessState({
      ...legacy,
      current: { ...legacy.current, solvedBy: { userId: "u1", name: "Ancien", at: "2026-12-03T09:30:00.000Z", pointAwarded: true } },
    });
    expect(solved.current!.winners).toEqual([{ userId: "u1", name: "Ancien", pointAwarded: true }]);
    expect(solved.current!.solvedAt).toBe("2026-12-03T09:30:00.000Z");
    const r = play(solved, { userId: "u3", guess: OTHER, now: at(3, 12, 0) });
    expect(r.outcome.kind).toBe("already-solved");
  });

  it("mystère ancien non trouvé : annoncé par le tick au changement de jour, essais publics déjà refusés", () => {
    const state = normalizeGuessState(legacy);
    // Un Pokémon déjà essayé publiquement est refusé, sans numéro de manche.
    const refused = playAll(state, { userId: "u3", guess: A, now: at(3, 12, 0) });
    expect(refused.outcome).toEqual({ kind: "already-revealed", roundNumber: null, pokemonId: A.id });
    // Le lendemain à 10h : nouveau mystère, l'ancien est annoncé comme non trouvé.
    const next = advanceGuessState(state, at(4, 10, 0), [TARGET, OTHER], (n) => n - 1);
    expect(getPendingAnnouncements(next).map((a) => a.kind)).toEqual(["unsolved"]);
    expect(next.leaderboard).toEqual(legacyLeaderboard);
  });

  it("une première proposition sur un ancien état ouvre la manche 1 du mystère en cours", () => {
    const r = playAll(normalizeGuessState(legacy), { userId: "u4", guess: B, now: at(3, 12, 0) });
    expect(r.outcome).toMatchObject({ kind: "proposed", roundNumber: 1, startedRound: true });
    expect(r.state.leaderboard.u1).toEqual(legacyLeaderboard.u1);
  });

  it("état vide ou fichier minimal : valeurs par défaut", () => {
    expect(normalizeGuessState({})).toEqual(createEmptyGuessState());
    expect(normalizeGuessState(undefined)).toEqual(createEmptyGuessState());
  });
});

describe("état par serveur", () => {
  const guildId = `test-guess-${process.pid}-${Date.now()}`;
  afterAll(async () => {
    await rm(guildDir(guildId), { recursive: true, force: true });
  });

  it("deux propositions simultanées : les deux sont enregistrées, une seule ouvre la manche et le temps est divisé", async () => {
    const target = getGuessPokemon(25)!;
    const realLookup = (id: number) => getGuessPokemon(id);
    const run = (userId: string, id: number) =>
      updateGuessState(guildId, (state) => {
        const r = proposeGuess(state, {
          userId,
          name: userId,
          guess: getGuessPokemon(id)!,
          now: DURING,
          pool: [target],
          lookup: realLookup,
        });
        return { state: r.state, result: r.outcome.kind === "proposed" ? r.outcome.startedRound : null };
      });
    const results = await Promise.all([run("u1", 1), run("u2", 4)]);
    expect(results.sort()).toEqual([false, true]);
    const saved = await loadGuessState(guildId);
    const round = saved.current!.rounds[0];
    expect(round.proposals).toHaveLength(2);
    expect(new Date(round.endsAt).getTime()).toBe(DURING.getTime() + 3 * 60 * MIN);
    expect(saved.leaderboard.u1.eventGuessCount).toBe(1);
    expect(saved.leaderboard.u2.eventGuessCount).toBe(1);
  });
});
