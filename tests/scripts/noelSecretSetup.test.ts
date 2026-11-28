import { describe, expect, it } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { hashMysteryWord, validateNoelSecret } from "../../src/features/christmasEvent/noelSecret";
import {
  EMPTY_INPUT,
  applyKeystrokes,
  buildNoelSecretContent,
  checkJournalBoldLetters,
  verifyNoelSecretWord,
} from "../../src/scripts/noel/lib/noelSecretSetup";
import { computeClockOffset, installFakeClock } from "../../src/scripts/dev/fakeClock";

// Mots factices uniquement : aucun lien avec le vrai mot mystère.
const EXAMPLE = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../data/noel-secret.example.json"), "utf-8"),
);

/** Ordre où les lettres d'un mot factice sortent en premier, le reste à la suite. */
function orderStartingWith(word: string): string[] {
  const first = [...new Set(word.split(""))].filter((l) => l !== "A");
  const rest = "BCDEFGHIJKLMNOPQRSTUVWXYZ".split("").filter((l) => !first.includes(l));
  return [...first, ...rest];
}

const lore = Array.from({ length: 25 }, (_, i) => ({
  date: `2026-12-${String(i + 1).padStart(2, "0")}`,
  texte: `Message factice ${i + 1}, lettre **Q**.`,
}));

describe("buildNoelSecretContent", () => {
  it("remplace seulement le hash et garde l'ordre et le lore de la source", () => {
    const source = { motMystereSha256: "0".repeat(64), ordreLettres: orderStartingWith("ZEBU"), loreQuotidien: lore };
    const result = buildNoelSecretContent(source, "zébu", { sourceIsExample: false });

    expect(result.problems).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.content?.motMystereSha256).toBe(hashMysteryWord("ZEBU"));
    expect(result.content?.ordreLettres).toEqual(source.ordreLettres);
    expect(result.content?.loreQuotidien).toEqual(lore);
    expect(validateNoelSecret(result.content).problems).toEqual([]);
  });

  it("n'écrit jamais le mot en clair dans le contenu", () => {
    const source = { ...EXAMPLE, ordreLettres: orderStartingWith("GLOUTON") };
    const result = buildNoelSecretContent(source, "glouton", { sourceIsExample: true });

    // GLOUTON a deux O : le mot est refusé, et le contenu n'est pas produit.
    expect(result.content).toBeUndefined();
    expect(result.problems).toContain("lettre répétée : O");

    const ok = buildNoelSecretContent({ ...EXAMPLE, ordreLettres: orderStartingWith("CLOWN") }, "clown", {
      sourceIsExample: true,
    });
    expect(ok.problems).toEqual([]);
    expect(JSON.stringify(ok.content).toUpperCase()).not.toContain("CLOWN");
  });

  it("retire de l'aide la mention du mot factice et la commande de hash en ligne", () => {
    const result = buildNoelSecretContent(EXAMPLE, "bec", { sourceIsExample: true });

    expect(result.problems).toEqual([]);
    const aide = result.content?._aide as string[];
    expect(aide.length).toBeGreaterThan(0);
    expect(aide.some((l) => /BIDON|node -e/.test(l))).toBe(false);
  });

  it("prévient quand l'ordre et le lore viennent encore de l'exemple", () => {
    const result = buildNoelSecretContent(EXAMPLE, "bec", { sourceIsExample: true });

    expect(result.warnings.some((w) => w.includes("fichier d'exemple"))).toBe(true);
    expect(result.warnings.some((w) => w.includes("2 message(s)"))).toBe(true);
  });

  it("refuse une lettre sortie après le 18 décembre", () => {
    // Ordre alphabétique : Z sort le 25.
    const result = buildNoelSecretContent(EXAMPLE, "zoo", { sourceIsExample: true });

    expect(result.content).toBeUndefined();
    expect(result.problems.some((p) => p.includes("lettre Z sortie le 25 décembre"))).toBe(true);
  });

  it("accepte une lettre sortie le 18 pile et laisse passer A, offerte d'office", () => {
    const order = "BCDEFGHIJKLMNOPQRSTUVWXYZ".split(""); // S = 18e
    expect(order.indexOf("S") + 1).toBe(18);

    const result = buildNoelSecretContent({ ...EXAMPLE, ordreLettres: order }, "bas", { sourceIsExample: true });
    expect(result.problems).toEqual([]);
  });

  it("refuse un mot vide une fois normalisé", () => {
    const result = buildNoelSecretContent(EXAMPLE, "  !? ", { sourceIsExample: true });

    expect(result.content).toBeUndefined();
    expect(result.problems[0]).toContain("vide");
  });

  it("refuse une source dont l'ordre des lettres est invalide", () => {
    const result = buildNoelSecretContent({ ...EXAMPLE, ordreLettres: ["B", "B"] }, "bec", { sourceIsExample: false });

    expect(result.content).toBeUndefined();
    expect(result.problems.some((p) => p.startsWith("ordreLettres"))).toBe(true);
  });

  it("refuse une source qui n'est pas un objet", () => {
    expect(buildNoelSecretContent([], "bec", { sourceIsExample: true }).problems).toEqual([
      "le fichier source doit contenir un objet JSON",
    ]);
  });
});

