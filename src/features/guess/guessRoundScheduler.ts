import cron from "node-cron";
import { Client } from "discord.js";
import { loadGuildRegistry } from "../../config/guilds";
import { GuildRegistryEntry } from "../../types/GuildRegistryEntry";
import { getLoggerForGuild } from "../../utils/logger";
import { sendChannelMessages } from "../raid/raidScheduler";
import { getGuessDrawPool } from "./guessData";
import { advanceGuessState, getGuessPhase, getPendingAnnouncements, guessDayKey, markAnnounced } from "./guessGame";
import { buildRoundRevealMessages, buildUnsolvedMessage } from "./guessRoundMessages";
import { loadGuessState, updateGuessState } from "./guessState.service";

// Manches de /guess par serveur (D20 à D27). Même mécanique que la clôture de
// Noël : un tick par minute, état persistant sous data/guilds/<id>/.
//
// Chaque tick, dans l'ordre :
// 1. résout la manche échue et change de mystère si besoin (mutation sous
//    verrou, fonctions pures de guessGame.ts) ;
// 2. poste dans le salon principal les manches résolues pas encore annoncées,
//    puis le « personne n'a trouvé » d'un mystère clos, et pose le marqueur
//    `announcedAt` / `unsolvedAnnouncedAt` après chaque envoi réussi. Un envoi
//    raté laisse le marqueur absent : nouvelle tentative à la minute suivante.
//
// Avant l'ouverture (phase "before") le tick ne fait rien ; après l'évènement
// le jeu continue, sans points (D9).

// Un tick à la fois par serveur (un envoi lent ne doit pas être doublé par le tick suivant).
const running = new Set<string>();

export async function runGuessRoundTick(
  client: Client,
  guild: Pick<GuildRegistryEntry, "guildId" | "mainChannelId">,
  now = new Date(),
): Promise<void> {
  const { guildId } = guild;
  if (!client.isReady() || getGuessPhase(now) === "before" || running.has(guildId)) return;
  running.add(guildId);
  const logger = getLoggerForGuild(guildId);
  try {
    await updateGuessState(guildId, (state) => ({
      state: advanceGuessState(state, now, getGuessDrawPool()),
      result: null,
    }));

    const phase = getGuessPhase(now);
    for (const announcement of getPendingAnnouncements(await loadGuessState(guildId))) {
      const messages =
        announcement.kind === "round"
          ? buildRoundRevealMessages(
              guildId,
              announcement.day,
              announcement.round,
              phase,
              announcement.day.day !== guessDayKey(now),
            )
          : [buildUnsolvedMessage(announcement.day, phase)];
      await sendChannelMessages(client, guild.mainChannelId, messages, guildId);
      await updateGuessState(guildId, (state) => ({ state: markAnnounced(state, announcement, now), result: null }));
      logger.info({
        event: "guess_announced",
        kind: announcement.kind,
        day: announcement.day.day,
        round: announcement.kind === "round" ? announcement.round.number : undefined,
      });
    }
  } catch (error) {
    logger.error({ event: "guess_round_tick_failed", guildId, error: error instanceof Error ? error.message : String(error) });
  } finally {
    running.delete(guildId);
  }
}

export function startGuessRoundScheduler(client: Client): void {
  for (const guild of loadGuildRegistry()) {
    cron.schedule("*/1 * * * *", () => runGuessRoundTick(client, guild), { timezone: "Europe/Paris" });
  }
}
