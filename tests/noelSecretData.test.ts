import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  NOEL_JOURNAL_EXAMPLE_FILE,
  NOEL_SECRET_EXAMPLE_FILE,
  NoelDataError,
  parisMidnightToUtc,
} from "../src/features/christmasEvent/noelDataFiles";
import {
  checkWordAgainstOrder,
  getNoelSecret,
  hashMysteryWord,
  isMysteryWord,
  loadNoelSecret,
  normalizeMysteryWord,
  resetNoelSecretCacheForTests,
  validateNoelSecret,
} from "../src/features/christmasEvent/noelSecret";
import {
  findMaskMarkupProblems,
  loadNoelJournal,
  renderJournalPage,
  renderMaskedText,
  validateNoelJournal,
} from "../src/features/christmasEvent/noelJournal";

const tmp = mkdtempSync(path.join(tmpdir(), "noel-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const missing = path.join(tmp, "absent.json");

const LETTERS = "BCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const validSecret = () => ({
  motMystereSha256: hashMysteryWord("bidon"),
  ordreLettres: [...LETTERS],
});

describe("hash du mot mystère", () => {
  it("normalise majuscules, accents et espaces", () => {
    expect(normalizeMysteryWord(" Élève-ça ")).toBe("ELEVECA");
  });

  it("hash SHA-256 connu du mot normalisé", () => {
    expect(hashMysteryWord("bidon")).toBe("f2f34ad9158f8bb93f3963503d0afb5004e5fc9de3c358ff9b0ec586d08f0033");
    expect(hashMysteryWord("Bidôn")).toBe(hashMysteryWord("BIDON"));
  });

  it("reconnaît le bon mot et rejette les autres", () => {
    const secret = { mysteryWordSha256: hashMysteryWord("BIDON") };
    expect(isMysteryWord("bidon", secret)).toBe(true);
    expect(isMysteryWord("BIDONS", secret)).toBe(false);
    expect(isMysteryWord("", secret)).toBe(false);
    expect(isMysteryWord("!!!", secret)).toBe(false);
  });

  it("le fichier d'exemple contient le hash du mot factice BIDON", () => {
    const secret = loadNoelSecret({ file: missing });
    expect(secret.isExample).toBe(true);
    expect(isMysteryWord("BIDON", secret)).toBe(true);
  });
});

describe("validation de noel-secret.json", () => {
  it("accepte un fichier valide", () => {
    const { problems, secret } = validateNoelSecret(validSecret());
    expect(problems).toEqual([]);
    expect(secret?.letterOrder).toEqual(LETTERS);
  });

  it("ignore la clé obsolète loreQuotidien (anciens fichiers)", () => {
    const legacy = { ...validSecret(), loreQuotidien: [] };
    const { problems, secret } = validateNoelSecret(legacy);
    expect(problems).toEqual([]);
    expect(secret).not.toHaveProperty("loreMessages");
  });

  it("rejette un hash mal formé", () => {
    const data = { ...validSecret(), motMystereSha256: "BIDON" };
    expect(validateNoelSecret(data).problems.join()).toMatch(/motMystereSha256/);
  });

  it("rejette A, une lettre répétée, ! ou ?, et un ordre incomplet", () => {
    const withA = { ...validSecret(), ordreLettres: ["A", ...LETTERS.slice(1)] };
    expect(validateNoelSecret(withA).problems.join()).toMatch(/ordreLettres\[0\]/);
    const repeated = { ...validSecret(), ordreLettres: ["B", ...LETTERS.slice(0, 24)] };
    expect(validateNoelSecret(repeated).problems.join()).toMatch(/plusieurs fois/);
    const bang = { ...validSecret(), ordreLettres: [...LETTERS.slice(0, 24), "!"] };
    expect(validateNoelSecret(bang).problems.join()).toMatch(/ordreLettres\[24\]/);
    const short = { ...validSecret(), ordreLettres: LETTERS.slice(0, 24) };
    expect(validateNoelSecret(short).problems.join()).toMatch(/24 entrées/);
  });

  it("contrôle D17 : lettres répétées ou sorties après le 18", () => {
    expect(checkWordAgainstOrder("BIDON", LETTERS)).toEqual([]);
    expect(checkWordAgainstOrder("ABC", LETTERS)).toEqual([]);
    expect(checkWordAgainstOrder("BOB", LETTERS).join()).toMatch(/répétée : B/);
    expect(checkWordAgainstOrder("Z", LETTERS).join()).toMatch(/25 décembre/);
  });

});

// Un secret "réel" : mot factice autre que BIDON, ordre mélangé.
const realSecret = () => ({
  motMystereSha256: hashMysteryWord("zebu"),
  ordreLettres: [...LETTERS].reverse(),
});

