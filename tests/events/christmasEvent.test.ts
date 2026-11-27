import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/utils/logger", () => ({
  getLoggerForGuild: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}));
vi.mock("../../src/config/guildSettings", () => ({
  getShinyRate: () => 256,
}));

import {
  CHRISTMAS_EVENT_END,
  CHRISTMAS_EVENT_START,
  isChristmasEventActive,
} from "../../src/features/christmasEvent/christmasEventConfig";
import {
  getEventCooldownFactor,
  getEventShinyRateFactor,
  getEventXpMultiplier,
  getGlobalEventShinyRateFactor,
  getGlobalEventXpMultiplier,
} from "../../src/features/events/eventZones";
import { HALLOWEEN_ZONE_ID } from "../../src/features/halloweenEvent/halloweenEventConfig";
import { isThePokemonGonnaBeShiny } from "../../src/methods/pokemon/isThePokemonGonnaBeShiny";

// Paris est en UTC+1 en décembre : minuit Paris = 23h00 UTC la veille.
const BEFORE = new Date("2026-11-30T22:59:59Z");
const START = new Date("2026-11-30T23:00:00Z");
const DURING = new Date("2026-12-12T12:00:00Z");
const LAST_SECOND = new Date("2026-12-25T22:59:59Z");
const AFTER = new Date("2026-12-25T23:00:00Z");
const HALLOWEEN_DAY = new Date("2026-10-31T12:00:00Z");

beforeEach(() => {
  delete process.env.CHRISTMAS_EVENT_DEBUG;
  delete process.env.HALLOWEEN_EVENT_DEBUG;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete process.env.CHRISTMAS_EVENT_DEBUG;
  delete process.env.HALLOWEEN_EVENT_DEBUG;
});

describe("fenêtre de l'évènement de Noël", () => {
  it("fixe les bornes en UTC (Paris UTC+1)", () => {
    expect(CHRISTMAS_EVENT_START.toISOString()).toBe("2026-11-30T23:00:00.000Z");
    expect(CHRISTMAS_EVENT_END.toISOString()).toBe("2026-12-25T22:59:59.000Z");
  });

  it("est inactive juste avant minuit le 1er décembre (Paris)", () => {
    expect(isChristmasEventActive(BEFORE)).toBe(false);
  });

  it("est active à la première et à la dernière seconde, bornes incluses", () => {
    expect(isChristmasEventActive(START)).toBe(true);
    expect(isChristmasEventActive(DURING)).toBe(true);
    expect(isChristmasEventActive(LAST_SECOND)).toBe(true);
  });

  it("est inactive le 26 décembre à minuit (Paris)", () => {
    expect(isChristmasEventActive(AFTER)).toBe(false);
  });

  it("lit l'horloge courante sans argument", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(DURING);
    expect(isChristmasEventActive()).toBe(true);
    vi.setSystemTime(AFTER);
    expect(isChristmasEventActive()).toBe(false);
  });

  it("est forcée par CHRISTMAS_EVENT_DEBUG=1", () => {
    process.env.CHRISTMAS_EVENT_DEBUG = "1";
    expect(isChristmasEventActive(BEFORE)).toBe(true);
    expect(isChristmasEventActive(AFTER)).toBe(true);
  });

  it("ignore toute autre valeur du flag", () => {
    process.env.CHRISTMAS_EVENT_DEBUG = "true";
    expect(isChristmasEventActive(BEFORE)).toBe(false);
  });
});

describe("bonus global de Noël", () => {
  it("double XP et chromatique dans la fenêtre", () => {
    expect(getGlobalEventXpMultiplier(DURING)).toBe(2);
    expect(getGlobalEventShinyRateFactor(DURING)).toBe(2);
  });

  it("est neutre hors fenêtre", () => {
    expect(getGlobalEventXpMultiplier(BEFORE)).toBe(1);
    expect(getGlobalEventShinyRateFactor(AFTER)).toBe(1);
  });

  it("s'applique dans une zone normale et sans zone", () => {
    expect(getEventXpMultiplier("volcano", DURING)).toBe(2);
    expect(getEventShinyRateFactor("volcano", DURING)).toBe(2);
    expect(getEventXpMultiplier(undefined, DURING)).toBe(2);
    expect(getEventXpMultiplier("volcano", AFTER)).toBe(1);
  });

  it("ne touche pas au cooldown", () => {
    expect(getEventCooldownFactor("volcano", DURING)).toBe(1);
  });

  it("se multiplie avec un bonus de zone actif (Manoir ×2 XP, ×3 chromatique)", () => {
    process.env.CHRISTMAS_EVENT_DEBUG = "1";
    expect(getEventXpMultiplier(HALLOWEEN_ZONE_ID, HALLOWEEN_DAY)).toBe(4);
    expect(getEventShinyRateFactor(HALLOWEEN_ZONE_ID, HALLOWEEN_DAY)).toBe(6);
    expect(getEventCooldownFactor(HALLOWEEN_ZONE_ID, HALLOWEEN_DAY)).toBe(0.5);
  });

  it("garde le bonus de zone seul quand Noël est inactif", () => {
    expect(getEventXpMultiplier(HALLOWEEN_ZONE_ID, HALLOWEEN_DAY)).toBe(2);
    expect(getEventShinyRateFactor(HALLOWEEN_ZONE_ID, HALLOWEEN_DAY)).toBe(3);
  });

  it("garde le bonus global seul quand la zone d'évènement est hors fenêtre", () => {
    expect(getEventXpMultiplier(HALLOWEEN_ZONE_ID, DURING)).toBe(2);
    expect(getEventShinyRateFactor(HALLOWEEN_ZONE_ID, DURING)).toBe(2);
  });

  it("double la chance de chromatique d'une capture", () => {
    // Seuil normal 1/256, doublé à 2/256 : un tirage à 1.5/256 ne passe qu'à Noël.
    vi.spyOn(Math, "random").mockReturnValue(1.5 / 256);
    expect(isThePokemonGonnaBeShiny("g1", "volcano", DURING)).toBe(true);
    expect(isThePokemonGonnaBeShiny("g1", "volcano", AFTER)).toBe(false);
  });
});
