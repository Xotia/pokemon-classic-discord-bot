/** Affichage de la difficulté d'un raid, toujours en nombre rond (ex. ×3). */
export function formatRaidDifficulty(difficulty: number | null | undefined): string {
  return typeof difficulty === "number" && Number.isFinite(difficulty) ? `×${Math.round(difficulty)}` : "?";
}
