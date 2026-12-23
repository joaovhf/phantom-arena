// Deterministic RNG (mulberry32) so every match can be replayed from its seed.
export function makeRng(seed = 1) {
  let a = (seed >>> 0) || 0x9e3779b9;
  const r = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.int = (n) => Math.floor(r() * n);
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  r.gauss = () => Math.sqrt(-2 * Math.log(1 - r() + 1e-12)) * Math.cos(6.283185307 * r());
  return r;
}
