import { Rarity } from "../config/rarity";
import type { CaptureVoucher } from "../features/christmasEvent/captureVouchers";

export interface PokemonCaptureStats {
  total: number;
  shiny: number;
  capturedInCurrentSeason: boolean;
}

// Suivi d'un évènement : uniquement des faits, les scores sont calculés à la lecture.
export interface ContestProgress {
  captures: Partial<Record<Rarity, number>>;
  pumpkins: number;
}

export interface Player {
  name: string;
  captureList?: Record<string, PokemonCaptureStats>;
  lastCapture?: number;
  pityCounter: number;
  lastDailyBoostDay?: string;
  xp: number;
  level: number;
  raidWins?: number;
  worldBossWins?: number;
  researchData: number;
  // Inventaire générique : id d'objet (config/items.ts) -> quantité.
  items?: Record<string, number>;
  // Suivi par évènement, clé = id d'évènement (ex. "halloween2026").
  events?: Record<string, ContestProgress>;
  // Lettres de Zarbi possédées (Noël 2026), hors Pokédex. A d'office ;
  // optionnel pour les profils pas encore migrés (lire via getOwnedUnownLetters).
  unownLetters?: string[];
  // Jour (Paris, AAAA-MM-JJ) de la dernière capture de Zarbi dans les Ruines.
  lastUnownCaptureDay?: string;
  // Titres honorifiques affichés dans /pokedex (ex. « Déchiffreur des Zarbi »).
  titles?: string[];
  // Horodatage (ms) de la dernière tentative /align-zarbi comparée au mot.
  lastAlignZarbiAt?: number;
  // Date ISO à laquelle le joueur a formé le mot des Zarbi (une seule fois).
  unownWordFoundAt?: string;
  // Bons de capture ciblée gratuite (podium /guess de Noël), consommés par /capture-cible bon:true.
  captureVouchers?: CaptureVoucher[];
  // Récompenses uniques déjà remises (ex. "noel2026-guess-closure"), pour ne jamais les remettre deux fois.
  grantedRewards?: string[];
}

export type PlayersRecord = Record<string, Player>;
