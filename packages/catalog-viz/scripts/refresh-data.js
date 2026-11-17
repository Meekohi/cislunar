import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const dir = new URL('../public/data/', import.meta.url);
await mkdir(dir, { recursive: true });
async function save(name, value) {
  const file = new URL(name, dir), temp = new URL(`${name}.tmp`, dir);
  await writeFile(temp, JSON.stringify(value)); await rename(temp, file);
}
async function fetchText(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`${response.status} from ${url}; stopped without retry`);
  return response.text();
}
let catalog;
try { catalog = JSON.parse(await readFile(new URL('catalog.json', dir), 'utf8')); } catch { /* first download */ }
if (!catalog || Date.now() - Date.parse(catalog.fetchedAt) >= 7_200_000) {
  const source = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=JSON';
  const raw = await fetchText(source), records = JSON.parse(raw);
  if (!Array.isArray(records) || !records.length || !records.every(r => r.NORAD_CAT_ID && r.EPOCH)) throw new Error('Invalid GP response');
  catalog = { schemaVersion: 1, source, fetchedAt: new Date().toISOString(), sha256: createHash('sha256').update(raw).digest('hex'), records };
  await save('catalog.json', catalog);
} else console.log('Keeping cached GP catalog: minimum refresh interval is two hours.');

const day = 86_400_000, midnight = Math.floor(Date.parse(catalog.fetchedAt) / day) * day;
// Start a month back so launches cached in launches.json (which reaches 30 days before
// this window) can be replayed from liftoff.
const start = new Date(midnight - 33 * day).toISOString().slice(0, 10);
const stop = new Date(midnight + 29 * day).toISOString().slice(0, 10);
let cached;
try { cached = JSON.parse(await readFile(new URL('ephemerides.json', dir), 'utf8')); } catch { /* first download */ }
if (cached?.start === start && cached?.stop === stop && cached.bodies.tess) {
  console.log(`Keeping Horizons cache ${start} to ${stop}.`);
} else {
  const bodies = cached?.start === start && cached?.stop === stop ? cached.bodies : {};
  for (const [name, id, step] of [['moon', '301', '1 h'], ['sun', '10', '1 h'], ['lro', '-85', '2 m'], ['tess', '-95', '15 m']]) {
    if (bodies[name]) continue;
    const params = new URLSearchParams({ format: 'json', COMMAND: `'${id}'`, CENTER: "'500@399'", MAKE_EPHEM: 'YES',
      EPHEM_TYPE: 'VECTORS', REF_PLANE: 'FRAME', REF_SYSTEM: 'ICRF', VEC_TABLE: '2', VEC_CORR: 'NONE',
      OUT_UNITS: 'KM-S', CSV_FORMAT: 'YES', TIME_TYPE: 'UT', START_TIME: `'${start}'`, STOP_TIME: `'${stop}'`, STEP_SIZE: `'${step}'` });
    const source = `https://ssd.jpl.nasa.gov/api/horizons.api?${params}`;
    const response = JSON.parse(await fetchText(source));
    const raw = response.result;
    if (!raw?.includes('$$SOE') || !raw.includes('JDU')) throw new Error(`${name}: ${response.error ?? raw ?? 'No vector output'}`);
    const [header, rest] = raw.split('$$SOE'), [csv, footer] = rest.split('$$EOE');
    const samples = csv.trim().split('\n').map(line => {
      const values = line.split(',').map(x => x.trim());
      return [Math.round((Number(values[0]) - 2440587.5) * day), ...values.slice(2, 8).map(Number)];
    });
    if (samples.length < 2 || samples.some(s => s.length !== 7 || !s.every(Number.isFinite))) throw new Error(`Malformed ${name} vectors`);
    bodies[name] = { id, source, fetchedAt: new Date().toISOString(), step, frame: 'ICRF', center: 'Earth', timeScale: 'UTC', units: 'km, km/s', header, footer, samples };
    console.log(`${name}: ${samples.length} states, ${start} to ${stop}`);
  }
  await save('ephemerides.json', { schemaVersion: 1, start, stop, bodies });
}
await import('./refresh-missions.js');
await import('./refresh-launches.js');
console.log(`${catalog.records.length} active catalog objects. Rebuild a production viewer to publish updated data.`);
