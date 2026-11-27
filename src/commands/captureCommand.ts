import { checkIfUserCanCatch } from "../methods/cooldown/checkIfUserCanCatch";
import { logCaptureLocationSelection } from "../methods/zones/logCaptureLocationSelection";
import { resolveCaptureLocation } from "../methods/zones/resolveCaptureLocation";
import { getCapturePlayer } from "../methods/player/getCapturePlayer";
import { tryCatchPokemon } from "../methods/pokemon/tryCatchPokemon";
import { handleNoPokemonFound } from "../methods/pokemon/handleNoPokemonFound";
import { handleSuccessfulCapture } from "../methods/pokemon/handleSuccessfulCapture";
import { createProfileIfNeeded } from "../methods/player/createProfileIfNeeded";
import { ensureGuildDataFiles } from "../config/guilds";
import {
  getUnownDailyStatus,
  getUnownRefusalMessage,
  isUnownZoneInput,
  isUnownZoneSealed,
  replyWithUnownLetter,
} from "../features/christmasEvent/unownCapture";
import { UNOWN_ZONE_ID } from "../features/christmasEvent/unownLetters";
import { handleJournalAfterCapture } from "../features/christmasEvent/noelJournalDiscovery";

export async function captureCommand(interaction: any) {
  await interaction.deferReply();

  const guildId = interaction.guildId;
  if (!guildId) {
    await interaction.editReply("Cette commande n'est disponible que sur un serveur.");
    return;
  }
  ensureGuildDataFiles(guildId);

  createProfileIfNeeded(interaction, guildId);
  const now = new Date();

  // Ruines verrouillées (D25) : une capture par jour, qui ne donne qu'une lettre de Zarbi.
  if (isUnownZoneInput(interaction.options.getString("zone")) && isUnownZoneSealed(guildId, now)) {
    const status = await getUnownDailyStatus(guildId, interaction.user.id, now);
    if (status === "already-used" || status === "all-owned") {
      await interaction.editReply(getUnownRefusalMessage(status));
      return;
    }
    const canCatch = await checkIfUserCanCatch(interaction, guildId, UNOWN_ZONE_ID);
    if (!canCatch) return;
    const sealedResult = await replyWithUnownLetter(interaction, guildId, true, now);
    // Page 12 du journal : les Ruines scellées ne s'ouvrent qu'à cette capture quotidienne (D33).
    if (sealedResult.status === "granted") await handleJournalAfterCapture(interaction, guildId, UNOWN_ZONE_ID, { now });
    return;
  }

  const location = await resolveCaptureLocation(interaction, guildId);
  if (!location) return;

  logCaptureLocationSelection(guildId, location);

  const { generation, zone } = location;

  const canCatch = await checkIfUserCanCatch(interaction, guildId, location.zone);
  if (!canCatch) return;

  // Ruines débloquées (D25) : la première capture du jour donne la lettre de Zarbi.
  if (zone === UNOWN_ZONE_ID && (await getUnownDailyStatus(guildId, interaction.user.id, now)) === "available") {
    const result = await replyWithUnownLetter(interaction, guildId, false, now);
    if (result.status === "granted") await handleJournalAfterCapture(interaction, guildId, UNOWN_ZONE_ID, { now });
    return;
  }

  const player = getCapturePlayer(interaction, guildId);
  if (!player) return;

  const { pokemonCatched, rarity, dailyBoostDay } = await tryCatchPokemon(
    guildId,
    player,
    generation,
    zone,
  );

  if (!pokemonCatched) {
    await handleNoPokemonFound(interaction, guildId, rarity);
    return;
  }

  await handleSuccessfulCapture(
    interaction,
    guildId,
    player,
    pokemonCatched,
    rarity,
    zone,
    dailyBoostDay,
  );

  // Journal du chercheur (D32) : tirage seulement dans la zone de la prochaine page du serveur.
  await handleJournalAfterCapture(interaction, guildId, zone, { now });
}