describe("chargement des fichiers secrets", () => {
  it("lit le vrai fichier quand il existe", () => {
    const file = path.join(tmp, "secret.json");
    writeFileSync(file, JSON.stringify(realSecret()));
    const secret = loadNoelSecret({ file, eventActive: true });
    expect(secret.isExample).toBe(false);
    expect(secret.sourceFile).toBe(file);
  });

  describe("vrai fichier encore au stade du gabarit", () => {
    const strict = { eventActive: true, allowExampleFallback: false } as const;
    const writeReal = (name: string, data: unknown) => {
      const file = path.join(tmp, name);
      writeFileSync(file, JSON.stringify(data));
      return file;
    };

    it("accepte un vrai fichier contenant encore loreQuotidien: [] (ancien format)", () => {
      const file = writeReal("legacy.json", { ...realSecret(), loreQuotidien: [] });
      const secret = loadNoelSecret({ file, ...strict });
      expect(secret.isExample).toBe(false);
      expect(secret.letterOrder).toEqual(realSecret().ordreLettres);
    });

    it("accepte un secret complet sans repli", () => {
      const file = writeReal("ok.json", realSecret());
      expect(loadNoelSecret({ file, ...strict }).isExample).toBe(false);
    });

    it("refuse le hash du mot factice de l'exemple", () => {
      const file = writeReal("hash.json", { ...realSecret(), motMystereSha256: hashMysteryWord("BIDON") });
      expect(() => loadNoelSecret({ file, ...strict })).toThrow(/gabarit[\s\S]*mot factice/);
    });

    it("refuse l'ordre alphabétique", () => {
      const file = writeReal("order.json", { ...realSecret(), ordreLettres: [...LETTERS] });
      expect(() => loadNoelSecret({ file, ...strict })).toThrow(/ordre alphabétique/);
    });

    it("avec le repli permis (dev, tests), le gabarit est servi comme exemple", () => {
      const file = writeReal("fallback.json", validSecret());
      const secret = loadNoelSecret({ file, eventActive: true, allowExampleFallback: true });
      expect(secret.isExample).toBe(true);
    });
  });

  it("se replie sur l'exemple hors évènement", () => {
    const secret = loadNoelSecret({ file: missing, eventActive: false, allowExampleFallback: false });
    expect(secret.sourceFile).toBe(NOEL_SECRET_EXAMPLE_FILE);
  });

  it("échoue clairement si le fichier manque pendant l'évènement", () => {
    expect(() => loadNoelSecret({ file: missing, eventActive: true, allowExampleFallback: false })).toThrow(
      /noel-secret\.json introuvable.*évènement de Noël est actif/,
    );
    expect(() => loadNoelJournal({ file: missing, eventActive: true, allowExampleFallback: false })).toThrow(
      NoelDataError,
    );
  });

  it("accepte le repli forcé pendant l'évènement (dev)", () => {
    const journal = loadNoelJournal({ file: missing, eventActive: true, allowExampleFallback: true });
    expect(journal.sourceFile).toBe(NOEL_JOURNAL_EXAMPLE_FILE);
  });

  it("liste les problèmes d'un fichier invalide", () => {
    const file = path.join(tmp, "bad-secret.json");
    writeFileSync(file, JSON.stringify({ ...validSecret(), ordreLettres: [] }));
    expect(() => loadNoelSecret({ file })).toThrow(/invalide :\n- ordreLettres/);
    writeFileSync(file, "{ pas du json");
    expect(() => loadNoelSecret({ file })).toThrow(/JSON invalide/);
  });

  it("parisMidnightToUtc suit l'heure d'été et d'hiver", () => {
    expect(parisMidnightToUtc("2026-12-01").toISOString()).toBe("2026-11-30T23:00:00.000Z");
    expect(parisMidnightToUtc("2026-07-01").toISOString()).toBe("2026-06-30T22:00:00.000Z");
  });
});

const page = (n: number, zone: string, date: string, texte = "Texte [[mot]].") => ({
  page: n,
  zone,
  zoneLabel: "Zone",
  disponibleLe: date,
  texte,
  renvoi: "Renvoi.",
});

