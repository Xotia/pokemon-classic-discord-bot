// Horloge simulée pour la répétition des évènements en dev.
//
//   NOEL_FAKE_NOW=2026-12-05T09:00:00+01:00 npm run dev:horloge
//
// Chargé avant le bot (`ts-node -r`), ce module décale `Date` et `Date.now()`
// de l'écart entre NOEL_FAKE_NOW et l'heure réelle au démarrage : le temps
// continue de s'écouler normalement à partir de l'instant simulé (crons,
// cooldowns, passage de minuit). Sans NOEL_FAKE_NOW, il ne fait rien.
// Outil de développement uniquement : jamais en production.

/** Écart (ms) entre l'instant simulé et l'heure réelle. Exige un fuseau explicite. */
export function computeClockOffset(fakeNow: string, realNowMs: number): number {
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(fakeNow.trim())) {
    throw new Error(`NOEL_FAKE_NOW doit préciser son fuseau (ex. 2026-12-05T09:00:00+01:00), reçu : ${fakeNow}`);
  }
  const target = Date.parse(fakeNow.trim());
  if (Number.isNaN(target)) throw new Error(`NOEL_FAKE_NOW n'est pas une date valide : ${fakeNow}`);
  return target - realNowMs;
}

/** Remplace le `Date` global par une version décalée de `offsetMs`. Renvoie le `Date` d'origine. */
export function installFakeClock(offsetMs: number, target: typeof globalThis = globalThis): DateConstructor {
  const RealDate = target.Date;
  class ShiftedDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(RealDate.now() + offsetMs);
      else super(...(args as [string | number | Date]));
    }
    static now(): number {
      return RealDate.now() + offsetMs;
    }
  }
  target.Date = ShiftedDate as unknown as DateConstructor;
  return RealDate;
}

const fakeNow = process.env.NOEL_FAKE_NOW;
if (fakeNow && process.env.VITEST !== "true") {
  const offset = computeClockOffset(fakeNow, Date.now());
  installFakeClock(offset);
  console.warn(`🕰️  Horloge simulée : ${new Date().toISOString()} (décalage ${Math.round(offset / 60000)} min).`);
}
