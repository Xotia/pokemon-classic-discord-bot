import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pokemon-classic-journal-"));
const guildDirOf = (guildId: string) => path.join(tmpRoot, guildId);

vi.mock("../src/config/paths", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/config/paths")>()),
  playersDb: (guildId: string) => path.join(guildDirOf(guildId), "players.json"),
  guildDir: (guildId: string) => guildDirOf(guildId),
}));
vi.mock("../src/config/guilds", () => ({
  getGuildConfig: (guildId: string) =>
    guildId === "no-lore"
      ? { guildId, mainChannelId: "main-channel" }
      : { guildId, mainChannelId: "main-channel", loreChannelId: "lore-channel" },
}));
vi.mock("../src/config/guildSettings", () => ({ getButtonTimeoutMs: () => 1000 }));
vi.mock("../src/utils/logger", () => ({
  default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
  getLoggerForGuild: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}));
const sendRaidAnnouncement = vi.fn();
vi.mock("../src/features/raid/raidScheduler", () => ({
  sendRaidAnnouncement: (...args: unknown[]) => sendRaidAnnouncement(...args),
}));

import { validateNoelJournal } from "../src/features/christmasEvent/noelJournal";
import {
  buildJournalDiscoveryEmbed,
  handleJournalAfterCapture,
  tryFindJournalPage,
} from "../src/features/christmasEvent/noelJournalDiscovery";
import { NOEL_JOURNAL_PAGE_REWARD } from "../src/features/christmasEvent/noelJournalProgress";
import { journalStateDb, loadJournalState } from "../src/features/christmasEvent/noelJournalState.service";
import { buildJournalPageEmbed, pickStartIndex } from "../src/commands/journalCommand";

const { pages } = validateNoelJournal(
  {
    pages: [
      {
        page: 1,
        zone: "zone-a",
        zoneLabel: "A",
        disponibleLe: "2026-12-01",
        texte: "Le [[gardien]] veille.",
        renvoi: "Cherche la [[rive]] calme.",
      },
      { page: 2, zone: "zone-b", zoneLabel: "B", disponibleLe: "2026-12-03", texte: "Deux.", renvoi: "Fin." },
    ],
  },
  { knownZoneIds: ["zone-a", "zone-b"] },
);
const journal = { pages: pages! };
const NOW = new Date("2026-12-01T10:00:00Z");
const WIN = () => 0;
const LOSE = () => 0.99;
let guildCounter = 0;
let guildId = "";

function writePlayers(players: Record<string, unknown>) {
  fs.mkdirSync(guildDirOf(guildId), { recursive: true });
  fs.writeFileSync(path.join(guildDirOf(guildId), "players.json"), JSON.stringify(players));
}
function readPlayer(userId: string) {
  return JSON.parse(fs.readFileSync(path.join(guildDirOf(guildId), "players.json"), "utf-8"))[userId];
}
function fakeInteraction(userId = "sacha", name = "Sacha") {
  return { user: { id: userId, globalName: name }, client: {}, followUp: vi.fn(async () => {}) };
}

beforeEach(() => {
  delete process.env.CHRISTMAS_EVENT_DEBUG;
  guildId = `guild-${++guildCounter}`;
  writePlayers({
    sacha: { name: "Sacha", researchData: 100 },
    ondine: { name: "Ondine", researchData: 0 },
  });
  sendRaidAnnouncement.mockReset().mockResolvedValue(undefined);
});

afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

