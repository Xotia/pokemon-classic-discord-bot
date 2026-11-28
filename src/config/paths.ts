import path from 'path';

export const DATA_DIR = path.resolve(__dirname, '..', '..', 'data');
export const POKEMON_DB = path.join(DATA_DIR, 'pokemon-list.json');
export const POKEMON_GEN1_DB = path.join(DATA_DIR, 'pokemon-gen1.json');
export const POKEMON_GEN2_DB = path.join(DATA_DIR, 'pokemon-gen2.json');
export const POKEMON_GEN3_DB = path.join(DATA_DIR, 'pokemon-gen3.json');
// Générations 4+ : fichiers partiels (Pokémon d'évènement seulement, ids nationaux).
export const POKEMON_PARTIAL_GEN_DBS = [4, 5, 6, 7, 8].map((gen) =>
  path.join(DATA_DIR, `pokemon-gen${gen}.json`),
);

export const WORLD_BOSS_LIST_DB = path.join(DATA_DIR, 'world-boss-list.json');
export const WORLD_BOSS_DB = path.join(DATA_DIR, 'world-boss.json');
export const WORLD_BOSS_HISTORY_DB = path.join(DATA_DIR, 'world-boss-history.json');
// État global (pas par serveur) du World Boss d'Halloween : ouvert / fermé.
export const HALLOWEEN_WORLD_BOSS_DB = path.join(DATA_DIR, 'halloween_world_boss.json');

export const GUILDS_ROOT = path.join(DATA_DIR, 'guilds');
export const GUILDS_REGISTRY = path.join(DATA_DIR, 'guilds.json');
export const ZONES_UNLOCKED_DEFAULT = path.join(DATA_DIR, 'zones_unlocked.default.json');
export const ZONES_TO_UNLOCK_DEFAULT = path.join(DATA_DIR, 'zones_to_unlock.default.json');

export function guildDir(guildId: string): string {
  return path.join(GUILDS_ROOT, guildId);
}

export function playersDb(guildId: string): string {
  return path.join(guildDir(guildId), 'players.json');
}

export function statsDb(guildId: string): string {
  return path.join(guildDir(guildId), 'stats.json');
}

export function zonesUnlockedDb(guildId: string): string {
  return path.join(guildDir(guildId), 'zones_unlocked.json');
}

export function zonesToUnlockDb(guildId: string): string {
  return path.join(guildDir(guildId), 'zones_to_unlock.json');
}

export function raidStateDb(guildId: string): string {
  return path.join(guildDir(guildId), 'raid.json');
}

export function raidDifficultyDb(guildId: string): string {
  return path.join(guildDir(guildId), 'raid_difficulty.json');
}

export function othermonsDb(guildId: string): string {
  return path.join(guildDir(guildId), 'othermons.json');
}

export function meteoriteEventStateDb(guildId: string): string {
  return path.join(guildDir(guildId), 'meteorite_event.json');
}
export function halloweenEventStateDb(guildId: string): string {
  return path.join(guildDir(guildId), 'halloween_event.json');
}

export const HALLOWEEN_SPRITES_DB = path.join(DATA_DIR, 'halloween-sprites.json');
