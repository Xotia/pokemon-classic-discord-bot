import { randomInt } from "node:crypto";
import { CHRISTMAS_EVENT_START, isChristmasEventActive } from "../christmasEvent/christmasEventConfig";
import { GuessPokemon } from "./guessData";

/** D20 : durée d'une manche, à partir de la première proposition. */
export const GUESS_ROUND_DURATION_MS = 6 * 60 * 60 * 1000;

/** Répétition (`CHRISTMAS_EVENT_DEBUG=1`) : manche de 2 minutes. */
export const GUESS_DEBUG_ROUND_DURATION_MS = 2 * 60 * 1000;

/** Durée de manche en vigueur : 6 h, ou 2 min en répétition. */
export function getGuessRoundDurationMs(): number {
  return process.env.CHRISTMAS_EVENT_DEBUG === "1" ? GUESS_DEBUG_ROUND_DURATION_MS : GUESS_ROUND_DURATION_MS;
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

/** Ancien format (avant les manches) : un essai public. Lu seulement, plus écrit. */
export interface GuessAttempt {
  userId: string;
  name: string;
  pokemonId: number;
  /** ISO. */
  at: string;
}

/** Ancien format : le gagnant unique. Lu seulement, converti en `winners`. */
export interface GuessSolve {
  userId: string;
  name: string;
  /** ISO. */
  at: string;
  pointAwarded: boolean;
}

/** Proposition d'un joueur dans une manche : seule la dernière est révélée. */
export interface GuessProposal {
  userId: string;
  name: string;
  pokemonId: number;
  /** ISO de la première proposition du joueur dans la manche (ordre d'affichage). */
  firstAt: string;
  /** ISO de la dernière modification. */
  at: string;
}

export interface GuessRound {
  /** Numéro de la manche dans le mystère, à partir de 1. */
  number: number;
  /** ISO. */
  startedAt: string;
  /** ISO : fin prévue, réduite par chaque nouveau participant. */
  endsAt: string;
  proposals: GuessProposal[];
  /** ISO : manche résolue (= `endsAt`). Les propositions sont alors révélées. */
  resolvedAt?: string;
  /** ISO : la révélation a été postée dans le salon. */
  announcedAt?: string;
}

export interface GuessWinner {
  userId: string;
  name: string;
  /** Faux hors évènement (D9) : trouvé sans pièce. */
  pointAwarded: boolean;
}

export interface GuessDay {
  /** Jour de jeu de Paris (`AAAA-MM-JJ`) du tirage. */
  day: string;
  targetId: number;
  /** ISO. */
  drawnAt: string;
  rounds: GuessRound[];
  /** Tous les joueurs qui ont trouvé à la manche gagnante ; vide tant que non trouvé. */
  winners: GuessWinner[];
  /** ISO de la résolution de la manche gagnante. */
  solvedAt?: string;
  solvedRound?: number;
  /** ISO : « personne n'a trouvé » annoncé (ou rien à annoncer). */
  unsolvedAnnouncedAt?: string;
  /** Ancien format, conservé tel quel à la lecture (D30). */
  solvedBy?: GuessSolve | null;
  attempts?: GuessAttempt[];
}

export interface GuessLeaderboardEntry {
  name: string;
  points: number;
  /** ISO de l'instant où le joueur a atteint son score actuel (D8), `null` à 0 point. */
  reachedAt: string | null;
  /** Manches jouées pendant l'évènement (participants du podium, D13). */
  eventGuessCount: number;
  /** ISO de la première proposition pendant l'évènement. */
  firstEventGuessAt: string | null;
}

export interface GuessState {
  current: GuessDay | null;
  /** Mystère précédent, gardé le temps d'annoncer ses manches et le « non trouvé ». */
  previous: GuessDay | null;
  /** Ids déjà tirés, pour ne pas reproposer un mystère avant d'avoir fait le tour. */
  drawnIds: number[];
  /** Ancien format (cooldown supprimé) : conservé tel quel, plus utilisé. */
  lastGuessAt?: Record<string, string>;
  leaderboard: Record<string, GuessLeaderboardEntry>;
}

export function createEmptyGuessState(): GuessState {
  return { current: null, previous: null, drawnIds: [], leaderboard: {} };
}

/**
 * Lit un état JSON, ancien format compris (D30) : `rounds` absent devient `[]`,
 * `solvedBy` devient un gagnant de `winners`, un `previous` non trouvé est
 * considéré déjà annoncé (l'ancien jeu l'avait révélé). Le classement et les
 * champs hérités (`attempts`, `solvedBy`, `lastGuessAt`) sont gardés tels quels.
 */
export function normalizeGuessState(raw: unknown): GuessState {
  const input = (raw ?? {}) as Partial<GuessState>;
  const normalizeDay = (day: GuessDay | null | undefined, isPrevious: boolean): GuessDay | null => {
    if (!day) return null;
    const solvedBy = day.solvedBy ?? null;
    return {
      ...day,
      rounds: day.rounds ?? [],
      winners:
        day.winners ??
        (solvedBy ? [{ userId: solvedBy.userId, name: solvedBy.name, pointAwarded: solvedBy.pointAwarded }] : []),
      solvedAt: day.solvedAt ?? solvedBy?.at,
      // Seul un `previous` de l'ancien format (sans `rounds`) est tenu pour déjà annoncé.
      unsolvedAnnouncedAt: day.unsolvedAnnouncedAt ?? (isPrevious && !day.rounds ? day.drawnAt : undefined),
    };
  };
  return {
    ...createEmptyGuessState(),
    ...input,
    current: normalizeDay(input.current, false),
    previous: normalizeDay(input.previous, true),
    drawnIds: input.drawnIds ?? [],
    leaderboard: input.leaderboard ?? {},
  };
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
const parisClockFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * Heure de Paris au format `HHhMM` (ex. `12h20`), arrondie à la minute
 * supérieure : le scheduler révèle à la première minute pleine qui suit la fin.
 */
export function formatParisTime(iso: string | Date): string {
  const ms = (iso instanceof Date ? iso : new Date(iso)).getTime();
  const rounded = new Date(Math.ceil(ms / 60000) * 60000);
  return parisClockFormat.format(rounded).replace(":", "h");
}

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
// Manches : résolution et changement de mystère (D20 à D27)
// ---------------------------------------------------------------------------

/** Manche en cours (non résolue) du mystère, s'il y en a une. */
export function getOpenRound(day: GuessDay): GuessRound | null {
  const last = day.rounds[day.rounds.length - 1];
  return last && !last.resolvedAt ? last : null;
}

/** Tire un nouveau mystère : l'ancien devient `previous`. */
function openNewMystery(
  state: GuessState,
  now: Date,
  pool: GuessPokemon[],
  random: RandomIndex = secureRandomIndex,
): GuessState {
  const { targetId, drawnIds } = drawTarget(pool, state.drawnIds, random);
  let previous = state.current;
  // D26 : un mystère que personne n'a tenté n'a rien à révéler.
  if (previous && previous.winners.length === 0 && !previous.unsolvedAnnouncedAt) {
    const anyTry = previous.rounds.length > 0 || (previous.attempts?.length ?? 0) > 0;
    if (!anyTry) previous = { ...previous, unsolvedAnnouncedAt: now.toISOString() };
  }
  return {
    ...state,
    previous,
    drawnIds,
    current: { day: guessDayKey(now), targetId, drawnAt: now.toISOString(), rounds: [], winners: [] },
  };
}

/**
 * Résout une manche échue : tous ceux dont la proposition finale est correcte
 * gagnent, au même instant (`endsAt`, D28). Le point n'est donné que pendant
 * l'évènement, jugé à l'instant de la révélation (D9).
 */
function resolveRound(state: GuessState, round: GuessRound): GuessState {
  const day = state.current!;
  const resolvedAt = round.endsAt;
  const phase = getGuessPhase(new Date(resolvedAt));
  const correct = round.proposals.filter((p) => p.pokemonId === day.targetId);
  const winners: GuessWinner[] = correct.map((p) => ({
    userId: p.userId,
    name: p.name,
    pointAwarded: phase === "during",
  }));

  const leaderboard = { ...state.leaderboard };
  for (const w of winners) {
    if (!w.pointAwarded) continue;
    const entry = leaderboard[w.userId] ?? {
      name: w.name,
      points: 0,
      reachedAt: null,
      eventGuessCount: 0,
      firstEventGuessAt: null,
    };
    leaderboard[w.userId] = { ...entry, name: w.name, points: entry.points + 1, reachedAt: resolvedAt };
  }

  const rounds = day.rounds.map((r) => (r.number === round.number ? { ...r, resolvedAt } : r));
  const solved = winners.length > 0;
  return {
    ...state,
    leaderboard,
    current: {
      ...day,
      rounds,
      winners: solved ? winners : day.winners,
      solvedAt: solved ? resolvedAt : day.solvedAt,
      solvedRound: solved ? round.number : day.solvedRound,
    },
  };
}

/**
 * Fait avancer l'état dans le temps, sans rien proposer : résout la manche
 * échue, puis tire un nouveau mystère si le jour de jeu a changé ET qu'aucune
 * manche n'est en cours (D24 : une manche en cours passe la bascule de 10h).
 * Renvoie `state` lui-même s'il n'y a rien à faire. Sans mystère, ne tire rien.
 */
export function advanceGuessState(
  state: GuessState,
  now: Date,
  pool: GuessPokemon[],
  random?: RandomIndex,
): GuessState {
  if (!state.current) return state;
  let next = state;
  const open = getOpenRound(state.current);
  if (open && new Date(open.endsAt).getTime() <= now.getTime()) next = resolveRound(next, open);
  const day = next.current!;
  if (!getOpenRound(day) && day.day !== guessDayKey(now)) next = openNewMystery(next, now, pool, random);
  return next;
}

// ---------------------------------------------------------------------------
// Une proposition
// ---------------------------------------------------------------------------

export interface ProposeGuessInput {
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
  /** Pokémon déjà révélé par une manche du mystère ; `roundNumber` nul pour un ancien essai public. */
  | { kind: "already-revealed"; roundNumber: number | null; pokemonId: number }
  | {
      kind: "proposed";
      roundNumber: number;
      /** Première proposition du joueur dans la manche (sinon : modification). */
      isNew: boolean;
      /** Cette proposition a ouvert la manche. */
      startedRound: boolean;
      /** ISO : fin prévue de la manche, après réduction éventuelle. */
      endsAt: string;
      phase: GuessPhase;
    };

/**
 * Enregistre la proposition d'un joueur. Pur : renvoie le nouvel état à
 * enregistrer (identique à l'entrée si rien ne change) et le résultat.
 *
 * - La manche échue est d'abord résolue : une proposition arrivée après `endsAt`
 *   ouvre la manche suivante (D27).
 * - Première proposition sans manche : ouvre la manche (fin = maintenant + durée).
 * - Nouveau joueur dans la manche : divise par deux le temps restant (D21).
 * - Le même joueur peut changer sa proposition sans limite ni effet sur le minuteur (D22).
 * - Rien n'est révélé avant `endsAt` : la proposition vit seulement dans `rounds`.
 */
export function proposeGuess(
  state: GuessState,
  input: ProposeGuessInput,
): { state: GuessState; outcome: GuessOutcome } {
  const { userId, name, guess, now, pool, lookup } = input;
  const phase = getGuessPhase(now);
  if (phase === "before") return { state, outcome: { kind: "not-started" } };

  // Le changement de mystère et la résolution s'enregistrent même si la proposition est refusée.
  const rolled = state.current
    ? advanceGuessState(state, now, pool, input.random)
    : openNewMystery(state, now, pool, input.random);
  const day = rolled.current!;
  const target = lookup(day.targetId);
  if (!target) throw new Error(`/guess : mystère ${day.targetId} absent des données`);

  if (day.winners.length > 0) {
    return { state: rolled, outcome: { kind: "already-solved", day, target } };
  }

  const revealedRound = day.rounds.find((r) => r.resolvedAt && r.proposals.some((p) => p.pokemonId === guess.id));
  if (revealedRound) {
    return {
      state: rolled,
      outcome: { kind: "already-revealed", roundNumber: revealedRound.number, pokemonId: guess.id },
    };
  }
  if (day.attempts?.some((a) => a.pokemonId === guess.id)) {
    return { state: rolled, outcome: { kind: "already-revealed", roundNumber: null, pokemonId: guess.id } };
  }

  const at = now.toISOString();
  const open = getOpenRound(day);
  let round: GuessRound;
  let rounds: GuessRound[];
  let isNew: boolean;
  if (!open) {
    round = {
      number: day.rounds.length + 1,
      startedAt: at,
      endsAt: new Date(now.getTime() + getGuessRoundDurationMs()).toISOString(),
      proposals: [{ userId, name, pokemonId: guess.id, firstAt: at, at }],
    };
    rounds = [...day.rounds, round];
    isNew = true;
  } else {
    const index = open.proposals.findIndex((p) => p.userId === userId);
    if (index < 0) {
      const remaining = new Date(open.endsAt).getTime() - now.getTime();
      round = {
        ...open,
        endsAt: new Date(now.getTime() + Math.floor(remaining / 2)).toISOString(),
        proposals: [...open.proposals, { userId, name, pokemonId: guess.id, firstAt: at, at }],
      };
      isNew = true;
    } else {
      const proposals = open.proposals.map((p, i) => (i === index ? { ...p, name, pokemonId: guess.id, at } : p));
      round = { ...open, proposals };
      isNew = false;
    }
    rounds = [...day.rounds.slice(0, -1), round];
  }

  const leaderboard = { ...rolled.leaderboard };
  if (isNew && (leaderboard[userId] || phase === "during")) {
    const entry: GuessLeaderboardEntry = {
      ...(leaderboard[userId] ?? { points: 0, reachedAt: null, eventGuessCount: 0, firstEventGuessAt: null }),
      name,
    };
    // D29 : la participation compte une fois par manche, pas par modification.
    if (phase === "during") {
      entry.eventGuessCount += 1;
      entry.firstEventGuessAt ??= at;
    }
    leaderboard[userId] = entry;
  }

  return {
    state: { ...rolled, current: { ...day, rounds }, leaderboard },
    outcome: {
      kind: "proposed",
      roundNumber: round.number,
      isNew,
      startedRound: !open,
      endsAt: round.endsAt,
      phase,
    },
  };
}

// ---------------------------------------------------------------------------
// Annonces à poster dans le salon (D25)
// ---------------------------------------------------------------------------

export type GuessAnnouncement =
  | { kind: "round"; day: GuessDay; round: GuessRound }
  /** Mystère non trouvé, remplacé par le suivant. */
  | { kind: "unsolved"; day: GuessDay };

/**
 * Annonces à poster, dans l'ordre : manches résolues pas encore annoncées, puis
 * le « personne n'a trouvé » d'un mystère clos. Pur ; le marqueur est posé par
 * `markAnnounced` une fois l'envoi réussi.
 */
export function getPendingAnnouncements(state: GuessState): GuessAnnouncement[] {
  const result: GuessAnnouncement[] = [];
  for (const [day, concluded] of [
    [state.previous, true],
    [state.current, false],
  ] as const) {
    if (!day) continue;
    for (const round of day.rounds) {
      if (round.resolvedAt && !round.announcedAt) result.push({ kind: "round", day, round });
    }
    if (concluded && day.winners.length === 0 && !day.unsolvedAnnouncedAt) result.push({ kind: "unsolved", day });
  }
  return result;
}

/** Pose le marqueur d'annonce. Idempotent : renvoie `state` s'il est déjà posé ou si le jour a disparu. */
export function markAnnounced(state: GuessState, announcement: GuessAnnouncement, at: Date): GuessState {
  const iso = at.toISOString();
  const mark = (day: GuessDay | null): GuessDay | null => {
    if (!day || day.day !== announcement.day.day) return day;
    if (announcement.kind === "unsolved") {
      return day.unsolvedAnnouncedAt ? day : { ...day, unsolvedAnnouncedAt: iso };
    }
    const number = announcement.round.number;
    if (day.rounds.every((r) => r.number !== number || r.announcedAt)) return day;
    return { ...day, rounds: day.rounds.map((r) => (r.number === number ? { ...r, announcedAt: iso } : r)) };
  };
  const previous = mark(state.previous);
  const current = mark(state.current);
  if (previous === state.previous && current === state.current) return state;
  return { ...state, previous, current };
}

// ---------------------------------------------------------------------------
// Classement (D8, D23) : API pour le podium de l'étape 8
// ---------------------------------------------------------------------------

export interface RankedGuessEntry extends GuessLeaderboardEntry {
  userId: string;
  /** Rang de compétition (1, 1, 3) : même score au même instant = même rang. */
  rank: number;
}

/**
 * Joueurs avec au moins 1 point, par points décroissants, puis par
 * `reachedAt` croissant (le premier à atteindre le score passe devant, D8).
 * Les co-gagnants d'une même manche ont le même `reachedAt` : vrai ex aequo,
 * même rang, classement de compétition (D23). Ordre d'affichage stable : nom, puis id.
 */
export function rankGuessLeaderboard(
  leaderboard: Record<string, GuessLeaderboardEntry>,
): RankedGuessEntry[] {
  const sorted = Object.entries(leaderboard)
    .filter(([, e]) => e.points > 0)
    .map(([userId, e]) => ({ userId, ...e }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        (a.reachedAt ?? "").localeCompare(b.reachedAt ?? "") ||
        a.name.localeCompare(b.name) ||
        a.userId.localeCompare(b.userId),
    );
  let rank = 0;
  return sorted.map((e, i) => {
    const prev = sorted[i - 1];
    if (!prev || prev.points !== e.points || prev.reachedAt !== e.reachedAt) rank = i + 1;
    return { ...e, rank };
  });
}

/** Tous les joueurs de rang `maxRank` ou mieux (3 par défaut, D11) : plus de 3 en cas d'ex aequo. */
export function getGuessPodium(
  leaderboard: Record<string, GuessLeaderboardEntry>,
  maxRank = 3,
): RankedGuessEntry[] {
  return rankGuessLeaderboard(leaderboard).filter((e) => e.rank <= maxRank);
}

/** Ids des joueurs ayant participé à au moins une manche pendant l'évènement (D11, D13). */
export function getGuessParticipants(leaderboard: Record<string, GuessLeaderboardEntry>): string[] {
  return Object.entries(leaderboard)
    .filter(([, e]) => e.eventGuessCount > 0)
    .map(([userId]) => userId);
}
