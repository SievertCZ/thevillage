// THE SHAPE OF A VILLAGE, NOT A COUNT OF KISSES.
//
// "How many kisses" tells you nothing. A world where everybody kisses everybody
// and a world where nobody kisses anybody are both failures, and both can post
// a respectable number. What matters is the SHAPE: most people barely know each
// other, some work together, a few are real friends, fewer are very close, a
// couple of rivalries, and only a handful of romances.
//
// That distribution is the thing to watch, because the conversation fix - the
// novelty floor - reaches every relationship in the world, not just the
// romantic ones. Before it, two people could talk every day for ninety days and
// never pass 0.06 affection: it was not the romance system that was broken, it
// was the world's whole ability to make a friend. The opposite failure is just
// as real, and this is what would show it: after ninety days the whole village
// is one large family.
//
// Run: node --no-warnings scripts/social-topology.ts [days] [seeds...]

import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { runDays } from '../src/world/tick.ts';

const DAYS = Number(process.argv[2] ?? 120);
const SEEDS = process.argv.slice(3).map(Number);
const seeds = SEEDS.length > 0 ? SEEDS : [20260827, 7, 991];

/** Where a pair sits, from the strongest thing true about them. */
function band(d: Record<string, number>): string {
  if (d.rivalry > 0.45) return 'rivals';
  if (d.desire > 0.45 && d.affection > 0.5) return 'lovers';
  if (d.affection > 0.55 && d.trust > 0.45) return 'close';
  if (d.affection > 0.3 || d.trust > 0.3) return 'friends';
  if (d.familiarity > 0.25) return 'acquainted';
  return 'strangers';
}

for (const seed of seeds) {
  const db = openDb(':memory:');
  seedVillage(db, seed, 'en', { phaseSeconds: 3600, epochMs: 0 });
  const w = new World(db);
  runDays(w, DAYS);

  const n = (t: string) => one<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM events WHERE type = ?', t)?.c ?? 0;
  const alive = one<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM characters WHERE alive = 1')?.c ?? 0;
  const total = one<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM characters')?.c ?? 0;

  // Every ordered pair that has any history at all.
  const rels = all<{ from_id: string; to_id: string; dims: string }>(
    db, 'SELECT from_id, to_id, dims FROM relationships',
  );
  const bands: Record<string, number> = {};
  const seenPair = new Set<string>();
  let oneSided = 0;
  let mutual = 0;
  for (const r of rels) {
    let d: Record<string, number> = {};
    try {
      d = JSON.parse(r.dims) as Record<string, number>;
    } catch {
      continue;
    }
    const b = band(d);
    bands[b] = (bands[b] ?? 0) + 1;

    const key = r.from_id < r.to_id ? `${r.from_id}|${r.to_id}` : `${r.to_id}|${r.from_id}`;
    if (seenPair.has(key)) continue;
    seenPair.add(key);
    const back = rels.find((x) => x.from_id === r.to_id && x.to_id === r.from_id);
    let bd: Record<string, number> = {};
    try {
      bd = back ? (JSON.parse(back.dims) as Record<string, number>) : {};
    } catch {
      /* an unreadable half simply counts as absent */
    }
    const longing = (x: Record<string, number>) => (x.desire ?? 0) > 0.35;
    if (longing(d) && longing(bd)) mutual += 1;
    else if (longing(d) || longing(bd)) oneSided += 1;
  }

  const attempts = n('Flirted') + n('Courted') + n('Kissed') + n('Intimacy') + n('LayWith');
  const refusals = n('RungRefused') + n('FlirtRebuffed') + n('KissRefused') + n('Declined') + n('CourtshipRefused');
  const bonds = all<{ kind: string; c: number }>(
    db, 'SELECT kind, COUNT(*) AS c FROM bonds GROUP BY kind',
  );

  console.log(`\n=== seed ${seed}, ${DAYS} days ===`);
  console.log(` alive ${alive}/${total}`);
  console.log(
    ' pairs  ' +
      ['strangers', 'acquainted', 'friends', 'close', 'lovers', 'rivals']
        .map((b) => `${b} ${bands[b] ?? 0}`)
        .join('  '),
  );
  console.log(` longing: mutual ${mutual}  one-sided ${oneSided}`);
  console.log(
    ` ladder: attempts ${attempts}  refusals ${refusals}  ` +
      `(${attempts + refusals > 0 ? Math.round((refusals / (attempts + refusals)) * 100) : 0}% refused)`,
  );
  console.log(
    ' rungs:  ' +
      ['Flirted', 'Courted', 'Kissed', 'LayWith', 'Intimacy'].map((t) => `${t} ${n(t)}`).join('  '),
  );
  console.log(' bonds:  ' + (bonds.map((b) => `${b.kind} ${b.c}`).join('  ') || 'none'));
  console.log(
    ` economy: bought ${n('Bought')} sold ${n('Sold')} stolen ${n('Stolen')} ` +
      `wages ${n('WagesPaid')} parish-shifts ${n('WorkedPublic')}`,
  );
}
