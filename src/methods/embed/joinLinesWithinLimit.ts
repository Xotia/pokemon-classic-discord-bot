/** Plafond Discord : 1024 caractères par valeur de champ. */
export const DISCORD_MAX_FIELD_VALUE = 1024;

/**
 * Assemble des lignes sous un plafond Discord en disant combien ont été
 * écartées. Tronquer en silence ferait disparaître des joueurs de l'équipe
 * affichée sans que personne ne le remarque.
 */
export function joinLinesWithinLimit(
  lines: string[],
  limit: number = DISCORD_MAX_FIELD_VALUE,
): string {
  if (lines.length === 0) return '—';

  const kept: string[] = [];
  let length = 0;

  for (let index = 0; index < lines.length; index++) {
    const remaining = lines.length - index;
    const overflowNotice = `… et ${remaining} autre(s)`;
    const candidateLength = length + lines[index].length + (kept.length > 0 ? 1 : 0);

    // On garde de quoi écrire la mention de débordement si la suite ne rentre pas.
    if (candidateLength > limit - (remaining > 1 ? overflowNotice.length + 1 : 0)) {
      kept.push(`… et ${remaining} autre(s)`);
      return kept.join('\n');
    }

    kept.push(lines[index]);
    length = candidateLength;
  }

  return kept.join('\n');
}
