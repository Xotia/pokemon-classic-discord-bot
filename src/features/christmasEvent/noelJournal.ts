import { getAllZones } from "../../methods/zones/getAllZones";
import {
  NOEL_JOURNAL_EXAMPLE_FILE,
  NOEL_JOURNAL_FILE,
  NoelDataError,
  NoelLoadOptions,
  isValidIsoDate,
  parisMidnightToUtc,
  readJsonFile,
  resolveNoelFile,
} from "./noelDataFiles";

// Journal du chercheur (D29 à D36). Les textes vivent dans
// `data/noel-journal.json`, non versionné, que Kévin modifie librement :
// le code ne fige aucun texte et relit le fichier à la demande.

export const MASK_CHAR = "▒";

export interface NoelJournalPage {
  /** Numéro de page, à partir de 1. */
  page: number;
  /** Id de zone (`data/zones_all.json`). */
  zone: string;
  zoneLabel: string;
  /** Jour de disponibilité, `AAAA-MM-JJ`, heure de Paris. */
  availableFrom: string;
  /** Minuit (Paris) de `availableFrom`, en UTC. */
  availableAt: Date;
  /** Texte brut, avec les `[[mots]]` censurés. Utiliser `renderMaskedText` pour l'afficher. */
  text: string;
  /** Phrase finale (en gras à l'affichage), brute elle aussi. */
  referral: string;
}

export interface NoelJournal {
  pages: NoelJournalPage[];
  isExample: boolean;
  sourceFile: string;
}

export interface ValidateJournalOptions {
  /** Ids de zone acceptés (par défaut : toutes les zones de `zones_all.json`). */
  knownZoneIds?: Iterable<string>;
}

/** Problèmes de balisage `[[…]]` : non fermé, vide, imbriqué ou `]]` orphelin. */
export function findMaskMarkupProblems(text: string): string[] {
  const problems: string[] = [];
  let index = 0;
  while (index < text.length) {
    const open = text.indexOf("[[", index);
    const close = text.indexOf("]]", index);
    if (close !== -1 && (open === -1 || close < open)) {
      problems.push(`"]]" sans "[[" à la position ${close}`);
      index = close + 2;
      continue;
    }
    if (open === -1) break;
    const end = text.indexOf("]]", open + 2);
    if (end === -1) {
      problems.push(`"[[" non fermé à la position ${open}`);
      break;
    }
    const inner = text.slice(open + 2, end);
    if (inner.includes("[[")) problems.push(`"[[" imbriqué à la position ${open}`);
    else if (inner.trim().length === 0) problems.push(`"[[]]" vide à la position ${open}`);
    index = end + 2;
  }
  return problems;
}

/** Remplace chaque `[[mot]]` par autant de `▒` que de caractères du mot. */
export function renderMaskedText(text: string): string {
  return text.replace(/\[\[([^\[\]]+?)\]\]/g, (_match, word: string) => MASK_CHAR.repeat([...word].length));
}

