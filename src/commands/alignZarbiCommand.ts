import { ChatInputCommandInteraction, EmbedBuilder, MessageFlags } from "discord.js";
import { ensureGuildDataFiles } from "../config/guilds";
import { createProfileIfNeeded } from "../methods/player/createProfileIfNeeded";
import { getCapturedPokemonIds } from "../methods/research/handleTargetedCapture";
import { grantCapturedPokemon } from "../methods/research/grantCapturedPokemon";
import { readPlayers } from "../utils/jsonPlayers";
import { getLoggerForGuild } from "../utils/logger";
import { getPokemonCatalog } from "../utils/pokemonCatalog";
import { Pokemon } from "../types/Pokemon";
import {
  AlignZarbiReward,
  FIRST_SOLVER_POKEMON_ID,
  UNOWN_DECIPHERER_TITLE,
  pickFollowerRewardPokemon,
} from "../features/christmasEvent/alignZarbi";
import { AlignZarbiAttempt, attemptAlignZarbi, getAlignZarbiSecret } from "../features/christmasEvent/alignZarbi.service";
import { isMysteryWord } from "../features/christmasEvent/noelSecret";
import { logAlignZarbiAttempt } from "../features/christmasEvent/alignZarbiLog";

/** Nom de l'option : Discord en impose un, affiché devant la saisie (`___: …`). */
export const ALIGN_ZARBI_OPTION = "___";

// Textes de /align-zarbi. Aucun ne dépend du mot mystère, et la réponse à un
// mauvais mot est la même quel que soit le mot proposé (D19).
export const ALIGN_ZARBI_MESSAGES = {
  inactive: "Les Zarbi dorment encore. Rien ne répond à ton appel.",
  empty: "Les Zarbi ne reconnaissent que les lettres.",
  alreadySolved: "Les Zarbi t'ont déjà livré leur secret.",
  wrong: "Les Zarbi s'alignent un instant… puis se dispersent sans un bruit. Ils ne se réaligneront pas avant une heure.",
  /** Répétition (CHRISTMAS_EVENT_DEBUG=1) : cooldown de 10 s. */
  wrongDebug: "Les Zarbi s'alignent un instant… puis se dispersent sans un bruit. Ils ne se réaligneront pas avant 10 secondes.",
  first: "Les Zarbi s'illuminent ! Personne avant toi sur ce serveur n'avait percé leur secret.",
  follower: "Les Zarbi s'illuminent à nouveau. Leur secret est aussi le tien.",
  rewardError:
    "Les Zarbi s'illuminent, mais la récompense s'est égarée en chemin. L'administrateur a été prévenu.",
} as const;

