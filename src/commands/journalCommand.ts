import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChatInputCommandInteraction,
  ComponentType,
  EmbedBuilder,
} from "discord.js";
import { getButtonTimeoutMs } from "../config/guildSettings";
import { isChristmasEventActive } from "../features/christmasEvent/christmasEventConfig";
import { getNoelJournal, NoelJournal, NoelJournalPage, reloadNoelJournal, renderJournalPage } from "../features/christmasEvent/noelJournal";
import { JOURNAL_COLOR } from "../features/christmasEvent/noelJournalDiscovery";
import { JournalPageFind, listFoundJournalPages } from "../features/christmasEvent/noelJournalProgress";
import { loadJournalState } from "../features/christmasEvent/noelJournalState.service";
import { getLoggerForGuild } from "../utils/logger";

const EMBED_DESCRIPTION_LIMIT = 4096;
const PREV_ID = "journal-prev";
const NEXT_ID = "journal-next";

export const EMPTY_JOURNAL_MESSAGE =
  "📜 Personne n'a encore retrouvé la moindre page du vieux journal. Continue d'explorer et de capturer !";

const parisDate = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  day: "numeric",
  month: "long",
});

export interface FoundJournalPage {
  page: NoelJournalPage;
  find: JournalPageFind;
}

/** Écran d'une page : texte masqué, renvoi en gras, découvreur en pied. */
export function buildJournalPageEmbed(entry: FoundJournalPage, totalPages: number): EmbedBuilder {
  const { text, referral } = renderJournalPage(entry.page);
  let description = `${text}\n\n${referral}`;
  if (description.length > EMBED_DESCRIPTION_LIMIT) description = `${description.slice(0, EMBED_DESCRIPTION_LIMIT - 1)}…`;
  return new EmbedBuilder()
    .setColor(JOURNAL_COLOR)
    .setTitle(`📜 Journal du chercheur, page ${entry.page.page}/${totalPages}`)
    .setDescription(description)
    .setFooter({ text: `Trouvée par ${entry.find.name}, le ${parisDate.format(new Date(entry.find.foundAt))}` });
}

export function buildJournalButtons(index: number, count: number): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(PREV_ID).setLabel("◀️").setStyle(ButtonStyle.Primary).setDisabled(index <= 0),
    new ButtonBuilder().setCustomId(NEXT_ID).setLabel("▶️").setStyle(ButtonStyle.Primary).setDisabled(index >= count - 1),
  );
}

/**
 * Relit `data/noel-journal.json` à chaque `/journal` : Kévin peut retoucher
 * les textes sans redémarrer. Fichier invalide : on garde la version en
 * cache et on le signale dans les logs.
 */
function freshJournal(guildId: string, now: Date): NoelJournal {
  const options = { eventActive: isChristmasEventActive(now) };
  try {
    return reloadNoelJournal(options);
  } catch (error) {
    getLoggerForGuild(guildId).error({ err: error, event: "noel_journal_reload_failed" }, "❌ Relecture du journal");
    return getNoelJournal(options);
  }
}

/** Index de l'écran à ouvrir : la page demandée si trouvée, sinon la dernière trouvée. */
export function pickStartIndex(found: FoundJournalPage[], requested: number | null): number | "not-found" {
  if (requested === null) return found.length - 1;
  const index = found.findIndex((e) => e.page.page === requested);
  return index === -1 ? "not-found" : index;
}

export async function journalCommand(interaction: ChatInputCommandInteraction, now = new Date()) {
  const guildId = interaction.guildId;
  if (!guildId) {
    await interaction.reply("Cette commande n'est disponible que sur un serveur.");
    return;
  }

  const journal = freshJournal(guildId, now);
  const found = listFoundJournalPages(journal, await loadJournalState(guildId));
  if (found.length === 0) {
    await interaction.reply({ content: EMPTY_JOURNAL_MESSAGE });
    return;
  }

  const start = pickStartIndex(found, interaction.options.getInteger("page"));
  if (start === "not-found") {
    await interaction.reply({
      content: `📜 Cette page n'a pas encore été retrouvée. Pages lisibles : ${found.map((e) => e.page.page).join(", ")}.`,
      ephemeral: true,
    });
    return;
  }

  let index = start;
  const totalPages = journal.pages.length;
  const render = () => ({
    embeds: [buildJournalPageEmbed(found[index], totalPages)],
    components: found.length > 1 ? [buildJournalButtons(index, found.length)] : [],
  });

  const message = await interaction.reply({ ...render(), fetchReply: true });
  if (found.length === 1) return;

  const collector = message.createMessageComponentCollector({
    componentType: ComponentType.Button,
    time: getButtonTimeoutMs(guildId),
  });

  collector.on("collect", async (button) => {
    try {
      if (button.user.id !== interaction.user.id) {
        await button.reply({ content: "Lance `/journal` pour feuilleter le journal toi aussi !", ephemeral: true });
        return;
      }
      if (button.customId === PREV_ID) index = Math.max(0, index - 1);
      if (button.customId === NEXT_ID) index = Math.min(found.length - 1, index + 1);
      await button.update(render());
    } catch (error) {
      getLoggerForGuild(guildId).error({ err: error }, "❌ Erreur lors de la pagination du journal");
    }
  });

  collector.on("end", async () => {
    await message.edit({ components: [] }).catch(() => {});
  });
}
