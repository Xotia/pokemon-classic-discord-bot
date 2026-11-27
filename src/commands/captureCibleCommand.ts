import { createProfileIfNeeded } from "../methods/player/createProfileIfNeeded";
import { ensureGuildDataFiles } from "../config/guilds";
import { getTargetedCaptureMode, isTargetableRarity } from "../config/researchCost";
import { handleTargetedCapture } from "../methods/research/handleTargetedCapture";
import { readPlayers } from "../utils/jsonPlayers";
import { rarityList } from "../config/rarity";
import { describeVoucher, findVoucherForRarity, getCaptureVouchers } from "../features/christmasEvent/captureVouchers";

export async function captureCibleCommand(interaction: any) {
  await interaction.deferReply();

  const guildId = interaction.guildId;
  if (!guildId) {
    await interaction.editReply("Cette commande n'est disponible que sur un serveur.");
    return;
  }
  ensureGuildDataFiles(guildId);

  createProfileIfNeeded(interaction, guildId);

  const zone = interaction.options.getString("zone", true);
  const rarity = interaction.options.getString("rarity", true);
  // true : déjà capturés · false : jamais capturés · absent : tous (voir getTargetedCaptureMode).
  const mode = getTargetedCaptureMode(interaction.options.getBoolean("deja_capture"));

  if (!isTargetableRarity(rarity)) {
    await interaction.editReply("Rareté invalide.");
    return;
  }

  const target = { userId: interaction.user.id, name: interaction.user.globalName || interaction.user.username };

  // bon:true : capture offerte avec un bon du profil (podium /guess de Noël).
  if (interaction.options.getBoolean("bon") === true) {
    const player = (await readPlayers(guildId))[target.userId];
    const voucher = findVoucherForRarity(player, rarity);
    if (!voucher) {
      const vouchers = getCaptureVouchers(player);
      const label = (r: string) => rarityList.find((x) => x.rarity === r)?.french ?? r;
      await interaction.editReply(
        vouchers.length === 0
          ? "Tu n'as aucun bon de capture."
          : `Aucun de tes bons ne couvre cette rareté. Tes bons :\n${vouchers.map((v) => `- ${describeVoucher(v, label)}`).join("\n")}`,
      );
      return;
    }
    await handleTargetedCapture(interaction, guildId, zone, rarity, target, { chargeCost: false, mode, voucher });
    return;
  }

  await handleTargetedCapture(interaction, guildId, zone, rarity, target, { chargeCost: true, mode });
}
