import { describe, expect, it, vi } from 'vitest';
import type { Guild } from 'discord.js';
import { buildRaidTeamEmbed, RAID_TEAM_JOINED_HEADING } from '../../src/features/raid/buildRaidTeamEmbed';
import type { RaidState } from '../../src/types/raid/RaidState';
import type { RaidDefender } from '../../src/types/raid/RaidDefender';

vi.mock('../../src/methods/pokemon/getPokemonByName', () => ({
  getPokemonByName: vi.fn(async (_guildId: string, name: string) =>
    name === 'Groudon' ? { id: 383, name: 'Groudon', image: 'https://exemple/groudon.gif' } : null,
  ),
}));

const STATS = { hp: 100, attack: 100, defense: 100, specialAttack: 100, specialDefense: 100, speed: 100 };
const icons: Record<number, string> = { 383: '<:pk_383:1>', 251: '<:pk_251:2>' };
const getIcon = (id: number | null | undefined) => (id ? (icons[id] ?? '') : '');

function makeDefender(userId: string, pokemonId = 251, pokemonName = 'Celebi'): RaidDefender {
  return {
    userId,
    pokemonId,
    pokemonName,
    attackType: 'grass',
    registeredAt: '2026-11-28T10:00:00.000Z',
    snapshot: { types: ['psychic', 'grass'], defenseEffectiveness: {}, stats: STATS },
  } as RaidDefender;
}

function makeState(defenders: RaidDefender[]): RaidState {
  return {
    raidId: 'raid-1',
    status: 'registration',
    createdAt: null,
    registrationOpensAt: null,
    registrationClosesAt: null,
    resolvedAt: null,
    generation: 3,
    zone: 'Mont Chimnee',
    raidPokemon: {
      id: 383,
      name: 'Groudon',
      difficulty: 3,
      types: ['ground'],
      attackType: 'ground',
      baseStats: STATS,
      finalStats: STATS,
      defenseEffectiveness: {},
      zone: 'Mont Chimnee',
    },
    defenders,
    result: null,
    reward: null,
  } as RaidState;
}

function makeGuild(names: Record<string, string>): Guild {
  return {
    id: 'g1',
    members: {
      fetch: vi.fn(async (userId: string) => {
        if (!names[userId]) throw new Error('Unknown Member');
        return { displayName: names[userId] };
      }),
    },
  } as unknown as Guild;
}

describe('buildRaidTeamEmbed', () => {
  it('affiche l’attaquant puis une ligne par défenseur dans l’ordre d’inscription', async () => {
    const embed = (
      await buildRaidTeamEmbed(
        makeState([makeDefender('u1'), makeDefender('u2', 4105, 'Forme custom')]),
        makeGuild({ u1: 'Xotia', u2: 'Kevin' }),
        { getIcon },
      )
    ).toJSON();

    const lines = embed.description!.split('\n');
    const first = "<:pk_251:2> Celebi (type d'attaque : 🌿 Plante) — **Xotia**";
    const second = "Forme custom (type d'attaque : 🌿 Plante) — **Kevin**";
    expect(lines[0]).toBe("⚔️ Attaquant : <:pk_383:1> **Groudon** (type d'attaque : 🌍 Sol)");
    expect(lines).toContain(first);
    // Forme sans icône : texte seul, ordre d'inscription conservé.
    expect(lines.indexOf(second)).toBe(lines.indexOf(first) + 1);
    expect(embed.fields?.find((f) => f.name === 'Inscrits')?.value).toBe('2');
    expect(embed.fields?.find((f) => f.name === 'Zone')?.value).toBe('Mont Chimnee');
    expect(embed.fields?.some((f) => f.name === 'Difficulté')).toBe(true);
    expect(embed.image?.url).toBe('https://exemple/groudon.gif');
  });

  it('retombe sur l’identifiant quand le membre est introuvable', async () => {
    const embed = (await buildRaidTeamEmbed(makeState([makeDefender('u9')]), makeGuild({}), { getIcon })).toJSON();
    expect(embed.description).toContain('— **u9**');
  });

  it('prépend la phrase de confirmation et le titre d’inscription, sans fetch pour le joueur connu', async () => {
    const guild = makeGuild({ u2: 'Kevin' });
    const embed = (
      await buildRaidTeamEmbed(makeState([makeDefender('u2'), makeDefender('u1')]), guild, {
        getIcon,
        title: 'Inscription au raid confirmée',
        intro: "**Xotia** rejoint l'équipe de défense du raid avec Celebi",
        teamHeading: RAID_TEAM_JOINED_HEADING,
        playerNames: { u1: 'Xotia' },
      })
    ).toJSON();

    expect(embed.title).toBe('Inscription au raid confirmée');
    expect(embed.description!.startsWith("**Xotia** rejoint l'équipe de défense du raid avec Celebi\n")).toBe(true);
    expect(embed.description).toContain(RAID_TEAM_JOINED_HEADING);
    expect(embed.description).toContain('— **Xotia**');
    expect(guild.members.fetch).toHaveBeenCalledTimes(1);
  });

  it('gère une équipe vide', async () => {
    const embed = (await buildRaidTeamEmbed(makeState([]), makeGuild({}), { getIcon })).toJSON();
    expect(embed.description).toContain('Aucun défenseur inscrit');
  });

  it('reste sous 4096 caractères et signale le débordement avec 200 défenseurs', async () => {
    const defenders = Array.from({ length: 200 }, (_, i) => makeDefender(`utilisateur-numero-${i}`));
    const names = Object.fromEntries(defenders.map((d) => [d.userId, `Un pseudo assez long ${d.userId}`]));

    const embed = (await buildRaidTeamEmbed(makeState(defenders), makeGuild(names), { getIcon })).toJSON();

    expect(embed.description!.length).toBeLessThanOrEqual(4096);
    expect(embed.description).toMatch(/… et \d+ autre\(s\)/);
    expect(embed.fields?.find((f) => f.name === 'Inscrits')?.value).toBe('200');
  });

  it('affiche « aucun raid » sans boss', async () => {
    const state = { ...makeState([]), raidPokemon: null };
    const embed = (await buildRaidTeamEmbed(state, makeGuild({}), { getIcon })).toJSON();
    expect(embed.description).toBe('Aucun raid en cours.');
  });
});