describe("tryFindJournalPage", () => {
  it("page trouvée : état du serveur inscrit et 2 000 données de recherche au découvreur (D34)", async () => {
    const found = await tryFindJournalPage(guildId, { userId: "sacha", name: "Sacha" }, "zone-a", {
      now: NOW,
      random: WIN,
      journal,
    });
    expect(found?.page.page).toBe(1);
    expect(NOEL_JOURNAL_PAGE_REWARD).toBe(2000);
    expect(readPlayer("sacha").researchData).toBe(2100);
    expect(readPlayer("ondine").researchData).toBe(0);
    expect((await loadJournalState(guildId)).pages["1"]).toMatchObject({ userId: "sacha", name: "Sacha" });
  });

  it("tirage raté : rien n'est écrit", async () => {
    const found = await tryFindJournalPage(guildId, { userId: "sacha", name: "Sacha" }, "zone-a", {
      now: NOW,
      random: LOSE,
      journal,
    });
    expect(found).toBeUndefined();
    expect(fs.existsSync(journalStateDb(guildId))).toBe(false);
    expect(readPlayer("sacha").researchData).toBe(100);
  });

  it("mauvaise zone : pas même de tirage", async () => {
    const random = vi.fn(WIN);
    const found = await tryFindJournalPage(guildId, { userId: "sacha", name: "Sacha" }, "zone-b", { now: NOW, random, journal });
    expect(found).toBeUndefined();
    expect(random).not.toHaveBeenCalled();
  });

  it("deux captures simultanées : une seule découverte, une seule récompense", async () => {
    const results = await Promise.all([
      tryFindJournalPage(guildId, { userId: "sacha", name: "Sacha" }, "zone-a", { now: NOW, random: WIN, journal }),
      tryFindJournalPage(guildId, { userId: "ondine", name: "Ondine" }, "zone-a", { now: NOW, random: WIN, journal }),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const winner = results.find(Boolean)!.find.userId;
    expect(readPlayer("sacha").researchData + readPlayer("ondine").researchData).toBe(100 + 2000);
    expect((await loadJournalState(guildId)).pages["1"].userId).toBe(winner);
  });

  it("une page déjà trouvée ne retombe pas ; la suivante attend sa zone et sa date", async () => {
    const opts = { now: NOW, random: WIN, journal };
    await tryFindJournalPage(guildId, { userId: "sacha", name: "Sacha" }, "zone-a", opts);
    expect(await tryFindJournalPage(guildId, { userId: "ondine", name: "Ondine" }, "zone-a", opts)).toBeUndefined();
    expect(await tryFindJournalPage(guildId, { userId: "ondine", name: "Ondine" }, "zone-b", opts)).toBeUndefined();
    const dec3 = new Date("2026-12-03T08:00:00Z");
    const found = await tryFindJournalPage(guildId, { userId: "ondine", name: "Ondine" }, "zone-b", { ...opts, now: dec3 });
    expect(found?.page.page).toBe(2);
  });
});

describe("annonce de la découverte", () => {
  it("annonce dans le salon de lore, sans texte ni zone, sans message au découvreur", async () => {
    const interaction = fakeInteraction();
    const found = await handleJournalAfterCapture(interaction, guildId, "zone-a", { now: NOW, random: WIN, journal });
    expect(found?.page.page).toBe(1);
    expect(interaction.followUp).not.toHaveBeenCalled();
    expect(sendRaidAnnouncement).toHaveBeenCalledOnce();
    const [, channelId, embed] = sendRaidAnnouncement.mock.calls[0];
    expect(channelId).toBe("lore-channel");
    const description = (embed as any).data.description as string;
    expect(description).toContain("**Sacha**");
    expect(description).toContain("page 1");
    expect(description).not.toContain("zone-a");
    expect(description).not.toContain("gardien");
    expect(description).toContain("Pour lire les pages du vieux journal : `/journal`");
    expect(description).not.toContain("Tout le serveur");
  });

  it("sans salon de lore : repli sur le salon principal", async () => {
    guildId = "no-lore";
    writePlayers({ sacha: { name: "Sacha", researchData: 0 } });
    await handleJournalAfterCapture(fakeInteraction(), guildId, "zone-a", { now: NOW, random: WIN, journal });
    expect(sendRaidAnnouncement.mock.calls[0][1]).toBe("main-channel");
  });

  it("une annonce en échec ne casse pas la capture", async () => {
    sendRaidAnnouncement.mockRejectedValue(new Error("salon introuvable"));
    await expect(handleJournalAfterCapture(fakeInteraction(), guildId, "zone-a", { now: NOW, random: WIN, journal })).resolves.toBeDefined();
  });

  it("aucune page dans la zone : ni message ni annonce", async () => {
    const interaction = fakeInteraction();
    expect(await handleJournalAfterCapture(interaction, guildId, "zone-b", { now: NOW, random: WIN, journal })).toBeUndefined();
    expect(interaction.followUp).not.toHaveBeenCalled();
    expect(sendRaidAnnouncement).not.toHaveBeenCalled();
  });

  it("l'embed d'annonce donne l'avancement", () => {
    const embed = buildJournalDiscoveryEmbed({
      page: journal.pages[0],
      find: { userId: "sacha", name: "Sacha", foundAt: NOW.toISOString() },
      totalPages: 12,
      reward: 2000,
    });
    expect(embed.data.description).toContain("(1/12)");
  });
});

describe("rendu de /journal", () => {
  const entry = { page: journal.pages[0], find: { userId: "sacha", name: "Sacha", foundAt: NOW.toISOString() } };

  it("masque les mots censurés, met le renvoi en gras et cite le découvreur", () => {
    const embed = buildJournalPageEmbed(entry, 12).data;
    expect(embed.title).toContain("page 1/12");
    expect(embed.description).toBe("Le ▒▒▒▒▒▒▒ veille.\n\n**Cherche la ▒▒▒▒ calme.**");
    expect(embed.description).not.toContain("gardien");
    expect(embed.footer?.text).toBe("Trouvée par Sacha, le 1 décembre");
  });

  it("ouvre la dernière page trouvée par défaut, ou la page demandée si elle est trouvée", () => {
    const second = { page: journal.pages[1], find: entry.find };
    expect(pickStartIndex([entry, second], null)).toBe(1);
    expect(pickStartIndex([entry, second], 1)).toBe(0);
    expect(pickStartIndex([entry], 2)).toBe("not-found");
  });
});
