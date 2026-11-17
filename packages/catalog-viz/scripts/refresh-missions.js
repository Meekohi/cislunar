import { readFile, writeFile, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { parseSSCLocations, unwrapSSC } from '@cislunar/catalog';

const directory = new URL('../public/data/',import.meta.url);
const { start,stop } = JSON.parse(await readFile(new URL('ephemerides.json',directory),'utf8'));
const file = new URL('missions.json',directory);
let cached;
try { cached=JSON.parse(await readFile(file,'utf8')); } catch { /* first download */ }
if (cached?.start === start && cached?.stop === stop) {
  console.log('Keeping cached ARTEMIS predictions for this date window.');
} else {
  const base='https://sscweb.gsfc.nasa.gov/WS/sscr/2/';
  async function get(url) {
    const response=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(120000)});
    if(!response.ok)throw new Error(`SSCWeb HTTP ${response.status}; stopped without retry`);
    return response.text();
  }
  const observatories=unwrapSSC(JSON.parse(await get(`${base}observatories`))).Observatory;
  const names=['artemisp1pred','artemisp2pred'];
  const availability=names.map(id=>{
    const entry=observatories.find(o=>o.Id===id);
    if(!entry || Date.parse(entry.StartTime)>Date.parse(start) || Date.parse(entry.EndTime)<Date.parse(stop)) throw new Error(`${id} does not cover the requested window`);
    return entry;
  });
  const dates=[start,stop].map(date=>date.replaceAll('-','')+'T000000Z').join(',');
  const source=`${base}locations/${names.join(',')}/${dates}/geij2000/?resolutionFactor=2`;
  const raw=await get(source), parsed=parseSSCLocations(JSON.parse(raw));
  const missions=Object.fromEntries(names.map((id,i)=>{
    const data=parsed.find(d=>d.id===id);
    if(!data || data.samples.length<2)throw new Error(`Missing ${id} trajectory`);
    return [id.replace('pred',''),{...data,name:`ARTEMIS P${i+1}`,source,fetchedAt:new Date().toISOString(),
      sha256:createHash('sha256').update(raw).digest('hex'),availability:availability[i],
      provider:'SSCWeb',trajectoryType:'long-term prediction',frame:'GEI_J_2000',center:'Earth',timeScale:'UTC',units:'km',
      interpolation:'local cubic positions; velocity is an estimated derivative',maxGapMs:180000,
      provenance:'https://sscweb.gsfc.nasa.gov/sscweb_data_provenance.html',
      sourceDescription:'ARTEMIS six-year prediction series; source navigation epoch not supplied by this response. Not reconstructed positions.',
    }];
  }));
  await writeFile(new URL('missions.json.tmp',directory),JSON.stringify({schemaVersion:1,start,stop,missions}));
  await rename(new URL('missions.json.tmp',directory),file);
  console.log(`ARTEMIS P1/P2: ${parsed.map(d=>d.samples.length).join(', ')} position samples.`);
}
