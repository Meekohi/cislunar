import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--site') {
  throw new Error('Usage: npm run export:website -- --site /path/to/meekohi.com');
}
const site = await realpath(resolve(args[1]));
await readFile(join(site, 'index.html')); // Require an existing website, not an accidental path.
const owner = '@cislunar/static-export';
const apps = [{ slug: 'live', workspace: 'live-viz' }, { slug: 'catalog', workspace: 'catalog-viz' }];
for (const app of apps) {
  app.destination = join(site, 'apps', 'cislunar', app.slug);
  const contents = await readdir(app.destination).catch(error => {
    if (error.code === 'ENOENT') return []; throw error;
  });
  if (contents.length) {
    const marker = JSON.parse(await readFile(join(app.destination, 'build-info.json'), 'utf8'));
    if (marker.owner !== owner || marker.app !== app.slug) throw new Error(`Refusing to replace unrecognized content: ${app.destination}`);
  }
}
// Finish both builds before touching the website. Relative Vite bases include
// worker bundles and let Apache/GitHub Pages serve the same directory tree.
for (const app of apps) execFileSync('npm', ['run', 'build', '--workspace', `@cislunar/${app.workspace}`], { cwd: source, stdio: 'inherit' });
const commonNotices = [await readFile(join(source, 'node_modules/three/LICENSE'), 'utf8'),
  await readFile(join(source, 'packages/dynamics/NOTICE.md'), 'utf8')];
const astronomySource = await readFile(join(source, 'node_modules/astronomy-engine/astronomy.js'), 'utf8');
const catalogNotices = [await readFile(join(source, 'node_modules/satellite.js/LICENSE.md'), 'utf8'),
  astronomySource.slice(0, astronomySource.indexOf('*/') + 2)];
for (const app of apps) {
  await rm(app.destination, { recursive: true, force: true });
  await mkdir(app.destination, { recursive: true });
  await cp(join(source, 'packages', app.workspace, 'dist'), app.destination, { recursive: true });
  await writeFile(join(app.destination, 'THIRD_PARTY_NOTICES.txt'),
    [...commonNotices, ...(app.slug === 'catalog' ? catalogNotices : [])].join('\n\n--------------------\n\n'));
  await writeFile(join(app.destination, 'build-info.json'), JSON.stringify({ owner, app: app.slug,
    builtAt: new Date().toISOString(), sourcePackage: `@cislunar/${app.workspace}`, base: './' }, null, 2) + '\n');
  console.log(`Exported ${app.workspace} → ${app.destination}`);
}
