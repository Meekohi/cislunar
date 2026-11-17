/** Decode SSCWeb's Jackson type-wrapped JSON without trusting arbitrary types. */
export function unwrapSSC(value) {
  if (Array.isArray(value)) {
    if (value.length === 2 && typeof value[0] === 'string' && /^(gov\.nasa\.gsfc\.sscweb\.|java\.|javax\.)/.test(value[0])) return unwrapSSC(value[1]);
    return value.map(unwrapSSC);
  }
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v]) => [k,unwrapSSC(v)]));
  return value;
}

export function parseSSCLocations(response) {
  const { Result: result } = unwrapSSC(response);
  if (result?.StatusCode !== 'SUCCESS' || result.StatusSubCode !== 'SUCCESS') throw new Error(`SSCWeb: ${result?.StatusCode} / ${result?.StatusSubCode}`);
  return result.Data.map(data => {
    const coordinates = data.Coordinates.find(c => c.CoordinateSystem === 'GEI_J_2000');
    if (!coordinates || !data.Time?.length || ['X','Y','Z'].some(k => coordinates[k]?.length !== data.Time.length)) throw new Error('SSCWeb must return complete GEI_J_2000 coordinates');
    const samples = data.Time.map((t,i) => [Date.parse(t),coordinates.X[i],coordinates.Y[i],coordinates.Z[i]]);
    if (samples.some((r,i) => !r.every(Number.isFinite) || (i && r[0] <= samples[i-1][0]))) throw new Error('Invalid SSCWeb samples');
    return { id: data.Id, samples };
  });
}

/** Position-only ephemerides: local cubic interpolation, derivative estimated
 * from positions. Never cross missing intervals or extrapolate source coverage. */
export function positionEphemeris(series) {
  const rows = series.samples, maxGap = series.maxGapMs ?? 180000;
  if (!Array.isArray(rows) || rows.length < 2 || rows.some((r,i) => r.length !== 4 || !r.every(Number.isFinite) || (i && r[0] <= rows[i-1][0]))) throw new Error('Invalid position ephemeris');
  const start = rows[0][0], end = rows.at(-1)[0];
  return { start, end, source: series, stateAt(time) {
    if (!Number.isFinite(time) || time < start || time > end) throw new RangeError('Outside ephemeris coverage');
    let low = 0, high = rows.length-1;
    while (high-low>1) { const mid=(low+high)>>1; if(rows[mid][0]<=time)low=mid;else high=mid; }
    if (rows[high][0]-rows[low][0]>maxGap) return null;
    // Extend the interpolation stencil only within the same continuous segment.
    let left=low, right=high;
    if(left>0 && rows[left][0]-rows[left-1][0]<=maxGap)left--;
    if(right<rows.length-1 && rows[right+1][0]-rows[right][0]<=maxGap)right++;
    const nodes=rows.slice(left,right+1), times=nodes.map(r=>(r[0]-time)/1000), state=new Float64Array(6);
    for(let i=0;i<nodes.length;i++) {
      let weight=1, derivative=0;
      for(let j=0;j<nodes.length;j++)if(j!==i)weight*= -times[j]/(times[i]-times[j]);
      for(let k=0;k<nodes.length;k++)if(k!==i){
        let term=1/(times[i]-times[k]);
        for(let j=0;j<nodes.length;j++)if(j!==i&&j!==k)term*= -times[j]/(times[i]-times[j]);
        derivative+=term;
      }
      for(let k=0;k<3;k++){state[k]+=weight*nodes[i][k+1];state[k+3]+=derivative*nodes[i][k+1];}
    }
    return state;
  } };
}

export function coveredState(provider, time) {
  return time < provider.start || time > provider.end ? null : provider.stateAt(time);
}

// Keep short-period orbits resolved instead of stretching a fixed vertex count
// over weeks and drawing misleading chords through the central body.
export function pathWindow({ time, horizon, period, eccentricity = 0, start = -Infinity, end = Infinity, maxSegments = 4096 }) {
  const step = Math.min(900000, period * (1-eccentricity)**1.5 / 180);
  const halfWindow = Math.min(horizon, maxSegments * step / 2);
  const from = Math.max(start,time-halfWindow), to = Math.min(end,time+halfWindow);
  return { start: from, end: to, count: Math.max(0,Math.min(maxSegments,Math.ceil((to-from)/step))), limited: halfWindow < horizon };
}
