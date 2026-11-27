import { GuessLeaderboardEntry, getGuessParticipants, getGuessPodium } from "../guess/guessGame";
import { Player } from "../../types/Player";
import { addPlayerTitle } from "./alignZarbi";
import { CaptureVoucher, LEGENDARY_RARITIES, MYTHIC_OR_LOWER_RARITIES, addCaptureVoucher } from "./captureVouchers";
import { CHRISTMAS_EVENT_END } from "./christmasEventConfig";

// Clôture de l'évènement de Noël (D2, D11, D13) : logique pure, sans I/O.

/** D2 : podium annoncé le 26 décembre au matin, 8h00 à Paris (UTC+1). */
export const NOEL_CLOSURE_AT = new Date("2026-12-26T07:00:00Z");

/** D11 : titre du 1er du podium, affiché dans /pokedex. */
export const GUESS_MASTER_TITLE = "Maître du Guess 2026";

/** D13 : données de recherche offertes à chaque participant (montant fixe, hors bonus ×2). */
export const GUESS_PARTICIPANT_REWARD = 5000;

/** Marqueur posé dans le profil : la récompense de clôture n'est remise qu'une fois. */
export const NOEL_CLOSURE_REWARD_KEY = "noel2026-guess-closure";

export type PodiumRank = 1 | 2 | 3;

export interface ClosurePodiumEntry {
  rank: PodiumRank;
  userId: string;
  name: string;
  points: number;
}

export interface ClosurePlan {
  podium: ClosurePodiumEntry[];
  /** Tous les joueurs récompensés de 5 000 données (participants et podium). */
  participants: string[];
}

/** La clôture automatique peut-elle avoir lieu ? (après la fin et au plus tôt le 26 à 8h). */
export function isClosureDue(now: Date): boolean {
  return now.getTime() >= NOEL_CLOSURE_AT.getTime();
}

/** La clôture forcée (admin) : après la fin de l'évènement, ou à tout moment avec CHRISTMAS_EVENT_DEBUG=1. */
export function isForcedClosureAllowed(now: Date): boolean {
  return process.env.CHRISTMAS_EVENT_DEBUG === "1" || now.getTime() > CHRISTMAS_EVENT_END.getTime();
}

/** Podium (D8 : départage par l'instant où le score a été atteint) et participants (D13). */
export function planClosure(leaderboard: Record<string, GuessLeaderboardEntry>): ClosurePlan {
  const podium = getGuessPodium(leaderboard, 3).map((e) => ({
    rank: e.rank as PodiumRank,
    userId: e.userId,
    name: e.name,
    points: e.points,
  }));
  const participants = [...new Set([...getGuessParticipants(leaderboard), ...podium.map((p) => p.userId)])].sort();
  return { podium, participants };
}

/** Bon de capture du rang (D11). */
export function buildPodiumVoucher(rank: PodiumRank, now: Date): CaptureVoucher {
  const grantedAt = now.toISOString();
  const id = `noel2026-guess-podium-${rank}`;
  switch (rank) {
    case 1:
      return { id, label: "Bon de Noël du 1er de /guess", allowedRarities: [...LEGENDARY_RARITIES], shiny: true, grantedAt };
    case 2:
      return { id, label: "Bon de Noël du 2e de /guess", allowedRarities: [...MYTHIC_OR_LOWER_RARITIES], shiny: true, grantedAt };
    case 3:
      return { id, label: "Bon de Noël du 3e de /guess", allowedRarities: [...MYTHIC_OR_LOWER_RARITIES], shiny: false, grantedAt };
  }
}

/**
 * Remet la récompense de clôture à un joueur (mutation du profil). Ne fait
 * rien si le marqueur est déjà présent : renvoie faux dans ce cas.
 */
export function applyClosureReward(player: Player, rank: PodiumRank | null, now: Date): boolean {
  const granted = Array.isArray(player.grantedRewards) ? player.grantedRewards : [];
  if (granted.includes(NOEL_CLOSURE_REWARD_KEY)) return false;

  player.researchData = (player.researchData ?? 0) + GUESS_PARTICIPANT_REWARD;
  if (rank !== null) {
    addCaptureVoucher(player, buildPodiumVoucher(rank, now));
    if (rank === 1) addPlayerTitle(player, GUESS_MASTER_TITLE);
  }
  player.grantedRewards = [...granted, NOEL_CLOSURE_REWARD_KEY];
  return true;
}

const MEDALS: Record<PodiumRank, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };
const PRIZES: Record<PodiumRank, string> = {
  1: `une capture ciblée **légendaire chromatique** et le titre **${GUESS_MASTER_TITLE}**`,
  2: "une capture ciblée **chromatique**, rareté mythique ou moins au choix",
  3: "une capture ciblée **non chromatique**, rareté mythique ou moins au choix",
};

/** Texte de l'annonce publique (sans rien quand personne n'a joué). */
export function buildClosureAnnouncement(plan: ClosurePlan): string | null {
  if (plan.participants.length === 0) return null;
  const lines = ["🎄 **Fin de l'évènement de Noël : résultats de /guess**", ""];
  if (plan.podium.length === 0) {
    lines.push("Personne n'a marqué de point cette année : pas de podium.");
  } else {
    for (const p of plan.podium) {
      const pts = `${p.points} point${p.points > 1 ? "s" : ""}`;
      lines.push(`${MEDALS[p.rank]} <@${p.userId}> (${pts}) : ${PRIZES[p.rank]}.`);
    }
    lines.push(
      "",
      "Les captures du podium sont des bons rangés dans le profil : utilisez `/capture-cible` avec `bon: True`, dans la zone et la rareté de votre choix.",
    );
  }
  const n = plan.participants.length;
  lines.push(
    "",
    `🎁 ${n === 1 ? "Le participant reçoit" : `Les ${n} participants reçoivent`} **${GUESS_PARTICIPANT_REWARD.toLocaleString("fr-FR")} données de recherche** chacun. Merci d'avoir joué !`,
  );
  return lines.join("\n");
}
