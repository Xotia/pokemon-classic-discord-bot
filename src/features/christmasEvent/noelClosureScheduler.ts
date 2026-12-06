import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { Client, EmbedBuilder } from "discord.js";
import cron from "node-cron";
import { loadGuildRegistry } from "../../config/guilds";
import { guildDir } from "../../config/paths";
import { GuildRegistryEntry } from "../../types/GuildRegistryEntry";
import { withFileLock } from "../../utils/fileLock";
import { updatePlayers } from "../../utils/jsonPlayers";
import { getLoggerForGuild } from "../../utils/logger";
import { getGuessDrawPool } from "../guess/guessData";
import { advanceGuessState } from "../guess/guessGame";
import { updateGuessState } from "../guess/guessState.service";
import { sendRaidAnnouncement } from "../raid/raidScheduler";
import {
  ClosurePlan,
  ClosurePodiumEntry,
  applyClosureReward,
  buildClosureAnnouncement,
  isClosureDue,
  planClosure,
} from "./noelClosure";

// Clôture de Noël par serveur (D2, D11, D13). Même mécanique que le lore
// quotidien : un tick par minute, état persistant sous data/guilds/<id>/.
//
// Deux temps, chacun exécuté une seule fois :
// 1. remise des récompenses, sous verrou du fichier de clôture, en UNE seule
//    écriture de players.json ; chaque profil reçoit en plus un marqueur
//    (grantedRewards) qui empêche une seconde remise même si le bot s'arrête
//    entre l'écriture des joueurs et celle de l'état ;
// 2. annonce publique dans le salon de l'évènement (loreChannelId, repli
//    mainChannelId), retentée à la minute suivante en cas d'échec.

const CLOSURE_COLOR = 0xc0392b;

export interface NoelClosureState {
  /** Date ISO de la remise des récompenses. */
  rewardedAt?: string;
  podium?: ClosurePodiumEntry[];
  participants?: string[];
  /** Participants sans profil au moment de la remise (rien reçu). */
  missingPlayers?: string[];
  /** Date ISO de l'annonce (ou de la décision de ne rien annoncer : aucun participant). */
  announcedAt?: string;
}

export function closureStateDb(guildId: string): string {
  return path.join(guildDir(guildId), "noel_closure.json");
}

