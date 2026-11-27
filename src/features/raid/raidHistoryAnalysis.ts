import {
  buildRaidObservation,
  computeDifficultyRange,
  createDefaultDifficultyState,
  updateDifficultyState,
  type RaidDifficultyState,
  type RaidObservation,
  type ZoneType,
} from "./adaptiveDifficulty";
import { HALLOWEEN_ZONE_LABEL } from "../halloweenEvent/halloweenEventConfig";
import { RAID_DIFFICULTY_SETTINGS } from "../../config/raidDifficultySettings";
import { matchesMeteoriteZone } from "../meteoriteEvent/meteoriteEventConfig";

/** Un raid normal reconstitué depuis les journaux (ouverture + résolution appariées). */
export type AnalyzedRaid = RaidObservation & {
  zone: string | null;
  zoneType: ZoneType | null;
  /** Vrai si le journal d'ouverture ne portait pas difficultyMode (avant la difficulté adaptative). */
  legacy: boolean;
};

export type ParseReport = {
  raids: AnalyzedRaid[];
  malformedLines: number;
  /** raid_opened sans raid_resolved correspondant. */
  openedWithoutResolution: number;
  /** raid_resolved sans raid_opened correspondant. */
  resolvedWithoutOpening: number;
  /** Raids d'évènement ignorés (difficultyMode "fixed" ou zone d'évènement connue). */
  skippedEventRaids: number;
  /** Raids retenus dont l'ouverture n'indiquait pas le mode (ancien format). */
  legacyRaids: number;
};

type OpenedEntry = {
  raidId: string;
  difficulty: number;
  zone: string | null;
  zoneType: ZoneType | null;
  difficultyMode: string | null;
};

const LEGACY_EVENT_ZONES = [HALLOWEEN_ZONE_LABEL];

function isLegacyEventZone(zone: string | null): boolean {
  if (!zone) return false;
  return matchesMeteoriteZone(zone) || LEGACY_EVENT_ZONES.includes(zone);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toIso(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  return "";
}

function toStats(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  const stats: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "number" && Number.isFinite(entry)) stats[key] = entry;
  }
  return stats;
}

/**
 * Lit les lignes du journal d'UN serveur (pino, une ligne JSON par entrée) et
 * apparie raid_opened / raid_resolved par raidId. Une ligne qui porte un
 * guildId différent de `guildId` est ignorée ; une ligne sans guildId (anciens
 * journaux) est attribuée au serveur dont on lit le fichier.
 */
export function parseRaidLogLines(lines: Iterable<string>, guildId: string): ParseReport {
  const opened = new Map<string, OpenedEntry>();
  const resolved: Array<{ raidId: string; resolvedAt: string; participants: number; success: boolean; teamStats: Record<string, number>; statDiffs: Record<string, number> }> = [];
  let malformedLines = 0;

  for (const line of lines) {
    if (!line.trim()) continue;

    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      malformedLines++;
      continue;
    }
    if (!isRecord(entry)) {
      malformedLines++;
      continue;
    }

    if (entry.event !== "raid_opened" && entry.event !== "raid_resolved") continue;
    if (typeof entry.guildId === "string" && entry.guildId !== guildId) continue;
    if (typeof entry.raidId !== "string") {
      malformedLines++;
      continue;
    }

    if (entry.event === "raid_opened") {
      if (typeof entry.difficulty !== "number") {
        malformedLines++;
        continue;
      }
      opened.set(entry.raidId, {
        raidId: entry.raidId,
        difficulty: entry.difficulty,
        zone: typeof entry.zone === "string" ? entry.zone : null,
        zoneType: entry.zoneType === "next" || entry.zoneType === "available" ? entry.zoneType : null,
        difficultyMode: typeof entry.difficultyMode === "string" ? entry.difficultyMode : null,
      });
    } else {
      resolved.push({
        raidId: entry.raidId,
        resolvedAt: toIso(entry.time),
        participants: typeof entry.participants === "number" ? entry.participants : 0,
        success: entry.success === true,
        teamStats: toStats(entry.teamStats),
        statDiffs: toStats(entry.statDiffs),
      });
    }
  }

  const raids: AnalyzedRaid[] = [];
  const pairedIds = new Set<string>();
  let resolvedWithoutOpening = 0;
  let skippedEventRaids = 0;

  for (const res of resolved) {
    const open = opened.get(res.raidId);
    if (!open) {
      resolvedWithoutOpening++;
      continue;
    }
    pairedIds.add(res.raidId);

    const legacy = open.difficultyMode === null;
    if (open.difficultyMode === "fixed" || (legacy && isLegacyEventZone(open.zone))) {
      skippedEventRaids++;
      continue;
    }

    raids.push({
      ...buildRaidObservation({
        raidId: res.raidId,
        resolvedAt: res.resolvedAt,
        difficulty: open.difficulty,
        participants: res.participants,
        success: res.success,
        teamStats: res.teamStats,
        statDiffs: res.statDiffs,
      }),
      zone: open.zone,
      zoneType: open.zoneType,
      legacy,
    });
  }

  return {
    raids,
    malformedLines,
    openedWithoutResolution: [...opened.keys()].filter((id) => !pairedIds.has(id)).length,
    resolvedWithoutOpening,
    skippedEventRaids,
    legacyRaids: raids.filter((raid) => raid.legacy).length,
  };
}

