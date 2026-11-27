import { getDayKey } from "../../methods/dailyBoost/dailyBoost";
import { buildEmbed } from "../../methods/embed/buildEmbed";
import { getCapturedPokemonHp } from "../../methods/pokemon/getCapturedPokemonHp";
import { isThePokemonGonnaBeShiny } from "../../methods/pokemon/isThePokemonGonnaBeShiny";
import { computeCaptureXp } from "../../methods/xp/computeCaptureXp";
import { addXp } from "../../methods/xp/xp";
import { Zone } from "../../types/zones";
import { readPlayers, updatePlayer, updatePlayers } from "../../utils/jsonPlayers";
import { loadUnlockedZones } from "../../utils/loadUnlockedZones";
import { getLoggerForGuild } from "../../utils/logger";
import { getAllZones } from "../../methods/zones/getAllZones";
import { getEventXpMultiplier } from "../events/eventZones";
import { isChristmasEventActive } from "./christmasEventConfig";
import { getNoelSecret } from "./noelSecret";
import {
  ensureUnownLetters,
  getUnlockedUnownLetters,
  getUnownSpriteUrl,
  hasUsedUnownDailyCapture,
  isUnownDailyAccessActive,
  migrateUnownLettersInRecord,
  pickMissingUnownLetter,
  UNOWN_ALL_LETTERS,
  UNOWN_POKEMON_ID,
  UNOWN_ZONE_ID,
} from "./unownLetters";

// Capture quotidienne de Zarbi dans les Ruines archéologiques (D25 à D27).

const UNOWN_COLOR = 0x6b5b95;

export function getUnownZone(): Zone {
  return getAllZones().find((z) => z.id === UNOWN_ZONE_ID) ?? { id: UNOWN_ZONE_ID, label: "Ruines archéologiques" };
}

/** `input` (id ou libellé) désigne-t-il les Ruines ? */
export function isUnownZoneInput(input: string | null | undefined): boolean {
  if (!input) return false;
  return input === UNOWN_ZONE_ID || input === getUnownZone().label;
}

export function isUnownZoneUnlocked(guildId: string): boolean {
  return Object.values(loadUnlockedZones(guildId))
    .flat()
    .some((z) => z.id === UNOWN_ZONE_ID);
}

/** Ruines verrouillées sur ce serveur mais ouvertes une fois par jour (D25). */
export function isUnownZoneSealed(guildId: string, now: Date = new Date()): boolean {
  return isUnownDailyAccessActive(now) && !isUnownZoneUnlocked(guildId);
}

/** Suggestion d'autocomplétion pour les Ruines scellées (sinon rien). */
export function getSealedUnownZoneSuggestion(guildId: string, now: Date = new Date()): Zone | undefined {
  return isUnownZoneSealed(guildId, now) ? getUnownZone() : undefined;
}

/** Lettres débloquées à `now`, d'après l'ordre du fichier secret. */
export function getUnlockedUnownLettersNow(now: Date = new Date()): string[] {
  const secret = getNoelSecret({ eventActive: isChristmasEventActive(now) });
  return getUnlockedUnownLetters(secret.letterOrder, now);
}

export type UnownDailyStatus = "inactive" | "already-used" | "all-owned" | "available";

/** Où en est le joueur pour la capture de Zarbi du jour (lecture seule). */
export async function getUnownDailyStatus(
  guildId: string,
  userId: string,
  now: Date = new Date(),
): Promise<UnownDailyStatus> {
  if (!isUnownDailyAccessActive(now)) return "inactive";
  const player = (await readPlayers(guildId))[userId];
  if (!player) return "inactive";
  if (hasUsedUnownDailyCapture(player, now)) return "already-used";
  if (!pickMissingUnownLetter(player, getUnlockedUnownLettersNow(now))) return "all-owned";
  return "available";
}

export type UnownGrantResult =
  | { status: "granted"; letter: string; isShiny: boolean; gainedXp: number; leveledUp: boolean; newLevel: number; ownedCount: number }
  | { status: "already-used" }
  | { status: "all-owned" };

/**
 * Donne une lettre manquante au joueur, sous le verrou du fichier joueurs :
 * marque le jour, ajoute l'XP d'un commun (bonus d'évènement compris). Ne
 * touche ni au Pokédex, ni aux stats, ni au boost quotidien, ni à la pitié.
 */
