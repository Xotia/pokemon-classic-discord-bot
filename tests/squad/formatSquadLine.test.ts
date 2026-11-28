import { describe, expect, it } from 'vitest';
import {
  formatAttackerLine,
  formatAttackType,
  formatDefenderLine,
  formatPokemonInline,
} from '../../src/features/squad/formatSquadLine';
import { TYPE_EMOJIS, getTypeEmoji } from '../../src/config/typeEmojis';
import { TYPE_LABELS } from '../../src/config/typeLabels';

const icons: Record<number, string> = { 251: '<:pk_251:111>', 383: '<:pk_383:222>' };
const getIcon = (id: number | null | undefined) => (id ? (icons[id] ?? '') : '');

describe('typeEmojis', () => {
  it('couvre exactement les 18 types de TYPE_LABELS', () => {
    expect(Object.keys(TYPE_EMOJIS).sort()).toEqual(Object.keys(TYPE_LABELS).sort());
    expect(Object.keys(TYPE_EMOJIS)).toHaveLength(18);
  });

  it('donne un emoji non vide et distinct par type', () => {
    const emojis = Object.values(TYPE_EMOJIS);
    expect(emojis.every((emoji) => emoji.length > 0)).toBe(true);
    expect(new Set(emojis).size).toBe(emojis.length);
  });

  it('renvoie une chaîne vide pour un type inconnu', () => {
    expect(getTypeEmoji('cosmique')).toBe('');
  });
});

describe('formatAttackType', () => {
  it('associe emoji et libellé', () => {
    expect(formatAttackType('grass')).toBe('🌿 Plante');
  });

  it('retombe sur le type brut, sans espace parasite, quand le type est inconnu', () => {
    expect(formatAttackType('cosmique')).toBe('cosmique');
  });
});

describe('formatDefenderLine', () => {
  it('affiche icône, Pokémon, type et joueur en gras', () => {
    expect(
      formatDefenderLine(
        { pokemonId: 251, pokemonName: 'Celebi', attackType: 'grass', playerName: 'Xotia' },
        getIcon,
      ),
    ).toBe("<:pk_251:111> Celebi (type d'attaque : 🌿 Plante) — **Xotia**");
  });

  it('omet proprement l’icône quand elle est inconnue (pas de double espace)', () => {
    const line = formatDefenderLine(
      { pokemonId: 4105, pokemonName: 'Forme custom', attackType: 'fire', playerName: 'Xotia' },
      getIcon,
    );
    expect(line).toBe("Forme custom (type d'attaque : 🔥 Feu) — **Xotia**");
    expect(line).not.toContain('  ');
    expect(line.startsWith(' ')).toBe(false);
  });

  it('omet l’icône quand l’identifiant est absent', () => {
    expect(
      formatDefenderLine({ pokemonName: 'Celebi', attackType: 'grass', playerName: 'Xotia' }, getIcon),
    ).toBe("Celebi (type d'attaque : 🌿 Plante) — **Xotia**");
  });

  it('supporte un type d’attaque inconnu', () => {
    expect(
      formatDefenderLine(
        { pokemonId: 251, pokemonName: 'Celebi', attackType: 'cosmique', playerName: 'Xotia' },
        getIcon,
      ),
    ).toBe("<:pk_251:111> Celebi (type d'attaque : cosmique) — **Xotia**");
  });
});

describe('formatAttackerLine', () => {
  it('affiche l’attaquant avec son icône', () => {
    expect(
      formatAttackerLine({ pokemonId: 383, pokemonName: 'Groudon', attackType: 'ground' }, getIcon),
    ).toBe("⚔️ Attaquant : <:pk_383:222> **Groudon** (type d'attaque : 🌍 Sol)");
  });

  it('omet l’icône sans identifiant', () => {
    expect(formatAttackerLine({ pokemonName: 'Florizarre Gigamax', attackType: 'grass' }, getIcon)).toBe(
      "⚔️ Attaquant : **Florizarre Gigamax** (type d'attaque : 🌿 Plante)",
    );
  });
});

describe('formatPokemonInline', () => {
  it('place l’icône après le nom', () => {
    expect(formatPokemonInline({ pokemonId: 251, pokemonName: 'Celebi', attackType: 'grass' }, getIcon)).toBe(
      "Celebi <:pk_251:111> (type d'attaque : 🌿 Plante)",
    );
  });

  it('reste propre sans icône', () => {
    expect(formatPokemonInline({ pokemonId: 1, pokemonName: 'Bulbizarre', attackType: 'grass' }, getIcon)).toBe(
      "Bulbizarre (type d'attaque : 🌿 Plante)",
    );
  });
});
