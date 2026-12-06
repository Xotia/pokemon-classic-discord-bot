import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

// Toute l'I/O serveur est isolée dans un dossier temporaire.
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pokemon-classic-guess-rounds-"));

vi.mock("../src/config/paths", async (importActual) => ({
  ...(await importActual<typeof import("../src/config/paths")>()),
  guildDir: (guildId: string) => path.join(tmpRoot, guildId),
}));
vi.mock("../src/config/guilds", () => ({ loadGuildRegistry: () => [] }));
vi.mock("../src/utils/logger", () => ({
  default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
  getLoggerForGuild: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}));
const sendChannelMessages = vi.fn();
vi.mock("../src/features/raid/raidScheduler", () => ({
  sendChannelMessages: (...args: unknown[]) => sendChannelMessages(...args),
}));
// Mystère fixe : Mewtwo (150).
vi.mock("../src/features/guess/guessData", async (importActual) => {
  const actual = await importActual<typeof import("../src/features/guess/guessData")>();
  return { ...actual, getGuessDrawPool: () => [actual.getGuessPokemon(150)!, actual.getGuessPokemon(151)!] };
});

import { getGuessPokemon } from "../src/features/guess/guessData";
import { GuessState, createEmptyGuessState, proposeGuess } from "../src/features/guess/guessGame";
import { guessStateDb, loadGuessState } from "../src/features/guess/guessState.service";
import { runGuessRoundTick } from "../src/features/guess/guessRoundScheduler";

const READY = { isReady: () => true } as any;
const GUILD_INFO = (guildId: string) => ({ guildId, mainChannelId: "main" });
const MIN = 60_000;

/** Heure de Paris d'un jour de décembre 2026 (UTC+1). */
const at = (day: number, hour: number, minute: number) => new Date(Date.UTC(2026, 11, day, hour - 1, minute));

const pool = () => [getGuessPokemon(150)!];

function propose(state: GuessState, userId: string, pokemonId: number, now: Date): GuessState {
  return proposeGuess(state, {
    userId,
    name: userId,
    guess: getGuessPokemon(pokemonId)!,
    now,
    pool: pool(),
    lookup: getGuessPokemon,
    random: () => 0,
  }).state;
}

let counter = 0;
let GUILD = "";

function seed(state: GuessState) {
  fs.mkdirSync(path.join(tmpRoot, GUILD), { recursive: true });
  fs.writeFileSync(guessStateDb(GUILD), JSON.stringify(state));
}

beforeEach(() => {
  GUILD = `guess-rounds-${++counter}`;
  delete process.env.CHRISTMAS_EVENT_DEBUG;
  sendChannelMessages.mockReset().mockResolvedValue(undefined);
});
afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