export async function grantUnownLetter(
  guildId: string,
  userId: string,
  options: { now?: Date; random?: () => number; isShiny?: boolean } = {},
): Promise<UnownGrantResult> {
  const now = options.now ?? new Date();
  const random = options.random ?? Math.random;
  const unlocked = getUnlockedUnownLettersNow(now);
  const isShiny = options.isShiny ?? isThePokemonGonnaBeShiny(guildId, UNOWN_ZONE_ID, now);
  const gainedXp = computeCaptureXp(
    getCapturedPokemonHp(guildId, UNOWN_POKEMON_ID),
    "common",
    isShiny,
    getEventXpMultiplier(UNOWN_ZONE_ID, now),
  );

  let result: UnownGrantResult = { status: "all-owned" };
  await updatePlayer(guildId, userId, (fresh) => {
    ensureUnownLetters(fresh);
    if (hasUsedUnownDailyCapture(fresh, now)) {
      result = { status: "already-used" };
      return;
    }
    const letter = pickMissingUnownLetter(fresh, unlocked, random);
    if (!letter) {
      result = { status: "all-owned" };
      return;
    }
    const previousLevel = typeof fresh.level === "number" ? fresh.level : 1;
    const xp = addXp(typeof fresh.xp === "number" ? fresh.xp : 0, gainedXp);
    fresh.xp = xp.xp;
    fresh.level = xp.level;
    fresh.researchData = (typeof fresh.researchData === "number" ? fresh.researchData : 0) + gainedXp;
    fresh.unownLetters = UNOWN_ALL_LETTERS.filter((l) => l === letter || fresh.unownLetters!.includes(l));
    fresh.lastUnownCaptureDay = getDayKey(now);
    result = {
      status: "granted",
      letter,
      isShiny,
      gainedXp,
      leveledUp: xp.level > previousLevel,
      newLevel: xp.level,
      ownedCount: fresh.unownLetters.length,
    };
  });
  return result;
}

export function buildUnownLetterEmbed(
  trainerName: string,
  result: Extract<UnownGrantResult, { status: "granted" }>,
  sealed: boolean,
) {
  const intro = sealed
    ? "Les Ruines sont scellées, mais un Zarbi s'est faufilé entre les pierres…"
    : "Un Zarbi surgit d'entre les pierres des Ruines…";
  const levelUp = result.leveledUp ? `\n\n⬆️ ${trainerName} est monté niveau ${result.newLevel} !` : "";
  return buildEmbed(
    `${result.isShiny ? "✨ " : ""}Zarbi ${result.letter}`,
    getUnownSpriteUrl(result.letter, result.isShiny),
    UNOWN_COLOR,
    `${intro}\n\n${trainerName} obtient la lettre **${result.letter}** ! ` +
      `(${result.ownedCount}/${UNOWN_ALL_LETTERS.length} lettres)${levelUp}`,
    `+${result.gainedXp} XP • +${result.gainedXp} données de recherche`,
  );
}

export const UNOWN_ALREADY_USED_MESSAGE =
  "🪨 Les pierres des Ruines restent immobiles : tu as déjà croisé un Zarbi aujourd'hui. Reviens demain !";
export const UNOWN_ALL_OWNED_MESSAGE =
  "🪨 Aucun nouveau Zarbi ne se montre : tu possèdes déjà toutes les lettres apparues pour l'instant. Reviens demain !";

/** Message à afficher pour une capture de Zarbi refusée. */
export function getUnownRefusalMessage(status: "already-used" | "all-owned"): string {
  return status === "already-used" ? UNOWN_ALREADY_USED_MESSAGE : UNOWN_ALL_OWNED_MESSAGE;
}

/** Donne la lettre et répond à l'interaction (déjà différée). */
export async function replyWithUnownLetter(
  interaction: any,
  guildId: string,
  sealed: boolean,
  now: Date = new Date(),
): Promise<UnownGrantResult> {
  const userId = interaction.user.id;
  const result = await grantUnownLetter(guildId, userId, { now });
  if (result.status !== "granted") {
    await interaction.editReply(getUnownRefusalMessage(result.status));
    return result;
  }
  const trainerName = interaction.user.globalName || interaction.user.username;
  getLoggerForGuild(guildId).info(
    `🔤 Zarbi ${result.letter}${result.isShiny ? " (Shiny)" : ""} pour ${trainerName} ` +
      `(Ruines ${sealed ? "scellées" : "débloquées"}) | XP gagnée = ${result.gainedXp} | ${result.ownedCount} lettres`,
  );
  await interaction.editReply({ embeds: [buildUnownLetterEmbed(trainerName, result, sealed)] });
  return result;
}

/** Migration au démarrage : A d'office pour tous les profils du serveur. */
export async function migrateUnownLettersForGuild(guildId: string): Promise<number> {
  let changed = 0;
  await updatePlayers(guildId, (players) => {
    changed = migrateUnownLettersInRecord(players);
  });
  if (changed > 0) getLoggerForGuild(guildId).info(`🔤 Lettres de Zarbi : ${changed} profil(s) migré(s).`);
  return changed;
}
