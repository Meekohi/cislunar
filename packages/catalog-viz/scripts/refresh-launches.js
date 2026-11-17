// Launch schedule + recently launched objects for the catalog viewer.
//
//   node scripts/refresh-launches.js [--responses DIR]
//
// --responses replays previously downloaded raw responses (launchLibrary.json,
// recentGP.json, satcat.json, supplemental.json) found in DIR; missing ones are fetched. Use it to
// rebuild launches.json without re-downloading CelesTrak data inside its
// two-hour minimum interval. File modification times become fetch times.
import { readFile, writeFile, rename, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { parseLaunchList, mergeLaunches, launchTimes, supplementalForLaunches, designatorPrefix } from '@cislunar/catalog';

const DAY = 86_400_000, MIN_INTERVAL = 7_200_000, USER_AGENT = 'cislunar-catalog-viewer/0.1';
const directory = new URL('../public/data/', import.meta.url);
const flag = process.argv.indexOf('--responses'), responses = flag > 0 ? process.argv[flag + 1] : null;
const { start, stop } = JSON.parse(await readFile(new URL('ephemerides.json', directory), 'utf8'));
// Include a month before ephemeris coverage so objects launched then are still grouped.
const window = { start: new Date(Date.parse(start) - 30 * DAY).toISOString(), stop: new Date(Date.parse(stop) + DAY).toISOString() };
const file = new URL('launches.json', directory);
let cached;
try { cached = JSON.parse(await readFile(file, 'utf8')); } catch { /* first download */ }
if (!responses && cached?.window?.start === window.start && cached?.window?.stop === window.stop && Date.now() - Date.parse(cached.fetchedAt) < MIN_INTERVAL) {
  console.log('Keeping cached launches: minimum refresh interval is two hours.');
} else {
  async function get(key, url) {
    const path = responses && `${responses}/${key}.json`;
    if (path && await stat(path).catch(() => null)) {
      return { url, raw: await readFile(path, 'utf8'), fetchedAt: (await stat(path)).mtime.toISOString(), replayed: true };
    }
    const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`${response.status} from ${url}; stopped without retry`);
    return { url, raw: await response.text(), fetchedAt: new Date().toISOString() };
  }
  const provenance = ({ url, raw, fetchedAt, replayed }, extra) => ({ url, fetchedAt, sha256: createHash('sha256').update(raw).digest('hex'), ...(replayed ? { replayedFromLocalFile: true } : {}), ...extra });

  // Launch Library 2: one windowed, chronological query, following at most three extra pages.
  // detailed mode adds post-liftoff timelines (real SECO and deployment times) in the same single request.
  const params = new URLSearchParams({ format: 'json', mode: 'detailed', limit: '100', ordering: 'net', net__gte: window.start, net__lte: window.stop });
  let next = `https://ll.thespacedevs.com/2.3.0/launches/?${params}`, launches = [], rejected = [], pages = [];
  for (let page = 0; next && page < 4; page++) {
    const result = await get(page ? `launchLibrary-${page}` : 'launchLibrary', next), body = JSON.parse(result.raw);
    const parsed = parseLaunchList(body);
    launches = mergeLaunches(launches, parsed.launches); rejected.push(...parsed.rejected);
    pages.push(provenance(result, { count: body.count }));
    next = result.replayed ? null : body.next;
  }
  if (next) throw new Error('Launch Library returned more than 400 launches for this window; narrow the window');
  if (!launches.length) throw new Error('Launch Library returned no launches for the window');

  // CelesTrak: objects launched in the last 30 days, their SATCAT entries, and
  // SpaceX-supplied Starlink elements (used only where no official GP exists yet).
  const isGP = records => Array.isArray(records) && records.every(r => r.NORAD_CAT_ID && r.EPOCH && r.OBJECT_ID && r.MEAN_MOTION !== undefined);
  const recent = await get('recentGP', 'https://celestrak.org/NORAD/elements/gp.php?GROUP=last-30-days&FORMAT=JSON'), recentRecords = JSON.parse(recent.raw);
  if (!isGP(recentRecords) || !recentRecords.length) throw new Error('Invalid last-30-days GP response');
  const satcatResult = await get('satcat', 'https://celestrak.org/satcat/records.php?GROUP=last-30-days&FORMAT=JSON'), satcatRecords = JSON.parse(satcatResult.raw);
  if (!Array.isArray(satcatRecords) || !satcatRecords.every(r => r.OBJECT_ID && r.OBJECT_TYPE)) throw new Error('Invalid SATCAT response');
  const sup = await get('supplemental', 'https://celestrak.org/NORAD/elements/supplemental/sup-gp.php?FILE=starlink&FORMAT=JSON'), supRecords = JSON.parse(sup.raw);
  if (!isGP(supRecords)) throw new Error('Invalid supplemental GP response');

  let active = [];
  try { active = JSON.parse(await readFile(new URL('catalog.json', directory), 'utf8')).records; } catch { /* no active snapshot */ }
  const prefixes = new Set(launches.filter(l => l.designator).map(l => l.designator));
  const supplementalRecords = supplementalForLaunches(prefixes, [...active, ...recentRecords], supRecords);
  const satcat = Object.fromEntries(satcatRecords.map(r => [r.OBJECT_ID, { type: r.OBJECT_TYPE, launchDate: r.LAUNCH_DATE || null, site: r.LAUNCH_SITE || null }]));

  const output = {
    schemaVersion: 1, fetchedAt: new Date().toISOString(), window,
    sources: {
      launchLibrary: { pages, license: 'The Space Devs Launch Library 2', docs: 'https://ll.thespacedevs.com/docs/' },
      recentGP: provenance(recent, { count: recentRecords.length }),
      satcat: provenance(satcatResult, { count: satcatRecords.length }),
      supplemental: provenance(sup, { count: supRecords.length, used: supplementalRecords.length,
        note: 'Operator-supplied (SpaceX) Starlink ephemerides via CelesTrak SupGP. Used only for launches with no official GP records. NORAD IDs may be temporary placeholders.' }),
    },
    launches, rejected, recentRecords, supplementalRecords, satcat,
  };
  await writeFile(new URL('launches.json.tmp', directory), JSON.stringify(output)); await rename(new URL('launches.json.tmp', directory), file);
  const flown = launchTimes(launches), grouped = new Set([...recentRecords, ...supplementalRecords].map(r => designatorPrefix(r.OBJECT_ID)));
  console.log(`${launches.length} launches (${rejected.length} rejected), ${flown.size} with designators, ${[...flown.keys()].filter(p => grouped.has(p)).length} with recent elements; ${recentRecords.length} recent GP, ${supplementalRecords.length} supplemental records.`);
}
