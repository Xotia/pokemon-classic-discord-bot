import { describe, expect, it } from "vitest";
import { parseAnalyzeArgs } from "../../src/scripts/raid-tools/analyzeRaidDifficultyArgs";

describe("arguments de analyze:raid-difficulty", () => {
  it("forme sans tirets (sûre sous PowerShell)", () => {
    expect(parseAnalyzeArgs(["logs=prod-logs", "guild=123", "apply"], {})).toEqual({
      logsDir: "prod-logs",
      guild: "123",
      apply: true,
    });
  });

  it("forme --option quand le -- arrive jusqu'au script", () => {
    expect(parseAnalyzeArgs(["--logs-dir", "prod-logs", "--guild", "123", "--apply"], {})).toEqual({
      logsDir: "prod-logs",
      guild: "123",
      apply: true,
    });
  });

  it("--logs-dir avalé par npm : repli sur npm_config_logs_dir", () => {
    expect(parseAnalyzeArgs([], { npm_config_logs_dir: "E:\\bot\\prod-logs" })).toEqual({
      logsDir: "E:\\bot\\prod-logs",
      guild: null,
      apply: false,
    });
  });

  it("sans argument : rapport seul, dossier par défaut", () => {
    expect(parseAnalyzeArgs([], {})).toEqual({ logsDir: null, guild: null, apply: false });
  });

  it("l'argument explicite passe avant le repli npm", () => {
    expect(parseAnalyzeArgs(["logs=a"], { npm_config_logs_dir: "b" }).logsDir).toBe("a");
  });
});