export type DifficultyBucket = { difficulty: number; raids: number; wins: number; winRate: number };

export type RaidHistorySummary = {
  raids: number;
  wins: number;
  winRate: number;
  byDifficulty: DifficultyBucket[];
  averageParticipants: number;
  /** Moyenne du ratio limite, sur les raids avec au moins un participant. */
  averageLimitRatio: number;
};

function average(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function summarizeRaids(raids: AnalyzedRaid[]): RaidHistorySummary {
  const wins = raids.filter((raid) => raid.success).length;
  const buckets = new Map<number, { raids: number; wins: number }>();

  for (const raid of raids) {
    const key = Math.round(raid.difficulty);
    const bucket = buckets.get(key) ?? { raids: 0, wins: 0 };
    bucket.raids++;
    if (raid.success) bucket.wins++;
    buckets.set(key, bucket);
  }

  return {
    raids: raids.length,
    wins,
    winRate: raids.length === 0 ? 0 : wins / raids.length,
    byDifficulty: [...buckets.entries()]
      .sort(([a], [b]) => a - b)
      .map(([difficulty, bucket]) => ({
        difficulty,
        raids: bucket.raids,
        wins: bucket.wins,
        winRate: bucket.wins / bucket.raids,
      })),
    averageParticipants: average(raids.map((raid) => raid.participants)),
    averageLimitRatio: average(raids.filter((raid) => raid.participants > 0).map((raid) => raid.ratio)),
  };
}

export type RaidReplayResult = {
  state: RaidDifficultyState;
  nextRange: { available: { min: number; max: number }; next: { min: number; max: number } };
};

/**
 * Rejoue les règles de mise à jour sur l'historique (ordre chronologique)
 * depuis l'état par défaut, et en tire l'état recommandé et la fourchette de
 * la prochaine difficulté.
 *
 * La pression rejouée ne descend pas sous la valeur par défaut : les défaites
 * de l'historique ancien venaient d'une difficulté tirée au hasard (2 à 5),
 * pas d'un calcul trop ambitieux. Les garder ferait démarrer un petit serveur
 * au plancher de pression et retarderait sa remontée de plusieurs raids. La
 * force des équipes, elle, est bien apprise (P).
 */
export function replayRaidHistory(raids: AnalyzedRaid[], activePlayers: number): RaidReplayResult {
  const ordered = [...raids].sort((a, b) => a.resolvedAt.localeCompare(b.resolvedAt));
  let state = createDefaultDifficultyState();

  for (const raid of ordered) {
    const { raidId, resolvedAt, difficulty, participants, success, ratio } = raid;
    state = updateDifficultyState(state, { raidId, resolvedAt, difficulty, participants, success, ratio });
  }
  state = { ...state, pressure: Math.max(state.pressure, RAID_DIFFICULTY_SETTINGS.defaultPressure) };

  return {
    state,
    nextRange: {
      available: computeDifficultyRange(state, activePlayers, "available"),
      next: computeDifficultyRange(state, activePlayers, "next"),
    },
  };
}
