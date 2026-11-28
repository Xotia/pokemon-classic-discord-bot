import {
  checkWordAgainstOrder,
  findPlaceholderSecretProblems,
  hashMysteryWord,
  isMysteryWord,
  normalizeMysteryWord,
  validateNoelSecret,
} from "../../../features/christmasEvent/noelSecret";

// Logique pure du script `npm run noel:secret` : aucune I/O, aucun mot réel.
// Le mot saisi n'est jamais renvoyé, ni dans le contenu produit, ni dans les
// messages (seules des lettres isolées peuvent apparaître dans un problème
// d'ordre de sortie).

/** Dernier jour de décembre où une lettre du mot peut sortir (D17). */
export const LAST_WORD_LETTER_DAY = 18;

export interface SecretSetupResult {
  /** Contenu à écrire dans `data/noel-secret.json`, absent s'il y a un problème. */
  content?: Record<string, unknown>;
  /** Problèmes bloquants : rien ne doit être écrit. */
  problems: string[];
  /** Avertissements : le fichier peut être écrit, mais il reste du travail. */
  warnings: string[];
}

// Aide écrite dans le vrai fichier, à la place de celle de l'exemple (mot
// factice, « EXEMPLE FACTICE », lore quotidien supprimé, commande de hash qui
// ferait passer le vrai mot par l'historique du shell).
export const REAL_SECRET_HELP = [
  "VRAI FICHIER, NON versionné (dépôt public) : ne jamais le commit ni le partager.",
  "motMystereSha256 = SHA-256 du mot normalisé (majuscules, sans accents ni espaces), écrit par `npm run noel:secret`. Ne pas le modifier à la main.",
  "ordreLettres = les 25 lettres B à Z, chacune une fois ; la 1re sort le 1er décembre, la 25e le 25. A est donnée d'office. Lettres du mot au plus tard en 18e position.",
  "Après toute modification : `npm run noel:secret verifier`, puis redémarrer le bot.",
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function wordProblems(word: string, order: unknown, lastDay: number): string[] {
  if (normalizeMysteryWord(word).length === 0) {
    return ["le mot est vide une fois normalisé (lettres A à Z uniquement)"];
  }
  if (!Array.isArray(order) || !order.every((l) => typeof l === "string")) {
    return []; // validateNoelSecret signale le problème d'ordreLettres.
  }
  return checkWordAgainstOrder(word, order as string[], lastDay);
}

/**
 * Construit le contenu de `data/noel-secret.json` à partir de `source` (le
 * vrai fichier s'il existe déjà, sinon l'exemple) : seul le hash est
 * remplacé, l'ordre des lettres est repris tel quel.
 */
export function buildNoelSecretContent(
  source: unknown,
  word: string,
  options: { sourceIsExample: boolean; lastDay?: number },
): SecretSetupResult {
  const lastDay = options.lastDay ?? LAST_WORD_LETTER_DAY;
  if (!isPlainObject(source)) {
    return { problems: ["le fichier source doit contenir un objet JSON"], warnings: [] };
  }

  const problems = wordProblems(word, source.ordreLettres, lastDay);
  const { _aide: _sourceHelp, loreQuotidien: _obsoleteLore, ...rest } = source; // lore quotidien supprimé
  const content: Record<string, unknown> = {
    _aide: [...REAL_SECRET_HELP],
    ...rest,
    motMystereSha256: hashMysteryWord(word),
  };

  const validation = validateNoelSecret(content);
  problems.push(...validation.problems);
  if (problems.length > 0) return { problems, warnings: [] };

  const warnings: string[] = [];
  if (options.sourceIsExample) {
    warnings.push(
      "ordreLettres vient du fichier d'exemple (valeurs factices) : remplace-le dans data/noel-secret.json, puis relance `npm run noel:secret verifier`.",
    );
  }
  return { content, problems: [], warnings };
}

/**
 * Vérifie un `data/noel-secret.json` existant avec un mot saisi : fichier
 * valide, mot conforme au hash, lettres sorties à temps.
 */
export function verifyNoelSecretWord(
  source: unknown,
  word: string,
  lastDay = LAST_WORD_LETTER_DAY,
  placeholderCheck?: { exampleHash?: string },
): { matches: boolean; problems: string[] } {
  const validation = validateNoelSecret(source);
  if (!validation.secret) return { matches: false, problems: validation.problems };
  const matches = isMysteryWord(word, validation.secret);
  const problems = matches ? [] : ["le mot saisi ne correspond pas au hash du fichier"];
  // Vrai fichier : il ne doit plus être le gabarit de l'exemple (hash, ordre).
  if (placeholderCheck) {
    problems.push(...findPlaceholderSecretProblems(validation.secret, placeholderCheck.exampleHash));
  }
  problems.push(...wordProblems(word, validation.secret.letterOrder, lastDay));
  return { matches, problems };
}

export interface HiddenInputState {
  value: string;
  done: boolean;
  cancelled: boolean;
}

export const EMPTY_INPUT: HiddenInputState = { value: "", done: false, cancelled: false };

/**
 * Applique une saisie clavier brute (mode raw du terminal) à l'état courant :
 * Entrée termine, Ctrl+C annule, Retour arrière efface, les autres caractères
 * de contrôle sont ignorés. Rien n'est affiché : c'est l'appelant qui décide
 * de l'écho.
 */
export function applyKeystrokes(state: HiddenInputState, chunk: string): HiddenInputState {
  let { value } = state;
  if (state.done || state.cancelled) return state;
  // Flèches et touches spéciales (séquences d'échappement) : ignorées.
  for (const char of chunk.replace(/\u001b\[[0-9;]*[A-Za-z~]/g, "").replace(/\u001b/g, "")) {
    if (char === "\u0003") return { value: "", done: false, cancelled: true };
    if (char === "\r" || char === "\n" || char === "\u0004") return { value, done: true, cancelled: false };
    if (char === "\u007f" || char === "\b") {
      value = [...value].slice(0, -1).join("");
      continue;
    }
    if (char < " ") continue;
    value += char;
  }
  return { value, done: false, cancelled: false };
}

// ---------------------------------------------------------------------------
// Lettres du mot en gras dans le journal (indice) : chaque lettre du mot doit
// apparaître en gras exactement une fois, sur l'ensemble des pages, dans le
// texte (jamais dans la phrase finale, déjà en gras, ni dans un mot masqué).
// Les messages ne nomment aucune lettre : seulement des nombres et des pages.
// ---------------------------------------------------------------------------

/** Une lettre seule entre `**` : `fo**r**êt`. */
const BOLD_SINGLE_LETTER = /\*\*(\p{L})\*\*/gu;
const MASKED_SPAN = /\[\[[^\[\]]*?\]\]/g;

export interface JournalPageForBoldCheck {
  page: number;
  text: string;
  referral: string;
}

export interface JournalBoldLettersReport {
  problems: string[];
  /** Nombre de lettres en gras par page, dans l'ordre des pages. */
  perPage: { page: number; count: number }[];
}

export function checkJournalBoldLetters(word: string, pages: JournalPageForBoldCheck[]): JournalBoldLettersReport {
  const target = normalizeMysteryWord(word).split("");
  const problems: string[] = [];
  const perPage: { page: number; count: number }[] = [];
  /** lettre -> pages où elle est en gras */
  const found = new Map<string, number[]>();

  for (const { page, text, referral } of pages) {
    const masked: Array<[number, number]> = [];
    for (const m of text.matchAll(MASKED_SPAN)) masked.push([m.index!, m.index! + m[0].length]);

    let count = 0;
    for (const m of text.matchAll(BOLD_SINGLE_LETTER)) {
      if (masked.some(([start, end]) => m.index! >= start && m.index! < end)) {
        problems.push(`page ${page} : une lettre en gras est dans un mot masqué [[…]] (elle s'afficherait ▒)`);
        continue;
      }
      count++;
      const letter = normalizeMysteryWord(m[1]);
      if (letter.length !== 1) {
        problems.push(`page ${page} : une lettre en gras n'est pas une lettre de A à Z`);
        continue;
      }
      found.set(letter, [...(found.get(letter) ?? []), page]);
    }
    perPage.push({ page, count });

    if (referral.includes("**")) {
      problems.push(`page ${page} : du gras dans la phrase finale (renvoi), déjà affichée en gras : à retirer`);
    }
  }

  const missing = target.filter((letter) => !found.has(letter)).length;
  if (missing > 0) {
    problems.push(`${missing} lettre${missing > 1 ? "s" : ""} du mot ${missing > 1 ? "ne sont" : "n'est"} en gras nulle part`);
  }
  for (const [letter, onPages] of found) {
    if (!target.includes(letter)) {
      problems.push(`page${onPages.length > 1 ? "s" : ""} ${onPages.join(", ")} : une lettre en gras ne fait pas partie du mot`);
    } else if (onPages.length > 1) {
      const unique = [...new Set(onPages)];
      problems.push(
        `une lettre du mot est en gras ${onPages.length} fois (page${unique.length > 1 ? "s" : ""} ${unique.join(", ")}) : une seule suffit`,
      );
    }
  }

  return { problems, perPage };
}
