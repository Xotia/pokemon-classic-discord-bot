import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { parseAnalyzeArgs } from "./analyzeRaidDifficultyArgs";
import { playersDb, raidDifficultyDb } from "../../config/paths";
import { loadRaidDifficultyState, countActivePlayers, saveRaidDifficultyState } from "../../features/raid/raidDifficulty.service";
import {
  parseRaidLogLines,
  replayRaidHistory,
  summarizeRaids,
} from "../../features/raid/raidHistoryAnalysis";

/**
 * Analyse l'historique des raids à partir des journaux et recommande l'état
 * de difficulté adaptative (N, P, T) du serveur.
 *
 * Usage : npm run analyze:raid-difficulty [logs=<dossier>] [guild=<id>] [apply]
 * (aussi : -- --logs-dir <dossier> --guild <id> --apply, voir analyzeRaidDifficultyArgs.ts)
 * Par défaut : rapport seul. --apply écrit data/guilds/<id>/raid_difficulty.json.
 */

async function readLines(file: string): Promise<string[]> {
  const lines: string[] = [];
  const reader = readline.createInterface({ input: fs.createReadStream(file, "utf-8"), crlfDelay: Infinity });
  for await (const line of reader) lines.push(line);
  return lines;
}

function listGuildIds(guildsLogDir: string): string[] {
  if (!fs.existsSync(guildsLogDir)) return [];
  return fs
    .readdirSync(guildsLogDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

const pct = (value: number) => `${(value * 100).toFixed(0)} %`;

async function analyzeGuild(guildId: string, logFile: string, apply: boolean): Promise<void> {
  console.log(`\n=== Serveur ${guildId} ===`);

  if (!fs.existsSync(logFile)) {
    console.log(`Journal introuvable : ${logFile}`);
    return;
  }

  const report = parseRaidLogLines(await readLines(logFile), guildId);
  const summary = summarizeRaids(report.raids);

  console.log(
    `Raids analysés : ${summary.raids} (ignorés : ${report.skippedEventRaids} évènement, ` +
      `${report.openedWithoutResolution} ouverts sans résolution, ${report.resolvedWithoutOpening} résolus sans ouverture, ` +
      `${report.malformedLines} lignes illisibles)`,
  );
  if (report.legacyRaids > 0) {
    console.log(
      `Note : ${report.legacyRaids} raids n'indiquent pas leur mode (journaux anciens). Les raids d'évènement ` +
        `connus (Météorite, Halloween) sont écartés par leur zone ; tout autre évènement ancien est inclus.`,
    );
  }
  if (summary.raids === 0) {
    console.log("Rien à rejouer, état inchangé.");
    return;
  }

  console.log(`Taux de victoire : ${pct(summary.winRate)} (${summary.wins}/${summary.raids})`);
  for (const bucket of summary.byDifficulty) {
    console.log(`  difficulté ~${bucket.difficulty} : ${pct(bucket.winRate)} (${bucket.wins}/${bucket.raids})`);
  }
  console.log(`Participants moyens : ${summary.averageParticipants.toFixed(2)}`);
  console.log(`Ratio limite moyen : ${summary.averageLimitRatio.toFixed(2)}`);

  const hasPlayers = fs.existsSync(playersDb(guildId));
  const activePlayers = hasPlayers ? await countActivePlayers(guildId) : Number.POSITIVE_INFINITY;
  console.log(
    hasPlayers
      ? `Joueurs actifs (7 jours) : ${activePlayers}`
      : "players.json introuvable : aucun plafonnement par les joueurs actifs.",
  );

  const { state, nextRange } = replayRaidHistory(report.raids, activePlayers);
  console.log(
    `État recommandé : N=${state.expectedRegistrants.toFixed(2)} P=${state.powerPerPlayer.toFixed(3)} T=${state.pressure.toFixed(2)}`,
  );
  console.log(
    `Prochaine difficulté : zone connue ${nextRange.available.min}-${nextRange.available.max}, ` +
      `nouvelle zone ${nextRange.next.min}-${nextRange.next.max}`,
  );

  const file = raidDifficultyDb(guildId);
  if (fs.existsSync(file)) {
    const previous = await loadRaidDifficultyState(guildId);
    console.log(
      `État actuel (${file}) : N=${previous.expectedRegistrants.toFixed(2)} P=${previous.powerPerPlayer.toFixed(3)} ` +
        `T=${previous.pressure.toFixed(2)}, ${previous.history.length} entrées d'historique`,
    );
  } else {
    console.log("Aucun état actuel : valeurs par défaut en vigueur.");
  }

  if (apply) {
    await saveRaidDifficultyState(guildId, state);
    console.log(`Écrit : ${file}`);
  } else {
    console.log("Simulation seulement. Relancer avec --apply pour écrire cet état.");
  }
}

async function main(): Promise<void> {
  const args = parseAnalyzeArgs(process.argv.slice(2));
  const logsDir = path.resolve(args.logsDir ?? "logs");
  const onlyGuild = args.guild;
  const apply = args.apply;
  console.log(`Journaux lus dans : ${logsDir}`);

  const guildsLogDir = path.join(logsDir, "guilds");
  const guildIds = onlyGuild ? [onlyGuild] : listGuildIds(guildsLogDir);

  if (guildIds.length === 0) {
    console.log(`Aucun journal de serveur trouvé dans ${guildsLogDir}.`);
    return;
  }

  for (const guildId of guildIds) {
    await analyzeGuild(guildId, path.join(guildsLogDir, guildId, "bot.log"), apply);
  }
}

main().catch((error) => {
  console.error("Échec de l'analyse :", error);
  process.exit(1);
});