export function validateNoelJournal(
  data: unknown,
  options: ValidateJournalOptions = {},
): { problems: string[]; pages?: NoelJournalPage[] } {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { problems: ["le contenu doit être un objet JSON { pages: [...] }"] };
  }
  const rawPages = (data as Record<string, unknown>).pages;
  if (!Array.isArray(rawPages) || rawPages.length === 0) {
    return { problems: ["pages doit être un tableau non vide"] };
  }

  const known = new Set(options.knownZoneIds ?? getAllZones().map((z) => z.id));
  const problems: string[] = [];
  const pages: NoelJournalPage[] = [];
  const zonesSeen = new Map<string, number>();

  rawPages.forEach((entry, index) => {
    const where = `pages[${index}]`;
    if (!entry || typeof entry !== "object") {
      problems.push(`${where} doit être un objet`);
      return;
    }
    const p = entry as Record<string, unknown>;
    const before = problems.length;

    if (p.page !== index + 1) {
      problems.push(`${where}.page = ${JSON.stringify(p.page)} : attendu ${index + 1} (pages numérotées dans l'ordre à partir de 1)`);
    }
    if (typeof p.zone !== "string" || !known.has(p.zone)) {
      problems.push(`${where}.zone = ${JSON.stringify(p.zone)} : zone inconnue`);
    } else if (zonesSeen.has(p.zone)) {
      problems.push(`${where}.zone : ${p.zone} déjà utilisée par la page ${zonesSeen.get(p.zone)} (une zone par page)`);
    } else {
      zonesSeen.set(p.zone, index + 1);
    }
    if (typeof p.zoneLabel !== "string" || p.zoneLabel.trim().length === 0) {
      problems.push(`${where}.zoneLabel doit être un texte non vide`);
    }
    if (!isValidIsoDate(p.disponibleLe)) {
      problems.push(`${where}.disponibleLe = ${JSON.stringify(p.disponibleLe)} : attendu AAAA-MM-JJ`);
    } else if (pages.length > 0 && p.disponibleLe < pages[pages.length - 1].availableFrom) {
      problems.push(`${where}.disponibleLe : ${p.disponibleLe} est avant la page précédente`);
    }
    for (const field of ["texte", "renvoi"] as const) {
      const value = p[field];
      if (typeof value !== "string" || value.trim().length === 0) {
        problems.push(`${where}.${field} doit être un texte non vide`);
      } else {
        for (const problem of findMaskMarkupProblems(value)) problems.push(`${where}.${field} : ${problem}`);
      }
    }

    if (problems.length === before) {
      pages.push({
        page: p.page as number,
        zone: p.zone as string,
        zoneLabel: p.zoneLabel as string,
        availableFrom: p.disponibleLe as string,
        availableAt: parisMidnightToUtc(p.disponibleLe as string),
        text: p.texte as string,
        referral: p.renvoi as string,
      });
    }
  });

  return problems.length > 0 ? { problems } : { problems, pages };
}

export interface LoadNoelJournalOptions extends NoelLoadOptions, ValidateJournalOptions {}

let cachedJournal: NoelJournal | undefined;

/** Lit et valide `data/noel-journal.json` (repli sur l'exemple hors évènement). */
export function loadNoelJournal(options: LoadNoelJournalOptions = {}): NoelJournal {
  const resolved = resolveNoelFile(
    "noel-journal.json",
    options.file ?? NOEL_JOURNAL_FILE,
    options.exampleFile ?? NOEL_JOURNAL_EXAMPLE_FILE,
    options,
  );
  const { problems, pages } = validateNoelJournal(readJsonFile("noel-journal.json", resolved.path), options);
  if (!pages) throw new NoelDataError(`Fichier ${resolved.path} invalide :`, problems);
  return { pages, isExample: resolved.isExample, sourceFile: resolved.path };
}

/** Version en cache de `loadNoelJournal` (premier appel = chargement). */
export function getNoelJournal(options: LoadNoelJournalOptions = {}): NoelJournal {
  cachedJournal ??= loadNoelJournal(options);
  return cachedJournal;
}

/**
 * Relit le fichier (après une retouche de Kévin, sans redémarrer). En cas
 * d'erreur, l'exception remonte et l'ancien contenu reste en cache.
 */
export function reloadNoelJournal(options: LoadNoelJournalOptions = {}): NoelJournal {
  cachedJournal = loadNoelJournal(options);
  return cachedJournal;
}

/** Page `n` rendue pour Discord : texte masqué, renvoi masqué en gras. */
export function renderJournalPage(page: NoelJournalPage): { text: string; referral: string } {
  return { text: renderMaskedText(page.text), referral: `**${renderMaskedText(page.referral)}**` };
}

export function resetNoelJournalCacheForTests(): void {
  cachedJournal = undefined;
}
