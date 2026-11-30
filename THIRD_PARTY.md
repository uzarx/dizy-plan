# Third-party components

Python and development dependencies are installed by package managers. The BIM viewer also includes prebuilt browser libraries and WASM for offline use.

- [ezdxf](https://github.com/mozman/ezdxf): MIT; installs NumPy, fontTools, pyparsing and typing_extensions under their respective licenses.
- [Three.js](https://github.com/mrdoob/three.js): version 0.186.0, MIT; bundled in `static/bim/viewer.js`. License: `static/bim/three-LICENSE.txt`.
- [web-ifc](https://github.com/ThatOpen/engine_web-ifc): version 0.0.77, MPL-2.0; browser wrapper bundled in `static/bim/worker.js`, with the unmodified package WASM in `static/bim/web-ifc.wasm`. License: `static/bim/web-ifc-LICENSE.txt`. Corresponding upstream source is available from the linked project; the exact package version is pinned in `package-lock.json`.
- [esbuild](https://github.com/evanw/esbuild): MIT; development build tool only.
- [Playwright](https://github.com/microsoft/playwright): Apache-2.0; optional browser development tests only.
- [ODA File Converter](https://www.opendesign.com/guestfiles/oda_file_converter): optional external proprietary application. Obtain it directly from ODA under its terms. No ODA binaries or license rights are redistributed here.

The example apartment and synthetic IFC test fixtures were created specifically for this repository and is covered by the project's MIT license. They are not customer floor plans.

## Online 0.2 distribution

LibreDWG-Web 0.9.6: GPL-3.0, source commit 1f3e2632942effa15231118a4807eb03e4c4946d. Build hosts the complete matching upstream source archive and COPYING, as well as the application sources. Combined web distribution follows GPLv3; original MIT notices remain.
Pyodide 0.29.3: MPL-2.0, CPython and bundled packages retain their licenses. NumPy 2.2.5, fonttools 4.56.0, pyparsing 3.2.1, typing-extensions 4.15.0 come from the Pyodide lockfile; ezdxf 1.4.2 uses its pure Python wheel. License files ship within the runtime packages.
