// Build the minimal offline/static-hosting package without exposing tests, benchmarks or docs.
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'deploy', 'static');
const copy = async (from, to = join(out, from)) => { await mkdir(dirname(to), { recursive: true }); await cp(join(root, from), to, { recursive: true, force: true }); };

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await copy('index.html');
await copy('app');
for (const file of ['evidence-v3.json', 'evidence-v4-shortage.json', 'evidence-v4-steptest.json']) await copy(`evidence/${file}`);
await copy('engine');
await copy('tools/serve.mjs');
await writeFile(join(out, 'netlify.toml'), `[build]\n  publish = "."\n  command = ""\n\n[[headers]]\n  for = "/*"\n  [headers.values]\n    Cache-Control = "public, max-age=0, must-revalidate"\n`);
await writeFile(join(out, '_headers'), `/*\n  Cache-Control: public, max-age=0, must-revalidate\n`);
await writeFile(join(out, 'DEPLOYMENT_README.md'), `# FABTRACE static site\n\nPublic runtime only: index.html, app/ (frontend, fonts, V2 evidence), app/x/ (redesigned experience), engine/ (Web Worker modules, contract 2.2.0 with the 12 Dec audit fixes; V3 rule default, V4 constrained allocation opt-in) and evidence/ (V3, V4 shortage and V4 step-test stored simulations). No tests, private docs or build step.\n\nPreview locally from this folder:\n\n    node tools/serve.mjs\n\nthen open http://localhost:5173/ (Node 18+). Netlify: drag this folder (or the zip of it) onto Netlify Drop, or publish it with publish directory '.' and no build command. Routes are hash-based (#operate, #discover…), so no redirect rules are needed.\n`);
const files = await readdir(out, { recursive: true });
console.log(`Static package ready: ${files.length} paths in ${out}`);
