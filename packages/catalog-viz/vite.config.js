import { defineConfig } from 'vite';

// satellite.js 7 exports its optional WASM/pthreads build from the same barrel.
// This viewer deliberately uses JavaScript SGP4 in a single ordinary worker;
// omit that unused re-export before Vite tries to bundle its nested workers.
function javascriptSGP4() {
  return { name: 'satellite-js-only', enforce: 'pre', transform(code, id) {
    if (id.replaceAll('\\', '/').endsWith('/satellite.js/dist/index.js')) return code.replace("export * from './wasm/index.js';", '');
  } };
}
export default defineConfig({ base: './', plugins: [javascriptSGP4()], worker: { format: 'es', plugins: () => [javascriptSGP4()] }, optimizeDeps: { exclude: ['satellite.js'] } });
