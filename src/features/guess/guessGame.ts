import { randomInt } from "node:crypto";
import { CHRISTMAS_EVENT_START, isChristmasEventActive } from "../christmasEvent/christmasEventConfig";
import { GuessPokemon } from "./guessData";

/** D5 : délai entre deux essais d'un même joueur. */
export const GUESS_COOLDOWN_MS = 20 * 60 * 1000;

/** Répétition (`CHRISTMAS_EVENT_DEBUG=1`) : 10 s entre deux essais. */
export const GUESS_DEBUG_COOLDOWN_MS = 10 * 1000;

/** Cooldown en vigueur : 20 min, ou 10 s en répétition. */
export function getGuessCooldownMs(): number {
  return process.env.CHRISTMAS_EVENT_DEBUG === "1" ? GUESS_DEBUG_COOLDOWN_MS : GUESS_COOLDOWN_MS;
}

export type EqualityHint = "equal" | "different";
/** Position du Pokémon mystère par rapport à l'essai : `higher` = le mystère est plus grand / plus lourd. */
export type SizeHint = "equal" | "higher" | "lower";

export interface GuessComparison {
  type1: EqualityHint;
  type2: EqualityHint;
  generation: EqualityHint;
  habitat: EqualityHint;
  color: EqualityHint;
  evolutionStage: EqualityHint;
  height: SizeHint;
  weight: SizeHint;
}

export interface GuessAttempt {
  userId: string;
  name: string;
  pokemonId: number;
  /** ISO. */
  at: string;
}

export interface GuessSolve {
  userId: string;
  name: string;
  /** ISO. */
  at: string;
  pointAwarded: boolean;
}

export interface GuessDay {
  /** Jour de Paris, `AAAA-MM-JJ`. */
  day: string;
  targetId: number;
  /** ISO. */
  drawnAt: string;
  solvedBy: GuessSolve | null;
  attempts: GuessAttempt[];
}

export interface GuessLeaderboardEntry {
  name: string;
  points: number;
  /** ISO de l'instant où le joueur a atteint son score actuel (D8), `null` à 0 point. */
  reachedAt: string | null;
  /** Essais faits pendant l'évènement (participants du podium, D13). */
  eventGuessCount: number;
  /** ISO du premier essai pendant l'évènement. */
  firstEventGuessAt: string | null;
}

export interface GuessState {
  current: GuessDay | null;
  /** Jour précédent, gardé pour annoncer le mystère non trouvé. */
  previous: GuessDay | null;
  /** Ids déjà tirés, pour ne pas reproposer un mystère avant d'avoir fait le tour. */
  drawnIds: number[];
  /** Dernier essai de chaque joueur (ISO), pour le cooldown. */
  lastGuessAt: Record<string, string>;
  leaderboard: Record<string, GuessLeaderboardEntry>;
}

export function createEmptyGuessState(): GuessState {
  return { current: null, previous: null, drawnIds: [], lastGuessAt: {}, leaderboard: {} };
}

// ---------------------------------------------------------------------------
// Comparaison (D6)
// ---------------------------------------------------------------------------

function eq<T>(a: T, b: T): EqualityHint {
  return a === b ? "equal" : "different";
}

function size(guess: number, target: number): SizeHint {
  if (target === guess) return "equal";
  return target > guess ? "higher" : "lower";
}

/** Compare un essai au mystère. Un type 2 absent des deux côtés compte comme égal. */
export function compareGuess(guess: GuessPokemon, target: GuessPokemon): GuessComparison {
  return {
    type1: eq(guess.types[0], target.types[0]),
    type2: eq(guess.types[1] ?? null, target.types[1] ?? null),
    generation: eq(guess.generation, target.generation),
    habitat: eq(guess.habitat, target.habitat),
    color: eq(guess.color, target.color),
    evolutionStage: eq(guess.evolutionStage, target.evolutionStage),
    height: size(guess.heightM, target.heightM),
    weight: size(guess.weightKg, target.weightKg),
  };
}

// ---------------------------------------------------------------------------
// Jour de Paris et tirage quotidien
// ---------------------------------------------------------------------------

const parisDayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Jour calendaire de Paris (`AAAA-MM-JJ`) de l'instant donné : change à minuit, heure de Paris. */
export function parisDayKey(now: Date): string {
  return parisDayFormat.format(now);
}

/** Heure de Paris à laquelle un nouveau mystère est tiré chaque matin. */
export const GUESS_DAY_START_HOUR = 10;

