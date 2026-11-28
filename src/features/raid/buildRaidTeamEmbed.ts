import type { EmbedField, Guild } from "discord.js";
import type { RaidState } from "../../types/raid/RaidState";
import { formatRaidDifficulty } from "./formatRaidDifficulty";
import { buildEmbed } from "../../methods/embed/buildEmbed";
import { getPokemonByName } from "../../methods/pokemon/getPokemonByName";
import { getPokemonSpriteUrl } from "../../methods/pokemon/getPokemonSpriteUrl";
import { joinLinesWithinLimit } from "../../methods/embed/joinLinesWithinLimit";
import { formatAttackerLine, formatDefenderLine } from "../squad/formatSquadLine";
import { getPokemonIcon, type PokemonIconResolver } from "../emoji/pokemonIconRegistry";

/** Plafond Discord pour la description d'un embed. */
const DISCORD_MAX_DESCRIPTION = 4096;

export const RAID_TEAM_HEADING = "Équipe de défense :";
export const RAID_TEAM_JOINED_HEADING = "L'équipe de défense est dorénavant composée de :";

export type RaidTeamEmbedOptions = {
  title?: string;
  color?: number;
  /** Texte placé avant le récapitulatif (ex. la phrase de confirmation d'inscription). */
  intro?: string;
  teamHeading?: string;
  /** Pseudos déjà connus (userId -> nom), évite un `members.fetch`. */
  playerNames?: Record<string, string>;
  getIcon?: PokemonIconResolver;
};

async function resolvePlayerNames(
  state: RaidState,
  guild: Guild,
  known: Record<string, string>,
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const userIds = [...new Set(state.defenders.map((d) => d.userId))];

  await Promise.all(
    userIds.map(async (userId) => {
      if (known[userId]) {
        names.set(userId, known[userId]);
        return;
      }
      let playerName = userId;
      try {
        const member = await guild.members.fetch(userId);
        playerName = member.displayName;
      } catch {}
      names.set(userId, playerName);
    }),
  );

  return names;
}

export async function buildRaidTeamEmbed(
  state: RaidState,
  guild: Guild,
  options: RaidTeamEmbedOptions = {},
) {
  const boss = state.raidPokemon;
  const getIcon = options.getIcon ?? getPokemonIcon;

  if (!boss) {
    return buildEmbed(
      "Équipe de défense",
      "",
      0x999999,
      "Aucun raid en cours.",
      "Aucun raid actif",
    );
  }

  const pokemonFromRaid = await getPokemonByName(guild.id, boss.name);
  const spriteUrl = pokemonFromRaid
    ? getPokemonSpriteUrl(false, pokemonFromRaid)
    : "";

  const zoneLabel = boss.zone ?? state.zone ?? "Zone inconnue";
  const playerNames = await resolvePlayerNames(state, guild, options.playerNames ?? {});

  const attackerLine = formatAttackerLine(
    { pokemonId: pokemonFromRaid?.id, pokemonName: boss.name, attackType: boss.attackType },
    getIcon,
  );

  const headLines = [
    ...(options.intro ? [options.intro, ""] : []),
    attackerLine,
    "",
    options.teamHeading ?? RAID_TEAM_HEADING,
  ];
  const head = headLines.join("\n");

  const defenderLines = state.defenders.map((d) =>
    formatDefenderLine(
      {
        pokemonId: d.pokemonId,
        pokemonName: d.pokemonName,
        attackType: d.attackType,
        playerName: playerNames.get(d.userId) ?? d.userId,
      },
      getIcon,
    ),
  );

  const team =
    defenderLines.length > 0
      ? joinLinesWithinLimit(defenderLines, DISCORD_MAX_DESCRIPTION - head.length - 1)
      : "Aucun défenseur inscrit pour le moment.";

  const fields: EmbedField[] = [
    { name: "Difficulté", value: `${formatRaidDifficulty(boss.difficulty)}`, inline: true },
    { name: "Zone", value: zoneLabel, inline: true },
    { name: "Inscrits", value: `${state.defenders.length}`, inline: true },
  ];

  return buildEmbed(
    options.title ?? "👊 Équipe de défense du raid",
    spriteUrl,
    options.color ?? 0x3498db,
    `${head}\n${team}`,
    `Raid ${state.raidId}`,
    fields,
  );
}
