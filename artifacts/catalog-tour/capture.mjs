import { chromium } from '@playwright/test';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Capture-only bridge: the running viewer and dynamics remain unmodified.
const output=fileURLToPath(new URL('./',import.meta.url));
const framesDir='/tmp/cislunar-catalog-tour-frames';
const fps=20,duration=40,epoch=Date.parse('2026-11-08T21:00:00Z'),speed=300;
const stages=[
 {id:'leo',number:'01',name:'Low Earth orbit',count:'16,081',unit:'LEO objects',summary:'A crowded shell around Earth',detail:'Every dot is an object in the cached active catalog. Highlighted paths show three very different missions.',ids:['25544','20580','40697'],labels:['ISS · crewed station','Hubble · space telescope','Sentinel-2A · Earth imaging'],names:['ISS','Hubble','Sentinel-2A'],horizon:3600,color:'#57dcb7',altitude:'Most orbits below 2,000 km'},
 {id:'meo',number:'02',name:'Medium Earth orbit',count:'179',unit:'MEO objects',summary:'The navigation constellations',detail:'Inclined orbital planes spread navigation satellites around the globe.',ids:['24876','37846','54377'],labels:['GPS · NAVSTAR 43','Galileo · GSAT0101','GLONASS · Cosmos 2564'],names:['GPS / NAVSTAR 43','Galileo / GSAT0101','GLONASS / Cosmos 2564'],horizon:86400,color:'#e9bd69',altitude:'Navigation orbits ~19,000–23,000 km'},
 {id:'geo',number:'03',name:'Geosynchronous orbit',count:'589',unit:'GEO objects',summary:'A ring of weather and communications',detail:'A roughly one-day orbit matches Earth’s rotation. In this inertial view, the satellites keep moving.',ids:['51850','60133','41836'],labels:['GOES-18 · weather','GOES-19 · weather','Himawari-9 · weather'],names:['GOES-18','GOES-19','Himawari-9'],horizon:86400,color:'#88adff',altitude:'Geostationary altitude ~35,786 km'},
 {id:'tess',number:'04',name:'Out toward the Moon',count:'TESS',unit:'Beyond the satellite rings',summary:'A highly elliptical lunar-resonant orbit',detail:'TESS completes about two orbits per lunar orbit. Its full predicted path reveals the scale of cislunar space.',ids:[],labels:['TESS · exoplanet survey','Moon · orbital reference'],names:[],horizon:1209600,color:'#ffb291',altitude:'Earth–Moon distance ~384,400 km'},
];
await mkdir(framesDir,{recursive:true});
const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1200,height:800},deviceScaleFactor:1});
const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
await page.route(/\/src\/main\.js(?:\?.*)?$/,async route=>{
 const response=await route.fetch();let source=await response.text();
 source=source.replace('function tick(now){','function tick(now){\n  if(window.__manualCapture)return;');
 source+=`\nwindow.tour = {
 async setup(){
  window.__manualCapture=true;setPlaying(false);speed=300;$('rate').value='300';
  while(batchPending||pathsPending)await new Promise(r=>setTimeout(r,10));
  for(const id of missions.keys())setMissionEnabled(id,false);
  scene.lagrange.forEach(({marker})=>marker.visible=false);
  scene.cloud.material.uniforms.size.value=2.6;
 },
 async select(stage){
  for(const id of [...pins])scene.removeTrack(id);pins.clear();
  for(const id of missions.keys())setMissionEnabled(id,id==='tess'&&stage.id==='tess');
  for(const id of stage.ids){if(!indexById.has(id))throw Error('Missing satellite '+id);pins.add(id);}
  horizon=stage.horizon*1000;lastPaths=-Infinity;invalidateMissionPaths();
  requestPaths();while(pathsPending)await new Promise(r=>setTimeout(r,10));missionPath();
  renderPins();
  this.stylePaths(stage);
 },
 stylePaths(stage){
  const colors=['#ffcf70','#b9a0ff','#79d9ff'];
  for(const [id,track] of scene.tracks){
   const i=stage.ids.indexOf(id),color=id==='tess'?'#ffb291':colors[Math.max(0,i)];
   track.marker.material.color.set(color);track.marker.material.size=id==='tess'?10:9;
   track.label.el.style.color=color;track.label.el.textContent=id==='tess'?'TESS':stage.names[i]??track.label.el.textContent;
   track.material.uniforms.tint={value:track.marker.material.color.clone()};
   track.material.fragmentShader='uniform float now;uniform float horizon;uniform vec3 tint;varying float t;void main(){float d=t-now;if(abs(d)>horizon)discard;gl_FragColor=vec4(tint,d>0.?0.48:0.92);}';
   track.material.needsUpdate=true;
  }
 },
 async draw(epoch,camera,stage){
  time=epoch;
  if(!pair||time<pair.a.time||time>pair.b.time){
   pair=null;nextPair=null;requestBatch(time);
   while(batchPending)await new Promise(r=>setTimeout(r,5));
  }
  if(Math.abs(time-lastPaths)>pathRefreshAfter){requestPaths();while(pathsPending)await new Promise(r=>setTimeout(r,5));this.stylePaths(stage);}
  missionPath();
  scene.followMoon=false;scene.focus.fromArray(camera.focus);
  scene.camera.position.fromArray(camera.position);scene.camera.up.set(0,0,1);scene.camera.lookAt(scene.focus);scene.camera.updateMatrixWorld();
  scene.moonOrbit.visible=stage.id==='tess';scene.equator.visible=stage.id==='geo';
  scene.render(time,horizon,states());
  // Keep only the tour's useful labels; the tiny Earth stays labeled at lunar scale.
  for(const {el} of scene.labels)el.style.fontSize='13px';
  return {time,valid:pair.a.valid.reduce((a,b)=>a+b,0),pins:[...pins],moon:scene.moonState.slice(0,3)};
 },
 metadata(){return {snapshot:snapshot.fetchedAt,source:snapshot.source,count:objects.length,counts:Object.fromEntries(['LEO','MEO','GEO','HEO'].map(g=>[g,objects.filter(o=>o.group===g).length]))};}
};`;
 await route.fulfill({response,body:source});
});
await page.goto(process.env.CATALOG_URL??'http://127.0.0.1:5175/');
await page.waitForFunction(()=>window.catalogDiagnostics?.().batchMs>0);
await page.evaluate(()=>tour.setup());
await page.addStyleTag({content:await readFile(new URL('./tour.css',import.meta.url),'utf8')});
await page.evaluate(()=>{
 document.querySelector('#app').insertAdjacentHTML('beforeend',`<div id="tour-panel"><div class="tour-kicker">A TOUR OF EARTH ORBIT</div><div id="tour-step"></div><h2 id="tour-name"></h2><div id="tour-count"></div><div id="tour-unit"></div><div class="tour-rule"></div><h3 id="tour-summary"></h3><p id="tour-detail"></p><div class="tour-kicker orbit-key">HIGHLIGHTED ORBITS</div><div id="tour-orbits"></div><div id="tour-altitude"></div></div><div id="tour-footer"><div><strong>300×</strong> SIMULATION SPEED <span id="tour-clock"></span></div><div class="tour-source">CelesTrak + JPL Horizons · cached 08 NOV 2026 · predicted positions</div><div id="tour-progress"></div></div><div id="tour-chapters"><span>01 LEO</span><span>02 MEO</span><span>03 GEO</span><span>04 MOON + TESS</span></div>`);
 document.querySelector('.header-note').innerHTML='<span class="live-dot"></span> REAL CATALOG · INERTIAL FRAME';
});
await page.waitForTimeout(250);
const ease=x=>x*x*x*(x*(x*6-15)+10),lerp=(a,b,t)=>a+(b-a)*t;
// Fixed view direction keeps the spatial scale legible throughout all three zooms.
const direction=[0,-.50,1],length=Math.hypot(...direction);direction.forEach((v,i)=>direction[i]=v/length);
function pose(seconds){
 let distance=.073,focus=[0,0,0];
 if(seconds>=8&&seconds<12)distance=Math.exp(lerp(Math.log(.073),Math.log(.265),ease((seconds-8)/4)));
 else if(seconds>=12&&seconds<18)distance=.265;
 else if(seconds>=18&&seconds<22)distance=Math.exp(lerp(Math.log(.265),Math.log(.365),ease((seconds-18)/4)));
 else if(seconds>=22&&seconds<28)distance=.365;
 else if(seconds>=28){const u=ease(Math.min(1,(seconds-28)/5));distance=Math.exp(lerp(Math.log(.365),Math.log(1.85),u));focus=[-.34*u,-.24*u,-.15*u];}
 return {focus,position:focus.map((v,i)=>v+direction[i]*distance)};
}
function stageAt(seconds){return seconds<10?0:seconds<20?1:seconds<30?2:3;}
async function draw(seconds){
 const index=stageAt(seconds),stage=stages[index];
 if(draw.stage!==index){await page.evaluate(s=>tour.select(s),stage);draw.stage=index;
  await page.evaluate(({stage,index})=>{
   const $=id=>document.getElementById(id);document.documentElement.style.setProperty('--tour-accent',stage.color);
   for(const name of ['name','count','unit','summary','detail','altitude'])$('tour-'+name).textContent=stage[name];
   $('tour-step').textContent=stage.number+' / 04';
   $('tour-orbits').innerHTML=stage.labels.map((label,i)=>'<div><i style="background:'+['#ffcf70','#b9a0ff','#79d9ff'][i%3]+'"></i>'+label+'</div>').join('');
   if(stage.id==='tess')$('tour-orbits').innerHTML='<div><i style="background:#ffb291"></i>TESS · exoplanet survey</div><div><i style="background:#8fa7bc"></i>Moon · orbital reference</div>';
   document.querySelectorAll('#tour-chapters span').forEach((el,i)=>el.classList.toggle('active',i===index));
  },{stage,index});
 }
 const result=await page.evaluate(({epoch,camera,stage})=>tour.draw(epoch,camera,stage),{epoch:epoch+seconds*speed*1000,camera:pose(seconds),stage});
 await page.evaluate(({seconds,time})=>{document.querySelector('#tour-progress').style.width=(seconds/40*100)+'%';document.querySelector('#tour-clock').textContent=new Date(time).toISOString().replace('T',' ').slice(0,19)+' UTC';},{seconds,time:result.time});
 return result;
}
const preview=process.argv.includes('--preview');
if(preview){for(const t of [3,15,25,36]){await draw(t);await page.screenshot({path:output+'preview-'+stageAt(t)+'.png'});}}
else{
 for(let i=0;i<duration*fps;i++){
  await draw(i/fps);await page.screenshot({path:framesDir+'/'+String(i).padStart(4,'0')+'.png'});
  if(i%80===0)console.log('Captured '+i+'/'+duration*fps);
 }
 await page.screenshot({path:output+'catalog-observatory-tour-poster.png'});
}
const metadata={fps,durationSeconds:duration,simulationSpeed:speed,epochUTC:new Date(epoch).toISOString(),endUTC:new Date(epoch+(duration-1/fps)*speed*1000).toISOString(),size:[1200,800],stages,framesDir,errors,...await page.evaluate(()=>tour.metadata())};
await writeFile(output+'capture-info.json',JSON.stringify(metadata,null,2)+'\n');await browser.close();
if(errors.length)throw Error(errors.join('\n'));
console.log('Done',preview?'previews':'frames');
