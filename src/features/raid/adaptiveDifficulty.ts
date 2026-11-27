import { RAID_DIFFICULTY_SETTINGS as S } from "../../config/raidDifficultySettings";

/** Les 5 axes comparés lors d'un raid (les PV ne comptent pas). */
const COMPARED_STATS = ["attack", "specialAttack", "defense", "specialDefense", "speed"] as const;

export type ZoneType = "next" | "available";

/** Une résolution passée, conservée pour l'analyse et le débogage. */
export type DifficultyHistoryEntry = {
  raidId: string;
  resolvedAt: string;
  difficulty: number;
  participants: number;
  success: boolean;
  /** min des 5 axes de teamStats / stat du boss affrontée. 0 pour un raid vide. */
  ratio: number;
};

export type RaidDifficultyState = {
  /** N_attendu : EMA du nombre d'inscrits. */
  expectedRegistrants: number;
  /** P : puissance par joueur, en « difficulté tenable par joueur ». */
  powerPerPlayer: number;
  /** T : pression. */
  pressure: number;
  history: DifficultyHistoryEntry[];
};

/** Ce que updateDifficultyState retient d'un raid résolu. */
export type RaidObservation = DifficultyHistoryEntry;

type StatsLike = Partial<Record<string, number>>;

export function createDefaultDifficultyState(): RaidDifficultyState {
  return {
    expectedRegistrants: S.defaultExpectedRegistrants,
    powerPerPlayer: S.defaultPowerPerPlayer,
    pressure: S.defaultPressure,
    history: [],
  };
}

function clamp(min: number, max: number, value: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Clamp puis arrondi à l'entier le plus proche : la difficulté affichée est toujours un nombre rond. */
function finalizeDifficulty(value: number): number {
  return Math.round(clamp(S.minDifficulty, S.maxDifficulty, value));
}

/**
 * Rapport entre ce que l'équipe a réuni et ce que le boss exigeait, sur l'axe
 * le plus faible. La stat du boss affrontée sur un axe se retrouve par
 * teamStats - statDiffs (statDiffs = teamStats - stat du boss opposée).
 * 1 = victoire de justesse ; 0 = équipe vide ou aucun axe exploitable.
 */
export function computeLimitRatio(result: { teamStats: StatsLike; statDiffs: StatsLike }): number {
  let ratio = Infinity;

  for (const stat of COMPARED_STATS) {
    const team = result.teamStats[stat];
    const diff = result.statDiffs[stat];
    if (typeof team !== "number" || typeof diff !== "number") continue;

    const boss = team - diff;
    if (!(boss > 0)) continue;

    ratio = Math.min(ratio, team / boss);
  }

  return Number.isFinite(ratio) ? ratio : 0;
}

/** Construit l'observation d'un raid résolu. */
export function buildRaidObservation(input: {
  raidId: string;
  resolvedAt: string;
  difficulty: number;
  participants: number;
  success: boolean;
  teamStats: StatsLike;
  statDiffs: StatsLike;
}): RaidObservation {
  return {
    raidId: input.raidId,
    resolvedAt: input.resolvedAt,
    difficulty: input.difficulty,
    participants: input.participants,
    success: input.success,
    ratio: input.participants > 0 ? computeLimitRatio(input) : 0,
  };
}

/** N_attendu effectif : plafonné par les joueurs actifs, jamais sous le plancher. */
export function effectiveExpectedRegistrants(state: RaidDifficultyState, activePlayers: number): number {
  return Math.max(S.minExpectedRegistrants, Math.min(state.expectedRegistrants, activePlayers));
}

function baseDifficulty(state: RaidDifficultyState, activePlayers: number, zoneType: ZoneType) {
  const expectedRegistrants = effectiveExpectedRegistrants(state, activePlayers);
  const zoneFactor = zoneType === "next" ? S.newZoneFactor : 1;
  return {
    expectedRegistrants,
    zoneFactor,
    base: expectedRegistrants * state.powerPerPlayer * state.pressure * zoneFactor,
  };
}

export type AdaptiveDifficultyResult = {
  difficulty: number;
  expectedRegistrants: number;
  powerPerPlayer: number;
  pressure: number;
  randomFactor: number;
  zoneFactor: number;
};

/** Difficulté d'un raid normal. `random` est injectable pour les tests. */
export function computeAdaptiveDifficulty(
  state: RaidDifficultyState,
  activePlayers: number,
  zoneType: ZoneType,
  random: () => number = Math.random,
): AdaptiveDifficultyResult {
  const { expectedRegistrants, zoneFactor, base } = baseDifficulty(state, activePlayers, zoneType);
  const randomFactor = S.randomFactorMin + random() * (S.randomFactorMax - S.randomFactorMin);

  return {
    difficulty: finalizeDifficulty(base * randomFactor),
    expectedRegistrants,
    powerPerPlayer: state.powerPerPlayer,
    pressure: state.pressure,
    randomFactor,
    zoneFactor,
  };
}

/** Fourchette de la prochaine difficulté (alea au plus bas / au plus haut). */
export function computeDifficultyRange(
  state: RaidDifficultyState,
  activePlayers: number,
  zoneType: ZoneType,
): { min: number; max: number } {
  const { base } = baseDifficulty(state, activePlayers, zoneType);
  return {
    min: finalizeDifficulty(base * S.randomFactorMin),
    max: finalizeDifficulty(base * S.randomFactorMax),
  };
}

/**
 * Applique un raid résolu à l'état du serveur (fonction pure).
 * - N_attendu suit toujours le nombre d'inscrits, 0 compris.
 * - P et T ne bougent que s'il y a eu au moins un participant.
 * - Un raid déjà présent dans l'historique est ignoré (pas de double comptage).
 */
export function updateDifficultyState(state: RaidDifficultyState, observation: RaidObservation): RaidDifficultyState {
  if (state.history.some((entry) => entry.raidId === observation.raidId)) {
    return state;
  }

  const expectedRegistrants =
    state.expectedRegistrants + S.registrantsAlpha * (observation.participants - state.expectedRegistrants);

  let powerPerPlayer = state.powerPerPlayer;
  let pressure = state.pressure;

  if (observation.participants >= 1) {
    const ratio = Math.min(observation.ratio, S.maxLimitRatio);
    const observedPower = (observation.difficulty * ratio) / observation.participants;
    powerPerPlayer = Math.max(
      S.minPowerPerPlayer,
      state.powerPerPlayer + S.powerAlpha * (observedPower - state.powerPerPlayer),
    );
    pressure = clamp(
      S.minPressure,
      S.maxPressure,
      state.pressure + (observation.success ? S.pressureOnWin : S.pressureOnLoss),
    );
  }

  return {
    expectedRegistrants,
    powerPerPlayer,
    pressure,
    history: [...state.history, observation].slice(-S.historySize),
  };
}
