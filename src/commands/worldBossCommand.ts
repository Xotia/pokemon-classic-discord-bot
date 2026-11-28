import { ChatInputCommandInteraction } from "discord.js";
import { getPokemonByName } from "../methods/pokemon/getPokemonByName";
import { prepareWorldBossDefender } from "../features/worldBoss/prepareWorldBossDefender";
import { registerWorldBossDefender } from "../features/worldBoss/registerWorldBossDefender";
import { buildWorldBossTeamEmbed } from "../features/worldBoss/buildWorldBossTeamEmbed";
import { formatPokemonInline } from "../features/squad/formatSquadLine";
import { resolveDisplayName } from "../features/squad/resolveDisplayName";
import { createProfileIfNeeded } from "../methods/player/createProfileIfNeeded";

export async function worldBossCommand(interaction: ChatInputCommandInteraction) {
  try {
    await interaction.deferReply();
  } catch {
    return;
  }

  const guildId = interaction.guildId;
  if (!guildId) {
    await interaction.editReply("Cette commande n'est disponible que sur un serveur.");
    return;
  }

  createProfileIfNeeded(interaction, guildId);

  const pokemonName = interaction.options.getString("pokemon_name", true);
  const attackTypeOption = interaction.options.getString("type") ?? undefined;

  const pokemon = await getPokemonByName(guildId, pokemonName);

  if (!pokemon) {
    await interaction.editReply(`Le Pokémon "${pokemonName}" n'existe pas.`);
    return;
  }

  try {
    const prepared = await prepareWorldBossDefender({
      guildId,
      userId: interaction.user.id,
      displayName: resolveDisplayName(interaction),
      guildName: interaction.guild?.name,
      pokemonId: pokemon.id,
      attackTypeOverride: attackTypeOption,
    });

    const state = await registerWorldBossDefender(prepared);

    // Récapitulatif de l'équipe mondiale (identique à /world-boss-squad), précédé
    // de la phrase de confirmation. Les pseudos sont ceux figés à l'inscription.
    const joined = formatPokemonInline({
      pokemonId: prepared.pokemonId,
      pokemonName: pokemon.name,
      attackType: prepared.attackType,
    });
    const confirmationEmbed = buildWorldBossTeamEmbed(state, {
      title: "Inscription au world boss confirmée",
      intro: `**${prepared.displayName}** franchit le portail avec ${joined} pour affronter **${state.boss?.name}**.`,
    });

    await interaction.editReply({ content: "", embeds: [confirmationEmbed] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "UNKNOWN_ERROR";

    if (message.includes("RAID_PLAYER_NOT_FOUND")) {
      await interaction.editReply("Ton profil joueur est introuvable sur ce serveur.");
      return;
    }

    if (message.includes("RAID_POKEMON_NOT_OWNED")) {
      await interaction.editReply(`Tu ne possèdes pas ${pokemon.name} sur ce serveur.`);
      return;
    }

    if (message.includes("RAID_POKEMON_NOT_CAPTURED_THIS_SEASON")) {
      await interaction.editReply(
        `${pokemon.name} doit avoir été capturé pendant la saison en cours.`,
      );
      return;
    }

    if (message.includes("RAID_INVALID_ATTACK_TYPE")) {
      await interaction.editReply(`Le type choisi n'est pas valide pour ${pokemon.name}.`);
      return;
    }

    if (message.includes("RAID_POKEMON_DATA_NOT_FOUND")) {
      await interaction.editReply(`Les données de ${pokemon.name} sont introuvables.`);
      return;
    }

    if (message.includes("WORLD_BOSS_NOT_OPEN") || message.includes("WORLD_BOSS_STATE_INVALID")) {
      await interaction.editReply(
        "Aucun portail n'est ouvert pour le moment. Le prochain world boss apparaît dimanche à 12h00.",
      );
      return;
    }

    if (message.includes("WORLD_BOSS_REGISTRATION_CLOSED")) {
      await interaction.editReply(
        "Les inscriptions au world boss sont closes : le combat se résout à 20h00.",
      );
      return;
    }

    throw error;
  }
}
