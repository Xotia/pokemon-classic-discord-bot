import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { Client, EmbedBuilder } from "discord.js";
import cron from "node-cron";
import { loadGuildRegistry } from "../../config/guilds";
import { guildDir } from "../../config/paths";
import { GuildRegistryEntry } from "../../types/GuildRegistryEntry";
import { getLoggerForGuild } from "../../utils/logger";
import { sendRaidAnnouncement } from "../raid/raidScheduler";
import { isChristmasEventActive } from "./christmasEventConfig";
import { getLoreMessageFor, getNoelSecret, NoelLoreMessage, NoelSecret, reloadNoelSecret } from "./noelSecret";

// Lore quotidien de Noël : le message du jour (heure de Paris) du fichier
// secret, publié une fois par serveur dans le salon de lore (repli : salon
// principal). Même mécanique que les schedulers Halloween et Météorite : un
// tick par minute, l'envoi n'est marqué fait qu'en cas de succès (un échec
// est retenté à la minute suivante). Un jour manqué (bot arrêté toute la
// journée) n'est pas rattrapé : seul le message du jour courant part.

const LORE_COLOR = 0x2e86c1;

export interface NoelLoreState {
  /** Date (`AAAA-MM-JJ`) du dernier message publié. */
  lastLoreDate?: string;
}

export function loreStateDb(guildId: string): string {
  return path.join(guildDir(guildId), "noel_lore.json");
}

export async function loadLoreState(guildId: string): Promise<NoelLoreState> {
  try {
    return JSON.parse(await readFile(loreStateDb(guildId), "utf-8")) as NoelLoreState;
  } catch {
    return {};
  }
}

export async function saveLoreState(guildId: string, state: NoelLoreState): Promise<void> {
  await mkdir(guildDir(guildId), { recursive: true });
  await writeFile(loreStateDb(guildId), JSON.stringify(state, null, 2), "utf-8");
}

/** Le texte du fichier contient déjà sa lettre en gras (`**X**`, validé au chargement). */
export function buildLoreEmbed(message: NoelLoreMessage): EmbedBuilder {
  return new EmbedBuilder().setColor(LORE_COLOR).setDescription(message.text);
}

/**
 * Relit le secret (Kévin peut retoucher le lore sans redémarrer) ; fichier
 * invalide : version en cache, erreur dans les logs.
 */
function freshSecret(guildId: string, now: Date): NoelSecret {
  const options = { eventActive: isChristmasEventActive(now) };
  try {
    return reloadNoelSecret(options);
  } catch (error) {
    getLoggerForGuild(guildId).error({ err: error, event: "noel_secret_reload_failed" }, "❌ Relecture du secret de Noël");
    return getNoelSecret(options);
  }
}

/** Message à publier maintenant pour ce serveur, s'il y en a un. */
export function getLoreMessageToPublish(
  secret: NoelSecret,
  state: NoelLoreState,
  now: Date,
): NoelLoreMessage | undefined {
  // Jamais les messages factices de l'exemple en production (fichier secret absent hors évènement).
  if (secret.isExample && process.env.CHRISTMAS_EVENT_DEBUG !== "1") return undefined;
  const message = getLoreMessageFor(secret, now);
  if (!message || state.lastLoreDate === message.date) return undefined;
  return message;
}

export async function runNoelLoreTick(
  client: Client,
  guild: Pick<GuildRegistryEntry, "guildId" | "mainChannelId" | "loreChannelId">,
  now = new Date(),
  loadSecret: (guildId: string, now: Date) => NoelSecret = freshSecret,
): Promise<void> {
  const logger = getLoggerForGuild(guild.guildId);
  if (!client.isReady()) return;

  let secret: NoelSecret;
  try {
    secret = loadSecret(guild.guildId, now);
  } catch (error) {
    logger.error({ err: error, event: "noel_lore_secret_unavailable" }, "❌ Lore de Noël : secret illisible");
    return;
  }

  const state = await loadLoreState(guild.guildId);
  const message = getLoreMessageToPublish(secret, state, now);
  if (!message) return;

  const channelId = guild.loreChannelId ?? guild.mainChannelId;
  try {
    await sendRaidAnnouncement(client, channelId, buildLoreEmbed(message), guild.guildId);
    await saveLoreState(guild.guildId, { ...state, lastLoreDate: message.date });
    logger.info({ event: "noel_lore_published", date: message.date, channelId });
  } catch (error) {
    logger.error({
      event: "noel_lore_publish_failed",
      guildId: guild.guildId,
      date: message.date,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export function startNoelLoreScheduler(client: Client): void {
  for (const guild of loadGuildRegistry()) {
    cron.schedule("*/1 * * * *", () => runNoelLoreTick(client, guild), { timezone: "Europe/Paris" });
  }
}
