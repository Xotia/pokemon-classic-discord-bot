import { ChatInputCommandInteraction, EmbedBuilder, MessageFlags } from "discord.js";

import { getTypeLabel } from "../config/typeLabels";
import { getPokemonCatalog } from "../utils/pokemonCatalog";
import { getGuessDrawPool, getGuessPokemon, GuessPokemon, loadGuessData } from "../features/guess/guessData";
import {
  EqualityHint,
  GuessComparison,
  GuessDay,
  GuessOutcome,
  GuessPhase,
  getGuessPhase,
  guessDayKey,
  playGuess,
  rankGuessLeaderboard,
  SizeHint,
} from "../features/guess/guessGame";
import { loadGuessState, updateGuessState } from "../features/guess/guessState.service";
import { CHOCOLATE_COIN_EMOJI, formatChocolateCoins } from "../features/guess/chocolateCoins";

const COLOR = 0x1e8449;
const SOLVED_COLOR = 0xc0392b;
const TOP_SIZE = 10;
const MAX_LISTED_ATTEMPTS = 25;

export const GUESS_NOT_STARTED_MESSAGE = "🎄 Le Pokémon mystère de Noël arrive le 1er décembre à 7h (heure de Paris) !";

const HABITAT_LABELS: Record<string, string> = {
  cave: "Grotte",
  forest: "Forêt",
  grassland: "Prairie",
  mountain: "Montagne",
  rare: "Rare",
  "rough-terrain": "Terrain accidenté",
  sea: "Mer",
  urban: "Ville",
  "waters-edge": "Bord de l'eau",
};

const COLOR_LABELS: Record<string, string> = {
  black: "Noir",
  blue: "Bleu",
  brown: "Marron",
  gray: "Gris",
  green: "Vert",
  pink: "Rose",
  purple: "Violet",
  red: "Rouge",
  white: "Blanc",
  yellow: "Jaune",
};

export function habitatLabel(habitat: string | null): string {
  return habitat ? (HABITAT_LABELS[habitat] ?? habitat) : "Inconnu";
}

export function colorLabel(color: string): string {
  return COLOR_LABELS[color] ?? color;
}

const EQUALITY_ICON: Record<EqualityHint, string> = { equal: "✅", different: "❌" };
const SIZE_ICON: Record<SizeHint, string> = { equal: "✅", higher: "⬆️", lower: "⬇️" };

function formatNumber(value: number): string {
  return value.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
}

function normalizeName(name: string): string {
  return name.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
}

/** Pokémon du bot (catalogue du serveur) qui ont des données `/guess`. */
function guessablePokemon(guildId: string): { name: string; id: number; image?: string }[] {
  const data = loadGuessData();
  return getPokemonCatalog(guildId).filter((p) => data.has(p.id));
}

export function autocompleteGuessPokemon(guildId: string, search: string): { name: string; value: string }[] {
  const needle = normalizeName(search);
  const seen = new Set<string>();
  const result: { name: string; value: string }[] = [];
  for (const p of guessablePokemon(guildId)) {
    if (seen.has(p.name) || !normalizeName(p.name).includes(needle)) continue;
    seen.add(p.name);
    result.push({ name: p.name, value: p.name });
    if (result.length === 25) break;
  }
  return result;
}

function findCatalogPokemon(guildId: string, name: string) {
  const needle = normalizeName(name);
  return getPokemonCatalog(guildId).find((p) => normalizeName(p.name) === needle) ?? null;
}

function spriteOf(guildId: string, id: number): string | undefined {
  return getPokemonCatalog(guildId).find((p) => p.id === id)?.image;
}

function nameOf(id: number): string {
  return getGuessPokemon(id)?.name ?? `#${id}`;
}

