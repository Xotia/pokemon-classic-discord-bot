import { GuessLeaderboardEntry, getGuessParticipants, getGuessPodium } from "../guess/guessGame";
import { formatChocolateCoins } from "../guess/chocolateCoins";
import { Player } from "../../types/Player";
import { addPlayerTitle } from "./alignZarbi";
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

/**
 * Podium (D8 : départage par l'instant où le score a été atteint ; D23 : vrais
 * ex aequo au même rang, donc plus de 3 joueurs possible) et participants (D13).
 */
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

/**
 * Remet la récompense automatique de clôture à un joueur (mutation du
 * profil) : 5 000 données, et le titre pour le 1er. Les captures du podium
 * sont remises à la main par l'admin (/capture-cible-admin). Ne fait rien si
 * le marqueur est déjà présent : renvoie faux dans ce cas.
 */
export function applyClosureReward(player: Player, rank: PodiumRank | null): boolean {
  const granted = Array.isArray(player.grantedRewards) ? player.grantedRewards : [];
  if (granted.includes(NOEL_CLOSURE_REWARD_KEY)) return false;

  player.researchData = (player.researchData ?? 0) + GUESS_PARTICIPANT_REWARD;
  if (rank === 1) addPlayerTitle(player, GUESS_MASTER_TITLE);
  player.grantedRewards = [...granted, NOEL_CLOSURE_REWARD_KEY];
  return true;
}

const MEDALS: Record<PodiumRank, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };
const PRIZES: Record<PodiumRank, string> = {
  1: `une capture ciblée **non chromatique**, rareté légendaire ou moins au choix, et le titre **${GUESS_MASTER_TITLE}**`,
  2: "une capture ciblée **chromatique**, rareté mythique ou moins au choix",
  3: "une capture ciblée **non chromatique**, rareté mythique ou moins au choix",
};

/** « <@a> », « <@a> et <@b> », « <@a>, <@b> et <@c> ». */
function mentionList(userIds: string[]): string {
  const mentions = userIds.map((id) => `<@${id}>`);
  if (mentions.length <= 1) return mentions.join("");
  return `${mentions.slice(0, -1).join(", ")} et ${mentions[mentions.length - 1]}`;
}

/** Texte de l'annonce publique (sans rien quand personne n'a joué). */
export function buildClosureAnnouncement(plan: ClosurePlan): string | null {
  if (plan.participants.length === 0) return null;
  const lines = ["🎄 **Fin de l'évènement de Noël : résultats de /guess**", ""];
  if (plan.podium.length === 0) {
    lines.push("Personne n'a gagné de pièce en chocolat cette année : pas de podium.");
  } else {
    // Un rang peut être partagé (ex aequo) : une ligne par rang, rang 2 absent si deux joueurs sont 1ers.
    for (const rank of [1, 2, 3] as PodiumRank[]) {
      const entries = plan.podium.filter((p) => p.rank === rank);
      if (entries.length === 0) continue;
      const pts = formatChocolateCoins(entries[0].points);
      if (entries.length === 1) {
        lines.push(`${MEDALS[rank]} <@${entries[0].userId}> (${pts}) : ${PRIZES[rank]}.`);
      } else {
        lines.push(
          `${MEDALS[rank]} ${mentionList(entries.map((e) => e.userId))} (ex aequo, ${pts} chacun) : chacun ${PRIZES[rank]}.`,
        );
      }
    }
    lines.push(
      "",
      "Les captures du podium seront remises par l'administrateur.",
    );
  }
  const n = plan.participants.length;
  lines.push(
    "",
    `🎁 ${n === 1 ? "Le participant reçoit" : `Les ${n} participants reçoivent`} **${GUESS_PARTICIPANT_REWARD.toLocaleString("fr-FR")} données de recherche** chacun. Merci d'avoir joué !`,
  );
  return lines.join("\n");
}
