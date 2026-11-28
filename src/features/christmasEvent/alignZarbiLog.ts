import path from "node:path";
import { appendFile, mkdir } from "node:fs/promises";
import { guildDir } from "../../config/paths";
import type { AlignZarbiAttempt } from "./alignZarbi.service";

// Journal des essais de /align-zarbi, pour l'admin : une ligne par essai, avec
// la date (heure de Paris), le joueur, le mot proposé et le résultat.
// Sous `data/guilds/` (non versionné, dépôt public).

/** Le bon mot n'est jamais écrit en clair, même dans ce journal. */
export const ALIGN_ZARBI_SOLVED_PLACEHOLDER = "(mot mystère)";

export function alignZarbiAttemptsLog(guildId: string): string {
  return path.join(guildDir(guildId), "noel_align_zarbi_essais.log");
}

const PARIS_FORMAT = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Ex. `03/12/2026 14:05:12`. */
export function formatParisDateTime(date: Date): string {
  return PARIS_FORMAT.format(date).replace(",", "");
}

export function describeAlignZarbiAttempt(attempt: AlignZarbiAttempt): string {
  switch (attempt.kind) {
    case "inactive":
      return "commande fermée";
    case "empty":
      return "mot vide";
    case "already-solved":
      return "déjà trouvé";
    case "missing-letters":
      return `lettres manquantes : ${attempt.missing.join(", ")}`;
    case "cooldown":
      return attempt.remainingMs < 60000
        ? `cooldown (${Math.ceil(attempt.remainingMs / 1000)} s restantes)`
        : `cooldown (${Math.ceil(attempt.remainingMs / 60000)} min restantes)`;
    case "wrong":
      return "mauvais mot";
    case "solved":
      return attempt.reward === "first" ? "TROUVÉ (premier du serveur)" : "TROUVÉ (suivant)";
  }
}

/** Une ligne lisible ; le séparateur `|` et les retours à la ligne sont neutralisés dans les textes saisis. */
export function formatAlignZarbiAttemptLine(entry: {
  at: Date;
  userId: string;
  name: string;
  word: string;
  attempt: AlignZarbiAttempt;
  /** Vrai si le mot proposé est le mot mystère (même refusé : cooldown, déjà trouvé…). */
  isMysteryWord?: boolean;
}): string {
  const clean = (text: string) => text.replace(/[\r\n|]+/g, " ").trim();
  const masked = entry.attempt.kind === "solved" || entry.isMysteryWord === true;
  const word = masked ? ALIGN_ZARBI_SOLVED_PLACEHOLDER : clean(entry.word);
  // Les lettres manquantes du bon mot en sont des lettres : seulement leur nombre.
  const result =
    masked && entry.attempt.kind === "missing-letters"
      ? `lettres manquantes (${entry.attempt.missing.length})`
      : describeAlignZarbiAttempt(entry.attempt);
  return `${formatParisDateTime(entry.at)} | ${clean(entry.name)} (${entry.userId}) | ${word} | ${result}\n`;
}

export async function logAlignZarbiAttempt(
  guildId: string,
  entry: Parameters<typeof formatAlignZarbiAttemptLine>[0],
): Promise<void> {
  const file = alignZarbiAttemptsLog(guildId);
  await mkdir(path.dirname(file), { recursive: true });
  await appendFile(file, formatAlignZarbiAttemptLine(entry), "utf-8");
}
