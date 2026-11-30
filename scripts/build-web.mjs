import { cp, mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import './build-bim.mjs';

async function download(url, target, sha) {
  let data;
  try { data = await readFile(target); } catch {}
  if (!data) {
    const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw Error(`Download failed: ${response.status} ${url}`);
    data = Buffer.from(await response.arrayBuffer());
  }
  if (sha && createHash('sha256').update(data).digest('hex') !== sha)
    throw Error(`Integrity mismatch: ${target}`);
  await writeFile(target, data);
}
await mkdir('dist/runtime', { recursive: true });
await cp('static', 'dist', { recursive: true });
await copyFile('src/cad/core.py', 'dist/cad-core.py');
for (const name of ['pyodide.js', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'])
  await copyFile(`node_modules/pyodide/${name}`, `dist/runtime/${name}`);
const lock = JSON.parse(await readFile('node_modules/pyodide/pyodide-lock.json', 'utf8'));
for (const name of ['numpy', 'pyparsing', 'typing-extensions', 'fonttools']) {
  const pkg = lock.packages[name];
  await download(`https://cdn.jsdelivr.net/pyodide/v0.29.3/full/${pkg.file_name}`, `dist/runtime/${pkg.file_name}`, pkg.sha256);
}
const pypi = await (await fetch('https://pypi.org/pypi/ezdxf/1.4.2/json')).json();
const wheel = pypi.urls.find(f => f.filename === 'ezdxf-1.4.2-py3-none-any.whl');
await download(wheel.url, `dist/runtime/${wheel.filename}`, wheel.digests.sha256);
await mkdir('dist/dwg', { recursive: true });
await mkdir('dist/wasm', { recursive: true });
await copyFile('node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.js', 'dist/wasm/libredwg-web.js');
await copyFile('node_modules/@mlightcad/libredwg-web/dist/libredwg-web.js', 'dist/dwg/libredwg-web.js');
await copyFile('node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm', 'dist/dwg/libredwg-web.wasm');
console.log('dizyCAD built. Drawing processing runs entirely in browser workers.');

await mkdir('dist/source', { recursive: true });
await download('https://codeload.github.com/mlightcad/libredwg-web/tar.gz/1f3e2632942effa15231118a4807eb03e4c4946d', 'dist/source/libredwg-web-v0.9.6.tar.gz');
await download('https://raw.githubusercontent.com/mlightcad/libredwg-web/1f3e2632942effa15231118a4807eb03e4c4946d/COPYING', 'dist/source/GPL-3.0.txt');
await copyFile('LICENSE', 'dist/source/MIT.txt');
execFileSync('tar', ['-czf', 'dist/source/dizycad.tar.gz', 'src', 'static', 'scripts', 'tests/fixtures', 'tests/browser.cjs', 'tests/web.cjs', 'tests/bim.test.mjs', 'examples', 'package.json', 'package-lock.json', 'vercel.json', 'LICENSE', 'README.md', 'THIRD_PARTY.md', 'ROADMAP.md']);
