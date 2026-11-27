import { mkdir, readFile, writeFile } from "node:fs/promises";
import { guildDir, raidDifficultyDb } from "../../config/paths";
import { RAID_DIFFICULTY_SETTINGS } from "../../config/raidDifficultySettings";
import { readPlayers } from "../../utils/jsonPlayers";
import type { Player } from "../../types/Player";
import type { RaidState } from "../../types/raid/RaidState";
import {
  buildRaidObservation,
  createDefaultDifficultyState,
  updateDifficultyState,
  type RaidDifficultyState,
} from "./adaptiveDifficulty";

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Charge l'état du serveur ; valeurs par défaut si le fichier manque ou est corrompu. */
export async function loadRaidDifficultyState(guildId: string): Promise<RaidDifficultyState> {
  const defaults = createDefaultDifficultyState();

  try {
    const parsed = JSON.parse(await readFile(raidDifficultyDb(guildId), "utf-8")) as Partial<RaidDifficultyState>;
    return {
      expectedRegistrants: finiteOr(parsed.expectedRegistrants, defaults.expectedRegistrants),
      powerPerPlayer: finiteOr(parsed.powerPerPlayer, defaults.powerPerPlayer),
      pressure: finiteOr(parsed.pressure, defaults.pressure),
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return defaults;
  }
}

export async function saveRaidDifficultyState(guildId: string, state: RaidDifficultyState): Promise<void> {
  await mkdir(guildDir(guildId), { recursive: true });
  await writeFile(raidDifficultyDb(guildId), JSON.stringify(state, null, 2), "utf-8");
}

/** Joueurs dont la dernière capture (ms) date de moins de la fenêtre d'activité. */
export function countActivePlayersIn(
  players: Record<string, Pick<Player, "lastCapture">>,
  now: number = Date.now(),
): number {
  const threshold = now - RAID_DIFFICULTY_SETTINGS.activePlayerWindowMs;
  return Object.values(players).filter(
    (player) => typeof player?.lastCapture === "number" && player.lastCapture >= threshold,
  ).length;
}

export async function countActivePlayers(guildId: string, now: number = Date.now()): Promise<number> {
  return countActivePlayersIn(await readPlayers(guildId), now);
}

/**
 * Fait évoluer l'état de difficulté du serveur avec un raid adaptatif résolu.
 * Retourne l'avant / après pour le journal, ou null si le raid n'est pas adaptatif.
 */
export async function recordRaidOutcome(
  guildId: string,
  resolvedState: RaidState,
): Promise<{ before: RaidDifficultyState; after: RaidDifficultyState } | null> {
  const boss = resolvedState.raidPokemon;
  const result = resolvedState.result;
  if (resolvedState.difficultyMode !== "adaptive" || !boss || !result) return null;

  const before = await loadRaidDifficultyState(guildId);
  const after = updateDifficultyState(
    before,
    buildRaidObservation({
      raidId: resolvedState.raidId,
      resolvedAt: resolvedState.resolvedAt ?? new Date().toISOString(),
      difficulty: boss.difficulty,
      participants: result.participantsCount,
      success: result.success,
      teamStats: result.teamStats,
      statDiffs: result.statDiffs,
    }),
  );

  await saveRaidDifficultyState(guildId, after);
  return { before, after };
}
