# dizyCAD

Dizy browser CAD workspace. Production domain: **cad.dizy.io**.

## Online version (0.2)

- DWG import using LibreDWG-Web WASM (experimental).
- DXF import, single-object move/rotate/delete, lines, rectangles, layers, temporary measurements, notes, undo/redo.
- DXF / SVG / project JSON / task ZIP exports. DWG export is not available online.
- Browser autosave; no accounts, shared cloud projects, or cross-device synchronization.
- Read-only 3D IFC viewer, sections, measurements, property inspection.

Drawings are processed on the device in workers. The web app has no upload or conversion API. The first CAD operation downloads the self-hosted Python/WASM runtime; subsequent operations reuse it. CAD import limit: 40 MB; IFC: 80 MB, subject to device memory. Modern desktop browser recommended.

## Build and run

Node.js 22 or 24, npm, and tar are required. The build downloads pinned, public runtime packages. Pyodide packages and ezdxf wheels are SHA-256 checked against their package metadata. No secrets are needed.

```sh
npm ci
npm run build
npm run dev
```

Open http://127.0.0.1:8780. Vercel uses `npm run build` and serves only `dist/`. The legacy `server.py` is retained for local compatibility and is never exposed online.

## Verification

```sh
npm run test:bim
DIZY_URL=http://127.0.0.1:8780 PLAYWRIGHT_CHANNEL=chrome npm test
npm run test:web
```

The browser tests exercise real editing/export, DXF import, IFC loading, and assert zero document-upload requests. The optional DWG test uses a synthetic fixture at `tests/artifacts/demo.dwg`, generated locally with an independently installed ODA converter. Private drawings and generated exports are excluded from Git and the build.

## Architecture and evolution

`src/cad/core.py` preserves the existing ezdxf editing semantics. `static/cad-worker.js` runs it in Pyodide and isolates the DWG converter. `static/cad-client.js` manages requests and timeout recovery. `src/bim/` hosts the IFC viewer. `scripts/build-web.mjs` creates a static, self-hosted distribution and source downloads. See [ROADMAP.md](ROADMAP.md) for CAD tools, supported DWG export, Supabase private projects and eventual advanced CAD/BIM stages.

## Licensing

Original Dizy Plan source and new first-party source: MIT. The combined web distribution includes GPL-3.0 LibreDWG-Web and is provided under GPLv3 terms, preserving MIT notices. Corresponding application and pinned LibreDWG source archives and license texts are available under `/source/` and linked in `/about.html`. Dependencies retain their licenses. No ODA binaries are distributed. The app is an independent Dizy product.