export function formatAlignZarbiDuration(ms: number): string {
  if (ms < 60000) {
    const seconds = Math.max(1, Math.ceil(ms / 1000));
    return seconds === 1 ? "1 seconde" : `${seconds} secondes`;
  }
  const minutes = Math.ceil(ms / 60000);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

/** Texte de la réponse pour tout résultat autre qu'une réussite. */
export function buildAlignZarbiMessage(attempt: Exclude<AlignZarbiAttempt, { kind: "solved" }>): string {
  switch (attempt.kind) {
    case "inactive":
      return ALIGN_ZARBI_MESSAGES.inactive;
    case "empty":
      return ALIGN_ZARBI_MESSAGES.empty;
    case "already-solved":
      return ALIGN_ZARBI_MESSAGES.alreadySolved;
    case "missing-letters":
      // Seulement les lettres du mot proposé que le joueur n'a pas : rien sur le mot mystère.
      return `Il te manque un Zarbi pour former ce mot (${attempt.missing.map((l) => `**${l}**`).join(" · ")}).`;
    case "cooldown":
      return `Les Zarbi sont encore dispersés. Ils se réaligneront dans ${formatAlignZarbiDuration(attempt.remainingMs)}.`;
    case "wrong":
      return process.env.CHRISTMAS_EVENT_DEBUG === "1" ? ALIGN_ZARBI_MESSAGES.wrongDebug : ALIGN_ZARBI_MESSAGES.wrong;
  }
}

/** Annonce publique du premier (D21), sans le mot. */
export function buildFirstSolverAnnouncement(userId: string): string {
  return `🔤 <@${userId}> a percé le secret des Zarbi ! Le titre **${UNOWN_DECIPHERER_TITLE}** et un Jirachi chromatique lui reviennent.`;
}

async function pickRewardPokemon(guildId: string, userId: string, reward: AlignZarbiReward): Promise<Pokemon | null> {
  const catalog = getPokemonCatalog(guildId);
  if (reward === "first") return catalog.find((p) => p.id === FIRST_SOLVER_POKEMON_ID) ?? null;
  const capturedIds = getCapturedPokemonIds((await readPlayers(guildId))[userId]);
  return pickFollowerRewardPokemon(catalog, capturedIds);
}

export async function alignZarbiCommand(interaction: ChatInputCommandInteraction) {
  const guildId = interaction.guildId;
  if (!guildId) {
    return interaction.reply({
      content: "Cette commande n'est disponible que sur un serveur.",
      flags: MessageFlags.Ephemeral,
    });
  }

  // Éphémère : une réponse publique afficherait la commande, donc le mot proposé.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  ensureGuildDataFiles(guildId);
  createProfileIfNeeded(interaction, guildId);

  const userId = interaction.user.id;
  const name = interaction.user.globalName || interaction.user.username;
  const logger = getLoggerForGuild(guildId);

  const word = interaction.options.getString(ALIGN_ZARBI_OPTION, true);
  const now = new Date();
  const attempt = await attemptAlignZarbi(guildId, userId, name, word, { now });
  // Jamais le mot proposé dans les logs du bot : seulement le résultat. Le mot
  // va dans le journal admin des essais (data/guilds/, non versionné), sauf le bon.
  logger.info(`🔤 /align-zarbi : joueur = ${userId} | résultat = ${attempt.kind}`);
  try {
    const secret = getAlignZarbiSecret();
    const isSecretWord = secret !== undefined && isMysteryWord(word, secret);
    await logAlignZarbiAttempt(guildId, { at: now, userId, name, word, attempt, isMysteryWord: isSecretWord });
  } catch (error) {
    logger.error(
      `❌ /align-zarbi : essai non journalisé : ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (attempt.kind !== "solved") {
    await interaction.editReply(buildAlignZarbiMessage(attempt));
    return;
  }

  const { reward } = attempt;
  const pokemon = await pickRewardPokemon(guildId, userId, reward);
  let embed: EmbedBuilder | undefined;
  try {
    if (!pokemon) throw new Error(`aucun Pokémon disponible pour la récompense « ${reward} »`);
    const granted = await grantCapturedPokemon({
      guildId,
      userId,
      fallbackName: name,
      pokemon,
      rarity: pokemon.rarity,
      isShiny: reward === "first",
      cost: null,
    });
    if (granted.embed instanceof EmbedBuilder) {
      embed = granted.embed.setTitle(`🎁 Capture offerte — ${granted.embed.data.title ?? ""}`);
    }
  } catch (error) {
    logger.error(
      `❌ /align-zarbi : récompense « ${reward} » non remise à ${userId} (à offrir avec /capture-cible-admin) : ${error instanceof Error ? error.message : String(error)}`,
    );
    await interaction.editReply(ALIGN_ZARBI_MESSAGES.rewardError);
    return;
  }

  logger.info(`🔤 /align-zarbi : ${userId} reçoit ${pokemon.name} (récompense « ${reward} »)`);

  await interaction.editReply({
    content: reward === "first" ? ALIGN_ZARBI_MESSAGES.first : ALIGN_ZARBI_MESSAGES.follower,
    embeds: embed ? [embed] : [],
  });

  if (reward === "first") {
    const channel = interaction.channel;
    try {
      if (!channel || !("send" in channel)) throw new Error("salon introuvable");
      await channel.send({ content: buildFirstSolverAnnouncement(userId), embeds: embed ? [embed] : [] });
    } catch (error) {
      logger.error(
        `❌ /align-zarbi : annonce du premier déchiffreur impossible : ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