export function formatDuration(ms: number): string {
  if (ms < 60000) {
    const seconds = Math.max(1, Math.ceil(ms / 1000));
    return seconds === 1 ? "1 seconde" : `${seconds} secondes`;
  }
  const minutes = Math.ceil(ms / 60000);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

function previousReveal(previous: GuessDay | null): string | null {
  if (!previous || previous.solvedBy) return null;
  return `Personne n'a trouvé le mystère du ${previous.day} : c'était **${nameOf(previous.targetId)}**.`;
}

export function buildComparisonFields(guess: GuessPokemon, c: GuessComparison) {
  const t2 = guess.types[1] ? getTypeLabel(guess.types[1]) : "Aucun";
  return [
    { name: "Type 1", value: `${EQUALITY_ICON[c.type1]} ${getTypeLabel(guess.types[0])}`, inline: true },
    { name: "Type 2", value: `${EQUALITY_ICON[c.type2]} ${t2}`, inline: true },
    { name: "Génération", value: `${EQUALITY_ICON[c.generation]} ${guess.generation}`, inline: true },
    { name: "Habitat", value: `${EQUALITY_ICON[c.habitat]} ${habitatLabel(guess.habitat)}`, inline: true },
    { name: "Couleur", value: `${EQUALITY_ICON[c.color]} ${colorLabel(guess.color)}`, inline: true },
    { name: "Stade", value: `${EQUALITY_ICON[c.evolutionStage]} ${guess.evolutionStage}`, inline: true },
    { name: "Taille", value: `${SIZE_ICON[c.height]} ${formatNumber(guess.heightM)} m`, inline: true },
    { name: "Poids", value: `${SIZE_ICON[c.weight]} ${formatNumber(guess.weightKg)} kg`, inline: true },
  ];
}

/**
 * Après l'évènement (`phase` = "after"), plus aucune mention de Noël ni de
 * points : le jeu continue, simplement.
 */
export function buildOutcomeReply(
  guildId: string,
  userName: string,
  guess: GuessPokemon,
  outcome: GuessOutcome,
  phase: GuessPhase,
) {
  const festive = phase !== "after";
  switch (outcome.kind) {
    case "not-started":
      return {
        content: GUESS_NOT_STARTED_MESSAGE,
        flags: MessageFlags.Ephemeral,
      } as const;
    case "already-solved":
      return {
        content:
          `${festive ? "🎄 " : ""}Le mystère du jour a déjà été trouvé par **${outcome.day.solvedBy!.name}** : ` +
          `c'était **${outcome.target.name}**. Nouveau tirage à 7h (heure de Paris).`,
        flags: MessageFlags.Ephemeral,
      } as const;
    case "cooldown":
      return {
        content: `⏳ Prochain essai possible dans ${formatDuration(outcome.remainingMs)}.`,
        flags: MessageFlags.Ephemeral,
      } as const;
    case "wrong": {
      const embed = new EmbedBuilder()
        .setColor(COLOR)
        .setTitle(`❄️ ${userName} propose ${guess.name}… raté !`)
        .addFields(buildComparisonFields(guess, outcome.comparison))
        .setFooter({
          text: `Essai n°${outcome.day.attempts.length} du jour`,
        });
      const sprite = spriteOf(guildId, guess.id);
      if (sprite) embed.setThumbnail(sprite);
      const reveal = previousReveal(outcome.previous);
      if (reveal) embed.setDescription(reveal);
      return { embeds: [embed] };
    }
    case "correct": {
      const lines = [
        `C'était **${outcome.target.name}**, trouvé au bout de ${outcome.day.attempts.length} essai(s) du serveur.`,
        ...(outcome.pointAwarded
          ? [`${CHOCOLATE_COIN_EMOJI} +1 pièce en chocolat ! Total : **${formatChocolateCoins(outcome.newScore)}**.`]
          : []),
        "Le jeu est fini pour aujourd'hui : nouveau mystère à 7h (heure de Paris).",
      ];
      const reveal = previousReveal(outcome.previous);
      if (reveal) lines.unshift(reveal, "");
      const embed = new EmbedBuilder()
        .setColor(SOLVED_COLOR)
        .setTitle(`🎉 ${userName} a trouvé le Pokémon mystère !`)
        .setDescription(lines.join("\n"));
      const sprite = spriteOf(guildId, outcome.target.id);
      if (sprite) embed.setImage(sprite);
      return { embeds: [embed] };
    }
  }
}

async function showStatus(interaction: ChatInputCommandInteraction, guildId: string, now: Date) {
  // Avant l'ouverture, même réponse que pour un essai : rien du jeu ne se montre.
  if (getGuessPhase(now) === "before") {
    await interaction.reply({ content: GUESS_NOT_STARTED_MESSAGE, flags: MessageFlags.Ephemeral });
    return;
  }

  const state = await loadGuessState(guildId);
  const today = guessDayKey(now);
  const festive = getGuessPhase(now) !== "after";
  const day = state.current?.day === today ? state.current : null;

  const lines: string[] = [];
  if (!day) {
    // Jour stocké passé : le mystère peut être révélé.
    const reveal = previousReveal(state.current);
    if (reveal) lines.push(reveal, "");
    lines.push("Aucun essai aujourd'hui. Lance `/guess pokemon:<nom>` !");
  } else if (day.solvedBy) {
    lines.push(`Trouvé par **${day.solvedBy.name}** : c'était **${nameOf(day.targetId)}**. Nouveau mystère à 7h.`);
  } else {
    const tried = [...new Set(day.attempts.map((a) => nameOf(a.pokemonId)))];
    const shown = tried.slice(-MAX_LISTED_ATTEMPTS);
    lines.push(
      `Pas encore trouvé, ${day.attempts.length} essai(s) aujourd'hui.`,
      `Déjà proposés : ${shown.join(", ")}${tried.length > shown.length ? "…" : ""}`,
    );
  }

  const ranking = rankGuessLeaderboard(state.leaderboard);
  const top = ranking.slice(0, TOP_SIZE).map((e) => `**${e.rank}.** ${e.name} : ${formatChocolateCoins(e.points)}`);
  const mine = ranking.find((e) => e.userId === interaction.user.id);
  if (mine && mine.rank > TOP_SIZE) top.push(`…`, `**${mine.rank}.** ${mine.name} : ${formatChocolateCoins(mine.points)}`);

  const embed = new EmbedBuilder()
    .setColor(COLOR)
    .setTitle(`${festive ? "🎄 " : ""}Pokémon mystère du jour`)
    .setDescription(lines.join("\n"))
    .addFields({ name: "🏆 Classement de Noël", value: top.length > 0 ? top.join("\n") : "Personne n'a encore de pièce en chocolat." });
  if (festive) {
    embed.setFooter({ text: "1 pièce en chocolat au premier qui trouve. Égalité : le premier arrivé au total passe devant." });
  }
  await interaction.reply({ embeds: [embed] });
}

export async function guessCommand(interaction: ChatInputCommandInteraction, now = new Date()) {
  const guildId = interaction.guildId;
  if (!guildId) {
    await interaction.reply("Cette commande n'est disponible que sur un serveur.");
    return;
  }

  const pokemonName = interaction.options.getString("pokemon");
  if (!pokemonName) return showStatus(interaction, guildId, now);

  const catalogPokemon = findCatalogPokemon(guildId, pokemonName);
  const guess = catalogPokemon ? getGuessPokemon(catalogPokemon.id) : undefined;
  if (!guess) {
    await interaction.reply({
      content: catalogPokemon
        ? `Pas de données /guess pour ${catalogPokemon.name}.`
        : `Aucun Pokémon trouvé avec le nom "${pokemonName}".`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const userName = interaction.user.globalName ?? interaction.user.username;
  const outcome = await updateGuessState(guildId, (state) => {
    const played = playGuess(state, {
      userId: interaction.user.id,
      name: userName,
      guess,
      now,
      pool: getGuessDrawPool(),
      lookup: getGuessPokemon,
    });
    return { state: played.state, result: played.outcome };
  });

  await interaction.reply(buildOutcomeReply(guildId, userName, guess, outcome, getGuessPhase(now)));
}
