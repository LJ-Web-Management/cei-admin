// Builds the demo for GitHub Pages into dist-demo/: the same panel, with a backend that runs in the browser.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url).pathname, out = root + 'dist-demo/'; rmSync(out, { recursive: true, force: true });
cpSync(root + 'web', out, { recursive: true }); cpSync(root + 'core', out + 'core', { recursive: true }); cpSync(root + 'web/site', out + 'web/site', { recursive: true });
cpSync(root + 'demo/backend.js', out + 'panel/backend.js'); cpSync(root + 'demo/seed.js', out + 'panel/seed.js'); cpSync(root + 'demo/search.js', out + 'panel/search.js'); const d = out + 'core/defaults.js'; writeFileSync(d, readFileSync(d, 'utf8').replace(/DEFAULT_RECIPIENT = '[^']+'/, "DEFAULT_RECIPIENT = 'you@example.com'")); writeFileSync(out + '.nojekyll', ''); console.log('Demo built in dist-demo/');
