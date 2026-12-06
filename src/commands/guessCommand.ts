import { ChatInputCommandInteraction, EmbedBuilder, MessageFlags } from "discord.js";

import { getTypeLabel } from "../config/typeLabels";
import { getPokemonCatalog } from "../utils/pokemonCatalog";
import { getGuessDrawPool, getGuessPokemon, GuessPokemon, loadGuessData } from "../features/guess/guessData";
import {
  advanceGuessState,
  EqualityHint,
  formatParisTime,
  GuessComparison,
  GuessDay,
  GuessOutcome,
  GuessPhase,
  getGuessPhase,
  getOpenRound,
  guessDayKey,
  proposeGuess,
  rankGuessLeaderboard,
  SizeHint,
} from "../features/guess/guessGame";
import { loadGuessState, updateGuessState } from "../features/guess/guessState.service";
import { formatChocolateCoins } from "../features/guess/chocolateCoins";

const COLOR = 0x1e8449;
const TOP_SIZE = 10;
const MAX_LISTED_ROUNDS = 10;

export const GUESS_NOT_STARTED_MESSAGE = "👀 Surprise... 👀 Rendez-vous le 1er décembre à 10h ! 🎄";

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

export function spriteOf(guildId: string, id: number): string | undefined {
  return getPokemonCatalog(guildId).find((p) => p.id === id)?.image;
}

export function nameOf(id: number): string {
  return getGuessPokemon(id)?.name ?? `#${id}`;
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

/** Réponse éphémère au joueur : la proposition n'est jamais montrée aux autres avant la révélation. */
export function buildOutcomeReply(guess: GuessPokemon, outcome: GuessOutcome, phase: GuessPhase) {
  const festive = phase !== "after";
  switch (outcome.kind) {
    case "not-started":
      return { content: GUESS_NOT_STARTED_MESSAGE, flags: MessageFlags.Ephemeral } as const;
    case "already-solved":
      return {
        content:
          `${festive ? "🎄 " : ""}Le mystère a déjà été trouvé par ${formatNames(outcome.day.winners.map((w) => w.name))} : ` +
          `c'était **${outcome.target.name}**. Nouveau mystère à 10h (heure de Paris).`,
        flags: MessageFlags.Ephemeral,
      } as const;
    case "already-revealed":
      return {
        content:
          outcome.roundNumber === null
            ? `**${guess.name}** a déjà été proposé pour ce mystère.`
            : `**${guess.name}** a déjà été proposé à la manche ${outcome.roundNumber}.`,
        flags: MessageFlags.Ephemeral,
      } as const;
    case "proposed":
      return {
        content:
          `Proposition enregistrée : **${guess.name}**${outcome.isNew ? "" : " (remplace ta précédente)"}. ` +
          `Fin de manche : ${formatParisTime(outcome.endsAt)}`,
        flags: MessageFlags.Ephemeral,
      } as const;
  }
}

/**
 * Annonce publique d'une nouvelle participation, sans le Pokémon. Aucune annonce
 * pour une modification (D22).
 */
export function buildParticipationAnnouncement(userName: string, outcome: GuessOutcome): string | null {
  if (outcome.kind !== "proposed" || !outcome.isNew) return null;
  const festive = outcome.phase !== "after";
  return `${festive ? "❄️ " : ""}${userName} a fait sa proposition pour le Pokémon mystère du jour (/guess) ! Fin de la manche ${outcome.roundNumber} : ${formatParisTime(outcome.endsAt)}`;
}

/** « A », « A et B », « A, B et C ». */
export function formatNames(names: string[]): string {
  const bold = names.map((n) => `**${n}**`);
  if (bold.length <= 1) return bold.join("");
  return `${bold.slice(0, -1).join(", ")} et ${bold[bold.length - 1]}`;
}

/** Récap d'un mystère : une ligne par manche révélée (noms des Pokémon proposés, pas les indices). */
function describeRounds(day: GuessDay): string[] {
  const lines: string[] = [];
  const legacy = [...new Set((day.attempts ?? []).map((a) => nameOf(a.pokemonId)))];
  if (legacy.length > 0) lines.push(`Avant les manches : ${legacy.join(", ")}`);
  const revealed = day.rounds.filter((r) => r.resolvedAt);
  for (const r of revealed.slice(-MAX_LISTED_ROUNDS)) {
    const names = [...new Set(r.proposals.map((p) => nameOf(p.pokemonId)))];
    lines.push(`Manche ${r.number} : ${names.join(", ")}`);
  }
  if (revealed.length > MAX_LISTED_ROUNDS) lines.unshift("…");
  return lines;
}

async function showStatus(interaction: ChatInputCommandInteraction, guildId: string, now: Date) {
  // Avant l'ouverture, même réponse que pour une proposition : rien du jeu ne se montre.
  const phase = getGuessPhase(now);
  if (phase === "before") {
    await interaction.reply({ content: GUESS_NOT_STARTED_MESSAGE, flags: MessageFlags.Ephemeral });
    return;
  }

  // Résolution paresseuse (D27) : une manche échue n'est plus affichée comme en cours.
  const state = await updateGuessState(guildId, (loaded) => {
    const next = advanceGuessState(loaded, now, getGuessDrawPool());
    return { state: next, result: next };
  });
  const festive = phase !== "after";
  const day = state.current;

  const lines: string[] = [];
  if (!day) {
    lines.push("Aucun mystère en jeu. Lance `/guess pokemon:<nom>` pour ouvrir la première manche !");
  } else if (day.winners.length > 0) {
    lines.push(
      `Trouvé à la manche ${day.solvedRound ?? "?"} par ${formatNames(day.winners.map((w) => w.name))} : ` +
        `c'était **${nameOf(day.targetId)}**. Nouveau mystère à 10h.`,
    );
  } else {
    const open = getOpenRound(day);
    if (open) {
      const names = open.proposals.map((p) => p.name);
      lines.push(
        `**Manche ${open.number}** en cours : ${names.length} participant(s) (${names.join(", ")}).`,
        `Fin prévue à **${formatParisTime(open.endsAt)}**. Les propositions restent secrètes jusque-là.`,
      );
    } else {
      lines.push("Pas de manche en cours : la prochaine proposition en ouvre une.");
    }
    if (day.day !== guessDayKey(now) && open) {
      lines.push("Le mystère de la veille reste en jeu jusqu'à la fin de cette manche.");
    }
  }
  if (day) {
    const recap = describeRounds(day);
    if (recap.length > 0) lines.push("", "Manches révélées :", ...recap);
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
    embed.setFooter({
      text: "Chaque nouveau participant divise par deux le temps restant. Tous ceux qui trouvent dans la manche gagnent 1 pièce en chocolat.",
    });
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
    const played = proposeGuess(state, {
      userId: interaction.user.id,
      name: userName,
      guess,
      now,
      pool: getGuessDrawPool(),
      lookup: getGuessPokemon,
    });
    return { state: played.state, result: played.outcome };
  });

  // Réponse éphémère d'abord : une réponse publique afficherait le Pokémon proposé.
  await interaction.reply(buildOutcomeReply(guess, outcome, getGuessPhase(now)));
  const announcement = buildParticipationAnnouncement(userName, outcome);
  if (announcement) await interaction.followUp({ content: announcement, allowedMentions: { parse: [] } });
}
