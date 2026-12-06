import cron from "node-cron";
import { EmbedBuilder, type Client } from "discord.js";
import type { RaidState } from "../../types/raid/RaidState";
import { loadRaidState, saveRaidState, resetRaidState } from "./raidState.service";
import { generateRaidState } from "./raidGenerator.service";
import { recordRaidOutcome } from "./raidDifficulty.service";
import { generateHalloweenRaidState } from "../halloweenEvent/generateHalloweenRaidState";
import { isHalloweenEventActive } from "../halloweenEvent/halloweenEventConfig";
import { buildRaidAnnouncementEmbed } from "./buildRaidAnnouncementEmbed";
import { resolveRaid } from "./resolveRaid";
import { applyRaidRewards } from "./applyRaidRewards";
import { unlockRaidZone } from "./unlockRaidZone";
import { buildRaidResultEmbed } from "./buildRaidResultEmbed";
import { loadGuildRegistry } from "../../config/guilds";
import logger, { getLoggerForGuild } from "../../utils/logger";
import { getRaidSchedulerMode, getRaidStartHour, getRaidEndHour } from "../../config/guildSettings";
import {
  isActiveMeteoriteZone,
  isMeteoriteEventActive,
} from "../../features/meteoriteEvent/meteoriteEventConfig";

const RAID_TIMEZONE = "Europe/Paris";

let discordClient: Client | null = null;

/**
 * discordClient n'est normalement rempli que par startRaidScheduler() au démarrage du bot.
 * Un script standalone qui appelle closeRaidAndResolve/openRaidRegistration directement
 * doit d'abord passer par ici, sinon l'envoi de l'embed est silencieusement ignoré.
 */
export function setDiscordClient(client: Client): void {
  discordClient = client;
}

