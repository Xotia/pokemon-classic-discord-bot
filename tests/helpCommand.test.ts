import { afterEach, describe, expect, it } from "vitest";
import { buildHelpEmbed } from "../src/commands/helpCommand";
import { commands } from "../src/commandDefinitions";

const BEFORE = new Date("2026-11-30T22:59:59Z"); // 30 novembre 23h59:59 Paris
const OPENING = new Date("2026-11-30T23:00:00Z"); // 1er décembre 00h00 Paris
const AFTER = new Date("2026-12-27T12:00:00Z");

function helpText(now: Date): string {
  const data = buildHelpEmbed(now).toJSON();
  return (data.fields ?? []).map((f) => `${f.name} ${f.value}`).join("\n");
}

describe("/help et l'évènement de Noël", () => {
  const debug = process.env.CHRISTMAS_EVENT_DEBUG;
  afterEach(() => {
    if (debug === undefined) delete process.env.CHRISTMAS_EVENT_DEBUG;
    else process.env.CHRISTMAS_EVENT_DEBUG = debug;
  });

  it("avant le 1er décembre : ni /guess, ni Noël, ni Zarbi, ni chocolat", () => {
    delete process.env.CHRISTMAS_EVENT_DEBUG;
    const text = helpText(BEFORE);
    expect(text).not.toContain("/guess");
    expect(text).not.toMatch(/Noël|Zarbi|chocolat/i);
    expect(text).toContain("/inventaire");
    expect(text).toContain("/journal");
  });

  it("dès le 1er décembre 00h00 et après l'évènement : /guess et les objets de Noël", () => {
    delete process.env.CHRISTMAS_EVENT_DEBUG;
    for (const now of [OPENING, AFTER]) {
      const text = helpText(now);
      expect(text).toContain("/guess");
      expect(text).toContain("lettres de Zarbi");
    }
  });

  it("en répétition (CHRISTMAS_EVENT_DEBUG=1) : comme pendant l'évènement", () => {
    process.env.CHRISTMAS_EVENT_DEBUG = "1";
    expect(helpText(BEFORE)).toContain("/guess");
  });
});

describe("descriptions des commandes slash (visibles dans Discord avant le 1er décembre)", () => {
  it("ne révèlent rien de l'évènement de Noël", () => {
    for (const name of ["guess", "journal", "noel-force-cloture"]) {
      const def = commands.find((c) => c.name === name) as { description: string } | undefined;
      expect(def, name).toBeDefined();
      expect(def!.description, name).not.toMatch(/Noël|Zarbi|chocolat|podium/i);
    }
  });

  it("/guess reste énigmatique : ni « devine », ni « mystère », ni classement", () => {
    const def = commands.find((c) => c.name === "guess") as any;
    const texts = [def.description, ...def.options.map((o: any) => o.description)].join(" ");
    expect(texts).not.toMatch(/devine|mystère|classement|essai|du jour/i);
  });
});
