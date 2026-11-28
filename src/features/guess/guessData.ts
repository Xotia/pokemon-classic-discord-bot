import fs from 'node:fs';
import path from 'node:path';

/**
 * Données du mini-jeu `/guess`, générées une fois par
 * `src/scripts/gen-json/generateGuessData.ts` depuis PokéAPI. Le bot ne lit
 * que ce fichier : aucun appel à PokéAPI au runtime.
 */
export const GUESS_DATA_DB = path.resolve(__dirname, '..', '..', '..', 'data', 'pokemon-guess.json');

export interface GuessPokemon {
  /** Id du bot : id national, ou id custom (4096+) pour une forme alternative. */
  id: number;
  name: string;
  originalName: string;
  /** Id national de l'espèce (égal à `id` sauf pour les formes custom). */
  speciesId: number;
  types: [string] | [string, string];
  generation: number;
  /** Habitat PokéAPI, `null` à partir de la génération 4. */
  habitat: string | null;
  color: string;
  /** 1 (base), 2 ou 3. */
  evolutionStage: number;
  heightM: number;
  weightKg: number;
}

export interface GuessFailure {
  id: number;
  originalName: string;
  reason: string;
}

export interface GuessDataFile {
  source: string;
  pokemon: Record<string, GuessPokemon>;
  failures: GuessFailure[];
}

export function parseGuessData(raw: unknown): Map<number, GuessPokemon> {
  if (!raw || typeof raw !== 'object' || !('pokemon' in raw)) {
    throw new Error('pokemon-guess.json : champ "pokemon" absent');
  }
  const entries = (raw as GuessDataFile).pokemon;
  const result = new Map<number, GuessPokemon>();
  for (const [key, entry] of Object.entries(entries)) {
    const id = Number(key);
    if (!Number.isInteger(id) || entry.id !== id) {
      throw new Error(`pokemon-guess.json : clé ${key} incohérente avec l'id ${entry.id}`);
    }
    result.set(id, entry);
  }
  return result;
}

let cache: Map<number, GuessPokemon> | null = null;

export function loadGuessData(filePath: string = GUESS_DATA_DB): Map<number, GuessPokemon> {
  if (filePath === GUESS_DATA_DB && cache) return cache;
  const data = parseGuessData(JSON.parse(fs.readFileSync(filePath, 'utf-8')));
  if (filePath === GUESS_DATA_DB) cache = data;
  return data;
}

export function getGuessPokemon(id: number): GuessPokemon | undefined {
  return loadGuessData().get(id);
}

/** Pokémon tirables comme mystère du jour : gen 1 à 3, hors formes custom (D7). */
export function getGuessDrawPool(data: Map<number, GuessPokemon> = loadGuessData()): GuessPokemon[] {
  return [...data.values()].filter(
    (p) => p.generation >= 1 && p.generation <= 3 && p.id === p.speciesId,
  );
}
