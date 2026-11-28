/**
 * Script ponctuel : génère data/pokemon-guess.json (données du mini-jeu /guess)
 * depuis PokéAPI, pour tous les Pokémon des fichiers data/pokemon-gen*.json.
 *
 *   npm run generate-guess-data
 *
 * Politique d'usage PokéAPI : requêtes séquentielles avec une pause, chaque URL
 * n'est demandée qu'une fois (cache mémoire + cache disque dans le dossier
 * temporaire du système, réutilisé entre deux lancements). Le bot ne lit que
 * le fichier généré.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { POKEMON_API, SPECIES_API } from '../../config/url';
import { DATA_DIR } from '../../config/paths';
import { computeEvolutionStage, EvolutionChainLink } from '../../features/guess/evolutionStage';
import type { GuessDataFile, GuessFailure, GuessPokemon } from '../../features/guess/guessData';

const OUTPUT = path.join(DATA_DIR, 'pokemon-guess.json');
const CACHE_DIR = process.env.POKEAPI_CACHE_DIR ?? path.join(os.tmpdir(), 'pokeapi-cache');
const DELAY_MS = 150;

interface BotPokemon {
  id: number;
  name: string;
  originalName: string;
  types: string[];
  generation: number;
}

class NotFoundError extends Error {}

const memoryCache = new Map<string, unknown>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getJson<T>(url: string): Promise<T> {
  if (memoryCache.has(url)) return memoryCache.get(url) as T;

  const cacheFile = path.join(CACHE_DIR, crypto.createHash('sha1').update(url).digest('hex') + '.json');
  if (fs.existsSync(cacheFile)) {
    const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf-8'));
    memoryCache.set(url, cached);
    if (cached === null) throw new NotFoundError(url);
    return cached as T;
  }

  await sleep(DELAY_MS);
  const res = await fetch(url, { headers: { 'User-Agent': 'pokemon-classic-guess-data-script' } });
  if (res.status === 404) {
    // Un 404 est mis en cache aussi, pour ne pas redemander au prochain lancement.
    fs.writeFileSync(cacheFile, 'null');
    memoryCache.set(url, null);
    throw new NotFoundError(url);
  }
  if (!res.ok) throw new Error(`${url} : HTTP ${res.status}`);
  const body = await res.json();
  fs.writeFileSync(cacheFile, JSON.stringify(body));
  memoryCache.set(url, body);
  return body as T;
}

interface ApiSpecies {
  id: number;
  name: string;
  color: { name: string };
  habitat: { name: string } | null;
  evolves_from_species: { name: string } | null;
  evolution_chain: { url: string } | null;
  varieties: { is_default: boolean; pokemon: { name: string; url: string } }[];
}

interface ApiPokemon {
  name: string;
  height: number;
  weight: number;
  species: { name: string; url: string };
}

interface Resolved {
  entry: GuessPokemon;
  notes: string[];
}

async function resolvePokemon(p: BotPokemon): Promise<Resolved> {
  const notes: string[] = [];
  const name = p.originalName;
  let species: ApiSpecies;
  let pokemon: ApiPokemon | null = null;

  try {
    species = await getJson<ApiSpecies>(`${SPECIES_API}/${name}`);
  } catch (err) {
    if (!(err instanceof NotFoundError)) throw err;
    // Forme alternative (deoxys-attack, rotom-heat...) : pas d'espèce à ce nom,
    // on passe par pokemon/<nom> qui pointe vers l'espèce.
    pokemon = await getJson<ApiPokemon>(`${POKEMON_API}/${name}`).catch((e) => {
      if (e instanceof NotFoundError) throw new Error(`ni pokemon-species/${name} ni pokemon/${name}`);
      throw e;
    });
    species = await getJson<ApiSpecies>(pokemon.species.url);
    notes.push(`espèce via pokemon/${name} -> ${species.name}`);
  }

  if (!pokemon) {
    try {
      pokemon = await getJson<ApiPokemon>(`${POKEMON_API}/${name}`);
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err;
      // Espèce dont la forme par défaut a un autre nom (deoxys -> deoxys-normal).
      const variety = species.varieties.find((v) => v.is_default);
      if (!variety) throw new Error(`pokemon/${name} absent et pas de forme par défaut`);
      pokemon = await getJson<ApiPokemon>(variety.pokemon.url);
      notes.push(`taille/poids via la forme par défaut ${variety.pokemon.name}`);
    }
  }

  let evolutionStage = 1;
  if (species.evolution_chain) {
    const chain = await getJson<{ chain: EvolutionChainLink }>(species.evolution_chain.url);
    const stage = computeEvolutionStage(chain.chain, species.name);
    if (stage === null) throw new Error(`${species.name} absent de sa chaîne d'évolution`);
    evolutionStage = stage;
  } else if (species.evolves_from_species) {
    throw new Error(`${species.name} évolue de ${species.evolves_from_species.name} mais n'a pas de chaîne`);
  }

  const types = p.types as GuessPokemon['types'];
  if (types.length < 1 || types.length > 2) throw new Error(`types invalides : ${p.types.join(',')}`);

  return {
    notes,
    entry: {
      id: p.id,
      name: p.name,
      originalName: name,
      speciesId: species.id,
      types,
      generation: p.generation,
      habitat: species.habitat?.name ?? null,
      color: species.color.name,
      evolutionStage,
      heightM: pokemon.height / 10,
      weightKg: pokemon.weight / 10,
    },
  };
}

function loadBotPokemon(): BotPokemon[] {
  const files = fs
    .readdirSync(DATA_DIR)
    .filter((f) => /^pokemon-gen\d+\.json$/.test(f))
    .sort();
  const all = files.flatMap((f) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf-8')) as BotPokemon[]);
  return all.sort((a, b) => a.id - b.id);
}

async function main(): Promise<void> {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const botPokemon = loadBotPokemon();
  console.log(`${botPokemon.length} Pokémon à traiter (cache : ${CACHE_DIR})`);

  const pokemon: Record<string, GuessPokemon> = {};
  const failures: GuessFailure[] = [];
  const notes: string[] = [];

  for (const [i, p] of botPokemon.entries()) {
    try {
      const resolved = await resolvePokemon(p);
      pokemon[String(p.id)] = resolved.entry;
      for (const n of resolved.notes) notes.push(`#${p.id} ${p.originalName} : ${n}`);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      failures.push({ id: p.id, originalName: p.originalName, reason });
    }
    if ((i + 1) % 50 === 0) console.log(`  ${i + 1}/${botPokemon.length}`);
  }

  const output: GuessDataFile = {
    source: 'PokéAPI (pokemon-species, pokemon, evolution-chain), généré par src/scripts/gen-json/generateGuessData.ts',
    pokemon,
    failures,
  };
  fs.writeFileSync(OUTPUT, JSON.stringify(output, null, 2) + '\n');

  const entries = Object.values(pokemon);
  const noHabitat = entries.filter((e) => e.habitat === null);
  console.log(`\nÉcrit : ${OUTPUT}`);
  console.log(`Couverts : ${entries.length}/${botPokemon.length}`);
  console.log(`Sans habitat (${noHabitat.length}) : ${noHabitat.map((e) => `${e.id} ${e.originalName}`).join(', ')}`);
  console.log(`Correspondances indirectes (${notes.length}) :`);
  for (const n of notes) console.log(`  ${n}`);
  console.log(`Échecs (${failures.length}) :`);
  for (const f of failures) console.log(`  #${f.id} ${f.originalName} : ${f.reason}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
