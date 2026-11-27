import { readPlayers, updatePlayer } from "../../utils/jsonPlayers";
import { registerCapturedPokemon } from "../player/registerCapturedPokemon";
import { addAllStats } from "../stats/addAllStats";
import { getCapturedPokemonHp } from "../pokemon/getCapturedPokemonHp";
import { buildCapturedPokemonEmbed } from "../embed/buildCapturedPokemonEmbed";
import { addXp } from "../xp/xp";
import { computeCaptureXp } from "../xp/computeCaptureXp";
import { InsufficientResearchDataError } from "./InsufficientResearchDataError";
import { getEventXpMultiplier } from "../../features/events/eventZones";
import { Player } from "../../types/Player";
import { Pokemon } from "../../types/Pokemon";
import { Rarity } from "../../config/rarity";
import { consumeCaptureVoucher } from "../../features/christmasEvent/captureVouchers";

export interface GrantCapturedPokemonParams {
  guildId: string;
  userId: string;
  /** Nom affiché si le profil n'en a pas. */
  fallbackName: string;
  pokemon: Pokemon;
  /** Rareté utilisée pour l'XP (celle du tirage). */
  rarity: Rarity;
  isShiny: boolean;
  /** Zone affichée dans l'embed et prise en compte pour le bonus d'XP (facultative). */
  zone?: string;
  /**
   * Coût en données de recherche. `null` : capture cadeau, les données de
   * recherche ne sont ni débitées ni créditées.
   */
  cost: number | null;
  /**
   * Bon de capture à consommer dans la même écriture que la capture. Absent du
   * profil (déjà utilisé) : `VoucherUnavailableError`, rien n'est enregistré.
   */
  consumeVoucherId?: string;
}

/** Le bon demandé n'est plus dans le profil (déjà consommé). */
export class VoucherUnavailableError extends Error {
  constructor(public readonly voucherId: string) {
    super(`Bon de capture ${voucherId} indisponible`);
    this.name = "VoucherUnavailableError";
  }
}

export interface GrantCapturedPokemonResult {
  embed: ReturnType<typeof buildCapturedPokemonEmbed>["embed"];
  gainedXp: number;
  newLevel: number;
  remainingBalance: number;
  isInPokedex: boolean;
}

/**
 * Enregistre un Pokémon déjà tiré chez le joueur : XP, Pokédex, statistiques,
 * et, si `cost` n'est pas null, débit du coût (avec crédit de l'XP en données
 * de recherche). Ne répond pas à Discord : renvoie l'embed à afficher.
 *
 * Lève `InsufficientResearchDataError` si le solde ne couvre plus le coût, et
 * une `Error` si le profil n'existe pas.
 */
export async function grantCapturedPokemon(
  params: GrantCapturedPokemonParams,
): Promise<GrantCapturedPokemonResult> {
  const { guildId, userId, fallbackName, pokemon, rarity, isShiny, zone, cost, consumeVoucherId } = params;

  const players = await readPlayers(guildId);
  const playerSnapshot = players[userId];
  if (!playerSnapshot) {
    throw new Error(`Player with ID ${userId} not found`);
  }

  const gainedXp = computeCaptureXp(
    getCapturedPokemonHp(guildId, pokemon.id),
    rarity,
    isShiny,
    getEventXpMultiplier(zone),
  );

  let remainingBalance = playerSnapshot.researchData ?? 0;
  let newLevel = playerSnapshot.level ?? 1;

  await updatePlayer(guildId, userId, (fresh) => {
    // Avant toute mutation : un bon déjà consommé annule la capture entière.
    if (consumeVoucherId !== undefined && !consumeCaptureVoucher(fresh, consumeVoucherId)) {
      throw new VoucherUnavailableError(consumeVoucherId);
    }
    const xpGain = addXp(fresh.xp ?? 0, gainedXp);
    fresh.xp = xpGain.xp;
    fresh.level = xpGain.level;

    // Capture cadeau : les données de recherche ne bougent pas du tout.
    if (cost !== null) {
      const freshBalance = fresh.researchData ?? 0;
      if (freshBalance < cost) {
        throw new InsufficientResearchDataError(cost, freshBalance);
      }
      fresh.researchData = freshBalance - cost + gainedXp;
    }

    registerCapturedPokemon(fresh, pokemon.id, isShiny);

    remainingBalance = fresh.researchData;
    newLevel = xpGain.level;
  });

  const previousLevel = playerSnapshot.level ?? 1;
  const leveledUp = newLevel > previousLevel;
  const trainerName = playerSnapshot.name ?? fallbackName;

  // Snapshot local utilisé uniquement pour la construction de l'embed :
  // sa captureList reflète volontairement l'état AVANT enregistrement de la
  // capture (registerCapturedPokemon n'a été appelé que sur `fresh`, jamais
  // sur cet objet), afin que buildCapturedPokemonEmbed détecte correctement
  // s'il s'agit d'un nouveau Pokémon pour le pokédex.
  const playerForEmbed: Player = {
    ...playerSnapshot,
    xp: addXp(playerSnapshot.xp ?? 0, gainedXp).xp,
    level: newLevel,
    researchData: remainingBalance,
  };

  const { embed, isInPokedex } = buildCapturedPokemonEmbed({
    guildId,
    player: playerForEmbed,
    playerId: userId,
    pokemon,
    isShiny,
    trainerName,
    gainedXp,
    leveledUp,
    newLevel,
    zone,
  });

  await addAllStats(guildId, pokemon, isShiny, playerForEmbed);

  return { embed, gainedXp, newLevel, remainingBalance, isInPokedex };
}
