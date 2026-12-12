// Deterministic seeded randomness, so a seed always builds the same maze
// (shareable Endless seeds, reproducible screenshots, fair best times).

export function hashSeed(text) {
  let h = 2166136261 >>> 0;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function makeSeededRandom(seed) {
  let state = (typeof seed === 'number' ? seed >>> 0 : hashSeed(seed)) || 1;
  // mulberry32: tiny, fast, good enough distribution for maze carving.
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomInt(random, exclusiveMax) {
  return Math.floor(random() * exclusiveMax);
}

export function shuffled(random, items) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(random, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

// Stable per-cell variation (stone tint, cracks, moss) without storing it.
export function cellNoise(x, y, seed) {
  let h = hashSeed(seed + ':' + x + ',' + y);
  h ^= h << 13; h >>>= 0;
  h ^= h >> 17;
  h ^= h << 5; h >>>= 0;
  return h / 4294967296;
}
