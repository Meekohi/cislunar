import { mountAppNavigation } from '@cislunar/app-shell';
import { DAY, ephemeris, positionEphemeris, coveredState, launchTimes, parseLaunchList, mergeLaunches, ASCENT, launchEvents } from '@cislunar/catalog';
import { CatalogScene, COLORS, LAUNCH_MODE_COLOR } from './scene.js';
import { statusClass, countdown, shortDate, preciseNet } from './launch-format.js';
import './style.css';
import { INTERESTING_ORBITS, MISSION_CONFIG } from './presets.js';
import { EARTH_MOON_SYSTEM, getEarthMoonPreset } from '@cislunar/scenarios/earth-moon';
const CYCLER_PERIOD_S=Object.fromEntries(['earth-moon-cycler-11','earth-moon-cycler-33'].map(id=>[id,getEarthMoonPreset(id).duration*EARTH_MOON_SYSTEM.timeSeconds]));

const $=id=>document.getElementById(id), format=time=>new Date(time).toISOString().replace('T',' ').slice(0,19)+' UTC';
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
document.querySelector('#app').innerHTML=`
  <header><div class="brand"><span class="brand-symbol">◌</span><div><small>CISLUNAR / 03</small><h1>Catalog observatory</h1></div></div>
    <div class="frame-switch" role="group" aria-label="Reference frame"><button id="inertial" aria-pressed="true">Inertial</button><button id="rotating" aria-pressed="false">Rotating</button></div>
    <div class="header-note"><span class="live-dot"></span> Predicted positions · cached public data</div></header>
  <aside><div class="sidebar-intro"><small>EARTH SATELLITE CATALOG</small><div class="count"><strong id="count">—</strong><span>objects</span></div><p id="source-date">Loading CelesTrak snapshot…</p></div>
    <section><h2>Visible populations</h2><div id="groups" class="groups"></div></section>
    <section><h2>Interesting orbits</h2><p class="hint">View a preset to replace pinned paths and fit the camera.</p><div id="interesting"></div></section>
    <section id="launch-section"><div class="section-title"><h2>Launches</h2><span id="launch-count"></span></div><p class="hint">Pads appear for launches in the next 24 hours. Select a launch to show its modeled vehicle and objects; click the timeline near a tick to jump to just before T−0.</p><div id="launch-detail"></div>
      <div class="launch-tabs" role="group" aria-label="Launch list"><button data-launch-list="recent" aria-pressed="true">Recent</button><button data-launch-list="upcoming" aria-pressed="false">Upcoming</button></div><div id="launch-list" class="launch-list"></div>
      <label class="check"><input id="live-schedule" type="checkbox">Live schedule updates<span class="badge">LL2 · every 15 min</span></label><p id="schedule-status" class="hint"></p></section>
    <section><div class="section-title"><h2>Pinned paths</h2><span id="pin-count">0 / 8</span></div><p class="hint">Pin a satellite to show its path. Click a dot or search below.</p><div id="pinned"></div>
      <p id="path-note" class="hint"></p><div class="legend"><span><i class="past"></i>Earlier prediction</span><span><i class="future"></i>Forecast</span><span><i class="launch-mode"></i>Launch mode</span></div></section>
    <section><label class="search-label" for="search">Find a satellite</label><input id="search" type="search" placeholder="Name or NORAD ID…" autocomplete="off"><p id="search-count" class="hint"></p><div id="results" class="results"></div></section>
    <section><h2>Mission trajectories & references</h2><div id="missions"></div><label class="check"><input id="lagrange" type="checkbox" checked>L1–L5 <span class="badge">approximate</span></label><label class="check"><input id="moon-orbit" type="checkbox" checked>Moon orbit reference</label></section>
    <details><summary>Add a test spacecraft</summary><div class="launch-tabs" role="group" aria-label="Test spacecraft type"><button type="button" data-craft="circular" aria-pressed="true">Earth orbit</button><button type="button" data-craft="cycler" aria-pressed="false">Cycler</button></div>
      <form id="cycler-form" hidden><p class="hint">An Earth–Moon cycler from Orbit Lab (idealized circular three-body model), corrected into a continuous trajectory of the dated Earth–Moon–Sun model by multiple shooting, starting at the current clock time. If no fully ballistic solution is found, the fewest burns needed are reported.</p>
      <div class="fields"><label class="field">Cycler<select id="cycler-id"><option value="earth-moon-cycler-11">(1,1) · 44.7 d</option><option value="earth-moon-cycler-33">(3,3) · 84.7 d</option></select></label><label class="field">Cycles<input id="cycler-cycles" type="number" min="0.25" max="4" step="0.25" value="1" required></label></div>
      <button id="run-cycler" type="submit">Correct in real ephemeris</button><p id="cycler-status" class="hint"></p></form>
      <div id="circular-craft"><p class="hint">Circular Earth seed in J2000 axes. Numerically propagated with Earth, Moon and Sun point masses; no drag or J2.</p><form id="custom-form"><div class="fields"><label class="field">Altitude · km<input id="altitude" type="number" min="150" max="100000" value="400" required></label><label class="field">Inclination · °<input id="inclination" type="number" min="0" max="180" step="0.1" value="51.6" required></label></div><button id="add-custom" type="submit">Propagate 24 hours</button></form></div><button id="remove-custom" type="button" hidden>Remove test spacecraft</button><p id="custom-status" class="hint"></p></details>
    <details><summary>Data & accuracy</summary><p>SGP4 predictions from CelesTrak GP elements, aligned to J2000-like axes. Positions are not live telemetry. Age beyond 7 days is flagged, not an accuracy guarantee.</p><p>Moon, Sun, LRO and TESS use cached JPL Horizons ICRF vectors. ARTEMIS P1/P2 use SSCWeb long-term predictions in J2000 axes, with velocities estimated from positions. These are not reconstructed current orbits. The rotating view follows the actual Moon; Lagrange markers are instantaneous circular-model approximations.</p><p>Launch schedule and pads from The Space Devs Launch Library 2; objects are grouped by international designator. Recently launched objects come from CelesTrak's last-30-days GP group, or, where no official elements exist yet, SpaceX-supplied Starlink ephemerides (CelesTrak SupGP, temporary IDs). Objects are hidden before their launch; positions soon after liftoff extrapolate the earliest available elements and are not ascent tracking.</p><p id="launch-provenance"></p><p id="coverage"></p><p>Catalog refresh: <code>npm run data:refresh:catalog</code></p><a href="https://celestrak.org/NORAD/documentation/gp-data-formats.php" target="_blank" rel="noreferrer">CelesTrak GP documentation ↗</a><br><a href="https://ssd.jpl.nasa.gov/horizons/manual.html" target="_blank" rel="noreferrer">JPL Horizons documentation ↗</a><br><a href="https://ll.thespacedevs.com/docs/" target="_blank" rel="noreferrer">Launch Library 2 documentation ↗</a></details>
    <button id="export" class="export">Export pinned states & sources ↓</button>
  </aside>
  <main><div class="toolbar"><div class="camera-buttons" role="group" aria-label="Camera"><button data-fit="earth">Earth</button><button data-fit="geo">GEO</button><button data-fit="moon">Moon</button><button data-fit="system">System</button><button id="xy">XY</button></div><div class="path-group"><span class="path-label">Path ±</span><div id="horizon" class="camera-buttons" role="group" aria-label="Path window each side" data-value="86400"><button data-horizon="600" aria-pressed="false">10m</button><button data-horizon="3600" aria-pressed="false">1h</button><button data-horizon="21600" aria-pressed="false">6h</button><button data-horizon="86400" aria-pressed="true">24h</button><button data-horizon="259200" aria-pressed="false">3d</button><button data-horizon="604800" aria-pressed="false">7d</button><button data-horizon="1209600" aria-pressed="false">14d</button></div></div><span id="frame-caption">Earth-centered · J2000-like axes</span></div>
    <div id="viewport"><div id="loading">Loading dated ephemerides and satellite elements…</div><div class="view-help">Drag body or orbital plane to rotate · right-drag to pan · scroll to zoom at cursor</div></div>
    <div id="timeline" class="timeline" title="Click to jump to a UTC time"><div class="timeline-track"></div><div id="timeline-ticks"></div><div id="timeline-cursor" class="timeline-cursor"></div></div>
    <div class="transport"><button id="play" class="primary" disabled>Pause</button><label>Rate<select id="rate"><option value="1">1× real time</option><option value="10">10×</option><option value="60">60×</option><option value="300">300×</option><option value="1000">1,000×</option></select></label><div class="clock"><strong id="clock">—</strong><span id="clock-status">Preparing propagation worker</span></div><button id="snapshot">Snapshot epoch</button><button id="now">Now</button></div>
    <div class="date-row"><label for="epoch">Jump to UTC</label><input id="epoch" type="datetime-local" step="1"><button id="jump">Go</button><span id="performance"></span></div>
    <div id="message" role="status" aria-live="polite"></div><footer><span id="health">Loading…</span><span>Markers enlarged · bodies to scale</span></footer>
  </main>`;

