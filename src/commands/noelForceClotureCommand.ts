import { ChatInputCommandInteraction, MessageFlags } from "discord.js";
import { getGuildConfig } from "../config/guilds";
import { isForcedClosureAllowed } from "../features/christmasEvent/noelClosure";
import { ClosureOutcome, runNoelClosure } from "../features/christmasEvent/noelClosureScheduler";
import { getLoggerForGuild } from "../utils/logger";

export function describeClosureOutcome(outcome: ClosureOutcome): string {
  switch (outcome.kind) {
    case "busy":
      return "⏳ Une clôture est déjà en cours sur ce serveur.";
    case "error":
      return `❌ Clôture interrompue : ${outcome.error}`;
    case "done": {
      const { state } = outcome;
      const reward = outcome.rewardedNow
        ? `✅ Récompenses remises : podium de ${state.podium?.length ?? 0}, ${state.participants?.length ?? 0} participant(s).`
        : `ℹ️ Récompenses déjà remises le ${state.rewardedAt} : rien de plus n'a été donné.`;
      const missing = state.missingPlayers?.length ? `\n⚠️ Sans profil (rien reçu) : ${state.missingPlayers.join(", ")}.` : "";
      const announce = outcome.announcedNow
        ? "\n📣 Annonce publiée."
        : state.announcedAt
          ? "\nℹ️ Annonce déjà faite (ou aucun participant)."
          : "";
      return `${reward}${missing}${announce}`;
    }
  }
}

/**
 * Clôture forcée de l'évènement de Noël (dev) : même chemin que le scheduler,
 * donc idempotente. Refusée avant la fin de l'évènement, sauf avec
 * CHRISTMAS_EVENT_DEBUG=1.
 */
export async function noelForceClotureCommand(interaction: ChatInputCommandInteraction) {
  const callerName = interaction.user.globalName || interaction.user.username;
  const guildId = interaction.guildId;
  if (!guildId) {
    return interaction.reply("Cette commande n'est disponible que sur un serveur.");
  }
  if (interaction.user.id !== process.env.ADMIN_ID) {
    return interaction.reply({
      content: `Non ${callerName}, tu ne clôtureras pas Noël ici.`,
      flags: MessageFlags.Ephemeral,
    });
  }
  const now = new Date();
  if (!isForcedClosureAllowed(now)) {
    return interaction.reply({
      content: "❌ L'évènement de Noël n'est pas fini (CHRISTMAS_EVENT_DEBUG=1 pour forcer en dev).",
      flags: MessageFlags.Ephemeral,
    });
  }
  const guild = getGuildConfig(guildId);
  if (!guild) {
    return interaction.reply({ content: "❌ Configuration du serveur introuvable.", flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  getLoggerForGuild(guildId).info(`🛠️ Clôture de Noël forcée par ${interaction.user.id}.`);
  const outcome = await runNoelClosure(interaction.client, guild, now);
  await interaction.editReply(describeClosureOutcome(outcome));
}
