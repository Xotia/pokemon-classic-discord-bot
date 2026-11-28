/**
 * Arguments de `npm run analyze:raid-difficulty`, acceptés sous trois formes :
 *
 * - `logs=prod-logs guild=<id> apply` : sans tirets, la forme sûre partout.
 *   PowerShell retire le `--` de `npm run x -- --logs-dir …`, et npm prend
 *   alors les options pour les siennes (`--logs-dir` est même une option
 *   d'npm : il y écrit ses propres journaux).
 * - `--logs-dir prod-logs --guild <id> --apply` : quand le `--` arrive bien
 *   jusqu'au script (bash, ou `npx ts-node` direct).
 * - repli : l'option `--logs-dir` avalée par npm reste lisible dans
 *   `npm_config_logs_dir`, qu'npm transmet au script.
 */
export type AnalyzeArgs = { logsDir: string | null; guild: string | null; apply: boolean };

export function parseAnalyzeArgs(argv: string[], env: NodeJS.ProcessEnv = process.env): AnalyzeArgs {
  const flag = (name: string): string | null => {
    const index = argv.indexOf(`--${name}`);
    return index !== -1 && argv[index + 1] && !argv[index + 1].startsWith("--") ? argv[index + 1] : null;
  };
  const keyValue = (names: string[]): string | null => {
    for (const arg of argv) {
      const [key, ...rest] = arg.split("=");
      if (names.includes(key) && rest.length > 0 && rest.join("=").length > 0) return rest.join("=");
    }
    return null;
  };

  const logsDir = keyValue(["logs", "logs-dir"]) ?? flag("logs-dir") ?? env.npm_config_logs_dir ?? null;
  const guild = keyValue(["guild"]) ?? flag("guild");
  const apply = argv.includes("--apply") || argv.includes("apply");
  return { logsDir, guild, apply };
}
