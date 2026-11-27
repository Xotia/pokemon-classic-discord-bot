/**
 * Réglages de la difficulté adaptative des raids normaux.
 *
 * D = clamp(MIN, MAX, N_attendu × P × T × alea × zoneFactor), arrondi à l'entier le plus proche.
 * Tout ce qui se règle à la main est ici ; la logique est dans
 * features/raid/adaptiveDifficulty.ts.
 */
export const RAID_DIFFICULTY_SETTINGS = {
  /** Bornes de la difficulté finale (entière). */
  minDifficulty: 1,
  maxDifficulty: 8,

  /**
   * N_attendu : lissage (EMA) du nombre d'inscrits, 0 inclus. 0,5 plutôt que
   * 0,3 : un serveur qui se remet à jouer est suivi en 2 à 3 raids au lieu de 5
   * à 8 (simulation sur l'historique de prod, nov. 2026).
   */
  registrantsAlpha: 0.5,
  /** Valeur de départ d'un serveur sans historique (plafonnée par les joueurs actifs). */
  defaultExpectedRegistrants: 3,
  /** Plancher du nombre d'inscrits attendu une fois plafonné. */
  minExpectedRegistrants: 1,
  /** Un joueur est actif si sa dernière capture date de moins de ce délai. */
  activePlayerWindowMs: 7 * 24 * 60 * 60 * 1000,

  /** P : puissance par joueur, lissage (EMA) des observations. */
  powerAlpha: 0.25,
  defaultPowerPerPlayer: 0.9,
  /** Plancher de P, pour qu'une observation aberrante ne le ramène jamais à 0. */
  minPowerPerPlayer: 0.05,
  /**
   * Plafond du ratio limite pris en compte pour P : une victoire écrasante
   * (un légendaire seul face à un boss faible) ne peut pas faire exploser P.
   * L'historique garde le ratio brut.
   */
  maxLimitRatio: 2,

  /** T : pression. */
  defaultPressure: 0.85,
  pressureOnWin: 0.03,
  pressureOnLoss: -0.05,
  minPressure: 0.6,
  maxPressure: 1.2,

  /** alea : tirage uniforme dans [min, max]. */
  randomFactorMin: 0.85,
  randomFactorMax: 1.15,

  /** Facteur appliqué à un raid « nouvelle zone ». */
  newZoneFactor: 0.85,

  /** Nombre d'entrées conservées dans l'historique du serveur. */
  historySize: 20,
} as const;
