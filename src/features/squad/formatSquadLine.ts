import { getTypeEmoji } from "../../config/typeEmojis";
import { getTypeLabel } from "../../config/typeLabels";
import { getPokemonIcon, type PokemonIconResolver } from "../emoji/pokemonIconRegistry";

/** Assemble des morceaux en ignorant les vides : jamais de double espace ni d'espace en bord. */
function joinParts(parts: string[]): string {
  return parts.filter((part) => part.length > 0).join(" ");
}

/** `🌿 Plante` ; sans emoji connu, le libellé seul ; type inconnu : le type brut. */
export function formatAttackType(type: string): string {
  return joinParts([getTypeEmoji(type), getTypeLabel(type)]);
}

/** `(type d'attaque : 🌿 Plante)` */
export function formatAttackTypeNote(type: string): string {
  return `(type d'attaque : ${formatAttackType(type)})`;
}

export type SquadPokemon = {
  pokemonId?: number | null;
  pokemonName: string;
  attackType: string;
};

/** `<icône> Celebi (type d'attaque : 🌿 Plante) — **Xotia**` */
export function formatDefenderLine(
  defender: SquadPokemon & { playerName: string },
  getIcon: PokemonIconResolver = getPokemonIcon,
): string {
  const pokemon = joinParts([
    getIcon(defender.pokemonId),
    defender.pokemonName,
    formatAttackTypeNote(defender.attackType),
  ]);
  return `${pokemon} — **${defender.playerName}**`;
}

/** `⚔️ Attaquant : <icône> **Groudon** (type d'attaque : 🌍 Sol)` */
export function formatAttackerLine(
  attacker: SquadPokemon,
  getIcon: PokemonIconResolver = getPokemonIcon,
): string {
  return joinParts([
    "⚔️ Attaquant :",
    getIcon(attacker.pokemonId),
    `**${attacker.pokemonName}**`,
    formatAttackTypeNote(attacker.attackType),
  ]);
}

/** `Celebi <icône> (type d'attaque : 🌿 Plante)` : le Pokémon d'un joueur dans une phrase de confirmation. */
export function formatPokemonInline(
  pokemon: SquadPokemon,
  getIcon: PokemonIconResolver = getPokemonIcon,
): string {
  return joinParts([
    pokemon.pokemonName,
    getIcon(pokemon.pokemonId),
    formatAttackTypeNote(pokemon.attackType),
  ]);
}
