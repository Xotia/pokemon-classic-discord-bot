// En décembre 2026, Paris est en UTC+1 (heure d'hiver).
// Début : 1er décembre 00h00 Paris. Fin : 25 décembre 23h59:59 Paris.
export const CHRISTMAS_EVENT_START = new Date("2026-11-30T23:00:00Z");
export const CHRISTMAS_EVENT_END = new Date("2026-12-25T22:59:59Z");

/** Bonus global de Noël, dans toutes les zones, les raids et le World Boss. */
export const CHRISTMAS_XP_MULTIPLIER = 2;
export const CHRISTMAS_SHINY_RATE_FACTOR = 2;

/** L'évènement a-t-il commencé (actif ou terminé) ? Avant : rien n'en est révélé. */
export function hasChristmasEventStarted(now = new Date()): boolean {
  if (process.env.CHRISTMAS_EVENT_DEBUG === "1") return true;
  return now >= CHRISTMAS_EVENT_START;
}

export function isChristmasEventActive(now = new Date()): boolean {
  if (process.env.CHRISTMAS_EVENT_DEBUG === "1") return true;
  return now >= CHRISTMAS_EVENT_START && now <= CHRISTMAS_EVENT_END;
}