mountAppNavigation('catalog');
let scene,worker,snapshot,ephemerides,moon,sun,lro,missionData,objects=[],indexById,ready=false,playing=true,time=0,speed=1,horizon=86_400_000;
let pair=null,nextPair=null,batchPending=false,batchRequest=0,pathsRequest=0,pathsPending=false,lastPaths=-Infinity,pathRefreshAfter=horizon*.2;
let custom=null,customSeries=null,referenceSeries=null,lastUI=0,frameCount=0,fps=0,previousFrame=performance.now();
const missions=new Map();
let launchData=null,launches=[],launchIndex=new Map(),objectsByPrefix=new Map(),recordSource=new Map(),allRecords=[],selectedLaunch=null,launchListMode='recent',launchListKey='',scheduleTimer=null,ascent=null,ascentSeries=null,ascentRequest=0,eventsOpen=false,deployments={},releaseInfo=null;
const pins=new Set(),groups=new Set(['LEO','MEO','GEO','HEO']);
function message(text){$('message').textContent=text;}
function span(){return Math.min(120,Math.max(10,speed*.7))*1000;}
function requestBatch(at){batchPending=true;worker.postMessage({type:'batch',request:++batchRequest,time:at,span:Math.min(span(),moon.end-at)});}
function setHorizon(seconds){
  horizon=seconds*1000;$('horizon').dataset.value=String(seconds);
  for(const button of $('horizon').querySelectorAll('[data-horizon]'))button.setAttribute('aria-pressed',String(Number(button.dataset.horizon)===seconds));
}
function requestPaths(){if(!ready||pathsPending)return;pathsPending=true;lastPaths=time;worker.postMessage({type:'paths',request:++pathsRequest,ids:[...pins],time,horizon});}
function invalidatePaths(){lastPaths=-Infinity;pathsRequest++;requestPaths();}
function setPlaying(value){playing=value;$('play').textContent=playing?'Pause':'Play';}
function seek(at){
  if(!Number.isFinite(at)||at<moon.start||at>=moon.end){message(`Choose a UTC time from ${format(moon.start)} to before ${format(moon.end)}.`);return;}
  time=at;pair=null;nextPair=null;scene.pair=null;scene.cloud.visible=false;
  requestBatch(time);invalidatePaths();invalidateMissionPaths();message('');updateUI();updatePads();
}
function renderGroups(){
  $('groups').innerHTML=['LEO','MEO','GEO','HEO'].map(group=>`<label class="group"><input type="checkbox" value="${group}" checked><i style="background:${COLORS[group]}"></i><strong>${group}</strong><span>${objects.filter(o=>o.group===group).length.toLocaleString()}</span></label>`).join('');
  $('groups').onchange=event=>{event.target.checked?groups.add(event.target.value):groups.delete(event.target.value);scene.filter(groups);renderResults();updateUI();};
}
function renderResults(){
  const query=$('search').value.trim().toLowerCase(),matches=objects.filter(o=>groups.has(o.group)&&(!query||o.name.toLowerCase().includes(query)||o.id.includes(query)||o.designator?.includes(query)));
  $('search-count').textContent=`${matches.length.toLocaleString()} matches${matches.length>60?' · showing first 60':''}`;
  $('results').innerHTML=matches.slice(0,60).map(o=>`<label class="result"><input type="checkbox" value="${o.id}" ${pins.has(o.id)?'checked':''}><span><strong>${escape(o.name)}</strong><small>${o.id} · ${o.group}${o.designator?` · ${o.designator}`:''}${recordSource.get(o.id)==='supplemental'?' · SpaceX SupGP':''}</small></span></label>`).join('');
}
function renderPins(){
  $('pin-count').textContent=`${pins.size} / 8`;
  $('pinned').innerHTML=[...pins].map(id=>{const o=objects[indexById.get(id)],age=(time-o.epoch)/DAY;return `<div class="pin"><div><strong>${escape(o.name)}</strong><small>${o.id} · ${o.group}${recordSource.get(o.id)==='supplemental'?' · SpaceX SupGP':''}${o.launch&&time<o.launch?' · NOT YET LAUNCHED':''} · ${age<0?'epoch ahead':'element age'} ${Math.abs(age).toFixed(1)} d${Math.abs(age)>7?' · STALE':''}</small><small>Epoch ${format(o.epoch)}</small></div><button data-remove="${id}" aria-label="Unpin ${escape(o.name)}">×</button></div>`;}).join('')||'<p class="hint">No satellite paths pinned.</p>';
}
function togglePin(id,enabled){
  if(enabled&&pins.size>=8&&!pins.has(id)){message('Up to eight detailed paths can be pinned at once.');renderResults();return;}
  enabled?pins.add(id):pins.delete(id);if(!enabled)scene.removeTrack(id);
  renderPins();renderResults();invalidatePaths();message('');
}
function invalidateMissionPaths(){for(const mission of missions.values())mission.lastPath=-Infinity;}
function setMissionEnabled(id,enabled){
  const mission=missions.get(id);if(!mission)return;
  mission.enabled=enabled;$(id).checked=enabled;mission.lastPath=-Infinity;
  if(!enabled)scene.removeTrack(id);
}
function missionPath(){
  for(const mission of missions.values()){
    if(!mission.enabled)continue;
    const {id,provider}=mission;
    // Retain the source cadence and bound the path length for short lunar orbits.
    const halfWindow=Math.min(horizon,8192*mission.step/2);
    if(Math.abs(time-mission.lastPath)<halfWindow*.2&&scene.tracks.has(id))continue;
    mission.lastPath=time;
    const start=Math.max(provider.start,moon.start,time-halfWindow),end=Math.min(provider.end,moon.end,time+halfWindow),samples=[];
    if(end<=start){scene.removeTrack(id);continue;}
    const count=Math.ceil((end-start)/mission.step);
    for(let i=0;i<=count;i++){const t=start+(end-start)*i/count;samples.push([t,provider.stateAt(t)]);}
    scene.setTrack(id,`${mission.name} · predicted`,samples,mission.color);
  }
}
function showPreset(id){
  const preset=INTERESTING_ORBITS.find(p=>p.id===id);if(!preset||!ready)return;
  for(const pin of pins)scene.removeTrack(pin);pins.clear();
  for(const id of preset.satellites)if(indexById.has(id))pins.add(id);
  for(const id of missions.keys())setMissionEnabled(id,preset.missions.includes(id));
  setHorizon(preset.horizon);
  renderPins();renderResults();invalidatePaths();invalidateMissionPaths();missionPath();scene.fit(preset.camera);
  $('path-note').textContent='Paths are clipped to source coverage; short-period paths use a shorter window to preserve detail.';
  const missing=preset.satellites.filter(id=>!indexById.has(id)).length+preset.missions.filter(id=>!missions.has(id)).length;
  message(missing?`${missing} preset objects are unavailable in this snapshot.`:`${preset.name} selected. ${preset.id==='mms'||preset.id==='proba3'?'Catalog elements show the overall orbits; precise formation geometry needs mission ephemerides.':''}`);
  updateUI();
}
function states(){
  const values=new Map();for(const id of pins)values.set(id,scene.state(indexById.get(id),time));
  for(const [id,mission] of missions)if(mission.enabled)values.set(id,coveredState(mission.provider,time));
  if(customSeries&&time>=customSeries.start&&time<=customSeries.end)values.set('custom',customSeries.stateAt(time));
  if(referenceSeries&&time>=referenceSeries.start&&time<=referenceSeries.end)values.set('cycler-ref',referenceSeries.stateAt(time));
  if(ascentSeries&&time>=ascentSeries.start&&time<=ascentSeries.end)values.set('ascent',ascentSeries.stateAt(time));
  return values;
}
function updateUI(){
  $('clock').textContent=format(time);
  if(document.activeElement!==$('epoch'))$('epoch').value=new Date(time).toISOString().slice(0,19);
  const valid=pair?objects.reduce((sum,o,i)=>sum+(groups.has(o.group)&&pair.a.valid[i]&&pair.b.valid[i]?1:0),0):0;
  $('count').textContent=valid.toLocaleString();
  $('health').textContent=`${valid.toLocaleString()} visible · ${pair?.a.failures??0} propagation failures · ${pair?.a.stale??0} elements >7 days from epoch${pair?.a.prelaunch?` · ${pair.a.prelaunch} not yet launched`:''}`;
  $('performance').textContent=pair?`${fps?Math.round(fps):'—'} fps · ${pair.ms.toFixed(0)} ms / catalog batch`:'';
  $('clock-status').textContent=!pair?'Preparing epoch…':!playing?'Paused':time>=pair.b.time-1&&!nextPair?'Waiting for propagation…':'Continuous playback · SGP4';
  for(const [id,mission] of missions){const p=mission.provider;$(id+'-status').textContent=`${mission.description} · ${time<p.start||time>p.end?'outside coverage':!coveredState(p,time)?'data gap':'covered'} · ${new Date(p.start).toISOString().slice(0,10)}–${new Date(p.end).toISOString().slice(0,10)}`;}
  if(customSeries)$('custom-status').innerHTML=custom?.kind==='cycler'?cyclerSummary():`Test craft · ${time<customSeries.start?'before launch':time>customSeries.end?'outside computed coverage':'numerical propagation'} · through ${format(customSeries.end)}`;
  renderPins();renderLaunches();
}

