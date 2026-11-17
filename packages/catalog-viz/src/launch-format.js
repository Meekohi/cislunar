// Display helpers for Launch Library 2 launches (see @cislunar/catalog normalizeLaunch).
export function statusClass(status) {
  if (status === 'Success') return 'ok';
  if (status === 'Failure' || status === 'Partial Failure') return 'fail';
  if (status === 'In Flight') return 'flight';
  if (status === 'Go') return 'go';
  return 'tbd';
}
// True when NET is known to the hour or better; coarser NETs are placeholders.
export function preciseNet(launch) {
  return ['Second', 'Minute', 'Hour'].includes(launch.netPrecision);
}
export function countdown(ms) {
  const sign = ms < 0 ? '−' : '+', s = Math.floor(Math.abs(ms) / 1000);
  const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60, sec = s % 60;
  const pad = n => String(n).padStart(2, '0');
  return `T${sign}${d ? `${d}d ` : ''}${pad(h)}:${pad(m)}:${pad(sec)}`;
}
export function shortDate(launch) {
  const iso = new Date(launch.net).toISOString();
  if (launch.netPrecision === 'Month') return `NET ${iso.slice(0, 7)}`;
  if (launch.netPrecision === 'Day' || !launch.netPrecision) return `NET ${iso.slice(0, 10)}`;
  return `${iso.slice(0, 16).replace('T', ' ')} UTC`;
}
