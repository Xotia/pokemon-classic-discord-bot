import path from "node:path";
import { vi } from "vitest";

// Les tests ne lisent jamais les vrais fichiers secrets de Noël
// (data/noel-secret.json, data/noel-journal.json) : présents sur la machine de
// l'admin, ils changeraient le résultat des tests et feraient passer le vrai
// secret par les tests. Les chemins par défaut pointent vers un fichier
// absent, donc vers les .example.json versionnés (repli permis sous VITEST).
// Un test qui veut un « vrai » fichier passe son chemin en option.
vi.mock("../../src/features/christmasEvent/noelDataFiles", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/features/christmasEvent/noelDataFiles")>();
  const missing = (name: string) => path.join(actual.NOEL_SECRET_EXAMPLE_FILE, "..", "__tests_absent__", name);
  return {
    ...actual,
    NOEL_SECRET_FILE: missing("noel-secret.json"),
    NOEL_JOURNAL_FILE: missing("noel-journal.json"),
  };
});
