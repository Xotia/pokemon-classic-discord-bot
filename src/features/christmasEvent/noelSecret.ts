import { createHash, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  NOEL_SECRET_EXAMPLE_FILE,
  NOEL_SECRET_FILE,
  NoelDataError,
  NoelLoadOptions,
  defaultAllowFallback,
  isValidIsoDate,
  parisMidnightToUtc,
  readJsonFile,
  resolveNoelFile,
} from "./noelDataFiles";

// Données secrètes du mot mystère (D15 à D17, D28). Le mot lui-même n'est
// jamais stocké : seul son hash SHA-256 (du mot normalisé) l'est.

import { UNOWN_GIFTED_LETTER, UNOWN_ORDERED_LETTERS } from "./unownLetters";

// Constantes définies dans unownLetters.ts (module sans I/O), réexportées ici.
export { UNOWN_GIFTED_LETTER, UNOWN_ORDERED_LETTERS };

export interface NoelLoreMessage {
  /** Jour du message, `AAAA-MM-JJ`, heure de Paris. */
  date: string;
  /** Minuit (Paris) de ce jour, en UTC. */
  startsAt: Date;
  /** Texte Discord, avec exactement une lettre en gras (`**X**`). */
  text: string;
  /** La lettre mise en gras dans `text`. */
  boldLetter: string;
}

export interface NoelSecret {
  /** SHA-256 hexadécimal (minuscules) du mot normalisé (voir `normalizeMysteryWord`). */
  mysteryWordSha256: string;
  /** Ordre de sortie des 25 lettres B à Z : index 0 = 1er décembre. */
  letterOrder: string[];
  /** Messages de lore quotidiens, triés par date. */
  loreMessages: NoelLoreMessage[];
  /** Vrai si le contenu vient du fichier d'exemple (valeurs factices). */
  isExample: boolean;
  /** Fichier effectivement lu. */
  sourceFile: string;
}

/** Majuscules, sans accents, sans espaces ni ponctuation. */
export function normalizeMysteryWord(word: string): string {
  return word
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
}

/** SHA-256 hexadécimal du mot normalisé. */
export function hashMysteryWord(word: string): string {
  return createHash("sha256").update(normalizeMysteryWord(word), "utf8").digest("hex");
}

/** Compare le mot proposé au hash du secret (comparaison à temps constant). */
export function isMysteryWord(word: string, secret: Pick<NoelSecret, "mysteryWordSha256">): boolean {
  if (normalizeMysteryWord(word).length === 0) return false;
  const candidate = Buffer.from(hashMysteryWord(word), "hex");
  const expected = Buffer.from(secret.mysteryWordSha256, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

/**
 * Contrôle D17 pour un mot candidat (outil pour Kévin, le mot n'étant pas
 * dans le fichier) : aucune lettre répétée, toutes sorties au plus tard le
 * jour `lastDay` de décembre (18 par défaut). Renvoie la liste des problèmes.
 */
export function checkWordAgainstOrder(word: string, letterOrder: string[], lastDay = 18): string[] {
  const letters = normalizeMysteryWord(word).split("");
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const letter of letters) {
    if (seen.has(letter)) problems.push(`lettre répétée : ${letter}`);
    seen.add(letter);
    if (letter === UNOWN_GIFTED_LETTER) continue;
    const day = letterOrder.indexOf(letter) + 1;
    if (day === 0) problems.push(`lettre absente de l'ordre : ${letter}`);
    else if (day > lastDay) problems.push(`lettre ${letter} sortie le ${day} décembre (après le ${lastDay})`);
  }
  return problems;
}

const BOLD_LETTER = /\*\*(\p{L})\*\*/gu;

export function validateNoelSecret(data: unknown): { problems: string[]; secret?: Omit<NoelSecret, "isExample" | "sourceFile"> } {
  const problems: string[] = [];
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { problems: ["le contenu doit être un objet JSON"] };
  }
  const raw = data as Record<string, unknown>;

  const hash = raw.motMystereSha256;
  if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) {
    problems.push("motMystereSha256 doit être un SHA-256 hexadécimal en minuscules (64 caractères)");
  }

  const order = raw.ordreLettres;
  if (!Array.isArray(order)) {
    problems.push("ordreLettres doit être un tableau de 25 lettres (B à Z)");
  } else {
    if (order.length !== UNOWN_ORDERED_LETTERS.length) {
      problems.push(`ordreLettres contient ${order.length} entrées au lieu de ${UNOWN_ORDERED_LETTERS.length}`);
    }
    const seen = new Set<string>();
    order.forEach((letter, index) => {
      if (typeof letter !== "string" || !UNOWN_ORDERED_LETTERS.includes(letter)) {
        problems.push(`ordreLettres[${index}] = ${JSON.stringify(letter)} : attendu une lettre majuscule de B à Z`);
      } else if (seen.has(letter)) {
        problems.push(`ordreLettres : ${letter} apparaît plusieurs fois`);
      } else {
        seen.add(letter);
      }
    });
    const missing = UNOWN_ORDERED_LETTERS.filter((l) => !seen.has(l));
    if (missing.length > 0 && order.length === UNOWN_ORDERED_LETTERS.length) {
      problems.push(`ordreLettres : lettres manquantes ${missing.join(", ")}`);
    }
  }

  const lore = raw.loreQuotidien;
  const loreMessages: NoelLoreMessage[] = [];
  if (!Array.isArray(lore)) {
    problems.push("loreQuotidien doit être un tableau de { date, texte }");
  } else {
    const dates = new Set<string>();
    lore.forEach((entry, index) => {
      const where = `loreQuotidien[${index}]`;
      if (!entry || typeof entry !== "object") {
        problems.push(`${where} doit être un objet { date, texte }`);
        return;
      }
      const { date, texte } = entry as Record<string, unknown>;
      let ok = true;
      if (!isValidIsoDate(date)) {
        problems.push(`${where}.date = ${JSON.stringify(date)} : attendu AAAA-MM-JJ`);
        ok = false;
      } else if (dates.has(date)) {
        problems.push(`${where}.date : ${date} figure déjà`);
        ok = false;
      } else {
        dates.add(date);
      }
      if (typeof texte !== "string" || texte.trim().length === 0) {
        problems.push(`${where}.texte doit être un texte non vide`);
        return;
      }
      const bold = [...texte.matchAll(BOLD_LETTER)];
      if (bold.length !== 1) {
        problems.push(`${where}.texte : attendu exactement une lettre en gras (**X**), trouvé ${bold.length}`);
        ok = false;
      }
      if (ok) {
        loreMessages.push({
          date: date as string,
          startsAt: parisMidnightToUtc(date as string),
          text: texte,
          boldLetter: bold[0][1],
        });
      }
    });
  }

  if (problems.length > 0) return { problems };
  loreMessages.sort((a, b) => a.date.localeCompare(b.date));
  return {
    problems,
    secret: { mysteryWordSha256: hash as string, letterOrder: order as string[], loreMessages },
  };
}