// Real LL2 event times where available; otherwise telemetry-median insertion and deployment at insertion.
function launchPlan(launch){
  const events=launchEvents(launch),insertion=events.insertion??ASCENT.seconds,deployStart=events.deployStart??insertion,deployEnd=events.deployEnd??deployStart;
  return {events,insertion,deployStart,deployEnd,coastSeconds:Math.max(600,deployEnd+600-insertion)};
}
const clock=seconds=>{const h=Math.floor(seconds/3600),m=Math.floor(seconds/60)%60,s=Math.round(seconds%60);return `T+${h?`${h}:`:''}${String(m).padStart(h?2:1,'0')}:${String(s).padStart(2,'0')}`;};
// Rockets (catalogued rocket bodies) get altitude/speed labels; satellites show just their names.
function isRocket(id){const o=objects[indexById.get(id)];return launchData?.satcat?.[o?.record?.OBJECT_ID]?.type==='R/B'||/ R\/B$/.test(o?.name??'');}
function launchObjects(launch){return launch?.designator?objectsByPrefix.get(launch.designator)??[]:[];}
function selectLaunch(id,{jump=false}={}){
  const launch=launches.find(l=>l.id===id)??null;
  selectedLaunch=launch&&selectedLaunch?.id===launch.id&&!jump?null:launch;
  scene.highlightLaunch(selectedLaunch?.designator&&launchIndex.has(selectedLaunch.designator)?launchIndex.get(selectedLaunch.designator):-1);
  ascentRequest++;ascent=ascentSeries=null;deployments={};releaseInfo=null;scene.removeTrack('ascent');
  if(selectedLaunch&&launchObjects(selectedLaunch).length){
    const plan=launchPlan(selectedLaunch),stageIds=launchObjects(selectedLaunch).filter(i=>launchData?.satcat?.[objects[i].record?.OBJECT_ID]?.type==='R/B').map(i=>objects[i].id);
    worker.postMessage({type:'ascent',request:ascentRequest,designator:selectedLaunch.designator,launch:selectedLaunch,events:plan.events,
      coastSeconds:plan.events.deployEnd!==null?plan.coastSeconds:undefined,stageIds});
    // Rocket bodies are shown as labelled rockets alongside the modeled vehicle.
    for(const id of stageIds)if(pins.size<8)pins.add(id);renderPins();renderResults();invalidatePaths();
  }
  if(selectedLaunch&&jump){
    const target=selectedLaunch.net-5*60000;
    if(target>=moon.start&&target<moon.end){seek(target);scene.fit('earth');}
    else message(`${selectedLaunch.name} is outside the cached ephemeris coverage; its objects are highlighted at the current time.`);
  }
  launchListKey='';renderLaunches();updatePads();
}
function launchDetail(launch){
  const members=launchObjects(launch),now=time,types={};
  for(const index of members){const type=launchData?.satcat?.[objects[index].record?.OBJECT_ID]?.type??(recordSource.get(objects[index].id)==='supplemental'?'PAY':'?');types[type]=(types[type]??0)+1;}
  const supplemental=members.some(i=>recordSource.get(objects[i].id)==='supplemental');
  const earliest=members.length?Math.min(...members.map(i=>objects[i].epoch)):null;
  const typeText=Object.entries(types).map(([t,n])=>`${n} ${{PAY:'payload','R/B':'rocket body',DEB:'debris','?':'uncatalogued type'}[t]??t}${n>1&&t!=='DEB'&&t!=='?'?'s':''}`).join(', ');
  const objectsText=members.length?`${members.length} tracked objects${typeText?` (${typeText})`:''}${supplemental?' · SpaceX-supplied elements, temporary IDs':''}`:
    !launch.flown?'Not launched yet. Objects appear after a data refresh once elements are published.':
    launch.status==='Failure'?'No objects reached orbit.':launch.designator?'No public elements in this snapshot (possibly classified, or not yet published).':'No international designator assigned yet.';
  const inCoverage=launch.net-5*60000>=moon.start&&launch.net<moon.end;
  return `<div class="launch-card s-${statusClass(launch.status)}"><div class="launch-head"><span class="status-dot"></span><strong>${escape(launch.name)}</strong><button data-launch-clear aria-label="Clear launch selection">×</button></div>
    <small>${escape(launch.statusName)}${launch.failReason?` · ${escape(launch.failReason)}`:''}</small>
    <dl><dt>NET</dt><dd>${shortDate(launch)}${preciseNet(launch)?` · <span class="tabular">${countdown(now-launch.net)}</span>`:launch.netPrecision?` · precision ${escape(launch.netPrecision.toLowerCase())}`:''}</dd>
    <dt>Vehicle</dt><dd>${escape(launch.rocket??'—')}${launch.provider?` · ${escape(launch.provider)}`:''}</dd>
    <dt>Pad</dt><dd>${escape(launch.pad.name??'—')}${launch.pad.location?` · ${escape(launch.pad.location)}`:''}</dd>
    ${launch.mission?.orbit?`<dt>Target</dt><dd>${escape(launch.mission.orbit)}${launch.mission.type?` · ${escape(launch.mission.type)}`:''}</dd>`:''}
    <dt>Objects</dt><dd>${launch.designator?`${launch.designator} · `:''}${objectsText}</dd></dl>
    ${launchEventsHTML(launch)}
    ${members.length&&earliest?ascentNote(launch,members,earliest):''}
    <div class="launch-actions"><button data-launch-jump ${inCoverage?'':'disabled title="Outside cached coverage"'}>Go to T−5 min</button><button data-launch-pin ${members.length?'':'disabled'}>Pin payloads</button></div></div>`;
}
function ascentNote(launch,members,earliest){
  const plan=launchPlan(launch),real=plan.events.insertion!==null,a=ascent&&ascentSeries?ascent:null;
  if(!a)return '<p class="hint">Computing modeled vehicle path…</p>';
  const insertion=(a.insertionTime-launch.net)/1000,km=x=>Math.round(x).toLocaleString();
  const orbit=a.eccentricity>.05?`${km(a.perigeeKm)} × ${km(a.apogeeKm)} km transfer orbit`:`${km(a.altitudeKm)} km orbit`;
  const source=a.transferAssumed?`<b>assumed</b> (payloads have since raised their orbits and no rocket body is catalogued): 200 km perigee up to their current altitude`:
    a.orbitSource==='rocket body'?`from the catalogued <b>rocket body</b>, which stays in the orbit it was injected into`:`from this group's elements`;
  const when=real?'real SECO time from Launch Library':a.insertionAtPerigee?'estimated from the rocket body\'s perigee, '+km(a.assumptions.downrangeKm)+' km downrange, at the telemetry downrange rate':'median of 27 Falcon ascents; no timeline for this launch';
  const raised=members.filter(i=>launchData?.satcat?.[objects[i].record?.OBJECT_ID]?.type==='PAY'&&objects[i].group!=='LEO').length&&a.eccentricity>.05;
  return `<p class="hint"><b>Modeled vehicle path</b> (yellow): ${orbit} ${source}. Insertion at ${clock(insertion)} (${when}); climb shape calibrated to Falcon webcast telemetry. No public ascent trajectory exists.
    Pinned satellites are <b style="color:${LAUNCH_MODE_COLOR}">violet</b> while their position comes from this launch model and turn green once back in sync with their tracked orbit.
    Satellites deploy ${plan.events.deployStart!==null?`at the real deployment time, ${clock(plan.deployStart)}`:'where the vehicle reaches their orbit'} and start at the vehicle. Their elements are from ${((earliest-launch.net)/DAY).toFixed(1)} d after launch (epoch ${format(earliest)}), so only their position along the orbit is shifted to meet the vehicle, and that shift shrinks to zero at their element epoch. They drift from the vehicle to their tracked positions.${raisedNote()}</p>`;
}
// Deployment summary: release orbit, researched schedule (with sources), and what each object does.
function raisedNote(){
  if(!releaseInfo)return '';
  const {release,research}=releaseInfo,ds=Object.entries(deployments),km=x=>Math.round(x).toLocaleString(),day=t=>new Date(t).toISOString().slice(0,16).replace('T',' ');
  const pay=ds.filter(([id])=>!isRocket(id)),raised=pay.filter(([,d])=>d.mode==='raised'),delivered=pay.filter(([,d])=>d.note),sync=pay.filter(([,d])=>d.mode==='phase'&&!d.note),stage=ds.filter(([,d])=>d.mode==='stage');
  const range=list=>{const s=Math.min(...list.map(([,d])=>d.raiseStart)),e=Math.max(...list.map(([,d])=>d.raiseEnd));return `${day(s)} → ${day(e)} UTC`;};
  const bySat=raised.filter(([,d])=>d.performer==='satellite'),byStage=raised.filter(([,d])=>d.performer==='stage');
  const parts=[];
  if(release)parts.push(`Release orbit ${km(release.kind==='apogee-deploy'?release.releaseAltitudeKm??release.apogeeKm:release.perigeeKm)}${release.kind==='circular'&&Math.abs(release.apogeeKm-release.perigeeKm)>5?` × ${km(release.apogeeKm)}`:''} km (${release.source}).`);
  if(sync.length)parts.push(`${sync.length} payload${sync.length>1?'s':''} already in sync with the release orbit (only their position along it is adjusted).`);
  if(delivered.length)parts.push(`${delivered.length} delivered by the upper stage to their own orbit before separation.`);
  if(bySat.length)parts.push(`<b>${bySat.length} raised their own orbit</b>, modeled ${bySat[0][1].profile==='linear'?'as a steady climb':'as a smooth apogee-burn campaign'} ${range(bySat)}, then handed over to their tracked orbits.`);
  if(byStage.length)parts.push(`${byStage.length} taken to a different orbit by the stage, ${range(byStage)} (modeled).`);
  if(stage.length)parts.push(`${stage.length} rocket bod${stage.length>1?'ies':'y'} follow the vehicle, then make a modeled disposal burn into their tracked orbit.`);
  const src=research?.sources?.length?` Sources: ${research.sources.map((u,i)=>`<a href="${escape(u)}" target="_blank" rel="noreferrer">${i+1}</a>`).join(', ')}.`:'';
  return ` ${parts.join(' ')}${research?` <i>${escape(research.note)}</i>${src}`:' No constellation-specific schedule is published for this launch.'}`;
}
// A deployed satellite is in launch mode until its display is back in sync with its tracked orbit:
// handover for a modeled orbit raising, otherwise its element epoch (when the phase shift reaches zero).
function launchModeUntil(id){const d=deployments[id];if(!d||isRocket(id))return null;return d.mode==='raised'?d.raiseEnd:objects[indexById.get(id)]?.epoch??null;}
function updateLaunchModeColors(){
  for(const id of pins){const track=scene.tracks.get(id);if(!track)continue;const d=deployments[id],until=launchModeUntil(id);
    scene.setTrackColor(id,d&&until!==null&&time>=d.time&&time<until?LAUNCH_MODE_COLOR:track.baseColor);}
}
// Card text for a corrected cycler: strategy, burns, departures from the idealized pattern.
function cyclerSummary(){
  const c=custom,s=c.stats,km=x=>Math.round(x).toLocaleString(),days=((c.samples.at(-1)[0]-c.samples[0][0])/DAY).toFixed(1);
  const burns=c.ballistic?'<b>Continuous ballistic trajectory</b>: no burns needed.':`<b>No ballistic solution</b> near the idealized pattern for this window; it needs <b>${c.burns.length} burns totaling ${c.totalDeltaVms.toFixed(0)} m/s</b> (${escape(c.strategy)}; largest ${Math.max(...c.burns.map(b=>b.dvMs)).toFixed(0)} m/s). The corrector minimizes the adjustment, not Δv, so this is an upper bound.`;
  return `${burns} ${days} days from ${format(c.samples[0][0])}. Patch-point gaps ${(s.maxPositionDefectKm*1000).toFixed(1)} m / ${(s.maxVelocityDefectKmS*1e6).toFixed(2)} mm/s over ${s.segments} segments. Departure from the idealized pattern (dashed): mean ${km(s.meanDeviationKm)} km, max ${km(s.maxDeviationKm)} km. Closest lunar approach ${km(s.closestLunarAltitudeKm)} km (idealized ${km(s.closestLunarAltitudeIdealKm)} km). ${time<customSeries.start?'Starts later.':time>customSeries.end?'Computed interval has ended.':''}`;
}
function launchEventsHTML(launch){
  const keep=/^(Max-Q|MECO|Stage 2 Separation|SECO|SES|Fairing|Starlink Deployment|Payload|Dragon Separation|Kick Stage|Orbital Insertion|Stage 1 Landing$|Starship Landing$|Starship Catch)/;
  const events=(launch.timeline??[]).filter(e=>keep.test(e.event));
  if(!events.length)return '';
  return `<details class="launch-events" ${eventsOpen?'open':''}><summary>Event times · Launch Library (${events.length})</summary><ol>${events.map(e=>`<li class="${launch.net+e.t*1000<=time?'past':''}"><span class="tabular">${clock(e.t)}</span>${escape(e.event)}</li>`).join('')}</ol></details>`;
}
function renderLaunches(){
  if(!launches.length){$('launch-section').hidden=true;return;}
  const recent=launches.filter(l=>l.net<=time).reverse(),upcoming=launches.filter(l=>l.net>time);
  $('launch-count').textContent=`${recent.length} past · ${upcoming.length} upcoming`;
  if(selectedLaunch)$('launch-detail').innerHTML=launchDetail(selectedLaunch);else $('launch-detail').innerHTML='';
  const key=`${launchListMode}|${recent.length}|${selectedLaunch?.id}|${launches.length}|${objects.length}`;
  if(key===launchListKey)return;launchListKey=key;
  const list=(launchListMode==='recent'?recent:upcoming).slice(0,15);
  $('launch-list').innerHTML=list.map(l=>{const n=launchObjects(l).length;return `<button class="launch-item s-${statusClass(l.status)}${selectedLaunch?.id===l.id?' selected':''}" data-launch="${escape(l.id)}"><span class="status-dot" title="${escape(l.statusName)}"></span><span><strong>${escape(l.name)}</strong><small>${shortDate(l)} · ${escape(l.status)}${n?` · ${n} objects`:''}</small></span></button>`;}).join('')||'<p class="hint">None in the cached window.</p>';
}
function renderTimeline(){
  const span=moon.end-moon.start;
  $('timeline-ticks').innerHTML=launches.filter(l=>l.net>=moon.start&&l.net<=moon.end).map(l=>`<button class="tick s-${statusClass(l.status)}${preciseNet(l)?'':' imprecise'}${selectedLaunch?.id===l.id?' selected':''}" style="left:${(100*(l.net-moon.start)/span).toFixed(3)}%" data-launch="${escape(l.id)}" title="${escape(`${l.name}\n${shortDate(l)} · ${l.statusName}`)}" aria-label="${escape(l.name)}"></button>`).join('');
}
// Pads only for launches that are still upcoming and within 24 hours of the clock;
// a pad disappears at liftoff (the modeled vehicle takes over for a selected launch).
function updatePads(){
  if(!scene)return;
  const soon=launches.filter(l=>l.net>time&&l.net-time<=DAY);
  scene.setPads(soon.map(l=>({key:l.id,lat:l.pad.lat,lon:l.pad.lon,emphasis:selectedLaunch?.id===l.id,pulse:preciseNet(l)&&l.net-time<20*60000?1:0,
    text:`${l.rocket??l.name}${preciseNet(l)?` · ${countdown(time-l.net)}`:` · ${shortDate(l)}`}`})));
}
async function pollSchedule(){
  const url=`https://ll.thespacedevs.com/2.3.0/launches/upcoming/?${new URLSearchParams({format:'json',mode:'normal',limit:'50',ordering:'net',net__lte:new Date(moon.end).toISOString()})}`;
  try{
    const response=await fetch(url);
    if(response.status===429){$('schedule-status').textContent='Launch Library rate limit reached; retrying at the next interval.';return;}
    if(!response.ok)throw new Error(`HTTP ${response.status}`);
    const {launches:updates}=parseLaunchList(await response.json()),before=new Map(launches.map(l=>[l.id,l.lastUpdated]));
    const changed=updates.filter(l=>before.get(l.id)!==l.lastUpdated).length;
    launches=mergeLaunches(launches,updates);if(selectedLaunch)selectedLaunch=launches.find(l=>l.id===selectedLaunch.id)??null;
    launchListKey='';renderTimeline();renderLaunches();updatePads();
    $('schedule-status').textContent=`Schedule checked ${format(Date.now())} · ${changed} new or changed. Satellite elements still require a data refresh.`;
  }catch(error){$('schedule-status').textContent=`Schedule check failed: ${error.message}`;}
}
function tick(now){
  requestAnimationFrame(tick);const elapsed=Math.min(1,(now-previousFrame)/1000);previousFrame=now;
  if(!ready)return;
  if(playing&&pair){
    time=Math.min(time+elapsed*speed*1000,moon.end);
    if(time>pair.b.time){if(nextPair&&nextPair.a.time<=time){pair=nextPair;nextPair=null;scene.batch(pair);}time=Math.min(time,pair.b.time);}
    if(time>=moon.end){setPlaying(false);message('Reached the end of the cached ephemeris coverage. Refresh data to extend it.');}
  }
  if(pair&&time>=pair.a.time+(pair.b.time-pair.a.time)*.35&&!batchPending&&!nextPair&&pair.b.time<moon.end)requestBatch(pair.b.time);
  if(!pathsPending&&Math.abs(time-lastPaths)>pathRefreshAfter)requestPaths();
  missionPath();updateLaunchModeColors();scene.render(time,horizon,states());frameCount++;
  $('timeline-cursor').style.left=`${100*(time-moon.start)/(moon.end-moon.start)}%`;
  if(now-lastUI>1000){fps=frameCount*1000/(now-lastUI);frameCount=0;lastUI=now;updateUI();updatePads();}
}
async function init(){
  const fetchJSON=async url=>{const r=await fetch(url);if(!r.ok)throw new Error(`Cannot load ${url}: HTTP ${r.status}`);return r.json();};
  [snapshot,ephemerides,missionData,launchData]=await Promise.all([fetchJSON('./data/catalog.json'),fetchJSON('./data/ephemerides.json'),fetchJSON('./data/missions.json'),fetchJSON('./data/launches.json').catch(()=>null)]);
  launches=launchData?.launches??[];
  // Fresher recent elements first; compileCatalog keeps the first record per NORAD ID.
  allRecords=[...(launchData?.recentRecords??[]),...snapshot.records,...(launchData?.supplementalRecords??[])];
  const raw=new Map();for(const r of allRecords){const id=String(r.NORAD_CAT_ID);if(!raw.has(id))raw.set(id,r);}
  for(const [records,source] of [[snapshot.records,'active'],[launchData?.recentRecords??[],'recent'],[launchData?.supplementalRecords??[],'supplemental']])for(const r of records)recordSource.set(String(r.NORAD_CAT_ID),source);
  moon=ephemeris(ephemerides.bodies.moon);sun=ephemeris(ephemerides.bodies.sun);lro=ephemeris(ephemerides.bodies.lro);
  const currentUTC=Date.now(),snapshotUTC=Date.parse(snapshot.fetchedAt);
  time=currentUTC>=moon.start&&currentUTC<moon.end?currentUTC:Math.max(moon.start,Math.min(moon.end-1000,snapshotUTC));
  if(currentUTC<moon.start||currentUTC>=moon.end)message('Current UTC is outside the cached ephemeris coverage. Showing a cached epoch; refresh data for current predictions.');
  scene=new CatalogScene($('viewport'),moon,sun);
  for(const config of MISSION_CONFIG){
    const source=ephemerides.bodies[config.id]??missionData.missions[config.id];if(!source)continue;
    missions.set(config.id,{...config,provider:source.samples[0].length===4?positionEphemeris(source):ephemeris(source),lastPath:-Infinity});
  }
  $('missions').innerHTML=[...missions.values()].map(m=>`<label class="check"><input id="${m.id}" type="checkbox" ${m.enabled?'checked':''}>${m.name}<span class="badge">${m.id.startsWith('artemis')?'long-term predict':'JPL trajectory'}</span></label><p id="${m.id}-status" class="hint"></p>`).join('');
  $('missions').onchange=event=>{setMissionEnabled(event.target.id,event.target.checked);missionPath();};
  $('interesting').innerHTML=INTERESTING_ORBITS.map(p=>`<button class="orbit-preset" data-preset="${p.id}" disabled><span><strong>${p.name}</strong><small>${p.description}</small></span><span aria-hidden="true">↗</span></button>`).join('');
  $('interesting').onclick=event=>{const button=event.target.closest('[data-preset]');if(button)showPreset(button.dataset.preset);};
  $('source-date').textContent=`CelesTrak active catalog · fetched ${format(Date.parse(snapshot.fetchedAt))}${launchData?` · launches ${format(Date.parse(launchData.fetchedAt))}`:''}`;
  if(launchData){const s=launchData.sources;$('launch-provenance').textContent=`Launch data refreshed ${format(Date.parse(launchData.fetchedAt))}: ${launches.length} launches, ${launchData.recentRecords.length} recent GP records (${format(Date.parse(s.recentGP.fetchedAt))}), ${launchData.supplementalRecords.length} SpaceX SupGP records (${format(Date.parse(s.supplemental.fetchedAt))}).`;}
  $('coverage').textContent=`Cached Horizons coverage: ${format(moon.start)} to ${format(moon.end)}. No extrapolation beyond this interval.`;
  $('epoch').min=new Date(moon.start).toISOString().slice(0,19);$('epoch').max=new Date(moon.end-1000).toISOString().slice(0,19);
  worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
  worker.onerror=event=>{setPlaying(false);message(`Propagation worker failed: ${event.message}`);};
  worker.onmessage=({data})=>{
    if(data.type==='ready'){
      objects=data.objects;indexById=new Map(objects.map((o,i)=>[o.id,i]));
      for(const [i,o] of objects.entries()){o.record=raw.get(o.id);if(o.designator){if(!objectsByPrefix.has(o.designator))objectsByPrefix.set(o.designator,[]);objectsByPrefix.get(o.designator).push(i);}}
      for(const l of launches)if(l.designator&&objectsByPrefix.has(l.designator)&&!launchIndex.has(l.designator))launchIndex.set(l.designator,launchIndex.size);
      scene.catalog(objects,Float32Array.from(objects,o=>launchIndex.get(o.designator)??-1));scene.filter(groups);ready=true;lastUI=previousFrame=performance.now();
      renderTimeline();renderLaunches();updatePads();
      const initial=[objects.find(o=>o.id==='25544'),objects.find(o=>o.group==='MEO'&&/GPS|NAVSTAR/.test(o.name)),objects.find(o=>o.group==='GEO')].filter(Boolean);
      initial.forEach(o=>pins.add(o.id));renderGroups();renderPins();renderResults();requestBatch(time);requestPaths();$('loading').hidden=true;$('play').disabled=false;document.querySelectorAll('[data-preset]').forEach(b=>b.disabled=false);
      if(data.rejected.length)message(`${data.rejected.length} invalid catalog entries omitted.`);
    } else if(data.type==='batch'){
      if(data.request!==batchRequest)return;batchPending=false;
      if(!pair){pair=data;scene.batch(pair);updateUI();}else nextPair=data;
    } else if(data.type==='paths'){
      pathsPending=false;if(data.request!==pathsRequest){requestPaths();return;}
      pathRefreshAfter=Math.min(horizon*.2,...data.paths.map(path=>path.refreshAfter));
      for(const path of data.paths)if(pins.has(path.id))scene.setTrack(path.id,objects[indexById.get(path.id)].name,path.samples,undefined,{altitude:isRocket(path.id),rocket:isRocket(path.id)});
      $('path-note').textContent=(data.paths.some(p=>p.limited)||horizon>DAY)?'Paths are clipped to source coverage; short-period paths use a shorter window to preserve detail.':'';
    } else if(data.type==='ascent'){
      if(data.request!==ascentRequest)return;ascent=data.model;ascentSeries=ephemeris(ascent);
      deployments=data.deployments;for(const i of launchObjects(selectedLaunch))if(deployments[objects[i].id])objects[i].launch=deployments[objects[i].id].time;
      releaseInfo={release:data.release,research:data.research};
      // Pin up to three payloads with a modeled orbit raising so a climb to the final orbit is drawn.
      Object.entries(deployments).filter(([,d])=>d.mode==='raised').slice(0,3).forEach(([id])=>{if(pins.size<8)pins.add(id);});renderPins();renderResults();invalidatePaths();
      // With catalogued rocket bodies, the real stages carry on from insertion; draw the model only up to it.
      const shown=ascent.orbitSource==='rocket body'?ascent.samples.filter(r=>r[0]<=ascent.insertionTime):ascent.samples;
      ascentSeries=ephemeris({samples:shown});
      scene.setTrack('ascent',`${selectedLaunch?.rocket??'Vehicle'} · modeled`,shown.map(r=>[r[0],r.slice(1)]),'#ffd37a',{altitude:true,rocket:true});launchListKey='';renderLaunches();seek(time);
    } else if(data.type==='cycler-progress'){
      $('cycler-status').textContent=`${data.stage}${data.iteration!==undefined?` · iteration ${data.iteration}`:''}${data.maxPosition!==undefined?` · max gap ${data.maxPosition.toFixed(data.maxPosition<1?4:1)} km / ${(data.maxVelocity*1000).toFixed(data.maxVelocity<1e-3?4:1)} m/s`:''}`;
    } else if(data.type==='cycler'){
      custom={kind:'cycler',...data};customSeries=ephemeris({samples:data.samples});referenceSeries=ephemeris({samples:data.reference});
      const name=$('cycler-id').selectedOptions[0].textContent.split(' ·')[0];
      scene.setTrack('custom',`${name} cycler · ${data.ballistic?'ballistic':`${data.burns.length} burns`}`,data.samples.map(r=>[r[0],r.slice(1)]),'#ffb787',{altitude:true});
      scene.setTrack('cycler-ref',`${name} idealized`,data.reference.map(r=>[r[0],r.slice(1)]),'#d8c67c',{dashed:true});
      setHorizon(1209600);invalidatePaths();invalidateMissionPaths();
      $('run-cycler').disabled=false;$('remove-custom').hidden=false;$('cycler-status').textContent='';updateUI();
      message(`Cycler corrected in ${(data.ms/1000).toFixed(1)} s: ${data.ballistic?'continuous ballistic trajectory':`${data.burns.length} burns, ${data.totalDeltaVms.toFixed(0)} m/s total`}.`);
    } else if(data.type==='custom'){
      custom=data.orbit;customSeries=ephemeris(custom);scene.setTrack('custom','Test spacecraft',custom.samples.map(r=>[r[0],r.slice(1)]),'#ffb787');
      $('add-custom').disabled=false;$('remove-custom').hidden=false;updateUI();message(`Test spacecraft propagated in ${data.ms.toFixed(0)} ms.`);
    } else if(data.type==='error'){
      if(data.operation==='batch'&&data.request===batchRequest){batchPending=false;setPlaying(false);}
      if(data.operation==='paths'){pathsPending=false;if(data.request===pathsRequest)lastPaths=time;else requestPaths();}
      if(data.operation==='custom')$('add-custom').disabled=false;
      if(data.operation==='cycler'){$('run-cycler').disabled=false;$('cycler-status').textContent=`Correction failed: ${data.message}`;}
      message(`${data.operation}: ${data.message}`);
    }
  };
  // Payloads cannot be in orbit before insertion: hide group objects until NET + modeled ascent.
  // Payloads appear at their real deployment time when known, else at (modeled) insertion.
  worker.postMessage({type:'init',records:[...raw.values()],ephemerides,launchTimes:[...launchTimes(launches)].map(([d,t])=>[d,t+launchPlan(launches.find(l=>l.designator===d)).deployStart*1000])});
  $('launch-list').onclick=event=>{const id=event.target.closest('[data-launch]')?.dataset.launch;if(id){selectLaunch(id);renderTimeline();}};
  // The card re-renders every second; remember whether the event list is open.
  $('launch-detail').addEventListener('toggle',event=>{if(event.target.matches('.launch-events'))eventsOpen=event.target.open;},true);
  $('launch-detail').onclick=event=>{
    if(event.target.closest('[data-launch-clear]')){selectLaunch(selectedLaunch.id);renderTimeline();}
    else if(event.target.closest('[data-launch-jump]'))selectLaunch(selectedLaunch.id,{jump:true});
    else if(event.target.closest('[data-launch-pin]')){
      const payloads=launchObjects(selectedLaunch).filter(i=>(launchData?.satcat?.[objects[i].record?.OBJECT_ID]?.type??'PAY')==='PAY').map(i=>objects[i].id);
      for(const pin of pins)scene.removeTrack(pin);pins.clear();payloads.slice(0,8).forEach(id=>pins.add(id));
      renderPins();renderResults();invalidatePaths();message(payloads.length>8?`Pinned 8 of ${payloads.length} payloads.`:'');
    }
  };
  document.querySelector('.launch-tabs').onclick=event=>{const mode=event.target.closest('[data-launch-list]')?.dataset.launchList;if(!mode)return;launchListMode=mode;document.querySelectorAll('[data-launch-list]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.launchList===mode)));launchListKey='';renderLaunches();};
  // Ticks can overlap (launches hours apart on a month-long axis): pick the launch
  // nearest the pointer within 6 px, otherwise seek to the clicked time.
  $('timeline').onclick=event=>{
    const rect=$('timeline').getBoundingClientRect(),span=moon.end-moon.start,x=event.clientX-rect.left;
    let best=null,distance=6;
    for(const l of launches){if(l.net<moon.start||l.net>moon.end)continue;const d=Math.abs((l.net-moon.start)/span*rect.width-x);if(d<=distance){distance=d;best=l;}}
    if(best){selectLaunch(best.id,{jump:true});renderTimeline();}
    else seek(moon.start+span*Math.max(0,Math.min(.9999,x/rect.width)));
  };
  $('live-schedule').onchange=()=>{clearInterval(scheduleTimer);scheduleTimer=null;if($('live-schedule').checked){pollSchedule();scheduleTimer=setInterval(pollSchedule,15*60000);}else $('schedule-status').textContent='';};
  $('play').onclick=()=>setPlaying(!playing);
  $('rate').onchange=()=>{speed=Number($('rate').value);};
  $('horizon').onclick=event=>{const button=event.target.closest('[data-horizon]');if(!button)return;setHorizon(Number(button.dataset.horizon));invalidatePaths();invalidateMissionPaths();};
  $('snapshot').onclick=()=>seek(Date.parse(snapshot.fetchedAt));$('now').onclick=()=>seek(Date.now());
  $('jump').onclick=()=>seek(Date.parse(`${$('epoch').value}Z`));
  $('search').oninput=renderResults;
  $('results').onchange=event=>togglePin(event.target.value,event.target.checked);
  $('pinned').onclick=event=>{const id=event.target.closest('[data-remove]')?.dataset.remove;if(id)togglePin(id,false);};
  for(const frame of ['inertial','rotating'])$(frame).onclick=()=>{
    scene.setFrame(frame);for(const id of ['inertial','rotating'])$(id).setAttribute('aria-pressed',String(id===frame));
    $('frame-caption').textContent=frame==='inertial'?'Earth-centered · J2000-like axes':'Earth-centered · Moon-aligned axes';
  };
  document.querySelectorAll('[data-fit]').forEach(button=>button.onclick=()=>scene.fit(button.dataset.fit));$('xy').onclick=()=>scene.xy();
  $('lagrange').onchange=()=>{scene.lagrangeVisible=$('lagrange').checked;};
  $('moon-orbit').onchange=()=>scene.moonOrbit.visible=$('moon-orbit').checked;
  let pointer;
  scene.renderer.domElement.addEventListener('pointerdown',event=>{if(event.button===0)pointer=[event.clientX,event.clientY];});
  scene.renderer.domElement.addEventListener('pointerup',event=>{
    if(pointer&&Math.hypot(event.clientX-pointer[0],event.clientY-pointer[1])<4&&ready){const index=scene.pick(event.clientX,event.clientY);if(index>=0)togglePin(objects[index].id,!pins.has(objects[index].id));}pointer=null;
  });
  $('custom-form').onsubmit=event=>{
    event.preventDefault();const durationSeconds=Math.min(86400,(moon.end-time)/1000-120);
    if(durationSeconds<60){message('Not enough cached ephemeris coverage for a test spacecraft.');return;}
    $('add-custom').disabled=true;$('custom-status').textContent='Integrating Earth–Moon–Sun gravity…';
    worker.postMessage({type:'custom',settings:{epoch:time,altitudeKm:Number($('altitude').value),inclinationDeg:Number($('inclination').value),durationSeconds}});
  };
  $('remove-custom').onclick=()=>{custom=customSeries=referenceSeries=null;scene.removeTrack('custom');scene.removeTrack('cycler-ref');$('remove-custom').hidden=true;$('custom-status').textContent='';};
  document.querySelector('[data-craft]').parentElement.onclick=event=>{const kind=event.target.closest('[data-craft]')?.dataset.craft;if(!kind)return;
    document.querySelectorAll('[data-craft]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.craft===kind)));$('cycler-form').hidden=kind!=='cycler';$('circular-craft').hidden=kind!=='circular';};
  $('cycler-form').onsubmit=event=>{
    event.preventDefault();const id=$('cycler-id').value,period=CYCLER_PERIOD_S[id],cycles=Number($('cycler-cycles').value),durationSeconds=Math.min(cycles*period,(moon.end-time)/1000-3600);
    if(durationSeconds<86400){message('Not enough cached Moon/Sun coverage after the current time for a cycler.');return;}
    $('run-cycler').disabled=true;$('cycler-status').textContent='Preparing first guess from the idealized cycler…';
    worker.postMessage({type:'cycler',presetId:id,t0:time,durationSeconds});
  };
  $('export').onclick=()=>{
    const payload={schemaVersion:1,launch:selectedLaunch,launchSources:launchData?.sources??null,epochUTC:new Date(time).toISOString(),stateFrame:'Earth-centered J2000-like (approximate ICRF alignment)',displayFrame:scene.frame,units:'km, km/s',catalog:{source:snapshot.source,fetchedAt:snapshot.fetchedAt,sha256:snapshot.sha256},
      ephemerides:Object.fromEntries(Object.entries(ephemerides.bodies).map(([key,{samples,...source}])=>[key,{...source,start:samples[0][0],end:samples.at(-1)[0]}])),
      satellites:[...pins].map(id=>({id,source:recordSource.get(id),omm:objects[indexById.get(id)].record,state:scene.state(indexById.get(id))?Array.from(scene.state(indexById.get(id))):null})),
      missions:Object.fromEntries([...missions].filter(([,m])=>m.enabled).map(([id,m])=>{const {samples,...source}=m.provider.source;const state=coveredState(m.provider,time);return[id,{source,state:state?Array.from(state):null,velocityType:samples[0].length===4?'estimated derivative of interpolated positions':'source velocity',start:m.provider.start,end:m.provider.end}];})),
      lro:$('lro').checked&&time>=lro.start&&time<=lro.end?Array.from(lro.stateAt(time)):null,custom:custom?{...custom,state:states().get('custom')?Array.from(states().get('custom')):null}:null};
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='cislunar-catalog-states.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  // Read-only diagnostics for browser checks and local performance inspection.
  window.catalogCameraDiagnostics=()=>({position:scene.camera.position.toArray(),quaternion:scene.camera.quaternion.toArray(),
    rotationPivot:scene.controls.rotationPivot?.toArray(),focus:scene.focus.toArray(),fov:scene.camera.fov,aspect:scene.camera.aspect,near:scene.camera.near,far:scene.camera.far,
    moon:Array.from(scene.displayPosition(scene.moonState).slice(0,3),x=>x/384400)});
  // Screen positions of pad/track markers in front of Earth and the Moon (browser checks).
  window.catalogMarkerDiagnostics=()=>{const rect=scene.renderer.domElement.getBoundingClientRect();return [...scene.pads.values(),...scene.tracks.values()].filter(m=>m.marker.visible).map(m=>{
    const world=m.marker.getWorldPosition(new scene.earth.position.constructor()),p=world.clone().project(scene.camera);
    return {x:rect.left+(p.x+1)*rect.width/2,y:rect.top+(1-p.y)*rect.height/2,front:!scene.occluded(world)&&Math.abs(p.x)<1&&Math.abs(p.y)<1,behind:scene.occluded(world),opacity:m.marker.material.opacity,label:{hidden:m.label.el.hidden,behind:m.label.el.classList.contains('behind'),text:m.label.el.textContent},color:'#'+m.marker.material.color.getHexString()};});};
  window.catalogDiagnostics=()=>({ready,count:objects.length,time,frame:scene.frame,pins:[...pins],batchMs:pair?.ms,fps,custom:!!custom,customKind:custom?.kind??null,cycler:custom?.kind==='cycler'?{ballistic:custom.ballistic,burns:custom.burns.length,totalDeltaVms:custom.totalDeltaVms,stats:custom.stats,strategy:custom.strategy}:null,drawCalls:scene.renderer.info.render.calls,camera:scene.camera.position.toArray(),paths:scene.tracks.size,missions:[...missions.values()].filter(m=>m.enabled).map(m=>m.id),horizon,launch:selectedLaunch?.id??null,ascent:ascent?{start:ascentSeries.start,end:ascentSeries.end,altitudeKm:ascent.altitudeKm,crossPlaneKm:ascent.crossPlaneKm,perigeeKm:ascent.perigeeKm,apogeeKm:ascent.apogeeKm,orbitSource:ascent.orbitSource,insertionTime:ascent.insertionTime}:null,launchVisible:selectedLaunch&&pair?launchObjects(selectedLaunch).filter(i=>pair.a.valid[i]).length:0,launchMembers:selectedLaunch?launchObjects(selectedLaunch).length:0,launchToVehicleKm:(()=>{if(!selectedLaunch||!ascent||!pair)return null;const v=ascentSeries&&time>=ascentSeries.start&&time<=ascentSeries.end?ascentSeries.stateAt(time):null;if(!v)return null;const d=launchObjects(selectedLaunch).map(i=>scene.state(i,time)).filter(Boolean).map(s=>Math.hypot(s[0]-v[0],s[1]-v[1],s[2]-v[2]));return d.length?{min:Math.min(...d),max:Math.max(...d),n:d.length}:null;})(),highlighted:scene.highlighted,pads:[...scene.pads.values()].map(p=>p.text),launches:launches.length,launchGroups:launchIndex.size,trackColors:Object.fromEntries([...scene.tracks].map(([id,t])=>[id,t.color])),trackLabels:[...scene.tracks.values()].map(t=>t.label.el.textContent),trackSamples:Object.fromEntries([...scene.tracks].map(([id,t])=>[id,{count:t.samples.length,start:t.samples[0]?.[0],end:t.samples.at(-1)?.[0]}]))});
  requestAnimationFrame(tick);
}
init().catch(error=>{$('loading').textContent=`Unable to start: ${error.message}`;message(error.message);});
