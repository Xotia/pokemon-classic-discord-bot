/**
 * Maillon d'une chaîne d'évolution PokéAPI (`evolution-chain/<id>`, champ
 * `chain`). Seuls les champs utiles au calcul du stade sont typés.
 */
export interface EvolutionChainLink {
  species: { name: string };
  evolves_to: EvolutionChainLink[];
}

/**
 * Stade d'évolution d'une espèce dans sa chaîne : 1 pour la base (bébés
 * compris : Pichu 1, Pikachu 2, Raichu 3), 2 pour la première évolution,
 * 3 pour la deuxième. Les branches (Évoli, Têtarte...) donnent le même stade
 * à toutes les évolutions d'un même niveau.
 *
 * Renvoie `null` si l'espèce n'est pas dans la chaîne.
 */
export function computeEvolutionStage(
  chain: EvolutionChainLink,
  speciesName: string,
): number | null {
  const walk = (link: EvolutionChainLink, depth: number): number | null => {
    if (link.species.name === speciesName) return depth;
    for (const next of link.evolves_to) {
      const found = walk(next, depth + 1);
      if (found !== null) return found;
    }
    return null;
  };
  return walk(chain, 1);
}
