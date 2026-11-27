import { Client, EmbedBuilder, MessageFlags } from "discord.js";
import { getGuildConfig } from "../../config/guilds";
import { updatePlayer } from "../../utils/jsonPlayers";
import { getLoggerForGuild } from "../../utils/logger";
import { sendRaidAnnouncement } from "../raid/raidScheduler";
import { isChristmasEventActive } from "./christmasEventConfig";
import { getNoelJournal, NoelJournal, NoelJournalPage } from "./noelJournal";
import {
  getDroppableJournalPage,
  JournalPageFind,
  NOEL_JOURNAL_PAGE_REWARD,
  recordJournalPageFind,
  RecordJournalFindResult,
  rollJournalPage,
} from "./noelJournalProgress";
import { loadJournalState, updateJournalState } from "./noelJournalState.service";

// Découverte d'une page du journal à la capture (D32 à D34).

export const JOURNAL_COLOR = 0x8b5a2b;

export interface JournalDiscovery {
  page: NoelJournalPage;
  find: JournalPageFind;
  totalPages: number;
  reward: number;
}

export interface FindJournalPageOptions {
  now?: Date;
  random?: () => number;
  /** Journal à utiliser (tests) ; par défaut, le journal en cache. */
  journal?: Pick<NoelJournal, "pages">;
}

/**
 * Tirage après une capture réussie dans `zone`. Si la page tombe, elle est
 * inscrite sous verrou (une seule découverte par page et par serveur), puis
 * le découvreur reçoit ses données de recherche.
 */
export async function tryFindJournalPage(
  guildId: string,
  finder: { userId: string; name: string },
  zone: string,
  options: FindJournalPageOptions = {},
): Promise<JournalDiscovery | undefined> {
  const now = options.now ?? new Date();
  const random = options.random ?? Math.random;
  const journal = options.journal ?? getNoelJournal({ eventActive: isChristmasEventActive(now) });

  // Pré-contrôle sans verrou : la plupart des captures s'arrêtent ici, sans tirage.
  const candidate = getDroppableJournalPage(journal, await loadJournalState(guildId), zone, now);
  if (!candidate || !rollJournalPage(random)) return undefined;

  const recorded = await updateJournalState<RecordJournalFindResult>(guildId, (state) => {
    // Revalidé sur l'état relu : la page a pu être trouvée entre-temps.
    if (!getDroppableJournalPage(journal, state, zone, now)) return { state, result: { status: "not-next", state } };
    const result = recordJournalPageFind(journal, state, candidate.page, finder, now);
    return { state: result.state, result };
  });
  if (recorded.status !== "recorded") return undefined;

  await updatePlayer(guildId, finder.userId, (fresh) => {
    fresh.researchData = (typeof fresh.researchData === "number" ? fresh.researchData : 0) + NOEL_JOURNAL_PAGE_REWARD;
  });

  getLoggerForGuild(guildId).info(
    `📜 Journal : page ${candidate.page} trouvée par ${finder.name} (${finder.userId}) dans ${zone} | +${NOEL_JOURNAL_PAGE_REWARD} données de recherche`,
  );
  return { page: candidate, find: recorded.find, totalPages: journal.pages.length, reward: NOEL_JOURNAL_PAGE_REWARD };
}

/** Annonce publique, sans rien révéler du texte ni de la zone. */
export function buildJournalDiscoveryEmbed(discovery: JournalDiscovery): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(JOURNAL_COLOR)
    .setTitle("📜 Une page du journal a été trouvée !")
    .setDescription(
      `**${discovery.find.name}** a trouvé la page ${discovery.page.page} du vieux journal ` +
        `(${discovery.page.page}/${discovery.totalPages}).\n\nTout le serveur peut la lire avec \`/journal\`.`,
    );
}

export function buildJournalDiscoveryFollowUp(discovery: JournalDiscovery): string {
  return (
    `📜 En fouillant les lieux, tu trouves une page déchirée : la page ${discovery.page.page} du vieux journal ! ` +
    `+${discovery.reward.toLocaleString("fr-FR")} données de recherche. Lis-la avec \`/journal\`.`
  );
}

/** Salon de lore du serveur, repli sur le salon principal (comme les scripts d'annonce). */
export function getLoreChannelId(guildId: string): string | undefined {
  const guild = getGuildConfig(guildId);
  return guild ? (guild.loreChannelId ?? guild.mainChannelId) : undefined;
}

/**
 * À appeler après la réponse d'une capture réussie (interaction déjà
 * répondue). Ne lève jamais : un souci de journal ne doit pas casser
 * `/capture`.
 */
export async function handleJournalAfterCapture(
  interaction: any,
  guildId: string,
  zone: string,
  options: FindJournalPageOptions = {},
): Promise<JournalDiscovery | undefined> {
  const logger = getLoggerForGuild(guildId);
  let discovery: JournalDiscovery | undefined;
  try {
    const name = interaction.user.globalName || interaction.user.username;
    discovery = await tryFindJournalPage(guildId, { userId: interaction.user.id, name }, zone, options);
  } catch (error) {
    logger.error({ err: error, event: "noel_journal_roll_failed", zone }, "❌ Tirage de page du journal");
    return undefined;
  }
  if (!discovery) return undefined;

  try {
    await interaction.followUp({ content: buildJournalDiscoveryFollowUp(discovery), flags: MessageFlags.Ephemeral });
  } catch (error) {
    logger.error({ err: error, event: "noel_journal_followup_failed" }, "❌ Message de page trouvée");
  }

  const channelId = getLoreChannelId(guildId);
  try {
    if (!channelId) throw new Error("salon de lore introuvable dans le registre");
    await sendRaidAnnouncement(interaction.client as Client, channelId, buildJournalDiscoveryEmbed(discovery), guildId);
  } catch (error) {
    logger.error(
      { err: error, event: "noel_journal_announce_failed", page: discovery.page.page, channelId },
      "❌ Annonce de page du journal",
    );
  }
  return discovery;
}