describe("verifyNoelSecretWord", () => {
  const secret = { ...EXAMPLE, motMystereSha256: hashMysteryWord("CLOWN"), ordreLettres: orderStartingWith("CLOWN") };

  it("valide le bon mot, quelle que soit la casse ou l'accentuation", () => {
    expect(verifyNoelSecretWord(secret, "Clöwn")).toEqual({ matches: true, problems: [] });
  });

  it("signale un mot qui ne correspond pas au hash", () => {
    const result = verifyNoelSecretWord(secret, "clown2");
    expect(result.matches).toBe(true); // les chiffres sont retirés à la normalisation

    const wrong = verifyNoelSecretWord(secret, "bec");
    expect(wrong.matches).toBe(false);
    expect(wrong.problems).toContain("le mot saisi ne correspond pas au hash du fichier");
  });

  it("signale un fichier invalide sans comparer le mot", () => {
    const result = verifyNoelSecretWord({ ...secret, motMystereSha256: "pas-un-hash" }, "clown");
    expect(result.matches).toBe(false);
    expect(result.problems[0]).toContain("motMystereSha256");
  });

  describe("contrôle du gabarit (vrai fichier)", () => {
    const exampleHash = EXAMPLE.motMystereSha256 as string;
    const real = { motMystereSha256: hashMysteryWord("ZEBU"), ordreLettres: orderStartingWith("ZEBU"), loreQuotidien: lore };
    const check = (data: unknown, word: string) => verifyNoelSecretWord(data, word, undefined, { exampleHash });

    it("accepte un secret complet", () => {
      expect(check(real, "zebu")).toEqual({ matches: true, problems: [] });
    });

    it("refuse le hash du mot factice de l'exemple", () => {
      const result = check({ ...real, motMystereSha256: exampleHash }, "bidon");
      expect(result.problems.some((p) => p.includes("mot factice"))).toBe(true);
    });

    it("refuse l'ordre alphabétique", () => {
      const result = check({ ...real, ordreLettres: "BCDEFGHIJKLMNOPQRSTUVWXYZ".split("") }, "zebu");
      expect(result.problems.some((p) => p.includes("ordre alphabétique"))).toBe(true);
    });

    it("refuse un lore de moins de 25 messages", () => {
      const result = check({ ...real, loreQuotidien: lore.slice(0, 3) }, "zebu");
      expect(result.problems).toContain("loreQuotidien contient 3 message(s) au lieu de 25");
    });

    it("sans option, le contrôle n'est pas appliqué (compatibilité)", () => {
      expect(verifyNoelSecretWord({ ...real, loreQuotidien: lore.slice(0, 3) }, "zebu").problems).toEqual([]);
    });
  });
});

describe("applyKeystrokes", () => {
  it("accumule les caractères et termine sur Entrée", () => {
    let state = applyKeystrokes(EMPTY_INPUT, "ab");
    expect(state).toEqual({ value: "ab", done: false, cancelled: false });
    state = applyKeystrokes(state, "c\r");
    expect(state).toEqual({ value: "abc", done: true, cancelled: false });
  });

  it("efface avec Retour arrière, y compris un caractère accentué", () => {
    expect(applyKeystrokes(EMPTY_INPUT, "aé\u007f\bz").value).toBe("z");
    expect(applyKeystrokes(EMPTY_INPUT, "\u007f").value).toBe("");
  });

  it("annule sur Ctrl+C et oublie la saisie", () => {
    expect(applyKeystrokes(EMPTY_INPUT, "abc\u0003")).toEqual({ value: "", done: false, cancelled: true });
  });

  it("ignore les flèches et les autres caractères de contrôle", () => {
    expect(applyKeystrokes(EMPTY_INPUT, "a\u001b[D\u001b[3~\tb").value).toBe("ab");
  });

  it("ne change plus rien une fois la saisie terminée", () => {
    const done = applyKeystrokes(EMPTY_INPUT, "a\n");
    expect(applyKeystrokes(done, "zzz")).toBe(done);
  });
});

