import type { ChatInputCommandInteraction } from "discord.js";

/**
 * Pseudo du joueur sur le serveur (surnom), sinon son nom global, sinon son
 * nom d'utilisateur.
 */
export function resolveDisplayName(interaction: ChatInputCommandInteraction): string {
  const member = interaction.member;

  if (member && "displayName" in member && typeof member.displayName === "string") {
    return member.displayName;
  }

  return interaction.user.globalName ?? interaction.user.username;
}
