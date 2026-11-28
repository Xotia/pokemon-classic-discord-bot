import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Client } from 'discord.js';
import {
  getPokemonIcon,
  loadPokemonIcons,
  setPokemonIcons,
  toPokemonIconEntry,
} from '../../src/features/emoji/pokemonIconRegistry';

vi.mock('../../src/utils/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function fakeClient(fetch: () => Promise<Map<string, unknown>>): Client {
  return { application: { emojis: { fetch } } } as unknown as Client;
}

describe('toPokemonIconEntry', () => {
  it('lit un emoji pk_<id>', () => {
    expect(toPokemonIconEntry({ id: '123', name: 'pk_251' })).toEqual([251, '<:pk_251:123>']);
  });

  it('gère les emojis animés', () => {
    expect(toPokemonIconEntry({ id: '9', name: 'pk_1', animated: true })).toEqual([1, '<a:pk_1:9>']);
  });

  it('ignore les autres emojis', () => {
    expect(toPokemonIconEntry({ id: '1', name: 'logo' })).toBeNull();
    expect(toPokemonIconEntry({ id: '1', name: 'pk_abc' })).toBeNull();
    expect(toPokemonIconEntry({ id: null, name: 'pk_1' })).toBeNull();
  });
});

describe('getPokemonIcon / loadPokemonIcons', () => {
  beforeEach(() => setPokemonIcons([]));

  it('renvoie une chaîne vide pour un Pokémon inconnu ou sans identifiant', () => {
    expect(getPokemonIcon(251)).toBe('');
    expect(getPokemonIcon(undefined)).toBe('');
    expect(getPokemonIcon(null)).toBe('');
  });

  it('charge les emojis d’application et ignore ceux qui ne sont pas des icônes', async () => {
    const emojis = new Map<string, unknown>([
      ['1', { id: '1', name: 'pk_251' }],
      ['2', { id: '2', name: 'autre' }],
    ]);

    const count = await loadPokemonIcons(fakeClient(async () => emojis));

    expect(count).toBe(1);
    expect(getPokemonIcon(251)).toBe('<:pk_251:1>');
  });

  it('ne lève rien quand la récupération échoue', async () => {
    const count = await loadPokemonIcons(
      fakeClient(async () => {
        throw new Error('401');
      }),
    );

    expect(count).toBe(0);
    expect(getPokemonIcon(251)).toBe('');
  });
});
