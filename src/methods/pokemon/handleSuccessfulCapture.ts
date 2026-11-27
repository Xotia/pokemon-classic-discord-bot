import { getLoggerForGuild } from "../../utils/logger";
import { displayLogs } from "../console-logs/displayLogs";
import { buildCapturedPokemonEmbed } from "../embed/buildCapturedPokemonEmbed";
import { registerCapturedPokemon } from "../player/registerCapturedPokemon";
import { updatePlayer } from "../../utils/jsonPlayers";
import { addAllStats } from "../stats/addAllStats";
import { isThePokemonGonnaBeShiny } from "./isThePokemonGonnaBeShiny";
import { addXp } from "../xp/xp";
import { computeCaptureXp } from "../xp/computeCaptureXp";
import { getCapturedPokemonHp } from "./getCapturedPokemonHp";
import { getEventXpMultiplier } from "../../features/events/eventZones";
import {
  isContestCapture,
  recordContestCapture,
  rollPumpkin,
} from "../../features/halloweenEvent/halloweenContest.service";

export async function handleSuccessfulCapture(
  interaction: any,
  guildId: string,
  player: any,
  pokemonCatched: any,
  rarity: string,
  zone: string,
  dailyBoostDay?: string,
  random: () => number = Math.random,
  now: Date = new Date(),
) {
  const isShiny = isThePokemonGonnaBeShiny(guildId, zone, now);
  const trainerName = player.name;

  const currentXp = typeof player.xp === "number" ? player.xp : 0;
  const previousLevel = typeof player.level === "number" ? player.level : 1;

  const gainedXp = computeCaptureXp(
    getCapturedPokemonHp(guildId, pokemonCatched.id),
    rarity,
    isShiny,
    getEventXpMultiplier(zone, now),
  );
  // Concours : seule cette voie (/capture) compte, jamais la capture ciblée ni les cadeaux admin.
  const countsForContest = isContestCapture(zone, now);
  const pumpkinFound = countsForContest && rollPumpkin(random);

  const xpResult = addXp(currentXp, gainedXp);
  const leveledUp = xpResult.level > previousLevel;

  player.xp = xpResult.xp;
  player.level = xpResult.level;
  player.researchData = (typeof player.researchData === "number" ? player.researchData : 0) + gainedXp;

  const { embed, footer, isInPokedex } = buildCapturedPokemonEmbed({
    guildId,
    player,
    playerId: interaction.user.id,
    pokemon: pokemonCatched,
    isShiny,
    trainerName,
    gainedXp,
    leveledUp,
    newLevel: xpResult.level,
    zone,
    dailyBoost: dailyBoostDay !== undefined,
    pumpkinFound,
  });

  getLoggerForGuild(guildId).info(
    `🎉 Capturé: ${pokemonCatched.name} (Rareté = ${rarity}) (Zone = ${zone})${isShiny ? " (Shiny)" : ""}${!isInPokedex ? " (Nouveau dans le Pokédex)" : ""} | XP gagnée = ${gainedXp} | Niveau = ${xpResult.level}`,
  );

  await interaction.editReply({ embeds: [embed] });

  displayLogs(guildId, interaction, pokemonCatched, isShiny, !isInPokedex, footer);

  registerCapturedPokemon(player, pokemonCatched.id, isShiny);

  await addAllStats(guildId, pokemonCatched, isShiny, player);

  await updatePlayer(guildId, interaction.user.id, (fresh) => {
    const xpGain = addXp(typeof fresh.xp === "number" ? fresh.xp : 0, gainedXp);
    fresh.xp = xpGain.xp;
    fresh.level = xpGain.level;
    fresh.researchData = (typeof fresh.researchData === "number" ? fresh.researchData : 0) + gainedXp;
    fresh.pityCounter = player.pityCounter;
    // Consommé seulement sur une capture réussie : une zone vide ne brûle pas le boost.
    if (dailyBoostDay) fresh.lastDailyBoostDay = dailyBoostDay;
    registerCapturedPokemon(fresh, pokemonCatched.id, isShiny);
    // Même écriture verrouillée que la capture : pas de second écrivain, pas de point perdu.
    if (countsForContest) recordContestCapture(fresh, rarity, pumpkinFound);
  });
}
