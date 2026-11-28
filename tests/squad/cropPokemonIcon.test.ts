import { describe, expect, it } from "vitest";
import { PNG } from "pngjs";
import { cropPokemonIcon } from "../../src/scripts/cropPokemonIcon";

function makePng(width: number, height: number, opaque: [number, number][]): Buffer {
  const png = new PNG({ width, height });
  png.data.fill(0);
  for (const [x, y] of opaque) {
    const i = (y * width + x) * 4;
    png.data[i] = 200;
    png.data[i + 1] = 100;
    png.data[i + 2] = 50;
    png.data[i + 3] = 255;
  }
  return PNG.sync.write(png);
}

function alphaAt(png: PNG, x: number, y: number): number {
  return png.data[(y * png.width + x) * 4 + 3];
}

describe("cropPokemonIcon", () => {
  it("retire la marge transparente et agrandit d'un facteur entier", () => {
    // Pokémon de 4×2 px perdu dans une icône 68×56.
    const opaque: [number, number][] = [];
    for (let x = 30; x < 34; x++) for (let y = 40; y < 42; y++) opaque.push([x, y]);

    const out = PNG.sync.read(cropPokemonIcon(makePng(68, 56, opaque), 96));

    // Carré de côté 4, facteur 24 → 96×96.
    expect(out.width).toBe(96);
    expect(out.height).toBe(96);
    // Contenu 4×2 centré verticalement : lignes 1 et 2 du carré 4×4 opaques.
    expect(alphaAt(out, 0, 0)).toBe(0);
    expect(alphaAt(out, 0, 24)).toBe(255);
    expect(alphaAt(out, 95, 71)).toBe(255);
    expect(alphaAt(out, 95, 72)).toBe(0);
  });

  it("garde les couleurs d'origine (agrandissement au plus proche voisin)", () => {
    const out = PNG.sync.read(cropPokemonIcon(makePng(10, 10, [[5, 5]]), 96));
    expect([...out.data.subarray(0, 4)]).toEqual([200, 100, 50, 255]);
  });

  it("ne réduit jamais une icône déjà plus grande que la cible", () => {
    const opaque: [number, number][] = [[0, 0], [119, 119]];
    const out = PNG.sync.read(cropPokemonIcon(makePng(120, 120, opaque), 96));
    expect(out.width).toBe(120);
  });

  it("renvoie telle quelle une image entièrement transparente", () => {
    const input = makePng(8, 8, []);
    expect(cropPokemonIcon(input)).toBe(input);
  });
});
