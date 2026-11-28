/**
 * Envoie les icônes de Pokémon (icônes de boîte de la génération 8, dépôt
 * PokéSprite, par nom anglais) comme emojis d'application du bot, nommés
 * `pk_<numéro de Pokédex>`. Repli : icônes de menu de la génération 7 de
 * PokeAPI, par numéro (ex. Deoxys, dont le nom `deoxys-normal` n'existe pas
 * chez PokéSprite).
 *
 * Usage :
 *   npm run upload:pokemon-icons:dry            # liste ce qui serait envoyé
 *   npm run upload:pokemon-icons                # envoie les icônes manquantes
 *   npm run upload:pokemon-icons:replace        # remplace aussi celles déjà envoyées
 *
 * Chaque icône est rognée (marge transparente retirée) et agrandie avant envoi.
 *
 * Idempotent : les emojis `pk_<id>` déjà présents sont ignorés. Les formes
 * custom (id > 1025) n'ont pas d'icône et sont ignorées, comme un Pokémon
 * absent des deux sources.
 *
 * Sous PowerShell, `npm run x -- --dry-run` perd le `--dry-run` : utiliser
 * le script `:dry` (ou définir DRY_RUN=1).
 */
import "dotenv/config";
import fs from "fs";
import path from "path";
import { REST, Routes } from "discord.js";
import { cropPokemonIcon } from "./cropPokemonIcon";

const MAX_POKEDEX_ID = 1025;
type IconTarget = { id: number; originalName: string };

/** Sources essayées dans l'ordre. */
const ICON_SOURCES: ((target: IconTarget) => string)[] = [
  ({ originalName }) =>
    `https://raw.githubusercontent.com/msikma/pokesprite/master/pokemon-gen8/regular/${originalName}.png`,
  ({ id }) =>
    `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-vii/icons/${id}.png`,
];

/** Première source qui répond, ou null si aucune n'a l'icône (404 partout). */
async function findIcon(target: IconTarget, method: "HEAD" | "GET"): Promise<Response | null> {
  for (const source of ICON_SOURCES) {
    const response = await fetch(source(target), { method });
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  }
  return null;
}
/** Pause entre deux envois, en plus de la gestion des 429 par le client REST. */
const DELAY_MS = 1000;

type ApplicationEmojiData = { id: string; name: string };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function loadIconTargets(): IconTarget[] {
  const dataDir = path.resolve(__dirname, "../../data");
  const targets = new Map<number, IconTarget>();

  for (let gen = 1; gen <= 8; gen++) {
    const file = path.join(dataDir, `pokemon-gen${gen}.json`);
    if (!fs.existsSync(file)) continue;
    const list = JSON.parse(fs.readFileSync(file, "utf-8")) as IconTarget[];
    for (const pokemon of list) {
      if (
        Number.isInteger(pokemon.id) &&
        pokemon.id >= 1 &&
        pokemon.id <= MAX_POKEDEX_ID &&
        !targets.has(pokemon.id)
      ) {
        targets.set(pokemon.id, { id: pokemon.id, originalName: pokemon.originalName });
      }
    }
  }

  return [...targets.values()].sort((a, b) => a.id - b.id);
}

async function main() {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1";
  const replace = process.argv.includes("--replace");
  const token = process.env.DISCORD_TOKEN;
  const applicationId = process.env.APPLICATION_ID;

  if (!token || !applicationId) {
    console.error("DISCORD_TOKEN et APPLICATION_ID doivent être définis (.env).");
    process.exit(1);
  }

  const rest = new REST({ version: "10" }).setToken(token);

  const existing = (await rest.get(Routes.applicationEmojis(applicationId))) as {
    items: ApplicationEmojiData[];
  };
  const existingByName = new Map(existing.items.map((emoji) => [emoji.name, emoji.id]));

  const targets = loadIconTargets();
  // --replace : renvoie aussi les icônes déjà présentes (ex. après un changement de rognage).
  const missing = replace
    ? targets
    : targets.filter(({ id }) => !existingByName.has(`pk_${id}`));
  const present = targets.filter(({ id }) => existingByName.has(`pk_${id}`)).length;

  console.log(
    `${targets.length} Pokémon à couvrir, ${present} déjà présents, ${missing.length} à envoyer${replace ? " (remplacement)" : ""}.`,
  );

  let uploaded = 0;
  const notFound: number[] = [];
  const failed: number[] = [];

  if (dryRun) {
    // Vérifie aussi que chaque icône existe, pour qu'un dry-run vert annonce un envoi vert.
    for (const target of missing) {
      try {
        if (!(await findIcon(target, "HEAD"))) notFound.push(target.id);
      } catch (error) {
        failed.push(target.id);
        console.error(`pk_${target.id} injoignable :`, error instanceof Error ? error.message : error);
      }
    }
    console.log(
      `[dry-run] ${missing.length - notFound.length - failed.length} icône(s) prête(s) à envoyer, ${notFound.length} introuvable(s), ${failed.length} injoignable(s).`,
    );
    if (notFound.length > 0) console.log(`Introuvables : ${notFound.join(", ")}`);
    return;
  }

  for (const target of missing) {
    const { id } = target;
    try {
      const response = await findIcon(target, "GET");
      if (!response) {
        notFound.push(id);
        continue;
      }

      const cropped = cropPokemonIcon(Buffer.from(await response.arrayBuffer()));
      const image = `data:image/png;base64,${cropped.toString("base64")}`;

      // Suppression seulement une fois la nouvelle image prête : un échec de
      // téléchargement ne laisse pas de trou. Discord refuse deux emojis du même nom.
      const previousId = existingByName.get(`pk_${id}`);
      if (previousId) {
        await rest.delete(Routes.applicationEmoji(applicationId, previousId));
      }

      await rest.post(Routes.applicationEmojis(applicationId), { body: { name: `pk_${id}`, image } });
      uploaded++;
      console.log(`pk_${id} envoyé (${uploaded}/${missing.length})`);
    } catch (error) {
      failed.push(id);
      console.error(`pk_${id} en échec :`, error instanceof Error ? error.message : error);
    }
    await sleep(DELAY_MS);
  }

  console.log(
    `Terminé : ${uploaded} envoyé(s), ${notFound.length} sans icône (404 sur toutes les sources), ${failed.length} en échec.`,
  );
  if (notFound.length > 0) console.log(`Sans icône : ${notFound.join(", ")}`);
  if (failed.length > 0) {
    console.log(`En échec (relancer le script) : ${failed.join(", ")}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
