import { TargetableRarity } from "../../config/researchCost";
import { Player } from "../../types/Player";

// Bons de capture ciblée gratuite (podium de /guess, D11) : logique pure.
//
// Un bon est stocké dans le profil du joueur et consommé par
// `/capture-cible bon:true` : le joueur choisit la zone, la rareté (parmi
// celles du bon) et l'option deja_capture comme pour une capture ciblée
// normale. La capture est une capture cadeau (ni débit ni crédit de données
// de recherche, pas de cooldown) et le chromatique est imposé par le bon.
// Le bon n'est retiré du profil que dans la même écriture que la capture
// (voir grantCapturedPokemon) : il ne peut servir qu'une fois, et une
// capture annulée (zone sans Pokémon de cette rareté, etc.) le laisse intact.

export interface CaptureVoucher {
  /** Identifiant stable (ex. `noel2026-guess-podium-1`). */
  id: string;
  /** Libellé affiché au joueur. */
  label: string;
  /** Raretés que le joueur peut choisir avec ce bon. */
  allowedRarities: TargetableRarity[];
  /** Chromatique imposé (true) ou interdit (false). */
  shiny: boolean;
  /** Date ISO de remise. */
  grantedAt: string;
}

/** Raretés « mythique ou moins » (D11, 2e et 3e du podium). */
export const MYTHIC_OR_LOWER_RARITIES: TargetableRarity[] = [
  "common",
  "uncommon",
  "rare",
  "very_rare",
  "epic",
  "ultra_rare",
  "mythic",
];

/** Raretés légendaires (D11, 1er du podium) : légendaire et légendaire itinérant. */
export const LEGENDARY_RARITIES: TargetableRarity[] = ["legendary", "legendary_wandering"];

export function getCaptureVouchers(player: Pick<Player, "captureVouchers"> | undefined): CaptureVoucher[] {
  return Array.isArray(player?.captureVouchers) ? player.captureVouchers : [];
}

/** Ajoute un bon s'il n'est pas déjà présent (même id). Renvoie vrai s'il a été ajouté. */
export function addCaptureVoucher(player: Pick<Player, "captureVouchers">, voucher: CaptureVoucher): boolean {
  const vouchers = getCaptureVouchers(player);
  if (vouchers.some((v) => v.id === voucher.id)) return false;
  player.captureVouchers = [...vouchers, voucher];
  return true;
}

/**
 * Premier bon du joueur valable pour cette rareté. Si plusieurs conviennent,
 * le plus restrictif passe en premier (moins de raretés autorisées) : un bon
 * légendaire n'est jamais gâché sur une rareté qu'un autre bon couvre.
 */
export function findVoucherForRarity(
  player: Pick<Player, "captureVouchers"> | undefined,
  rarity: TargetableRarity,
): CaptureVoucher | undefined {
  return getCaptureVouchers(player)
    .filter((v) => v.allowedRarities.includes(rarity))
    .sort((a, b) => a.allowedRarities.length - b.allowedRarities.length)[0];
}

/**
 * Retire le bon du profil. Renvoie vrai s'il était présent (sinon il a déjà
 * été consommé : la capture ne doit pas avoir lieu).
 */
export function consumeCaptureVoucher(player: Pick<Player, "captureVouchers">, voucherId: string): boolean {
  const vouchers = getCaptureVouchers(player);
  if (!vouchers.some((v) => v.id === voucherId)) return false;
  player.captureVouchers = vouchers.filter((v) => v.id !== voucherId);
  return true;
}

export function describeVoucher(voucher: CaptureVoucher, rarityLabel: (r: TargetableRarity) => string): string {
  const rarities = voucher.allowedRarities.map(rarityLabel).join(", ");
  return `${voucher.label} : ${voucher.shiny ? "chromatique" : "non chromatique"}, rareté ${rarities}`;
}
