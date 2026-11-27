import {
  checkWordAgainstOrder,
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

// Lignes d'aide de l'exemple qui n'ont plus de sens dans le vrai fichier :
// la mention du mot factice, et la commande qui ferait passer le vrai mot par
// l'historique du shell.
const OBSOLETE_HELP = [/BIDON/, /node -e/];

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
 * remplacé, l'ordre des lettres et le lore sont repris tels quels.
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
  const content: Record<string, unknown> = { ...source, motMystereSha256: hashMysteryWord(word) };
  if (Array.isArray(content._aide)) {
    content._aide = content._aide.filter(
      (line) => typeof line !== "string" || !OBSOLETE_HELP.some((re) => re.test(line)),
    );
  }

  const validation = validateNoelSecret(content);
  problems.push(...validation.problems);
  if (problems.length > 0) return { problems, warnings: [] };

  const warnings: string[] = [];
  if (options.sourceIsExample) {
    warnings.push(
      "ordreLettres et loreQuotidien viennent du fichier d'exemple (valeurs factices) : remplace-les dans data/noel-secret.json, puis relance `npm run noel:secret -- --verifier`.",
    );
  }
  const loreCount = validation.secret?.loreMessages.length ?? 0;
  if (loreCount < 25) {
    warnings.push(`loreQuotidien : ${loreCount} message(s) seulement pour les 25 jours de l'évènement.`);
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
): { matches: boolean; problems: string[] } {
  const validation = validateNoelSecret(source);
  if (!validation.secret) return { matches: false, problems: validation.problems };
  const matches = isMysteryWord(word, validation.secret);
  const problems = matches ? [] : ["le mot saisi ne correspond pas au hash du fichier"];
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
