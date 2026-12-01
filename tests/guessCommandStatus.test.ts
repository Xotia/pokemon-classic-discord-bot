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
