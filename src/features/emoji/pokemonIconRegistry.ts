import type { Client } from "discord.js";
import logger from "../../utils/logger";

/** Préfixe des emojis d'application : `pk_<numéro de Pokédex>`. */
export const POKEMON_ICON_PREFIX = "pk_";

const ICON_NAME_PATTERN = /^pk_(\d+)$/;

const icons = new Map<number, string>();

/** Résolveur d'icône : renvoie "" quand le Pokémon n'a pas d'icône. */
export type PokemonIconResolver = (pokemonId: number | null | undefined) => string;

/** Markup Discord d'un emoji custom, ou null si le nom n'est pas un `pk_<id>`. */
export function toPokemonIconEntry(
  emoji: { id: string | null; name: string | null; animated?: boolean | null },
): [number, string] | null {
  if (!emoji.id || !emoji.name) return null;
  const match = ICON_NAME_PATTERN.exec(emoji.name);
  if (!match) return null;
  return [Number(match[1]), `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`];
}

/** Icône du Pokémon (`<:pk_251:123>`), ou "" si elle n'existe pas (formes custom, emojis non envoyés). */
export const getPokemonIcon: PokemonIconResolver = (pokemonId) => {
  if (pokemonId === null || pokemonId === undefined) return "";
  return icons.get(pokemonId) ?? "";
};

/** Remplace le cache (utilisé par le chargement au démarrage et par les tests). */
export function setPokemonIcons(entries: Iterable<[number, string]>): void {
  icons.clear();
  for (const [id, markup] of entries) icons.set(id, markup);
}

/**
 * Charge les emojis d'application du bot. Un échec ne bloque rien : les
 * équipes s'affichent simplement sans icônes.
 */
export async function loadPokemonIcons(client: Client): Promise<number> {
  try {
    const emojis = await client.application?.emojis.fetch();
    if (!emojis) {
      logger.warn("[EMOJIS] Application indisponible : équipes affichées sans icônes.");
      return 0;
    }

    const entries: [number, string][] = [];
    for (const emoji of emojis.values()) {
      const entry = toPokemonIconEntry(emoji);
      if (entry) entries.push(entry);
    }

    setPokemonIcons(entries);
    logger.info(`[EMOJIS] ${entries.length} icône(s) de Pokémon chargée(s).`);
    return entries.length;
  } catch (error) {
    logger.warn({ err: error }, "[EMOJIS] Chargement des icônes impossible : équipes affichées sans icônes.");
    return 0;
  }
}
