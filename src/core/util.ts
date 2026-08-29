// Deterministicke jadro. Ve svete se NIKDE nesmi objevit Math.random()
// ani Date.now() - jinak nejde tik prehrat a ladeni sveta s agenty se stane
// nemoznym. Vsechna nahoda tece z tohoto seedovaneho generatoru.

export type Rng = {
  next: () => number; // [0,1)
  int: (maxExclusive: number) => number;
  range: (min: number, max: number) => number;
  pick: <T>(arr: readonly T[]) => T;
  chance: (p: number) => boolean;
  shuffle: <T>(arr: T[]) => T[];
  state: () => number;
};

/** mulberry32 - maly, rychly, plne reprodukovatelny. */
export function makeRng(seed: number): Rng {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (maxExclusive: number) => Math.floor(next() * maxExclusive);
  return {
    next,
    int,
    range: (min, max) => min + next() * (max - min),
    pick: <T>(arr: readonly T[]): T => arr[int(arr.length)],
    chance: (p: number) => next() < p,
    shuffle: <T>(arr: T[]): T[] => {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = int(i + 1);
        const tmp = a[i];
        a[i] = a[j];
        a[j] = tmp;
      }
      return a;
    },
    state: () => s,
  };
}

/**
 * Deterministicke ID. Nezavisi na case ani na nahode - jen na obsahu
 * a poradovem citaci, takze dva behy se stejnym seedem daji stejna ID.
 */
export function makeIdGen(prefix: string) {
  let n = 0;
  return () => `${prefix}_${(++n).toString(36).padStart(5, '0')}`;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

/** Posun hodnoty smerem k cili s danou setrvacnosti (0 = nic, 1 = skok). */
export function approach(current: number, target: number, rate: number): number {
  return current + (target - current) * clamp01(rate);
}

export function sum(nums: number[]): number {
  let t = 0;
  for (const n of nums) t += n;
  return t;
}

export function normalize<K extends string>(rec: Record<K, number>): Record<K, number> {
  const keys = Object.keys(rec) as K[];
  const total = sum(keys.map((k) => rec[k]));
  if (total <= 0) return rec;
  const out = {} as Record<K, number>;
  for (const k of keys) out[k] = rec[k] / total;
  return out;
}

export function fmtCoin(c: number): string {
  return `${Math.round(c)} m`;
}

/** Jednoduchy vazeny vyber podle skore (softmax-lite), deterministicky pres rng. */
export function weightedPick<T>(rng: Rng, items: T[], score: (t: T) => number): T | null {
  if (items.length === 0) return null;
  const scores = items.map((i) => Math.max(0.0001, score(i)));
  const total = sum(scores);
  let r = rng.next() * total;
  for (let i = 0; i < items.length; i++) {
    r -= scores[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}
