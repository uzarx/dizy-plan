import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";
await mkdir("static/bim", { recursive: true });
await build({
  entryPoints: { viewer: "src/bim/viewer.js", worker: "src/bim/worker.js" },
  outdir: "static/bim",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["es2022"],
  minify: true,
  legalComments: "linked",
});
await copyFile("node_modules/web-ifc/web-ifc.wasm", "static/bim/web-ifc.wasm");
await copyFile(
  "node_modules/web-ifc/LICENSE.md",
  "static/bim/web-ifc-LICENSE.txt",
);
await copyFile("node_modules/three/LICENSE", "static/bim/three-LICENSE.txt");
console.log("BIM viewer built; runtime assets are local.");
