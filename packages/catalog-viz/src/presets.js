export const INTERESTING_ORBITS = [
  {id:'tess',name:'TESS',description:'2:1 lunar resonance · ~13.7 days',missions:['tess'],satellites:[],horizon:14*86400,camera:'system'},
  {id:'artemis',name:'ARTEMIS P1 + P2',description:'Lunar orbiters · long-term predictions',missions:['artemisp1','artemisp2'],satellites:[],horizon:3*86400,camera:'lunar'},
  {id:'mms',name:'MMS quartet',description:'Four highly elliptical Earth orbits',missions:[],satellites:['40482','40483','40484','40485'],horizon:3*86400,camera:'high'},
  {id:'proba3',name:'Proba-3 pair',description:'Eccentric Earth orbits · ~19.7 hours',missions:[],satellites:['62256','62258'],horizon:86400,camera:'transfer'},
  {id:'themis',name:'THEMIS A + D + E',description:'Equatorial, highly elliptical orbits',missions:[],satellites:['30580','30797','30798'],horizon:86400,camera:'transfer'},
  {id:'xmm',name:'XMM-Newton',description:'High Earth orbit · ~2 days',missions:[],satellites:['25989'],horizon:3*86400,camera:'high'},
];

export const MISSION_CONFIG = [
  {id:'lro',name:'LRO',color:'#f0d2a3',step:60000,enabled:true,description:'Horizons prediction'},
  {id:'tess',name:'TESS',color:'#ffb291',step:900000,description:'Horizons prediction · lunar resonance'},
  {id:'artemisp1',name:'ARTEMIS P1',color:'#c3adff',step:120000,description:'SSCWeb long-term prediction'},
  {id:'artemisp2',name:'ARTEMIS P2',color:'#96cbff',step:120000,description:'SSCWeb long-term prediction'},
];
