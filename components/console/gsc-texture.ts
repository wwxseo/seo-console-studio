// A fixed screen-space halftone grid samples a moving field. Only the ink moves.
export const textureFPS = 20;
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export function inkGrid(width: number, height: number, pixelRatio: number, seed: number) {
  const pitch = Math.max(2, Math.round(2 * pixelRatio));
  const cells = [];
  for (let j = 0; j * pitch < height; j++) {
    for (let i = 0; i * pitch < width; i++) {
      const x = i * pitch, y = j * pitch;
      const u = x / pixelRatio, v = y / pixelRatio;
      const noise = Math.sin(i * 17.19 + j * 7.31 + seed) * 15337.3;
      const level = (bayer[(j % 4) * 4 + i % 4] + 0.5) / 16;
      cells.push({
        x, y,
        size: Math.max(1, Math.round(pitch * .75)),
        threshold: .77 * level + .23 * (noise - Math.floor(noise)),
        a: .092 * u + .034 * v + seed,
        b: .041 * u - .121 * v + 2.1 * seed,
        c: .173 * u + .092 * v - seed,
        warp: Math.sin(.062 * u + .15 * v + seed),
      });
    }
  }
  return cells;
}

export function inkTone(cell: ReturnType<typeof inkGrid>[number], time: number) {
  const { a, b, c, warp, threshold } = cell;
  const wave = .43 * Math.sin(a - .78 * time + .8 * warp)
    + .31 * Math.sin(b + .51 * time) + .26 * Math.cos(c - 1.04 * time + warp);
  // Keep the lattice still; feather the thresholds to avoid flickering pixels.
  const contrast = 1.32 * (threshold - .5) + .76 * wave;
  return Math.sign(contrast) * Math.max(0, Math.min(1, (Math.abs(contrast) - .34) * 3.6));
}
