export const layers = {
  mascons: {
    title: 'Mascons', model: 'GRGM1200B RM1', band: '7–900',
    description: 'The gravity left after correcting for surface relief. Large impact basins reveal concentrations of buried mass.',
    source: 'https://pgda.gsfc.nasa.gov/products/75',
    width: 3604, height: 1803, cellCentered: false,
  },
  'free-air': {
    title: 'Free-air gravity', model: 'GRGM1200A', band: 'Up to 900',
    description: 'Radial gravity variations from both the lunar terrain and the material beneath it, evaluated on a reference sphere.',
    source: 'https://pgda.gsfc.nasa.gov/products/50',
    width: 5760, height: 2880, cellCentered: true,
  },
};

export function decodeField(buffer, layer) {
  const { width, height, cellCentered } = layer;
  if (buffer.byteLength !== width * height * 2) throw new Error('Incomplete gravity grid');
  const raw = new DataView(buffer);
  const values = new Int16Array(buffer);
  for (let row = 0; row < values.length; row += width) {
    let previous = 0;
    for (let i = row; i < row + width; i++) {
      values[i] = previous + raw.getInt16(i * 2, true);
      previous = values[i];
    }
  }
  // On a cell-centered grid the poles fall half a cell beyond the outer rows.
  // Average each polar ring to give each pole a longitude-independent value.
  const poleMean = row => values.subarray(row * width, (row + 1) * width)
    .reduce((sum, value) => sum + value, 0) / width;
  return { values, width, height, unitsPerCount: layer.unitsPerCount ?? 0.1,
    north: poleMean(0), south: poleMean(height - 1), xScale: width / 360,
    yScale: (cellCentered ? height : height - 1) / 180, offset: cellCentered ? 0.5 : 0 };
}

export async function fetchField(id, layout = layers[id]) {
  const response = await fetch(`./gravity/${id}.grid`);
  if (!response.ok) throw new Error(`Gravity data request failed (${response.status})`);
  const inflated = response.body.pipeThrough(new DecompressionStream('gzip'));
  return decodeField(await new Response(inflated).arrayBuffer(), layout);
}

// Both science grids run eastward from the prime meridian. Their pixel registrations differ.
export function sample(field, longitude, latitude) {
  const { values, width, height, xScale, yScale, offset } = field;
  const x = longitude * xScale - offset;
  const nativeY = (90 - latitude) * yScale - offset;
  const y = Math.max(0, Math.min(height - 1, nativeY));
  const left = Math.floor(x);
  const top = Math.floor(y);
  const column = (left % width + width) % width;
  const next = column + 1 === width ? 0 : column + 1;
  const bottom = Math.min(top + 1, height - 1) * width;
  const tx = x - left, ty = y - top;
  const upper = values[top * width + column] * (1 - tx) + values[top * width + next] * tx;
  const lower = values[bottom + column] * (1 - tx) + values[bottom + next] * tx;
  if (nativeY < 0) return (upper + (field.north - upper) * Math.min(1, -2 * nativeY)) * field.unitsPerCount;
  if (nativeY > height - 1) {
    return (lower + (field.south - lower) * Math.min(1, 2 * (nativeY - height + 1))) * field.unitsPerCount;
  }
  return (upper * (1 - ty) + lower * ty) * field.unitsPerCount;
}

// Equal legend intervals give weak and strong disturbances room on the same scale.
export const stops = [
  [-3000, '#18294f'], [-700, '#23548b'], [-200, '#358fae'], [-60, '#8ecac8'],
  [0, '#e4e5cb'], [60, '#eec07d'], [200, '#e78046'], [700, '#a43839'], [3000, '#491b38'],
];

export function colorTable(scale = stops) {
  const colors = new Uint8ClampedArray(6001 * 3);
  for (let s = 1; s < scale.length; s++) {
    const [start, from] = scale[s - 1], [end, to] = scale[s];
    for (let channel = 0; channel < 3; channel++) {
      const offset = 1 + 2 * channel;
      const a = parseInt(from.slice(offset, offset + 2), 16);
      const b = parseInt(to.slice(offset, offset + 2), 16);
      for (let v = start; v <= end; v++) {
        colors[(v + 3000) * 3 + channel] = a + (b - a) * (v - start) / (end - start);
      }
    }
  }
  return colors;
}
