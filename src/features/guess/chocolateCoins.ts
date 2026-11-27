import { loadGuessState } from "./guessState.service";

// Pièces en chocolat : le nom que voient les joueurs pour les points de /guess
// (`leaderboard[userId].points`). Une pièce par mystère trouvé en premier
// pendant l'évènement ; elles décident du podium du 26 décembre.

export const CHOCOLATE_COIN_EMOJI = "🪙";

/** Ex. `1 pièce en chocolat`, `3 pièces en chocolat` (0 au singulier, comme en français). */
export function formatChocolateCoins(count: number): string {
  return `${count} pièce${count > 1 ? "s" : ""} en chocolat`;
}

/** Pièces en chocolat du joueur sur ce serveur (0 s'il n'a jamais trouvé). */
export async function getChocolateCoins(guildId: string, userId: string): Promise<number> {
  const entry = (await loadGuessState(guildId)).leaderboard[userId];
  return typeof entry?.points === "number" ? entry.points : 0;
}
