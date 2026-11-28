import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { Client, EmbedBuilder } from "discord.js";
import cron from "node-cron";
import { loadGuildRegistry } from "../../config/guilds";
import { DATA_DIR, guildDir } from "../../config/paths";
import { GuildRegistryEntry } from "../../types/GuildRegistryEntry";
import { getLoggerForGuild } from "../../utils/logger";
import { MAX_DESCRIPTION_LENGTH, splitPatchnoteBody } from "../../scripts/announcements/lib/patchnote";
import { sendRaidAnnouncement } from "../raid/raidScheduler";
import { isChristmasEventActive } from "./christmasEventConfig";

// Patchnote de Noël : la 3.11.0 sort avant décembre avec un patchnote qui ne
// dit rien de l'évènement. Ses nouveautés (PATCHNOTE-NOEL.md, à la racine)
// sont publiées par le bot au début de l'évènement, le 1er décembre à 00h00
// (heure de Paris), dans le salon des patchnotes de chaque serveur
// (devChannelId, repli : mainChannelId), comme `npm run send-patchnote`.
//
// Un tick par minute, comme le lore. Une fois par serveur : chaque partie
// envoyée est notée, un échec est retenté à la minute suivante sans renvoyer
// les parties déjà publiées. Avec CHRISTMAS_EVENT_DEBUG=1, l'évènement est
// actif tout de suite : le patchnote part dès le démarrage (répétition).

const PATCHNOTE_COLOR = 0x5dade2; // bleu glacier

export const NOEL_PATCHNOTE_PATH = path.join(DATA_DIR, "..", "PATCHNOTE-NOEL.md");

export interface NoelPatchnoteState {
  /** Parties déjà publiées (dans l'ordre). */
  sentParts?: number;
  /** ISO, quand toutes les parties sont parties. */
  completedAt?: string;
}

export function noelPatchnoteStateDb(guildId: string): string {
  return path.join(guildDir(guildId), "noel_patchnote.json");
}

export async function loadNoelPatchnoteState(guildId: string): Promise<NoelPatchnoteState> {
  try {
    return JSON.parse(await readFile(noelPatchnoteStateDb(guildId), "utf-8")) as NoelPatchnoteState;
  } catch {
    return {};
  }
}

async function saveNoelPatchnoteState(guildId: string, state: NoelPatchnoteState): Promise<void> {
  await mkdir(guildDir(guildId), { recursive: true });
  await writeFile(noelPatchnoteStateDb(guildId), JSON.stringify(state, null, 2), "utf-8");
}

/** Titre (`# …` de la première ligne) et embeds du patchnote, découpé sous la limite Discord. */
export function buildNoelPatchnoteEmbeds(markdown: string): EmbedBuilder[] {
  const text = markdown.replace(/\r\n/g, "\n").trim();
  const firstLineEnd = text.indexOf("\n");
  const firstLine = firstLineEnd === -1 ? text : text.slice(0, firstLineEnd);
  if (!firstLine.startsWith("# ")) throw new Error("PATCHNOTE-NOEL.md doit commencer par un titre « # … »");
  const title = firstLine.slice(2).trim();
  const body = (firstLineEnd === -1 ? "" : text.slice(firstLineEnd + 1)).trim().replace(/^---\n/, "");
  const parts = splitPatchnoteBody(body, MAX_DESCRIPTION_LENGTH);
  if (parts.length === 0) throw new Error("PATCHNOTE-NOEL.md est vide");

  return parts.map((description, index) =>
    new EmbedBuilder()
      .setColor(PATCHNOTE_COLOR)
      .setTitle(parts.length > 1 ? `🎄 ${title} — ${index + 1}/${parts.length}` : `🎄 ${title}`)
      .setDescription(description)
      .setFooter({ text: "Centre AURORA — Noël 2026" }),
  );
}

export async function runNoelPatchnoteTick(
  client: Client,
  guild: Pick<GuildRegistryEntry, "guildId" | "mainChannelId" | "devChannelId">,
  now = new Date(),
  readPatchnote: () => Promise<string> = () => readFile(NOEL_PATCHNOTE_PATH, "utf-8"),
): Promise<void> {
  if (!client.isReady() || !isChristmasEventActive(now)) return;

  const state = await loadNoelPatchnoteState(guild.guildId);
  if (state.completedAt) return;

  const logger = getLoggerForGuild(guild.guildId);
  let embeds: EmbedBuilder[];
  try {
    embeds = buildNoelPatchnoteEmbeds(await readPatchnote());
  } catch (error) {
    logger.error({
      event: "noel_patchnote_unreadable",
      error: error instanceof Error ? error.message : String(error),
    });
    return;
  }

  const channelId = guild.devChannelId ?? guild.mainChannelId;
  let sent = state.sentParts ?? 0;
  try {
    for (; sent < embeds.length; sent++) {
      await sendRaidAnnouncement(client, channelId, embeds[sent], guild.guildId);
      await saveNoelPatchnoteState(guild.guildId, { sentParts: sent + 1 });
    }
    await saveNoelPatchnoteState(guild.guildId, { sentParts: sent, completedAt: now.toISOString() });
    logger.info({ event: "noel_patchnote_published", channelId, parts: embeds.length });
  } catch (error) {
    logger.error({
      event: "noel_patchnote_publish_failed",
      guildId: guild.guildId,
      sentParts: sent,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export function startNoelPatchnoteScheduler(client: Client): void {
  for (const guild of loadGuildRegistry()) {
    cron.schedule("*/1 * * * *", () => runNoelPatchnoteTick(client, guild), { timezone: "Europe/Paris" });
  }
}
