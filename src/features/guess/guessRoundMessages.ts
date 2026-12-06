import { EmbedBuilder } from "discord.js";

import { buildComparisonFields, formatNames, nameOf, spriteOf } from "../../commands/guessCommand";
import type { ChannelAnnouncementMessage } from "../raid/raidScheduler";
import { CHOCOLATE_COIN_EMOJI } from "./chocolateCoins";
import { getGuessPokemon } from "./guessData";
import { compareGuess, GuessDay, GuessPhase, GuessRound } from "./guessGame";

// Messages de révélation de /guess (D25) : construction seule, l'envoi est dans
// guessRoundScheduler.ts.

const COLOR = 0x1e8449;
const SOLVED_COLOR = 0xc0392b;

/** Limite de Discord : 10 embeds par message. */
export const MAX_EMBEDS_PER_MESSAGE = 10;

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/**
 * Révélation d'une manche : un en-tête « Manche N », puis un embed par joueur
 * (ordre de première proposition), puis, si la manche est gagnante, un embed de
 * victoire qui liste tous les gagnants. Découpée en messages de 10 embeds.
 * `nextMysteryOpen` : la manche a passé la bascule de 10h (D24), le mystère
 * suivant est donc déjà tiré.
 */
export function buildRoundRevealMessages(
  guildId: string,
  day: GuessDay,
  round: GuessRound,
  phase: GuessPhase,
  nextMysteryOpen = false,
): ChannelAnnouncementMessage[] {
  const festive = phase !== "after";
  const target = getGuessPokemon(day.targetId);
  const solvedHere = day.solvedRound === round.number && day.winners.length > 0;

  const embeds: EmbedBuilder[] = [...round.proposals]
    .sort((a, b) => a.firstAt.localeCompare(b.firstAt))
    .map((p) => {
      const guess = getGuessPokemon(p.pokemonId);
      const sprite = spriteOf(guildId, p.pokemonId);
      const correct = p.pokemonId === day.targetId;
      const embed = new EmbedBuilder().setFooter({ text: `Manche ${round.number}` });
      if (correct) {
        embed.setColor(SOLVED_COLOR).setTitle(`🎉 ${p.name} propose ${nameOf(p.pokemonId)}… Bonne réponse ! ✨`);
      } else {
        embed.setColor(COLOR).setTitle(`❄️ ${p.name} propose ${nameOf(p.pokemonId)}… raté !`);
        if (guess && target) embed.addFields(buildComparisonFields(guess, compareGuess(guess, target)));
      }
      if (sprite) embed.setThumbnail(sprite);
      return embed;
    });

  if (solvedHere) {
    const paid = day.winners.some((w) => w.pointAwarded);
    const lines = [
      `C'était **${nameOf(day.targetId)}**, trouvé par ${formatNames(day.winners.map((w) => w.name))}.`,
      ...(paid ? [`${CHOCOLATE_COIN_EMOJI} +1 pièce en chocolat pour chacun.`] : []),
      nextMysteryOpen
        ? "Un nouveau Pokémon mystère est déjà en jeu : lance `/guess pokemon:<nom>` pour ouvrir une manche !"
        : "Le mystère est résolu : nouveau mystère à 10h (heure de Paris).",
    ];
    const win = new EmbedBuilder()
      .setColor(SOLVED_COLOR)
      .setTitle(`🎉 ${day.winners.length > 1 ? "Mystère résolu par plusieurs joueurs" : "Mystère résolu"} !`)
      .setDescription(lines.join("\n"))
      .setFooter({ text: `Manche ${round.number}` });
    const sprite = spriteOf(guildId, day.targetId);
    if (sprite) win.setImage(sprite);
    embeds.push(win);
  }

  const header = `${festive ? "🎄 " : ""}**Manche ${round.number}** : la révélation !`;
  return chunk(embeds, MAX_EMBEDS_PER_MESSAGE).map((group, i) => ({
    ...(i === 0 ? { content: header } : {}),
    embeds: group,
  }));
}

/** Mystère non trouvé : la réponse est révélée, un nouveau mystère est déjà tiré. */
export function buildUnsolvedMessage(day: GuessDay, phase: GuessPhase): ChannelAnnouncementMessage {
  const festive = phase !== "after";
  const embed = new EmbedBuilder()
    .setColor(COLOR)
    .setTitle(`${festive ? "🎄 " : ""}Personne n'a trouvé le Pokémon mystère du jour ! (/guess)`)
    .setDescription(
      `C'était **${nameOf(day.targetId)}**.\n\nUn nouveau Pokémon mystère est en jeu : lance \`/guess pokemon:<nom>\` pour ouvrir une manche !`,
    );
  return { embeds: [embed] };
}
