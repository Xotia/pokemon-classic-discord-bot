/**
 * Emojis Unicode des 18 types d'attaque (aucun envoi sur Discord, ils
 * s'affichent partout). Les clés sont les mêmes que `TYPE_LABELS`.
 */
export const TYPE_EMOJIS: Record<string, string> = {
  normal: "⚪",
  water: "💧",
  fire: "🔥",
  grass: "🌿",
  electric: "⚡",
  bug: "🐛",
  poison: "☠️",
  flying: "🪶",
  fighting: "🥊",
  rock: "🪨",
  ground: "🌍",
  psychic: "🔮",
  ghost: "👻",
  dark: "🌑",
  ice: "❄️",
  steel: "⚙️",
  dragon: "🐉",
  fairy: "🧚",
};

/** Emoji du type, ou chaîne vide si le type est inconnu. */
export function getTypeEmoji(type: string): string {
  return TYPE_EMOJIS[type] ?? "";
}
