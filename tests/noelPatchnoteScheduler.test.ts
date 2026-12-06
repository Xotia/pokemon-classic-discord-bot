import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pokemon-classic-noel-patchnote-"));

vi.mock("../src/config/paths", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/config/paths")>()),
  guildDir: (guildId: string) => path.join(tmpRoot, guildId),
}));
vi.mock("../src/utils/logger", () => ({
  default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
  getLoggerForGuild: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}));
const sendRaidAnnouncement = vi.fn();
vi.mock("../src/features/raid/raidScheduler", () => ({
  sendRaidAnnouncement: (...args: unknown[]) => sendRaidAnnouncement(...args),
}));

import {
  NOEL_PATCHNOTE_PATH,
  buildNoelPatchnoteEmbeds,
  loadNoelPatchnoteState,
  runNoelPatchnoteTick,
} from "../src/features/christmasEvent/noelPatchnoteScheduler";
import { parsePatchnoteEntries } from "../src/scripts/announcements/lib/patchnote";

const READY = { isReady: () => true } as any;
const NOV_30_2359 = new Date("2026-11-30T22:59:00Z"); // 30 nov 23h59 Paris
const DEC_1_0000 = new Date("2026-11-30T23:00:00Z"); // 1er déc 00h00 Paris
const SHORT = "# Les nuits de décembre\n\n---\n\n## Section A\n\nTexte A.\n\n---\n\n## Section B\n\nTexte B.\n";
const LONG = `# Long\n\n---\n\n## A\n\n${"a".repeat(3000)}\n\n---\n\n## B\n\n${"b".repeat(3000)}\n`;

let counter = 0;
let guild: { guildId: string; mainChannelId: string; devChannelId?: string };

beforeEach(() => {
  delete process.env.CHRISTMAS_EVENT_DEBUG;
  guild = { guildId: `patch-${++counter}`, mainChannelId: "main", devChannelId: "dev" };
  sendRaidAnnouncement.mockReset().mockResolvedValue(undefined);
});

afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

const titles = () => sendRaidAnnouncement.mock.calls.map((c) => (c[2] as any).data.title);

describe("patchnote de Noël", () => {
  it("rien avant le 1er décembre 00h00, publié à 00h00 dans le salon des patchnotes", async () => {
    await runNoelPatchnoteTick(READY, guild, NOV_30_2359, async () => SHORT);
    expect(sendRaidAnnouncement).not.toHaveBeenCalled();

    await runNoelPatchnoteTick(READY, guild, DEC_1_0000, async () => SHORT);
    expect(sendRaidAnnouncement).toHaveBeenCalledTimes(1);
    expect(sendRaidAnnouncement.mock.calls[0][1]).toBe("dev");
    expect(titles()).toEqual(["🎄 Les nuits de décembre"]);
    const description = (sendRaidAnnouncement.mock.calls[0][2] as any).data.description;
    expect(description).toContain("## Section A");
    expect(description).toContain("## Section B");
    expect(description.startsWith("---")).toBe(false);
  });

  it("une seule fois par serveur", async () => {
    await runNoelPatchnoteTick(READY, guild, DEC_1_0000, async () => SHORT);
    await runNoelPatchnoteTick(READY, guild, new Date(DEC_1_0000.getTime() + 60_000), async () => SHORT);
    expect(sendRaidAnnouncement).toHaveBeenCalledTimes(1);
    expect((await loadNoelPatchnoteState(guild.guildId)).completedAt).toBe(DEC_1_0000.toISOString());
  });

  it("repli sur le salon principal sans devChannelId", async () => {
    await runNoelPatchnoteTick(READY, { guildId: guild.guildId, mainChannelId: "main" }, DEC_1_0000, async () => SHORT);
    expect(sendRaidAnnouncement.mock.calls[0][1]).toBe("main");
  });

  it("long : plusieurs parties ; un échec reprend à la partie manquante", async () => {
    sendRaidAnnouncement.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Discord indisponible"));
    await runNoelPatchnoteTick(READY, guild, DEC_1_0000, async () => LONG);
    expect(titles()).toEqual(["🎄 Long — 1/2", "🎄 Long — 2/2"]);
    expect(await loadNoelPatchnoteState(guild.guildId)).toEqual({ sentParts: 1 });

    await runNoelPatchnoteTick(READY, guild, new Date(DEC_1_0000.getTime() + 60_000), async () => LONG);
    expect(titles()).toEqual(["🎄 Long — 1/2", "🎄 Long — 2/2", "🎄 Long — 2/2"]);
    expect((await loadNoelPatchnoteState(guild.guildId)).completedAt).toBeDefined();
  });

  it("fichier illisible : rien envoyé, retenté plus tard", async () => {
    await runNoelPatchnoteTick(READY, guild, DEC_1_0000, async () => {
      throw new Error("absent");
    });
    expect(sendRaidAnnouncement).not.toHaveBeenCalled();
    expect(await loadNoelPatchnoteState(guild.guildId)).toEqual({});
  });

  it("CHRISTMAS_EVENT_DEBUG=1 : publié tout de suite (répétition)", async () => {
    process.env.CHRISTMAS_EVENT_DEBUG = "1";
    await runNoelPatchnoteTick(READY, guild, new Date("2026-11-28T12:00:00Z"), async () => SHORT);
    expect(sendRaidAnnouncement).toHaveBeenCalledTimes(1);
  });

  it("le vrai PATCHNOTE-NOEL.md se lit et n'est pas une entrée de PATCHNOTE.md", () => {
    const markdown = fs.readFileSync(NOEL_PATCHNOTE_PATH, "utf-8");
    const embeds = buildNoelPatchnoteEmbeds(markdown);
    expect(embeds.length).toBeGreaterThan(0);
    for (const e of embeds) expect(e.data.description!.length).toBeLessThanOrEqual(4096);
    // npm run send-patchnote ne doit jamais l'envoyer par erreur avant l'heure.
    expect(parsePatchnoteEntries(markdown)).toHaveLength(0);
  });

  it("le patchnote 3.11.0 des joueurs ne dévoile pas Noël", () => {
    const patchnote = fs.readFileSync(path.resolve(__dirname, "../PATCHNOTE.md"), "utf-8");
    const entries = parsePatchnoteEntries(patchnote);
    const position = entries.findIndex((e) => e.version === "3.11.0");
    expect(position).toBeGreaterThanOrEqual(0);
    const body = patchnote.slice(entries[position].index, entries[position + 1].index);
    expect(body).not.toMatch(/guess|zarbi|journal|compte double|chromatique|podium/i);
  });
});
