import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pokemon-classic-lore-"));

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

import { loadLoreState, runNoelLoreTick } from "../src/features/christmasEvent/noelLoreScheduler";
import { NoelSecret, validateNoelSecret } from "../src/features/christmasEvent/noelSecret";

const base = validateNoelSecret({
  motMystereSha256: "0".repeat(64),
  ordreLettres: "BCDEFGHIJKLMNOPQRSTUVWXYZ".split(""),
  loreQuotidien: [
    { date: "2026-12-01", texte: "Premier jour, la lettre **Q**." },
    { date: "2026-12-02", texte: "Deuxième jour, la lettre **R**." },
  ],
}).secret!;
const realSecret: NoelSecret = { ...base, isExample: false, sourceFile: "test" };
const exampleSecret: NoelSecret = { ...realSecret, isExample: true };

const READY = { isReady: () => true } as any;
const DEC_1 = new Date("2026-12-01T08:00:00Z");
const DEC_1_LATER = new Date("2026-12-01T20:00:00Z");
const DEC_2 = new Date("2026-12-02T08:00:00Z");
const NOV_29 = new Date("2026-11-29T08:00:00Z");

let guildCounter = 0;
let guild: { guildId: string; mainChannelId: string; loreChannelId?: string };

beforeEach(() => {
  delete process.env.CHRISTMAS_EVENT_DEBUG;
  guild = { guildId: `lore-${++guildCounter}`, mainChannelId: "main", loreChannelId: "lore" };
  sendRaidAnnouncement.mockReset().mockResolvedValue(undefined);
});

afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

const texts = () => sendRaidAnnouncement.mock.calls.map((c) => (c[2] as any).data.description);

describe("lore quotidien", () => {
  it("publie le message du jour, avec sa lettre en gras, dans le salon de lore", async () => {
    await runNoelLoreTick(READY, guild, DEC_1, () => realSecret);
    expect(sendRaidAnnouncement.mock.calls[0][1]).toBe("lore");
    expect(texts()).toEqual(["Premier jour, la lettre **Q**."]);
    expect((await loadLoreState(guild.guildId)).lastLoreDate).toBe("2026-12-01");
  });

  it("une seule fois par jour, puis le message du lendemain", async () => {
    await runNoelLoreTick(READY, guild, DEC_1, () => realSecret);
    await runNoelLoreTick(READY, guild, DEC_1_LATER, () => realSecret);
    await runNoelLoreTick(READY, guild, DEC_2, () => realSecret);
    expect(texts()).toEqual(["Premier jour, la lettre **Q**.", "Deuxième jour, la lettre **R**."]);
  });

  it("repli sur le salon principal sans salon de lore", async () => {
    delete guild.loreChannelId;
    await runNoelLoreTick(READY, guild, DEC_1, () => realSecret);
    expect(sendRaidAnnouncement.mock.calls[0][1]).toBe("main");
  });

  it("rien avant le premier message", async () => {
    await runNoelLoreTick(READY, guild, NOV_29, () => realSecret);
    expect(sendRaidAnnouncement).not.toHaveBeenCalled();
  });

  it("un échec d'envoi est retenté au tick suivant", async () => {
    sendRaidAnnouncement.mockRejectedValueOnce(new Error("Discord indisponible"));
    await runNoelLoreTick(READY, guild, DEC_1, () => realSecret);
    expect((await loadLoreState(guild.guildId)).lastLoreDate).toBeUndefined();
    await runNoelLoreTick(READY, guild, DEC_1_LATER, () => realSecret);
    expect(sendRaidAnnouncement).toHaveBeenCalledTimes(2);
    expect((await loadLoreState(guild.guildId)).lastLoreDate).toBe("2026-12-01");
  });

  it("ne publie jamais les messages factices de l'exemple, sauf en répétition (debug)", async () => {
    await runNoelLoreTick(READY, guild, DEC_1, () => exampleSecret);
    expect(sendRaidAnnouncement).not.toHaveBeenCalled();
    process.env.CHRISTMAS_EVENT_DEBUG = "1";
    await runNoelLoreTick(READY, guild, DEC_1, () => exampleSecret);
    expect(sendRaidAnnouncement).toHaveBeenCalledOnce();
  });

  it("client pas prêt ou secret illisible : rien n'est envoyé", async () => {
    await runNoelLoreTick({ isReady: () => false } as any, guild, DEC_1, () => realSecret);
    await runNoelLoreTick(READY, guild, DEC_1, () => {
      throw new Error("fichier manquant");
    });
    expect(sendRaidAnnouncement).not.toHaveBeenCalled();
  });
});
