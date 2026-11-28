import { PNG } from "pngjs";

/** Côté visé de l'icône finale : Discord la réduit ensuite à la taille d'un emoji. */
export const ICON_TARGET_SIZE = 96;

/**
 * Rogne la marge transparente d'une icône de Pokémon, la recentre dans un carré
 * et l'agrandit au plus proche voisin (pixel art net). Sans ce rognage, Discord
 * réduit toute l'image (68×56 dont beaucoup de vide) à ~22 px et un petit
 * Pokémon comme Phogleur devient illisible.
 *
 * Une image entièrement transparente est renvoyée telle quelle.
 */
export function cropPokemonIcon(input: Buffer, targetSize: number = ICON_TARGET_SIZE): Buffer {
  const source = PNG.sync.read(input);
  const { width, height, data } = source;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < 0) return input;

  const cropWidth = maxX - minX + 1;
  const cropHeight = maxY - minY + 1;
  const side = Math.max(cropWidth, cropHeight);
  // Facteur entier : un agrandissement fractionnaire déformerait les pixels.
  const scale = Math.max(1, Math.floor(targetSize / side));
  const outputSide = side * scale;
  const offsetX = Math.floor((side - cropWidth) / 2);
  const offsetY = Math.floor((side - cropHeight) / 2);

  const output = new PNG({ width: outputSide, height: outputSide });
  output.data.fill(0);

  for (let y = 0; y < cropHeight; y++) {
    for (let x = 0; x < cropWidth; x++) {
      const from = ((minY + y) * width + (minX + x)) * 4;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const outX = (offsetX + x) * scale + dx;
          const outY = (offsetY + y) * scale + dy;
          const to = (outY * outputSide + outX) * 4;
          data.copy(output.data, to, from, from + 4);
        }
      }
    }
  }

  return PNG.sync.write(output);
}
