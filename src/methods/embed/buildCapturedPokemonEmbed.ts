import { getPokemonSpriteUrl } from "../pokemon/getPokemonSpriteUrl";
import { getEventSprite } from "../../features/halloweenEvent/halloweenSprites";
import { isPokemonInPokedex } from "../pokedex/isPokemonInPokedex";
import { defineRarityColor } from "../rarity/defineRarityColor";
import { buildTitleForRandomCaptureEmbed } from "./buildTitleForRandomCaptureEmbed";
import { buildDescriptionForPokemonCaptureEmbed } from "./buildDescriptionForRandomCaptureEmbed";
import { editFooter } from "./editFooter";
import { buildEmbed } from "./buildEmbed";
import { PUMPKIN_POINTS } from "../../config/halloweenContest";
import { BuildCapturedPokemonEmbedParams } from "../../types/Params";

export function buildCapturedPokemonEmbed({
  guildId,
  player,
  playerId,
  pokemon,
  isShiny,
  trainerName,
  gainedXp,
  leveledUp = false,
  newLevel,
  isAlreadyInPokedex,
  isFirstCaptureThisSeason,
  zone,
  dailyBoost = false,
  pumpkinFound = false,
}: BuildCapturedPokemonEmbedParams) {
  const spriteUrl = getEventSprite(pokemon, isShiny) ?? getPokemonSpriteUrl(isShiny, pokemon);
  const isInPokedex = isAlreadyInPokedex ?? isPokemonInPokedex(guildId, player, pokemon.id, playerId);

  // Etat avant capture : le joueur doit deja avoir une entree, sans capture cette saison.
  const entry = player?.captureList?.[pokemon.id];
  const firstThisSeason =
    isFirstCaptureThisSeason ?? (isInPokedex && !!entry && entry.capturedInCurrentSeason !== true);

  const color = defineRarityColor(pokemon.rarity, isShiny);
  const title = buildTitleForRandomCaptureEmbed(isShiny, pokemon, color);

  const baseDescription = buildDescriptionForPokemonCaptureEmbed({
    guildId,
    pokemon,
    isShiny,
    isNewPokemon: !isInPokedex,
    isFirstCaptureThisSeason: firstThisSeason,
    trainerName,
    zone,
  });

  const levelUpMessage =
    leveledUp && typeof newLevel === "number"
      ? `\n\n⬆️ ${trainerName} est monté niveau ${newLevel} !`
      : "";

  const dailyBoostMessage = dailyBoost
    ? "\n\n🌅 Boost quotidien : première capture du jour, raretés boostées !"
    : "";

  const description = `${baseDescription}${dailyBoostMessage}${levelUpMessage}`;

  const footer = editFooter({
    pokemonName: pokemon.name,
    isInPokedex,
    trainerName,
    gainedXp,
  });

  const embed = buildEmbed(
    title,
    spriteUrl,
    color.color,
    description,
    footer,
    pumpkinFound
      ? [
          {
            name: "🎃 Citrouille",
            value: `Tu as trouvé une citrouille ! (+${PUMPKIN_POINTS} points)`,
            inline: false,
          },
        ]
      : [],
  );

  return {
    embed,
    footer,
    isInPokedex,
  };
}