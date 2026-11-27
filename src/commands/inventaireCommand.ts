import { EmbedBuilder } from "discord.js";
import { getItemDefinition } from "../config/items";
import { getPlayer } from "../utils/loadPlayer";
import {
  formatUnownLetters,
  getOwnedUnownLetters,
  isUnownDailyAccessActive,
} from "../features/christmasEvent/unownLetters";

export async function inventaireCommand(interaction: any) {
  await interaction.deferReply();

  const guildId = interaction.guildId;
  if (!guildId) {
    await interaction.editReply("Cette commande n'est disponible que sur un serveur.");
    return;
  }

  const player = getPlayer(guildId, interaction.user.id);
  const owned = Object.entries(player?.items ?? {}).filter(([, quantity]) => quantity > 0);
  // Lettres de Zarbi : affichées dès l'ouverture des Ruines (1er décembre) ou dès une 2e lettre.
  const showUnown =
    player != null && (isUnownDailyAccessActive() || getOwnedUnownLetters(player).length > 1);

  if (owned.length === 0 && !showUnown) {
    await interaction.editReply("🎒 Ton inventaire est vide pour l'instant.");
    return;
  }

  const itemLines = owned.map(([itemId, quantity]) => {
    const { name, emoji } = getItemDefinition(itemId);
    return `${emoji} **${name}** × ${quantity}`;
  });

  const embed = new EmbedBuilder()
    .setColor(0x8b5a2b)
    .setTitle(`🎒 Inventaire de ${player?.name ?? interaction.user.username}`)
    .setDescription(itemLines.length > 0 ? itemLines.join("\n") : "Aucun objet pour l'instant.");

  if (showUnown && player) {
    embed.addFields({ name: "🔤 Lettres de Zarbi", value: formatUnownLetters(player), inline: false });
  }

  await interaction.editReply({ embeds: [embed] });
}
