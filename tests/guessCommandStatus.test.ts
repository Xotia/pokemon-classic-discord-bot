import { afterAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

/**
 * `/guess` sans option, avant l'ouverture du 1er décembre à 10h : même refus
 * qu'un essai, rien du jeu (statut, classement) ne doit se montrer.
 */

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pokemon-classic-guess-status-"));

vi.mock("../src/config/paths", async (importActual) => ({
  ...(await importActual<typeof import("../src/config/paths")>()),
  guildDir: (guildId: string) => path.join(tmpRoot, guildId),
}));
// Mystère fixe (Mewtwo) : les tests ne dépendent pas du tirage au sort.
vi.mock("../src/features/guess/guessData", async (importActual) => {
  const actual = await importActual<typeof import("../src/features/guess/guessData")>();
  return { ...actual, getGuessDrawPool: () => [actual.getGuessPokemon(150)!] };
});
vi.mock("../src/utils/logger", () => ({
  default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
  getLoggerForGuild: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}));

import { MessageFlags } from "discord.js";
import { GUESS_NOT_STARTED_MESSAGE, guessCommand } from "../src/commands/guessCommand";

function statusInteraction() {
  return {
    guildId: "guess-status-guild",
    user: { id: "u1", username: "u1", globalName: null },
    options: { getString: () => null },
    reply: vi.fn(async () => {}),
  };
}

function guessInteraction(guildId: string, userId: string, name: string, pokemon: string | null) {
  return {
    guildId,
    user: { id: userId, username: userId, globalName: name },
    options: { getString: () => pokemon },
    reply: vi.fn(async () => {}),
    followUp: vi.fn(async () => {}),
  };
}

const replyOf = (i: { reply: { mock: { calls: unknown[][] } } }) => i.reply.mock.calls[0][0] as any;

afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

describe("/guess sans option", () => {
  it("refuse avant le 1er décembre à 10h, comme un essai", async () => {
    delete process.env.CHRISTMAS_EVENT_DEBUG;
    const interaction = statusInteraction();
    await guessCommand(interaction as any, new Date("2026-11-28T12:00:00+01:00"));

    expect(interaction.reply).toHaveBeenCalledWith({ content: GUESS_NOT_STARTED_MESSAGE, flags: MessageFlags.Ephemeral });
  });

  it("refuse encore le 1er décembre à 9h59", async () => {
    delete process.env.CHRISTMAS_EVENT_DEBUG;
    const interaction = statusInteraction();
    await guessCommand(interaction as any, new Date("2026-12-01T09:59:00+01:00"));

    expect(interaction.reply).toHaveBeenCalledWith({ content: GUESS_NOT_STARTED_MESSAGE, flags: MessageFlags.Ephemeral });
  });

  it("affiche le statut du jour une fois le jeu ouvert", async () => {
    delete process.env.CHRISTMAS_EVENT_DEBUG;
    const interaction = statusInteraction();
    await guessCommand(interaction as any, new Date("2026-12-01T10:01:00+01:00"));

    const reply = (interaction.reply.mock.calls[0] as unknown as [any])[0];
    expect(reply.content).toBeUndefined();
    expect(reply.embeds[0].data.title).toContain("Pokémon mystère du jour");
  });
});

describe("/guess pokemon:<nom> : manches", () => {
  const T1 = new Date("2026-12-10T10:10:00+01:00");

  it("réponse éphémère avec le Pokémon et l'heure de fin, annonce publique sans le Pokémon", async () => {
    delete process.env.CHRISTMAS_EVENT_DEBUG;
    const gwall = guessInteraction("guess-manche-1", "u1", "Gwall", "Pikachu");
    await guessCommand(gwall as any, T1);
    expect(replyOf(gwall).flags).toBe(MessageFlags.Ephemeral);
    expect(replyOf(gwall).content).toBe("Proposition enregistrée : **Pikachu**. Fin de manche : 16h10");
    const publicMessage = (gwall.followUp.mock.calls[0] as unknown as [any])[0];
    expect(publicMessage.content).toBe("❄️ Gwall a fait sa proposition pour le Pokémon mystère du jour (/guess) ! Fin de la manche 1 : 16h10");
    expect(publicMessage.flags).toBeUndefined();
    expect(publicMessage.content).not.toContain("Pikachu");
  });

  it("une modification : réponse éphémère, aucune annonce publique, l'heure de fin ne bouge pas", async () => {
    delete process.env.CHRISTMAS_EVENT_DEBUG;
    const first = guessInteraction("guess-manche-2", "u1", "Gwall", "Pikachu");
    await guessCommand(first as any, T1);
    const again = guessInteraction("guess-manche-2", "u1", "Gwall", "Salamèche");
    await guessCommand(again as any, new Date("2026-12-10T10:20:00+01:00"));
    expect(replyOf(again).content).toBe("Proposition enregistrée : **Salamèche** (remplace ta précédente). Fin de manche : 16h10");
    expect(again.followUp).not.toHaveBeenCalled();
  });

  it("le statut montre participants et heure de fin, jamais les Pokémon d'une manche en cours", async () => {
    delete process.env.CHRISTMAS_EVENT_DEBUG;
    await guessCommand(guessInteraction("guess-manche-3", "u1", "Gwall", "Pikachu") as any, T1);
    await guessCommand(guessInteraction("guess-manche-3", "u2", "TheQueenJuno", "Salamèche") as any, new Date("2026-12-10T10:30:00+01:00"));
    const status = { ...guessInteraction("guess-manche-3", "u3", "Kévin", null) };
    await guessCommand(status as any, new Date("2026-12-10T10:40:00+01:00"));
    const embed = replyOf(status).embeds[0].data;
    expect(embed.description).toContain("Manche 1");
    expect(embed.description).toContain("2 participant(s) (Gwall, TheQueenJuno)");
    expect(embed.description).toContain("Fin prévue à");
    expect(JSON.stringify(embed)).not.toMatch(/Pikachu|Salamèche/);
    expect(embed.footer.text).toBe(
      "Chaque nouveau participant divise par deux le temps restant. Tous ceux qui trouvent dans la manche gagnent 1 pièce en chocolat.",
    );
  });

  it("une fois la manche révélée, le statut récapitule les Pokémon proposés par manche", async () => {
    delete process.env.CHRISTMAS_EVENT_DEBUG;
    await guessCommand(guessInteraction("guess-manche-4", "u1", "Gwall", "Pikachu") as any, T1);
    const status = { ...guessInteraction("guess-manche-4", "u3", "Kévin", null) };
    await guessCommand(status as any, new Date("2026-12-10T20:00:00+01:00"));
    const description = replyOf(status).embeds[0].data.description as string;
    expect(description).toContain("Manche 1 : Pikachu");
    expect(description).toContain("Pas de manche en cours");
  });

  it("Pokémon déjà révélé : refus éphémère, sans annonce publique", async () => {
    delete process.env.CHRISTMAS_EVENT_DEBUG;
    await guessCommand(guessInteraction("guess-manche-5", "u1", "Gwall", "Pikachu") as any, T1);
    const refused = guessInteraction("guess-manche-5", "u2", "Juno", "Pikachu");
    await guessCommand(refused as any, new Date("2026-12-10T20:00:00+01:00"));
    expect(replyOf(refused).content).toContain("déjà été proposé à la manche 1");
    expect(replyOf(refused).flags).toBe(MessageFlags.Ephemeral);
    expect(refused.followUp).not.toHaveBeenCalled();
  });
});
