import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DATA_DIR } from "../../config/paths";

// Fichiers secrets de l'évènement de Noël. Le dépôt est public : les vrais
// fichiers sont dans le .gitignore, seuls les `.example.json` (valeurs
// factices) sont versionnés.
export const NOEL_SECRET_FILE = path.join(DATA_DIR, "noel-secret.json");
export const NOEL_SECRET_EXAMPLE_FILE = path.join(DATA_DIR, "noel-secret.example.json");
export const NOEL_JOURNAL_FILE = path.join(DATA_DIR, "noel-journal.json");
export const NOEL_JOURNAL_EXAMPLE_FILE = path.join(DATA_DIR, "noel-journal.example.json");

/** Erreur de chargement ou de validation d'un fichier secret de Noël. */
export class NoelDataError extends Error {
  constructor(
    message: string,
    public readonly problems: string[] = [],
  ) {
    super(problems.length > 0 ? `${message}\n- ${problems.join("\n- ")}` : message);
    this.name = "NoelDataError";
  }
}

export interface NoelLoadOptions {
  /** Chemin du vrai fichier (par défaut : `data/noel-*.json`). */
  file?: string;
  /** Chemin du fichier d'exemple (par défaut : `data/noel-*.example.json`). */
  exampleFile?: string;
  /**
   * L'évènement est-il actif ? Si oui et que le vrai fichier manque, le
   * chargement échoue au lieu de se replier sur l'exemple (sauf
   * `allowExampleFallback`).
   */
  eventActive?: boolean;
  /**
   * Force le repli sur l'exemple même pendant l'évènement (dev avec le flag de
   * debug). Par défaut : `NOEL_EXAMPLE_FALLBACK=1` ou exécution sous Vitest.
   */
  allowExampleFallback?: boolean;
}

export interface ResolvedNoelFile {
  path: string;
  isExample: boolean;
}

/** Repli sur l'exemple permis par défaut : `NOEL_EXAMPLE_FALLBACK=1` ou Vitest. */
export function defaultAllowFallback(): boolean {
  return process.env.NOEL_EXAMPLE_FALLBACK === "1" || process.env.VITEST === "true";
}

/** Choisit le fichier à lire : le vrai, ou l'exemple si le repli est permis. */
export function resolveNoelFile(
  label: string,
  file: string,
  exampleFile: string,
  options: NoelLoadOptions,
): ResolvedNoelFile {
  if (existsSync(file)) return { path: file, isExample: false };

  const allowFallback = options.allowExampleFallback ?? defaultAllowFallback();
  if (options.eventActive && !allowFallback) {
    throw new NoelDataError(
      `Fichier ${label} introuvable (${file}) alors que l'évènement de Noël est actif. ` +
        `Crée-le à partir de ${path.basename(exampleFile)} (il n'est pas versionné).`,
    );
  }
  if (!existsSync(exampleFile)) {
    throw new NoelDataError(`Ni ${file} ni ${exampleFile} n'existent.`);
  }
  return { path: exampleFile, isExample: true };
}

export function readJsonFile(label: string, file: string): unknown {
  let raw: string;
  try {
    raw = readFileSync(file, "utf-8");
  } catch (error) {
    throw new NoelDataError(`Lecture impossible de ${label} (${file}) : ${(error as Error).message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new NoelDataError(`JSON invalide dans ${label} (${file}) : ${(error as Error).message}`);
  }
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Vrai si `value` est une date `AAAA-MM-JJ` qui existe au calendrier. */
export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function parisOffsetMinutes(utc: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Paris",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(utc);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return Math.round((asUtc - utc.getTime()) / 60000);
}

/** Minuit, heure de Paris, du jour `AAAA-MM-JJ`, en instant UTC. */
export function parisMidnightToUtc(isoDate: string): Date {
  const [y, m, d] = isoDate.split("-").map(Number);
  const naive = new Date(Date.UTC(y, m - 1, d));
  return new Date(naive.getTime() - parisOffsetMinutes(naive) * 60000);
}
