/**
 * Deterministic pseudo random generator.
 *
 * The server keeps a crypto seeded generator for live matches; tests use a
 * fixed seed so spread / pellet patterns are reproducible.
 */

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Uniform sample in the unit disc (radius in [0,1]). */
export function sampleDisc(rng: Rng): { x: number; y: number } {
  const r = Math.sqrt(rng());
  const theta = rng() * Math.PI * 2;
  return { x: r * Math.cos(theta), y: r * Math.sin(theta) };
}
