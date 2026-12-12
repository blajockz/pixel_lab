/**
 * Deterministic seeded gallery ordering so every voter sees a fair, unbiased
 * order while staying stable across page refreshes and category filters.
 */

function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Returns a deterministically shuffled copy of `items` for a given voter `seed`. */
export function shuffleForVoter<T extends { id: string }>(items: readonly T[], seed: string): T[] {
  if (items.length <= 1) return [...items];
  // Sort by id first so the output depends only on the set of entries + seed, not input order.
  const copy = [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const rand = mulberry32(fnv1a(seed || "pixel-lab"));
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