describe("runGuessRoundTick", () => {
  it("ne fait rien avant l'ouverture (phase before) et ne crée aucun fichier", async () => {
    await runGuessRoundTick(READY, GUILD_INFO(GUILD), new Date("2026-11-30T12:00:00Z"));
    expect(sendChannelMessages).not.toHaveBeenCalled();
    expect(fs.existsSync(guessStateDb(GUILD))).toBe(false);
  });

  it("ne révèle rien avant la fin de la manche", async () => {
    let s = propose(createEmptyGuessState(), "u1", 1, at(10, 10, 10));
    s = propose(s, "u2", 4, at(10, 10, 30));
    seed(s);
    await runGuessRoundTick(READY, GUILD_INFO(GUILD), at(10, 12, 0));
    expect(sendChannelMessages).not.toHaveBeenCalled();
    expect((await loadGuessState(GUILD)).current!.rounds[0].resolvedAt).toBeUndefined();
  });

  it("à la fin : en-tête, un embed par joueur dans le salon principal, annonce posée une seule fois", async () => {
    let s = propose(createEmptyGuessState(), "u1", 1, at(10, 10, 10));
    s = propose(s, "u2", 4, at(10, 10, 30)); // fin à 13h20
    seed(s);
    await runGuessRoundTick(READY, GUILD_INFO(GUILD), at(10, 13, 21));
    expect(sendChannelMessages).toHaveBeenCalledTimes(1);
    const [, channelId, messages, guildId] = sendChannelMessages.mock.calls[0];
    expect(channelId).toBe("main");
    expect(guildId).toBe(GUILD);
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toContain("Manche 1");
    const titles = messages[0].embeds.map((e: any) => e.data.title);
    expect(titles).toEqual([
      expect.stringContaining("u1 propose Bulbizarre… raté !"),
      expect.stringContaining("u2 propose Salamèche… raté !"),
    ]);
    expect(messages[0].embeds[0].data.footer.text).toBe("Manche 1");
    expect(messages[0].embeds[0].data.fields).toHaveLength(8);
    expect((await loadGuessState(GUILD)).current!.rounds[0].announcedAt).toBeDefined();

    await runGuessRoundTick(READY, GUILD_INFO(GUILD), at(10, 13, 22));
    expect(sendChannelMessages).toHaveBeenCalledTimes(1);
  });

  it("un envoi raté laisse la manche à annoncer : nouvelle tentative à la minute suivante", async () => {
    seed(propose(createEmptyGuessState(), "u1", 1, at(10, 10, 10))); // fin à 16h10
    sendChannelMessages.mockRejectedValueOnce(new Error("Discord indisponible"));
    await runGuessRoundTick(READY, GUILD_INFO(GUILD), at(10, 16, 11));
    expect((await loadGuessState(GUILD)).current!.rounds[0].announcedAt).toBeUndefined();

    await runGuessRoundTick(READY, GUILD_INFO(GUILD), at(10, 16, 12));
    expect(sendChannelMessages).toHaveBeenCalledTimes(2);
    expect((await loadGuessState(GUILD)).current!.rounds[0].announcedAt).toBeDefined();
  });

  it("plus de 10 joueurs : plusieurs messages de 10 embeds au plus", async () => {
    let s = createEmptyGuessState();
    for (let i = 1; i <= 12; i++) {
      s = propose(s, `p${String(i).padStart(2, "0")}`, 1, new Date(at(10, 10, 0).getTime() + i * 1000));
    }
    seed(s);
    await runGuessRoundTick(READY, GUILD_INFO(GUILD), at(11, 9, 0));
    const messages = sendChannelMessages.mock.calls[0][2];
    expect(messages.map((m: any) => m.embeds.length)).toEqual([10, 2]);
    expect(messages[0].content).toContain("Manche 1");
    expect(messages[1].content).toBeUndefined();
  });

  it("victoire : embed par gagnant puis embed de victoire listant tous les gagnants avec la pièce", async () => {
    let s = propose(createEmptyGuessState(), "u1", 150, at(10, 10, 10));
    s = propose(s, "u2", 150, at(10, 10, 30));
    s = propose(s, "u3", 1, at(10, 10, 40));
    seed(s);
    await runGuessRoundTick(READY, GUILD_INFO(GUILD), at(10, 14, 0));
    const embeds = sendChannelMessages.mock.calls[0][2][0].embeds.map((e: any) => e.data);
    expect(embeds).toHaveLength(4);
    expect(embeds[0].title).toContain("u1 propose Mewtwo… Bonne réponse ! ✨");
    expect(embeds[3].description).toContain("**u1** et **u2**");
    expect(embeds[3].description).toContain("+1 pièce en chocolat pour chacun");
    expect(embeds[3].description).toContain("nouveau mystère à 10h");
    const saved = await loadGuessState(GUILD);
    expect(saved.leaderboard.u1.points).toBe(1);
    expect(saved.leaderboard.u2.points).toBe(1);
    expect(saved.leaderboard.u3.points).toBe(0);
  });

  it("après l'évènement : victoire sans pièce ni point", async () => {
    const day = new Date("2026-12-27T11:00:00Z");
    seed(propose(createEmptyGuessState(), "u1", 150, day));
    await runGuessRoundTick(READY, GUILD_INFO(GUILD), new Date(day.getTime() + 7 * 60 * MIN));
    const text = JSON.stringify(sendChannelMessages.mock.calls[0][2]);
    expect(text).not.toMatch(/pièce|chocolat|Noël|🎄/);
    expect((await loadGuessState(GUILD)).leaderboard.u1).toBeUndefined();
  });

  it("bascule de 10h, mystère non trouvé : manche puis « personne n'a trouvé », nouveau mystère tiré", async () => {
    seed(propose(createEmptyGuessState(), "u1", 1, at(11, 20, 0))); // fin à 2h le 12
    await runGuessRoundTick(READY, GUILD_INFO(GUILD), at(12, 2, 1));
    expect(sendChannelMessages).toHaveBeenCalledTimes(1); // la manche, pas encore le « non trouvé »
    await runGuessRoundTick(READY, GUILD_INFO(GUILD), at(12, 10, 0));
    expect(sendChannelMessages).toHaveBeenCalledTimes(2);
    const unsolved = sendChannelMessages.mock.calls[1][2][0].embeds[0].data;
    expect(unsolved.title).toContain("Personne n'a trouvé le Pokémon mystère du jour ! (/guess)");
    expect(unsolved.description).toContain("C'était **Mewtwo**");
    const saved = await loadGuessState(GUILD);
    expect(saved.current).toMatchObject({ day: "2026-12-12", rounds: [] });
    expect(saved.previous!.unsolvedAnnouncedAt).toBeDefined();

    await runGuessRoundTick(READY, GUILD_INFO(GUILD), at(12, 10, 1));
    expect(sendChannelMessages).toHaveBeenCalledTimes(2);
  });

  it("manche gagnée après la bascule de 10h : annonce le nouveau mystère déjà en jeu", async () => {
    seed(propose(createEmptyGuessState(), "u1", 150, at(12, 9, 30))); // fin à 15h30
    await runGuessRoundTick(READY, GUILD_INFO(GUILD), at(12, 15, 31));
    expect(sendChannelMessages).toHaveBeenCalledTimes(1);
    const win = sendChannelMessages.mock.calls[0][2][0].embeds[1].data;
    expect(win.description).toContain("Un nouveau Pokémon mystère est déjà en jeu");
    expect(win.description).not.toContain("à 10h");
    expect((await loadGuessState(GUILD)).current).toMatchObject({ day: "2026-12-12", rounds: [] });
  });

  it("manche en cours à 10h : le tick laisse le mystère de la veille en jeu", async () => {
    let s = propose(createEmptyGuessState(), "u1", 1, at(12, 9, 30)); // fin à 15h30
    seed(s);
    await runGuessRoundTick(READY, GUILD_INFO(GUILD), at(12, 10, 5));
    const saved = await loadGuessState(GUILD);
    expect(saved.current!.day).toBe("2026-12-11");
    expect(sendChannelMessages).not.toHaveBeenCalled();
  });
});
