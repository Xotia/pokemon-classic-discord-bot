import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeEvolutionStage, EvolutionChainLink } from '../src/features/guess/evolutionStage';
import {
  getGuessDrawPool,
  getGuessPokemon,
  loadGuessData,
  parseGuessData,
  GuessPokemon,
} from '../src/features/guess/guessData';

const link = (name: string, ...evolves_to: EvolutionChainLink[]): EvolutionChainLink => ({
  species: { name },
  evolves_to,
});

describe('computeEvolutionStage', () => {
  const pichuChain = link('pichu', link('pikachu', link('raichu')));
  const wurmpleChain = link('wurmple', link('silcoon', link('beautifly')), link('cascoon', link('dustox')));
  const eeveeChain = link('eevee', link('vaporeon'), link('jolteon'), link('flareon'));

  it('donne 1, 2, 3 le long d’une chaîne linéaire, bébé compris', () => {
    expect(computeEvolutionStage(pichuChain, 'pichu')).toBe(1);
    expect(computeEvolutionStage(pichuChain, 'pikachu')).toBe(2);
    expect(computeEvolutionStage(pichuChain, 'raichu')).toBe(3);
  });

  it('suit la bonne branche d’une chaîne ramifiée', () => {
    expect(computeEvolutionStage(wurmpleChain, 'cascoon')).toBe(2);
    expect(computeEvolutionStage(wurmpleChain, 'dustox')).toBe(3);
    expect(computeEvolutionStage(eeveeChain, 'flareon')).toBe(2);
  });

  it('donne 1 à une espèce sans évolution', () => {
    expect(computeEvolutionStage(link('tauros'), 'tauros')).toBe(1);
  });

  it('renvoie null pour une espèce absente de la chaîne', () => {
    expect(computeEvolutionStage(pichuChain, 'bulbasaur')).toBeNull();
  });
});

describe('lecture de pokemon-guess.json', () => {
  const sample = (id: number, speciesId = id, generation = 1): GuessPokemon => ({
    id,
    name: `P${id}`,
    originalName: `p${id}`,
    speciesId,
    types: ['normal'],
    generation,
    habitat: generation <= 3 ? 'urban' : null,
    color: 'brown',
    evolutionStage: 1,
    heightM: 0.3,
    weightKg: 6.5,
  });

  it('indexe par id et rejette une clé incohérente', () => {
    const map = parseGuessData({ source: 't', failures: [], pokemon: { '133': sample(133) } });
    expect(map.get(133)?.name).toBe('P133');
    expect(() => parseGuessData({ pokemon: { '1': sample(2) } })).toThrow(/incohérente/);
    expect(() => parseGuessData({})).toThrow(/pokemon/);
  });

  it('lit un fichier sur disque', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guess-'));
    const file = path.join(dir, 'g.json');
    fs.writeFileSync(file, JSON.stringify({ source: 't', failures: [], pokemon: { '25': sample(25) } }));
    expect(loadGuessData(file).get(25)?.originalName).toBe('p25');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('le tirage exclut gen 4+ et formes custom', () => {
    const map = parseGuessData({
      pokemon: { '1': sample(1), '386': sample(386, 386, 3), '4103': sample(4103, 386, 3), '479': sample(479, 479, 4) },
    });
    expect(getGuessDrawPool(map).map((p) => p.id)).toEqual([1, 386]);
  });

  it('le fichier versionné couvre tout le Pokédex du bot, avec un habitat en gen 1 à 3', () => {
    const data = loadGuessData();
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'pokemon-guess.json'), 'utf-8'));
    const botIds = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((g) =>
      (JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', `pokemon-gen${g}.json`), 'utf-8')) as { id: number }[]).map(
        (p) => p.id,
      ),
    );
    for (const id of botIds) {
      expect(data.has(id) || raw.failures.some((f: { id: number }) => f.id === id)).toBe(true);
    }
    const pool = getGuessDrawPool(data);
    expect(pool.length).toBe(386);
    for (const p of pool) {
      expect(p.habitat).not.toBeNull();
      expect([1, 2, 3]).toContain(p.evolutionStage);
      expect(p.heightM).toBeGreaterThan(0);
      expect(p.weightKg).toBeGreaterThan(0);
    }
    expect(getGuessPokemon(25)).toMatchObject({ habitat: 'forest', color: 'yellow', evolutionStage: 2, heightM: 0.4, weightKg: 6 });
  });
});
