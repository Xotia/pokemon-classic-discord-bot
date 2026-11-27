import { getDayKey } from "../../methods/dailyBoost/dailyBoost";
import { Player } from "../../types/Player";
import { CHRISTMAS_EVENT_START } from "./christmasEventConfig";

// Lettres de Zarbi (D14 à D16, D27). Un seul Zarbi (id 201) au Pokédex : les
// lettres vivent à part, dans `player.unownLetters`, et ne comptent ni dans le
// total du Pokédex ni dans le classement.

/** La lettre A (Zarbi existant) est donnée d'office ; restent B à Z. */
export const UNOWN_GIFTED_LETTER = "A";
export const UNOWN_ORDERED_LETTERS = "BCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

export const UNOWN_POKEMON_ID = 201;
export const UNOWN_ZONE_ID = "archaeological-ruins";
export const UNOWN_ALL_LETTERS = [UNOWN_GIFTED_LETTER, ...UNOWN_ORDERED_LETTERS];

/** Premier et dernier jour (Paris) de sortie d'une lettre. */
export const UNOWN_FIRST_RELEASE_DAY = "2026-12-01";
export const UNOWN_LAST_RELEASE_DAY = "2026-12-25";

function isDebug(): boolean {
  return process.env.CHRISTMAS_EVENT_DEBUG === "1";
}

/**
 * Répétition (`CHRISTMAS_EVENT_DEBUG=1`) : une journée de Zarbi dure 10 s.
 * Une nouvelle lettre sort toutes les 10 s depuis le démarrage du bot, et la
 * capture de Zarbi « du jour » se renouvelle toutes les 10 s.
 */
export const UNOWN_DEBUG_PERIOD_MS = 10_000;

/** Départ de l'horloge de répétition : chargement du module, donc démarrage du bot. */
const debugClockStart = Date.now();

/** Lettres valides, sans doublon, A toujours présente, dans l'ordre alphabétique. */
export function normalizeUnownLetters(letters: unknown): string[] {
  const owned = new Set<string>([UNOWN_GIFTED_LETTER]);
  if (Array.isArray(letters)) {
    for (const letter of letters) {
      if (typeof letter === "string" && UNOWN_ALL_LETTERS.includes(letter)) owned.add(letter);
    }
  }
  return UNOWN_ALL_LETTERS.filter((l) => owned.has(l));
}

/** Lettres possédées par le joueur (A comprise, même sur un profil non migré). */
export function getOwnedUnownLetters(player: Pick<Player, "unownLetters">): string[] {
  return normalizeUnownLetters(player.unownLetters);
}

/**
 * Migration douce : pose `unownLetters` (A d'office) et nettoie la liste.
 * Renvoie vrai si le joueur a été modifié.
 */
export function ensureUnownLetters(player: Pick<Player, "unownLetters">): boolean {
  const normalized = normalizeUnownLetters(player.unownLetters);
  const current = player.unownLetters;
  const unchanged =
    Array.isArray(current) &&
    current.length === normalized.length &&
    current.every((letter, i) => letter === normalized[i]);
  if (unchanged) return false;
  player.unownLetters = normalized;
  return true;
}

/** Migre tous les joueurs d'un enregistrement ; renvoie le nombre de profils modifiés. */
export function migrateUnownLettersInRecord(players: Record<string, Player>): number {
  let changed = 0;
  for (const player of Object.values(players)) {
    if (player && typeof player === "object" && ensureUnownLetters(player)) changed++;
  }
  return changed;
}

/**
 * Nombre de lettres de l'ordre secret sorties au jour (Paris) de `now`.
 * En répétition : 1 au démarrage, puis une de plus toutes les 10 s, quelle
 * que soit la date.
 */
export function getReleasedLetterCount(now: Date = new Date(), debugStart: number = debugClockStart): number {
  if (isDebug()) {
    const elapsed = Math.max(0, now.getTime() - debugStart);
    return Math.min(UNOWN_ORDERED_LETTERS.length, 1 + Math.floor(elapsed / UNOWN_DEBUG_PERIOD_MS));
  }
  const day = getDayKey(now);
  if (day < UNOWN_FIRST_RELEASE_DAY) return 0;
  if (day > UNOWN_LAST_RELEASE_DAY) return UNOWN_ORDERED_LETTERS.length;
  return Number(day.slice(8, 10));
}

/**
 * Lettres débloquées à `now` : A, puis une lettre par jour du 1er au 25
 * décembre (heure de Paris) dans l'ordre du fichier secret ; toutes après le
 * 25 (D27). Avec `CHRISTMAS_EVENT_DEBUG=1` : une de plus toutes les 10 s.
 */
export function getUnlockedUnownLetters(letterOrder: string[], now: Date = new Date()): string[] {
  return [UNOWN_GIFTED_LETTER, ...letterOrder.slice(0, getReleasedLetterCount(now))];
}

/** Lettres débloquées que le joueur n'a pas encore. */
export function getMissingUnownLetters(
  player: Pick<Player, "unownLetters">,
  unlocked: string[],
): string[] {
  const owned = new Set(getOwnedUnownLetters(player));
  return unlocked.filter((letter) => !owned.has(letter));
}

/** Tire une lettre au hasard parmi les lettres débloquées manquantes. */
export function pickMissingUnownLetter(
  player: Pick<Player, "unownLetters">,
  unlocked: string[],
  random: () => number = Math.random,
): string | undefined {
  const missing = getMissingUnownLetters(player, unlocked);
  if (missing.length === 0) return undefined;
  return missing[Math.min(missing.length - 1, Math.floor(random() * missing.length))];
}

/**
 * Accès quotidien aux Ruines (D25, D27) : du 1er décembre (Paris) sans date de
 * fin, le jeu de piste continuant après Noël (D22).
 */
export function isUnownDailyAccessActive(now: Date = new Date()): boolean {
  return isDebug() || now >= CHRISTMAS_EVENT_START;
}

/**
 * Clé de la « journée » de capture de Zarbi, stockée dans
 * `lastUnownCaptureDay` : le jour (Paris), ou en répétition la tranche de
 * 10 s (`debug-<n>`).
 */
export function getUnownCaptureKey(now: Date = new Date()): string {
  return isDebug() ? `debug-${Math.floor(now.getTime() / UNOWN_DEBUG_PERIOD_MS)}` : getDayKey(now);
}

/** Le joueur a-t-il déjà eu sa capture de Zarbi du jour (Paris) ? */
export function hasUsedUnownDailyCapture(
  player: Pick<Player, "lastUnownCaptureDay">,
  now: Date = new Date(),
): boolean {
  return player.lastUnownCaptureDay === getUnownCaptureKey(now);
}

/** Sprite animé Showdown de la lettre (`unown.gif` pour A). */
export function getUnownSpriteUrl(letter: string, isShiny = false): string {
  const folder = isShiny ? "xyani-shiny" : "xyani";
  const file = letter === UNOWN_GIFTED_LETTER ? "unown" : `unown-${letter.toLowerCase()}`;
  return `https://play.pokemonshowdown.com/sprites/${folder}/${file}.gif`;
}

/** Ligne d'affichage des lettres possédées, ex. `A · C · F (3/26)`. */
export function formatUnownLetters(player: Pick<Player, "unownLetters">): string {
  const owned = getOwnedUnownLetters(player);
  return `${owned.map((l) => `**${l}**`).join(" · ")} (${owned.length}/${UNOWN_ALL_LETTERS.length})`;
}
