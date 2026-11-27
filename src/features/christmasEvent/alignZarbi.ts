import { Player } from "../../types/Player";
import { Pokemon } from "../../types/Pokemon";
import { getOwnedUnownLetters } from "./unownLetters";

// /align-zarbi (D19 à D24) : logique pure, sans I/O ni Discord.

/** D23 : une tentative comparée au mot par heure et par joueur. */
export const ALIGN_ZARBI_COOLDOWN_MS = 60 * 60 * 1000;

/** D21 : titre du premier joueur du serveur qui forme le mot. */
export const UNOWN_DECIPHERER_TITLE = "Déchiffreur des Zarbi";

/** D21 : récompense du premier (Jirachi, non chromatique). */
export const FIRST_SOLVER_POKEMON_ID = 385;

/** D24 : rareté de la capture offerte aux joueurs suivants (non chromatique). */
export const FOLLOWER_REWARD_RARITY = "mythic";

/** Lettres du mot (déjà normalisé) que le joueur ne possède pas, sans doublon, triées. */
export function getMissingLettersForWord(normalizedWord: string, player: Pick<Player, "unownLetters">): string[] {
  const owned = new Set(getOwnedUnownLetters(player));
  return [...new Set(normalizedWord.split(""))].filter((l) => !owned.has(l)).sort();
}

/** Répétition (`CHRISTMAS_EVENT_DEBUG=1`) : 10 s entre deux tentatives comparées. */
export const ALIGN_ZARBI_DEBUG_COOLDOWN_MS = 10 * 1000;

/** Cooldown en vigueur : 1 h, ou 10 s en répétition. */
export function getAlignZarbiCooldownMs(): number {
  return process.env.CHRISTMAS_EVENT_DEBUG === "1" ? ALIGN_ZARBI_DEBUG_COOLDOWN_MS : ALIGN_ZARBI_COOLDOWN_MS;
}

/** Temps restant (ms) avant la prochaine tentative comparée ; 0 si possible. */
export function getAlignZarbiCooldownRemaining(
  player: Pick<Player, "lastAlignZarbiAt">,
  now: Date,
): number {
  const last = player.lastAlignZarbiAt;
  if (typeof last !== "number") return 0;
  return Math.max(0, last + getAlignZarbiCooldownMs() - now.getTime());
}

export type AlignZarbiReward = "first" | "follower";

export interface AlignZarbiSolver {
  userId: string;
  name: string;
  /** Date ISO. */
  foundAt: string;
  reward: AlignZarbiReward;
}

/** État du serveur : qui a formé le mot, dans l'ordre. */
export interface AlignZarbiState {
  solvers: AlignZarbiSolver[];
}

export function createEmptyAlignZarbiState(): AlignZarbiState {
  return { solvers: [] };
}

/**
 * Inscrit un joueur qui vient de former le mot : premier du serveur ou
 * suivant. Un joueur déjà inscrit n'est pas réinscrit (`already`).
 */
export function registerAlignZarbiSolver(
  state: AlignZarbiState,
  userId: string,
  name: string,
  now: Date,
): { state: AlignZarbiState; outcome: AlignZarbiReward | "already" } {
  if (state.solvers.some((s) => s.userId === userId)) return { state, outcome: "already" };
  const reward: AlignZarbiReward = state.solvers.length === 0 ? "first" : "follower";
  return {
    state: { ...state, solvers: [...state.solvers, { userId, name, foundAt: now.toISOString(), reward }] },
    outcome: reward,
  };
}

/**
 * Tirage de la récompense D24 : un mythique des générations 1 à 3 (hors
 * Pokémon d'évènement), de préférence un que le joueur n'a jamais capturé.
 */
export function pickFollowerRewardPokemon(
  catalog: Pokemon[],
  capturedIds: ReadonlySet<number>,
  random: () => number = Math.random,
): Pokemon | null {
  const pool = catalog.filter((p) => p.rarity === FOLLOWER_REWARD_RARITY && p.generation >= 1 && p.generation <= 3);
  if (pool.length === 0) return null;
  const uncaptured = pool.filter((p) => !capturedIds.has(p.id));
  const source = uncaptured.length > 0 ? uncaptured : pool;
  return source[Math.floor(random() * source.length)] ?? source[0];
}

/** Ajoute un titre au profil (sans doublon). Renvoie vrai s'il a été ajouté. */
export function addPlayerTitle(player: Pick<Player, "titles">, title: string): boolean {
  const titles = Array.isArray(player.titles) ? player.titles : [];
  if (titles.includes(title)) return false;
  player.titles = [...titles, title];
  return true;
}