describe("journal du chercheur", () => {
  it("masque chaque [[mot]] avec autant de ▒ que de caractères", () => {
    expect(renderMaskedText("Le [[Jirachi]] dort [[sous la]] glace.")).toBe("Le ▒▒▒▒▒▒▒ dort ▒▒▒▒▒▒▒ glace.");
    expect(renderMaskedText("[[Été]]")).toBe("▒▒▒");
    expect(renderMaskedText("sans masque")).toBe("sans masque");
  });

  it("rend une page avec le renvoi en gras", () => {
    const [p] = validateNoelJournal({ pages: [{ ...page(1, "calm-river", "2026-12-01"), renvoi: "Va [[là]]." }] }).pages!;
    expect(renderJournalPage(p)).toEqual({ text: "Texte ▒▒▒.", referral: "**Va ▒▒.**" });
  });

  it("détecte les [[…]] mal fermés, vides, imbriqués ou orphelins", () => {
    expect(findMaskMarkupProblems("ok [[a]] et [[b]]")).toEqual([]);
    expect(findMaskMarkupProblems("[[ouvert").join()).toMatch(/non fermé/);
    expect(findMaskMarkupProblems("fermé]]").join()).toMatch(/sans "\[\["/);
    expect(findMaskMarkupProblems("[[]]").join()).toMatch(/vide/);
    expect(findMaskMarkupProblems("[[a [[b]] c]]").join()).toMatch(/imbriqué/);
  });

  it("accepte le fichier d'exemple versionné", () => {
    const journal = loadNoelJournal({ file: missing });
    expect(journal.isExample).toBe(true);
    expect(journal.pages[0]).toMatchObject({ page: 1, zone: "beginner-trail", availableFrom: "2026-12-01" });
    expect(journal.pages[0].availableAt.toISOString()).toBe("2026-11-30T23:00:00.000Z");
  });

  it("rejette zone inconnue, zone en double, date invalide, ordre et balisage", () => {
    const zones = { knownZoneIds: ["a", "b"] };
    expect(validateNoelJournal({ pages: [page(1, "nowhere", "2026-12-01")] }, zones).problems.join()).toMatch(/zone inconnue/);
    expect(
      validateNoelJournal({ pages: [page(1, "a", "2026-12-01"), page(2, "a", "2026-12-03")] }, zones).problems.join(),
    ).toMatch(/déjà utilisée/);
    expect(validateNoelJournal({ pages: [page(1, "a", "1er décembre")] }, zones).problems.join()).toMatch(/AAAA-MM-JJ/);
    expect(
      validateNoelJournal({ pages: [page(1, "a", "2026-12-03"), page(2, "b", "2026-12-01")] }, zones).problems.join(),
    ).toMatch(/avant la page précédente/);
    expect(validateNoelJournal({ pages: [page(2, "a", "2026-12-01")] }, zones).problems.join()).toMatch(/attendu 1/);
    expect(
      validateNoelJournal({ pages: [page(1, "a", "2026-12-01", "Texte [[cassé.")] }, zones).problems.join(),
    ).toMatch(/texte : "\[\[" non fermé/);
    expect(validateNoelJournal({ pages: [] }).problems.join()).toMatch(/non vide/);
  });

  it("connaît par défaut les zones de zones_all.json", () => {
    const { problems } = validateNoelJournal({ pages: [page(1, "archaeological-ruins", "2026-12-23")] });
    expect(problems).toEqual([]);
  });

  it("relit le fichier modifié sans redémarrage", async () => {
    const { reloadNoelJournal, getNoelJournal, resetNoelJournalCacheForTests } = await import(
      "../src/features/christmasEvent/noelJournal"
    );
    resetNoelJournalCacheForTests();
    const file = path.join(tmp, "journal.json");
    writeFileSync(file, JSON.stringify({ pages: [page(1, "calm-river", "2026-12-01", "v1")] }));
    expect(getNoelJournal({ file }).pages[0].text).toBe("v1");
    writeFileSync(file, JSON.stringify({ pages: [page(1, "calm-river", "2026-12-01", "v2")] }));
    expect(getNoelJournal({ file }).pages[0].text).toBe("v1");
    expect(reloadNoelJournal({ file }).pages[0].text).toBe("v2");
    writeFileSync(file, "cassé");
    expect(() => reloadNoelJournal({ file })).toThrow(NoelDataError);
    expect(getNoelJournal({ file }).pages[0].text).toBe("v2");
    resetNoelJournalCacheForTests();
  });
});

describe("getNoelSecret : cache de l'exemple", () => {
  afterEach(() => {
    vi.useRealTimers();
    resetNoelSecretCacheForTests();
  });

  it("reprend le vrai fichier posé après le démarrage, au plus une fois par minute", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
    resetNoelSecretCacheForTests();
    const file = path.join(tmp, "late.json");
    const options = { file, eventActive: false } as const;

    expect(getNoelSecret(options).isExample).toBe(true);

    writeFileSync(file, JSON.stringify({ motMystereSha256: hashMysteryWord("zebu"), ordreLettres: [...LETTERS].reverse() }));
    vi.setSystemTime(new Date("2026-11-29T10:00:30Z"));
    expect(getNoelSecret(options).isExample).toBe(true); // throttle

    vi.setSystemTime(new Date("2026-11-29T10:01:01Z"));
    const real = getNoelSecret(options);
    expect(real.isExample).toBe(false);
    expect(real.sourceFile).toBe(file);
  });
});