/** Hash du mot factice du fichier d'exemple (lu dans le fichier, pour ne jamais diverger). */
export function readExampleMysteryHash(exampleFile: string = NOEL_SECRET_EXAMPLE_FILE): string | undefined {
  try {
    const hash = (JSON.parse(readFileSync(exampleFile, "utf-8")) as Record<string, unknown>).motMystereSha256;
    return typeof hash === "string" ? hash : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Un vrai secret ne doit pas être le gabarit : hash du mot factice de
 * l'exemple, ordre des lettres alphabétique, ou lore incomplet (pas 25
 * messages). Renvoie les problèmes (vide si le secret est exploitable).
 */
export function findPlaceholderSecretProblems(
  secret: Pick<NoelSecret, "mysteryWordSha256" | "letterOrder" | "loreMessages">,
  exampleHash?: string,
): string[] {
  const problems: string[] = [];
  if (exampleHash !== undefined && secret.mysteryWordSha256 === exampleHash) {
    problems.push("motMystereSha256 est celui du mot factice de l'exemple : lance `npm run noel:secret`");
  }
  if (secret.letterOrder.join("") === UNOWN_ORDERED_LETTERS.join("")) {
    problems.push("ordreLettres est l'ordre alphabétique de l'exemple : mélange les 25 lettres (B à Z)");
  }
  if (secret.loreMessages.length !== UNOWN_ORDERED_LETTERS.length) {
    problems.push(
      `loreQuotidien contient ${secret.loreMessages.length} message(s) au lieu de ${UNOWN_ORDERED_LETTERS.length}`,
    );
  }
  return problems;
}

let cachedSecret: NoelSecret | undefined;

/**
 * Lit et valide `data/noel-secret.json` (repli sur l'exemple hors évènement).
 * Un vrai fichier encore au stade du gabarit est refusé comme un fichier
 * invalide (même erreur : les appelants dégradent comme pour un fichier
 * absent), sauf si le repli sur l'exemple est permis (dev, tests) : il est
 * alors renvoyé avec `isExample: true`, donc écarté par les gardes de prod.
 */
export function loadNoelSecret(options: NoelLoadOptions = {}): NoelSecret {
  const exampleFile = options.exampleFile ?? NOEL_SECRET_EXAMPLE_FILE;
  const resolved = resolveNoelFile("noel-secret.json", options.file ?? NOEL_SECRET_FILE, exampleFile, options);
  const { problems, secret } = validateNoelSecret(readJsonFile("noel-secret.json", resolved.path));
  if (!secret) throw new NoelDataError(`Fichier ${resolved.path} invalide :`, problems);
  let isExample = resolved.isExample;
  if (!isExample) {
    const placeholder = findPlaceholderSecretProblems(secret, readExampleMysteryHash(exampleFile));
    if (placeholder.length > 0) {
      if (!(options.allowExampleFallback ?? defaultAllowFallback())) {
        throw new NoelDataError(`Fichier ${resolved.path} encore au stade du gabarit :`, placeholder);
      }
      isExample = true;
    }
  }
  return { ...secret, isExample, sourceFile: resolved.path };
}

/** Version en cache de `loadNoelSecret` (premier appel = chargement). */
export function getNoelSecret(options: NoelLoadOptions = {}): NoelSecret {
  cachedSecret ??= loadNoelSecret(options);
  return cachedSecret;
}

/** Relit le fichier ; en cas d'erreur, l'ancien contenu reste en cache. */
export function reloadNoelSecret(options: NoelLoadOptions = {}): NoelSecret {
  cachedSecret = loadNoelSecret(options);
  return cachedSecret;
}

/** Message de lore du jour (heure de Paris) de `now`, s'il existe. */
export function getLoreMessageFor(secret: NoelSecret, now: Date = new Date()): NoelLoreMessage | undefined {
  let current: NoelLoreMessage | undefined;
  for (const message of secret.loreMessages) {
    if (message.startsAt.getTime() <= now.getTime()) current = message;
  }
  if (!current) return undefined;
  const nextDay = new Date(current.startsAt.getTime() + 36 * 3600 * 1000);
  const dayEnd = parisMidnightToUtc(nextDay.toISOString().slice(0, 10));
  return now.getTime() < dayEnd.getTime() ? current : undefined;
}

export function resetNoelSecretCacheForTests(): void {
  cachedSecret = undefined;
}
