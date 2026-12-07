import { mountAppNavigation } from '@cislunar/app-shell';
import { fetchField, layers, sample, stops } from './field.js';
import { GravityGlobe } from './globe.js';
import { fetchShells, shellStops } from './shells.js';
import './style.css';

mountAppNavigation('gravity');
const $ = selector => document.querySelector(selector);
const basins = [
  { name: 'Imbrium', lon: -16, lat: 33 },
  { name: 'Crisium', lon: 59, lat: 17 },
  { name: 'Orientale', lon: -95, lat: -20 },
];
const globe = new GravityGlobe($('#globe'), selectPoint);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let selected = basins[0];
let activeLayer = 'mascons';
let lastSurface = 'mascons';
const fields = new Map();

function selectPoint(point) {
  selected = point;
  globe.point = point;
  for (const button of $('#basins').children) {
    button.setAttribute('aria-pressed', String(button.textContent === point.name));
  }
  updateReading();
  globe.schedule();
}

function updateReading() {
  const { lat, lon, name } = selected;
  $('#place').textContent = name ? `${name} basin` : 'Selected point';
  $('#coordinates').textContent = `${Math.abs(lat).toFixed(2)}° ${lat < 0 ? 'S' : 'N'}  ·  ${Math.abs(lon).toFixed(2)}° ${lon < 0 ? 'W' : 'E'}`;
  const field = globe.field;
  const value = field ? sample(field, lon, lat) : null;
  if (activeLayer === 'shells') {
    $('#value').textContent = value === null ? '—' : (globe.shells.active.nominalKm + value / 1000).toFixed(3);
    $('#departure').textContent = value === null ? '' :
      `${Math.abs(Math.round(value)).toLocaleString('en-US')} m ${value < 0 ? 'below' : 'above'} nominal altitude`;
    return;
  }
  $('#value').textContent = value === null ? '—' : new Intl.NumberFormat('en-US',
    { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(value);
}

function selectShell(index) {
  const shells = globe.shells;
  shells.index = index;
  globe.field = shells.active.field;
  $('#map-title').textContent = `Gravity shells · ${shells.active.nominalKm} km`;
  $('#correction').textContent = `${shells.active.level.toFixed(5)} m/s²`;
  const { nominalKm, minMeters, maxMeters } = shells.active;
  $('#shell-range').textContent = `${(nominalKm + minMeters / 1000).toFixed(2)}–${(nominalKm + maxMeters / 1000).toFixed(2)} km`;
  for (const [i, button] of Array.from($('#shell-levels').children).entries()) {
    button.setAttribute('aria-pressed', String(i === index));
  }
  updateReading();
  globe.schedule();
}

function displayShells(shells) {
  globe.shells = shells;
  if (!$('#shell-levels').childElementCount) {
    for (const [i, level] of shells.levels.entries()) {
      const button = document.createElement('button');
      button.textContent = `${level.nominalKm} km`;
      const threshold = document.createElement('small');
      threshold.textContent = `${level.level.toFixed(5)} m/s²`;
      button.append(threshold);
      button.onclick = () => selectShell(i);
      $('#shell-levels').append(button);
    }
  }
  shells.showOthers = $('#nested').checked;
  shells.setGain(Number($('#shell-gain input:checked').value));
  selectShell(shells.index);
}

async function showLayer(id) {
  activeLayer = id;
  const isShell = id === 'shells';
  if (!isShell) lastSurface = id;
  const layer = isShell ? layers['free-air'] : layers[id];
  $('#surface-mode').setAttribute('aria-pressed', String(!isShell));
  $('#shell-mode').setAttribute('aria-pressed', String(isShell));
  $('#shell-controls').hidden = !isShell;
  $('#surface-controls').hidden = isShell;
  $('#map-title').textContent = isShell ? 'Gravity shells' : layer.title;
  for (const text of $('#descriptions').children) {
    text.style.visibility = text.dataset.id === id ? 'visible' : 'hidden';
  }
  $('#model').textContent = layer.model;
  $('#band').textContent = isShell ? '0–719' : layer.band;
  $('#source').href = layer.source;
  $('#correction-label').textContent = isShell ? 'Acceleration |g|' : 'Terrain correction';
  $('#correction').textContent = isShell ? '—' : id === 'mascons' ? '2,500 kg/m³ crust' : 'None';
  $('#reading-title').textContent = isShell ? 'Shell altitude' : 'Surface reading';
  $('#reading-unit').textContent = isShell ? 'km' : 'mGal';
  $('#departure').hidden = !isShell;
  $('#shell-range').hidden = $('#range-label').hidden = !isShell;
  $('#shell-range').textContent = '—';
  updateLegend(isShell);
  for (const button of document.querySelectorAll('[data-layer]')) {
    button.setAttribute('aria-pressed', String(button.dataset.layer === id));
  }
  globe.field = null;
  globe.shells = null;
  globe.schedule();
  updateReading();
  $('#loading').hidden = false;
  $('#loading span').textContent = 'Loading gravity field…';
  $('#retry').hidden = true;
  if (!fields.has(id)) {
    const request = isShell ? fetchShells() : fetchField(id);
    fields.set(id, request.catch(error => { fields.delete(id); throw error; }));
  }
  try {
    const field = await fields.get(id);
    if (id !== activeLayer) return;
    if (isShell) displayShells(field);
    else globe.field = field;
    $('#loading').hidden = true;
    updateReading();
    globe.schedule();
  } catch {
    if (id !== activeLayer) return;
    $('#loading span').textContent = 'Gravity data could not be loaded.';
    $('#retry').hidden = false;
  }
}

for (const basin of basins) {
  const button = document.createElement('button');
  button.textContent = basin.name;
  button.onclick = () => {
    globe.center(basin.lon, basin.lat);
    selectPoint(basin);
  };
  $('#basins').append(button);
}
for (const button of document.querySelectorAll('[data-layer]')) {
  const text = document.createElement('p');
  text.dataset.id = button.dataset.layer;
  text.textContent = layers[button.dataset.layer].description;
  $('#descriptions').append(text);
  button.onclick = () => showLayer(button.dataset.layer);
}
$('#zoom-in').onclick = () => globe.zoomBy(1.4);
$('#zoom-out').onclick = () => globe.zoomBy(1 / 1.4);
$('#reset').onclick = () => {
  globe.zoom = 1;
  globe.center(0, 12);
  selectPoint(basins[0]);
};
$('#grid').onchange = event => { globe.graticule = event.target.checked; globe.schedule(); };
$('#surface-mode').onclick = () => { if (activeLayer === 'shells') location.hash = 'surface'; };
$('#shell-mode').onclick = () => { if (activeLayer !== 'shells') location.hash = 'isosurfaces'; };
function showRequestedMode() {
  const url = new URL(location.href);
  const gain = url.searchParams.get('gain');
  const choices = Array.from(document.querySelectorAll('#shell-gain input'));
  const choice = choices.find(input => input.value === gain);
  (choice ?? choices[0]).checked = true;
  if (gain !== null && !choice) {
    url.searchParams.delete('gain');
    history.replaceState(history.state, '', url);
  }
  showLayer(location.hash === '#isosurfaces' ? 'shells' : lastSurface);
}
window.addEventListener('hashchange', showRequestedMode);
$('#nested').onchange = event => {
  if (globe.shells) globe.shells.showOthers = event.target.checked;
  globe.schedule();
};
$('#shell-gain').onchange = event => {
  const gain = event.target.value;
  const url = new URL(location.href);
  if (gain === '1') url.searchParams.delete('gain');
  else url.searchParams.set('gain', gain);
  history.replaceState(history.state, '', url);
  globe.shells?.setGain(Number(gain), !reducedMotion.matches);
  globe.schedule();
};
reducedMotion.addEventListener('change', () => {
  if (reducedMotion.matches && globe.shells?.transition) {
    globe.shells.setGain(Number($('#shell-gain input:checked').value));
    globe.schedule();
  }
});
$('#relief-toggle').onchange = event => {
  globe.reliefEnabled = event.target.checked;
  $('#relief-scale').hidden = !globe.reliefEnabled;
  globe.schedule();
};
$('#retry').onclick = () => showLayer(activeLayer);
function updateLegend(isShell) {
  const scale = isShell ? shellStops : stops;
  $('#legend-title').textContent = isShell ? 'Departure from nominal altitude' : 'Gravity disturbance';
  $('#legend-unit').textContent = isShell ? 'meters (m)' : 'milligals (mGal)';
  $('#ramp').style.background = `linear-gradient(90deg, ${scale.map(stop => stop[1]).join(', ')})`;
  $('#ticks').replaceChildren();
  for (const [i, [value]] of scale.entries()) {
    const tick = document.createElement('span');
    tick.style.left = `${100 * i / (scale.length - 1)}%`;
    tick.textContent = value > 0 ? `+${value}` : String(value).replace('-', '−');
    $('#ticks').append(tick);
  }
}
selectPoint(selected);
showRequestedMode();