export async function loadClosureState(guildId: string): Promise<NoelClosureState> {
  try {
    return JSON.parse(await readFile(closureStateDb(guildId), "utf-8")) as NoelClosureState;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

async function saveClosureState(guildId: string, state: NoelClosureState): Promise<void> {
  await mkdir(guildDir(guildId), { recursive: true });
  await writeFile(closureStateDb(guildId), JSON.stringify(state, null, 2), "utf-8");
}

export interface ClosureRewardResult {
  /** false : déjà fait auparavant, rien n'a été remis cette fois-ci. */
  rewardedNow: boolean;
  state: NoelClosureState;
}

/** Temps 1 : remise des récompenses, idempotente. */
export function rewardNoelClosure(guildId: string, now: Date): Promise<ClosureRewardResult> {
  return withFileLock(closureStateDb(guildId), async () => {
    const before = await loadClosureState(guildId);
    if (before.rewardedAt) return { rewardedNow: false, state: before };

    // Une manche échue mais pas encore résolue (bot arrêté pendant la nuit)
    // doit compter : on fait avancer l'état de /guess avant de lire le
    // classement. Les pièces sont jugées à la fin de la manche (D9) : une
    // manche finie après le 25 ne rapporte rien.
    const leaderboard = await updateGuessState(guildId, (guess) => {
      const advanced = advanceGuessState(guess, now, getGuessDrawPool());
      return { state: advanced, result: advanced.leaderboard };
    });
    const plan = planClosure(leaderboard);
    const rankOf = new Map(plan.podium.map((p) => [p.userId, p.rank]));
    const missingPlayers: string[] = [];
    if (plan.participants.length > 0) {
      await updatePlayers(guildId, (players) => {
        for (const userId of plan.participants) {
          const player = players[userId];
          if (!player) {
            missingPlayers.push(userId);
            continue;
          }
          applyClosureReward(player, rankOf.get(userId) ?? null);
        }
      });
    }

    const state: NoelClosureState = {
      ...before,
      rewardedAt: now.toISOString(),
      podium: plan.podium,
      participants: plan.participants,
      missingPlayers,
    };
    await saveClosureState(guildId, state);
    return { rewardedNow: true, state };
  });
}

function planOf(state: NoelClosureState): ClosurePlan {
  return { podium: state.podium ?? [], participants: state.participants ?? [] };
}

export function buildClosureEmbed(text: string): EmbedBuilder {
  return new EmbedBuilder().setColor(CLOSURE_COLOR).setDescription(text);
}

export type ClosureOutcome =
  | { kind: "busy" }
  | { kind: "done"; rewardedNow: boolean; announcedNow: boolean; state: NoelClosureState }
  | { kind: "error"; error: string };

// Une clôture à la fois par serveur (tick et commande forcée simultanés).
const running = new Set<string>();

/**
 * Clôture complète d'un serveur (récompenses puis annonce), sans contrôle de
 * date : l'appelant décide (tick : isClosureDue ; commande : isForcedClosureAllowed).
 */
export async function runNoelClosure(
  client: Client,
  guild: Pick<GuildRegistryEntry, "guildId" | "mainChannelId" | "loreChannelId">,
  now = new Date(),
): Promise<ClosureOutcome> {
  const { guildId } = guild;
  const logger = getLoggerForGuild(guildId);
  if (running.has(guildId)) return { kind: "busy" };
  running.add(guildId);
  try {
    const { rewardedNow, state } = await rewardNoelClosure(guildId, now);
    if (rewardedNow) {
      logger.info({
        event: "noel_closure_rewarded",
        podium: state.podium?.map((p) => `${p.rank}:${p.userId}`),
        participants: state.participants?.length ?? 0,
        missingPlayers: state.missingPlayers,
      });
    }
    if (state.announcedAt) return { kind: "done", rewardedNow, announcedNow: false, state };

    const text = buildClosureAnnouncement(planOf(state));
    if (text) {
      const channelId = guild.loreChannelId ?? guild.mainChannelId;
      await sendRaidAnnouncement(client, channelId, buildClosureEmbed(text), guildId);
      logger.info({ event: "noel_closure_announced", channelId });
    }
    const announced = await withFileLock(closureStateDb(guildId), async () => {
      const fresh = { ...(await loadClosureState(guildId)), announcedAt: now.toISOString() };
      await saveClosureState(guildId, fresh);
      return fresh;
    });
    return { kind: "done", rewardedNow, announcedNow: text !== null, state: announced };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error({ event: "noel_closure_failed", guildId, error: message });
    return { kind: "error", error: message };
  } finally {
    running.delete(guildId);
  }
}

// Une fois la clôture faite et annoncée, plus besoin de relire le fichier à chaque minute.
const finished = new Set<string>();

export async function runNoelClosureTick(
  client: Client,
  guild: Pick<GuildRegistryEntry, "guildId" | "mainChannelId" | "loreChannelId">,
  now = new Date(),
): Promise<void> {
  if (!isClosureDue(now) || finished.has(guild.guildId) || !client.isReady()) return;
  const outcome = await runNoelClosure(client, guild, now);
  if (outcome.kind === "done" && outcome.state.announcedAt) finished.add(guild.guildId);
}

/** Pour les tests : oublie le cache des serveurs déjà clôturés. */
export function resetNoelClosureCache(): void {
  finished.clear();
}

export function startNoelClosureScheduler(client: Client): void {
  for (const guild of loadGuildRegistry()) {
    cron.schedule("*/1 * * * *", () => runNoelClosureTick(client, guild), { timezone: "Europe/Paris" });
  }
}