describe("horloge simulée", () => {
  it("calcule l'écart vers l'instant simulé", () => {
    const real = Date.parse("2026-11-28T10:00:00Z");
    expect(computeClockOffset("2026-12-05T09:00:00+01:00", real)).toBe(
      Date.parse("2026-12-05T08:00:00Z") - real,
    );
  });

  it("exige un fuseau explicite et une date valide", () => {
    expect(() => computeClockOffset("2026-12-05T09:00:00", 0)).toThrow(/fuseau/);
    expect(() => computeClockOffset("2026-13-45T09:00:00Z", 0)).toThrow(/valide/);
  });

  it("décale new Date() et Date.now(), mais pas les dates explicites", () => {
    const fakeGlobal = { Date } as unknown as typeof globalThis;
    const day = 24 * 3600 * 1000;
    installFakeClock(7 * day, fakeGlobal);
    const Shifted = fakeGlobal.Date;

    expect(Shifted.now() - Date.now()).toBeGreaterThanOrEqual(7 * day - 1000);
    expect(new Shifted().getTime() - Date.now()).toBeGreaterThanOrEqual(7 * day - 1000);
    expect(new Shifted(0).getTime()).toBe(0);
    expect(new Shifted("2026-12-01T00:00:00Z").toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(new Shifted() instanceof Date).toBe(true);
  });
});

describe("checkJournalBoldLetters (indice dans le journal)", () => {
  // Mot de test : ZEBU. Jamais le vrai mot.
  const page = (n: number, text: string, referral = "Rendez-vous plus loin.") => ({ page: n, text, referral });

  it("chaque lettre du mot en gras une fois : aucun problème, compte par page", () => {
    const report = checkJournalBoldLetters("zébu", [
      page(1, "Le **z**éphyr souffle, l'**e**au gèle."),
      page(2, "Rien de spécial ici."),
      page(3, "Le **b**ois craque sous la **U**ne lune."),
    ]);
    expect(report.problems).toEqual([]);
    expect(report.perPage).toEqual([
      { page: 1, count: 2 },
      { page: 2, count: 0 },
      { page: 3, count: 2 },
    ]);
  });

  it("lettres manquantes, en double ou hors du mot : signalées sans nommer de lettre", () => {
    const report = checkJournalBoldLetters("ZEBU", [
      page(1, "Le **z**éphyr et le **z**èbre."),
      page(2, "Un **x**ylophone et l'**e**au."),
    ]);
    expect(report.problems).toEqual([
      "2 lettres du mot ne sont en gras nulle part",
      "une lettre du mot est en gras 2 fois (page 1) : une seule suffit",
      "page 2 : une lettre en gras ne fait pas partie du mot",
    ]);
    for (const problem of report.problems) expect(problem).not.toMatch(/[ZEBUX]/);
  });

  it("gras dans un mot masqué ou dans la phrase finale : refusé", () => {
    const report = checkJournalBoldLetters("ZEBU", [
      page(1, "Le [[**z**èbre]] et **e**, **b**, **u**.", "Va vers la **r**ivière."),
    ]);
    expect(report.problems).toContain("page 1 : une lettre en gras est dans un mot masqué [[…]] (elle s'afficherait ▒)");
    expect(report.problems).toContain("page 1 : du gras dans la phrase finale (renvoi), déjà affichée en gras : à retirer");
    expect(report.problems).toContain("1 lettre du mot n'est en gras nulle part");
  });

  it("un passage entier en gras n'est pas compté comme une lettre", () => {
    const report = checkJournalBoldLetters("ZEBU", [page(1, "**Attention** : **z** **e** **b** **u**")]);
    expect(report.problems).toEqual([]);
    expect(report.perPage[0].count).toBe(4);
  });

  it("le vrai journal se lit (avant que les lettres soient placées, il en manque)", () => {
    const journalPath = path.resolve(__dirname, "../../data/noel-journal.example.json");
    const raw = JSON.parse(fs.readFileSync(journalPath, "utf-8"));
    const pages = raw.pages.map((p: any) => ({ page: p.page, text: p.texte, referral: p.renvoi }));
    const report = checkJournalBoldLetters("ZEBU", pages);
    expect(report.perPage).toHaveLength(pages.length);
  });
});