/** Ouverture de /guess : 1er décembre à 10h, heure de Paris (UTC+1 en décembre). */
export const GUESS_START = new Date("2026-12-01T09:00:00Z");

const parisHourFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" });

/**
 * Jour de jeu de /guess (`AAAA-MM-JJ`) : il commence à 10h, heure de Paris.
 * Entre minuit et 10h, on est encore dans le jour de jeu de la veille.
 */
export function guessDayKey(now: Date): string {
  const calendarDay = parisDayKey(now);
  if (Number(parisHourFormat.format(now)) >= GUESS_DAY_START_HOUR) return calendarDay;
  const [y, m, d] = calendarDay.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

export type RandomIndex = (maxExclusive: number) => number;

/** Hasard cryptographique : le mystère n'est dérivé d'aucune graine lisible dans le code. */
export const secureRandomIndex: RandomIndex = (max) => randomInt(max);

/**
 * Tire un mystère dans `pool`, en évitant les ids déjà tirés tant qu'il en reste.
 * Renvoie l'id tiré et l'historique mis à jour.
 */
export function drawTarget(
  pool: GuessPokemon[],
  drawnIds: number[],
  random: RandomIndex = secureRandomIndex,
): { targetId: number; drawnIds: number[] } {
  if (pool.length === 0) throw new Error("/guess : aucun Pokémon tirable");
  const drawn = new Set(drawnIds);
  let candidates = pool.filter((p) => !drawn.has(p.id));
  let history = drawnIds;
  if (candidates.length === 0) {
    candidates = pool;
    history = [];
  }
  const target = candidates[random(candidates.length)];
  return { targetId: target.id, drawnIds: [...history, target.id] };
}

/**
 * Garantit un mystère pour le jour de `now` : si le jour stocké est passé, il
 * devient `previous` et un nouveau mystère est tiré. Ne modifie pas `state`.
 */
export function ensureDailyTarget(
  state: GuessState,
  now: Date,
  pool: GuessPokemon[],
  random: RandomIndex = secureRandomIndex,
): GuessState {
  const day = guessDayKey(now);
  if (state.current?.day === day) return state;
  const { targetId, drawnIds } = drawTarget(pool, state.drawnIds, random);
  return {
    ...state,
    previous: state.current,
    drawnIds,
    current: { day, targetId, drawnAt: now.toISOString(), solvedBy: null, attempts: [] },
  };
}

// ---------------------------------------------------------------------------
// Phase de l'évènement (D2, D9)
// ---------------------------------------------------------------------------

export type GuessPhase = "before" | "during" | "after";

/**
 * `before` jusqu'au 1er décembre 10h (sauf en répétition), `during` jusqu'à la
 * fin de l'évènement (25 décembre 23h59:59), `after` ensuite.
 */
export function getGuessPhase(now: Date): GuessPhase {
  if (isChristmasEventActive(now)) {
    const debug = process.env.CHRISTMAS_EVENT_DEBUG === "1";
    return !debug && now < GUESS_START ? "before" : "during";
  }
  return now < CHRISTMAS_EVENT_START ? "before" : "after";
}

// ---------------------------------------------------------------------------
// Un essai
// ---------------------------------------------------------------------------

export interface PlayGuessInput {
  userId: string;
  name: string;
  guess: GuessPokemon;
  now: Date;
  pool: GuessPokemon[];
  /** Résout le mystère tiré. */
  lookup: (id: number) => GuessPokemon | undefined;
  random?: RandomIndex;
}

export type GuessOutcome =
  | { kind: "not-started" }
  | { kind: "already-solved"; day: GuessDay; target: GuessPokemon }
  | { kind: "cooldown"; remainingMs: number }
  | {
      kind: "wrong";
      day: GuessDay;
      comparison: GuessComparison;
      phase: GuessPhase;
      previous: GuessDay | null;
    }
  | {
      kind: "correct";
      day: GuessDay;
      target: GuessPokemon;
      pointAwarded: boolean;
      newScore: number;
      previous: GuessDay | null;
    };

/**
 * Joue un essai. Pur : renvoie le nouvel état à enregistrer (identique à
 * l'entrée si l'essai est refusé) et le résultat à afficher.
 *
 * Ordre des refus : évènement pas commencé, mystère du jour déjà trouvé (le
 * cooldown n'est pas consommé), puis cooldown.
 */
export function playGuess(
  state: GuessState,
  input: PlayGuessInput,
): { state: GuessState; outcome: GuessOutcome } {
  const { userId, name, guess, now, pool, lookup } = input;
  const phase = getGuessPhase(now);
  if (phase === "before") return { state, outcome: { kind: "not-started" } };

  const rolled = ensureDailyTarget(state, now, pool, input.random);
  const day = rolled.current!;
  const target = lookup(day.targetId);
  if (!target) throw new Error(`/guess : mystère ${day.targetId} absent des données`);
  // Le changement de jour s'enregistre même si l'essai est refusé. Le premier
  // essai du jour rappelle le mystère de la veille.
  const previousForDisplay = day.attempts.length === 0 ? rolled.previous : null;

  if (day.solvedBy) {
    return { state: rolled, outcome: { kind: "already-solved", day, target } };
  }

  const last = rolled.lastGuessAt[userId];
  if (last) {
    const elapsed = now.getTime() - new Date(last).getTime();
    const cooldownMs = getGuessCooldownMs();
    if (elapsed < cooldownMs) {
      return { state: rolled, outcome: { kind: "cooldown", remainingMs: cooldownMs - elapsed } };
    }
  }

  const at = now.toISOString();
  const attempts = [...day.attempts, { userId, name, pokemonId: guess.id, at }];
  const leaderboard = { ...rolled.leaderboard };
  const entry: GuessLeaderboardEntry = {
    ...(leaderboard[userId] ?? {
      points: 0,
      reachedAt: null,
      eventGuessCount: 0,
      firstEventGuessAt: null,
    }),
    name,
  };
  if (phase === "during") {
    entry.eventGuessCount += 1;
    entry.firstEventGuessAt ??= at;
  }

  const correct = guess.id === target.id;
  const pointAwarded = correct && phase === "during";
  if (pointAwarded) {
    entry.points += 1;
    entry.reachedAt = at;
  }
  // Un joueur qui n'a jamais joué pendant l'évènement n'entre pas au classement.
  if (leaderboard[userId] || phase === "during") leaderboard[userId] = entry;

  const newDay: GuessDay = {
    ...day,
    attempts,
    solvedBy: correct ? { userId, name, at, pointAwarded } : null,
  };
  const next: GuessState = {
    ...rolled,
    current: newDay,
    lastGuessAt: { ...rolled.lastGuessAt, [userId]: at },
    leaderboard,
  };

  if (correct) {
    return {
      state: next,
      outcome: {
        kind: "correct",
        day: newDay,
        target,
        pointAwarded,
        newScore: entry.points,
        previous: previousForDisplay,
      },
    };
  }
  return {
    state: next,
    outcome: {
      kind: "wrong",
      day: newDay,
      comparison: compareGuess(guess, target),
      phase,
      previous: previousForDisplay,
    },
  };
}

// ---------------------------------------------------------------------------
// Classement (D8) : API pour le podium de l'étape 8
// ---------------------------------------------------------------------------

export interface RankedGuessEntry extends GuessLeaderboardEntry {
  userId: string;
  /** Rang unique : le départage D8 ne laisse pas d'ex aequo. */
  rank: number;
}

/**
 * Joueurs avec au moins 1 point, par points décroissants, puis par
 * `reachedAt` croissant (le premier à atteindre le score passe devant, D8).
 */
export function rankGuessLeaderboard(
  leaderboard: Record<string, GuessLeaderboardEntry>,
): RankedGuessEntry[] {
  return Object.entries(leaderboard)
    .filter(([, e]) => e.points > 0)
    .map(([userId, e]) => ({ userId, ...e }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        (a.reachedAt ?? "").localeCompare(b.reachedAt ?? "") ||
        a.userId.localeCompare(b.userId),
    )
    .map((e, i) => ({ ...e, rank: i + 1 }));
}

/** Les `size` premiers du classement (3 par défaut, D11). */
export function getGuessPodium(
  leaderboard: Record<string, GuessLeaderboardEntry>,
  size = 3,
): RankedGuessEntry[] {
  return rankGuessLeaderboard(leaderboard).slice(0, size);
}

/** Ids des joueurs ayant fait au moins un essai pendant l'évènement (D11, D13). */
export function getGuessParticipants(leaderboard: Record<string, GuessLeaderboardEntry>): string[] {
  return Object.entries(leaderboard)
    .filter(([, e]) => e.eventGuessCount > 0)
    .map(([userId]) => userId);
}
