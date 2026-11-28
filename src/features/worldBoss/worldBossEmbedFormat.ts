import { WorldBossStats } from '../../types/worldBoss/WorldBossStats';

// Déplacés dans methods/embed (partagés avec le raid) ; réexportés pour ne pas casser les imports.
export { DISCORD_MAX_FIELD_VALUE, joinLinesWithinLimit } from '../../methods/embed/joinLinesWithinLimit';

/** Plafond Discord : 25 champs par embed. */
export const DISCORD_MAX_FIELDS = 25;

export const WORLD_BOSS_STAT_LABELS: Record<keyof WorldBossStats, string> = {
  hp: 'PV',
  attack: 'Attaque',
  defense: 'Défense',
  specialAttack: 'Attaque Spé.',
  specialDefense: 'Défense Spé.',
  speed: 'Vitesse',
};

export const WORLD_BOSS_STAT_ORDER: (keyof WorldBossStats)[] = [
  'hp',
  'attack',
  'defense',
  'specialAttack',
  'specialDefense',
  'speed',
];

export function formatWorldBossStats(stats: WorldBossStats): string {
  return WORLD_BOSS_STAT_ORDER.map(
    (stat) => `${WORLD_BOSS_STAT_LABELS[stat]} : **${Math.round(stats[stat])}**`,
  ).join('\n');
}

export function formatStatDiffs(statDiffs: WorldBossStats): string {
  return WORLD_BOSS_STAT_ORDER.filter((stat) => stat !== 'hp')
    .map((stat) => {
      const diff = Math.round(statDiffs[stat]);
      const sign = diff >= 0 ? '+' : '';
      return `${WORLD_BOSS_STAT_LABELS[stat]} : **${sign}${diff}**`;
    })
    .join('\n');
}

export function formatMissingStats(missingStats: string[]): string {
  const labels = missingStats
    .map((stat) => WORLD_BOSS_STAT_LABELS[stat as keyof WorldBossStats])
    .filter(Boolean);

  if (labels.length === 0) return '';
  if (labels.length === 1) return labels[0];
  return `${labels.slice(0, -1).join(', ')} et ${labels[labels.length - 1]}`;
}

export function formatParisTime(isoDate: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(isoDate));
}
