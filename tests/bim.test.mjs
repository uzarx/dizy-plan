import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import {
  extractModel,
  elementProperties,
  value,
} from "../src/bim/ifc-data.mjs";
const require = createRequire(import.meta.url),
  { IfcAPI } = require("web-ifc");

function geometryStats(element) {
  const box = new THREE.Box3();
  let volume = 0;
  for (const p of element.parts) {
    const matrix = new THREE.Matrix4()
      .makeRotationX(Math.PI / 2)
      .multiply(new THREE.Matrix4().fromArray(p.matrix));
    const vertices = [];
    for (let i = 0; i < p.vertices.length; i += 6) {
      const v = new THREE.Vector3(...p.vertices.slice(i, i + 3)).applyMatrix4(
        matrix,
      );
      vertices.push(v);
      box.expandByPoint(v);
    }
    let signed = 0;
    for (let i = 0; i < p.indices.length; i += 3) {
      const [a, b, c] = Array.from(
        p.indices.slice(i, i + 3),
        (index) => vertices[index],
      );
      signed += a.dot(new THREE.Vector3().crossVectors(b, c)) / 6;
    }
    volume += Math.abs(signed);
  }
  return { size: box.getSize(new THREE.Vector3()), volume };
}
for (const unit of ["m", "mm"])
  test(`Real IFC ${unit} units: wall opening, dimensions and psets survive parsing`, async () => {
    const api = new IfcAPI();
    await api.Init();
    const id = api.OpenModel(
      new Uint8Array(
        readFileSync(new URL(`fixtures/bim-${unit}.ifc`, import.meta.url)),
      ),
      { COORDINATE_TO_ORIGIN: true },
    );
    try {
      const result = extractModel(api, id);
      assert.equal(result.schema, "IFC4");
      assert.equal(result.elements.length, 2);
      assert.deepEqual(result.skipped, []);
      const wall = result.elements.find((e) => e.type === "IFCWALL");
      assert.ok(wall);
      const stats = geometryStats(wall);
      assert.ok(Math.abs(stats.size.x - 5) < 1e-5);
      assert.ok(Math.abs(stats.size.y - 0.25) < 1e-5);
      assert.ok(Math.abs(stats.size.z - 2.8) < 1e-5);
      assert.ok(
        Math.abs(stats.volume - (5 * 0.25 * 2.8 - 0.9 * 0.25 * 2.1)) < 1e-4,
        "opening must actually be removed, not drawn as a box",
      );
      const psets = await elementProperties(api, id, wall.id),
        custom = psets.find((g) => g.name === "Dizy_Test").values;
      assert.equal(custom.Height_mm, 2800);
      assert.equal(custom.Synthetic, true);
      assert.equal(custom.Zero, 0);
      assert.equal(custom.FalseValue, false);
      assert.equal(
        result.transfers.length,
        result.elements.reduce((n, e) => n + e.parts.length * 2, 0),
      );
    } finally {
      api.CloseModel(id);
    }
  });
test("IFC nominal values keep false, zero and lists", () => {
  assert.equal(value({ value: false }), false);
  assert.equal(value({ value: 0 }), 0);
  assert.equal(value([{ value: "a" }, { value: "b" }]), "a, b");
});