async function fetchSendableChannel(client: Client, channelId: string, guildId?: string) {
  const scopedLogger = guildId ? getLoggerForGuild(guildId) : logger;

  if (!channelId || channelId.trim().length === 0) {
    throw new Error("[RAID] RAID_ANNOUNCE_CHANNEL_ID manquant.");
  }

  const channel = await client.channels.fetch(channelId).catch((error) => {
    scopedLogger.error({
      message: "[RAID] Impossible de fetch le salon d'annonce",
      channelId,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  });

  if (!channel) {
    throw new Error(`[RAID] Salon d'annonce introuvable. channelId=${channelId}`);
  }

  if (!channel.isSendable()) {
    throw new Error(`[RAID] Salon d'annonce invalide pour envoi. channelId=${channelId}, type=${channel.type}`);
  }

  return channel;
}

export async function sendRaidAnnouncement(
  client: Client,
  channelId: string,
  embed: EmbedBuilder,
  guildId?: string,
): Promise<void> {
  const channel = await fetchSendableChannel(client, channelId, guildId);
  await channel.send({ embeds: [embed] });
}

/** Message d'annonce : texte facultatif et jusqu'à 10 embeds (limite de Discord). */
export interface ChannelAnnouncementMessage {
  content?: string;
  embeds: EmbedBuilder[];
}

/**
 * Poste plusieurs messages à la suite dans un salon (révélation de /guess :
 * jusqu'à 10 embeds par message). Même contrôle du salon que sendRaidAnnouncement.
 */
export async function sendChannelMessages(
  client: Client,
  channelId: string,
  messages: ChannelAnnouncementMessage[],
  guildId?: string,
): Promise<void> {
  const channel = await fetchSendableChannel(client, channelId, guildId);
  for (const message of messages) {
    await channel.send({ content: message.content, embeds: message.embeds, allowedMentions: { parse: [] } });
  }
}

export async function openRaidRegistration(
  guildId: string,
  announceChannelId: string,
  factory?: (guildId: string) => Promise<RaidState>,
): Promise<void> {
  const logger = getLoggerForGuild(guildId);
  const currentState = await loadRaidState(guildId);

  if (currentState.status === "registration") {
    logger.info(`[RAID] (${guildId}) Un raid est déjà en cours d'inscription, ouverture ignorée.`);
    return;
  }

  logger.info(`[RAID] (${guildId}) Génération d'un nouveau raid...`);
  const newState = factory ? await factory(guildId) : await generateRaidState(guildId);
  await saveRaidState(guildId, newState);

  logger.info({
    event: "raid_opened",
    guildId,
    raidId: newState.raidId,
    generation: newState.generation,
    zone: newState.zone,
    pokemon: newState.raidPokemon?.name,
    difficulty: newState.raidPokemon?.difficulty,
    attackType: newState.raidPokemon?.attackType,
    // "fixed" par défaut : les raids d'évènement n'ont pas de mode, ce qui permet de les filtrer.
    difficultyMode: newState.difficultyMode ?? "fixed",
    zoneType: newState.zoneType,
    closeAt: newState.registrationClosesAt,
  });

  if (!discordClient) {
    throw new Error("[RAID] Client Discord indisponible.");
  }

  const embed = await buildRaidAnnouncementEmbed(newState, guildId);
  await sendRaidAnnouncement(discordClient, announceChannelId, embed, guildId);

  logger.info(`[RAID] (${guildId}) Annonce envoyée dans le salon ${announceChannelId}.`);
}

/**
 * Ouverture déclenchée par le cron générique. Pendant la Météorite, ses propres
 * créneaux ouvrent les raids (le cron ne fait rien). Pendant Halloween, le raid
 * du jour est Darkrai, aux horaires normaux du serveur ; sinon tirage aléatoire.
 * La Météorite gagne si les deux fenêtres se chevauchent.
 */
export async function openRaidFromScheduler(guildId: string, announceChannelId: string): Promise<void> {
  if (isMeteoriteEventActive()) return;
  const factory = isHalloweenEventActive() ? generateHalloweenRaidState : undefined;
  await openRaidRegistration(guildId, announceChannelId, factory);
}

export async function closeRaidAndResolve(guildId: string, announceChannelId: string): Promise<void> {
  const logger = getLoggerForGuild(guildId);
  const currentState = await loadRaidState(guildId);

  if (currentState.status !== "registration") {
    logger.info(`[RAID] (${guildId}) Aucun raid en inscription à résoudre.`);
    return;
  }

  logger.info({
    event: "raid_resolving",
    guildId,
    raidId: currentState.raidId,
    defendersCount: currentState.defenders.length,
    defenderNames: currentState.defenders.map((d) => d.pokemonName),
  });

  const resolvedState = resolveRaid(currentState);

  logger.info({
    event: "raid_resolved",
    guildId,
    raidId: resolvedState.raidId,
    success: resolvedState.result?.success,
    participants: resolvedState.result?.participantsCount,
    missingStats: resolvedState.result?.missingStats,
    teamStats: resolvedState.result?.teamStats,
    statDiffs: resolvedState.result?.statDiffs,
  });

  // La difficulté adaptative apprend de chaque raid normal, sans jamais bloquer le cycle.
  try {
    const outcome = await recordRaidOutcome(guildId, resolvedState);
    if (outcome) {
      logger.info({
        event: "raid_difficulty_updated",
        guildId,
        raidId: resolvedState.raidId,
        expectedRegistrants: { before: outcome.before.expectedRegistrants, after: outcome.after.expectedRegistrants },
        powerPerPlayer: { before: outcome.before.powerPerPlayer, after: outcome.after.powerPerPlayer },
        pressure: { before: outcome.before.pressure, after: outcome.after.pressure },
      });
    }
  } catch (error) {
    logger.error({
      event: "raid_difficulty_update_failed",
      guildId,
      raidId: resolvedState.raidId,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  const reward = await applyRaidRewards(resolvedState, guildId);

  let zoneUnlocked: string | null = null;
  if (reward.raidWin && resolvedState.zone && resolvedState.generation) {
    zoneUnlocked = await unlockRaidZone(guildId, resolvedState.zone, resolvedState.generation);
    if (zoneUnlocked) {
      reward.zoneUnlocked = zoneUnlocked;
      logger.info(`[RAID] (${guildId}) Zone débloquée après victoire: ${zoneUnlocked}`);
    }
  }

  const finalState: RaidState = {
    ...resolvedState,
    status: "reward_pending",
    reward,
  };

  await saveRaidState(guildId, finalState);

  if (discordClient) {
    try {
      const resultEmbed = buildRaidResultEmbed(finalState);
      await sendRaidAnnouncement(discordClient, announceChannelId, resultEmbed, guildId);
      logger.info(`[RAID] (${guildId}) Message de résultat envoyé.`);
    } catch (error) {
      logger.error({
        event: "raid_result_embed_failed",
        guildId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  logger.info({
    event: "raid_rewards_applied",
    guildId,
    xp: reward.xp,
    raidWin: reward.raidWin,
    zoneUnlocked: reward.zoneUnlocked,
    capturedByPlayerName: reward.capturedByPlayerName,
  });

  await resetRaidState(guildId);
  logger.info(`[RAID] (${guildId}) État du raid réinitialisé. Cycle terminé.`);
}

/**
 * Clôture déclenchée par le cron générique.
 * Les raids météorite ont leurs propres fenêtres de clôture, pilotées par
 * meteoriteEventScheduler : le cron générique ne doit pas les résoudre en avance
 * (en mode debug il tourne toutes les 3 minutes, et en production raidEndHour
 * peut tomber au milieu d'un créneau). Hors évènement, plus rien ne clôture un
 * raid resté dans cette zone : il doit l'être ici.
 */
export async function closeRaidFromScheduler(guildId: string, announceChannelId: string): Promise<void> {
  const currentState = await loadRaidState(guildId);
  if (currentState.zone && isActiveMeteoriteZone(currentState.zone)) {
    getLoggerForGuild(guildId).info(
      `[RAID] (${guildId}) Raid météorite en cours, clôture générique ignorée.`,
    );
    return;
  }

  await closeRaidAndResolve(guildId, announceChannelId);
}

export function startRaidScheduler(client: Client): void {
  discordClient = client;

  for (const guild of loadGuildRegistry()) {
    const schedulerMode = getRaidSchedulerMode(guild.guildId);
    const raidStartHour = getRaidStartHour(guild.guildId);
    const raidEndHour = getRaidEndHour(guild.guildId);

    const openExpression =
      schedulerMode === "production" ? raidStartHour : "*/2 * * * *";

    const resolveExpression =
      schedulerMode === "production" ? raidEndHour : "*/3 * * * *";

    cron.schedule(
      openExpression,
      () => {
        void openRaidFromScheduler(guild.guildId, guild.raidAnnounceChannelId).catch((error) => {
          getLoggerForGuild(guild.guildId).error({
            event: "raid_open_failed",
            guildId: guild.guildId,
            announceChannelId: guild.raidAnnounceChannelId,
            error: error instanceof Error ? error.message : String(error),
            stack: error instanceof Error ? error.stack : undefined,
          });
        });
      },
      { timezone: RAID_TIMEZONE },
    );

    cron.schedule(
      resolveExpression,
      () => {
        void closeRaidFromScheduler(guild.guildId, guild.raidAnnounceChannelId).catch((error) => {
          getLoggerForGuild(guild.guildId).error({
            event: "raid_close_failed",
            guildId: guild.guildId,
            announceChannelId: guild.raidAnnounceChannelId,
            error: error instanceof Error ? error.message : String(error),
            stack: error instanceof Error ? error.stack : undefined,
          });
        });
      },
      { timezone: RAID_TIMEZONE },
    );

    getLoggerForGuild(guild.guildId).info({
      event: "raid_scheduler_started",
      guildId: guild.guildId,
      guildName: guild.name,
      mode: schedulerMode,
      timezone: RAID_TIMEZONE,
      openCron: openExpression,
      resolveCron: resolveExpression,
    });
  }
}
