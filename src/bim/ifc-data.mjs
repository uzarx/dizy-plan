// Shared by the browser worker and the parser regression test.
export function value(v) {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map(value).join(", ");
  if (typeof v === "object") return "value" in v ? value(v.value) : "";
  return v;
}

export function extractModel(api, modelID, progress = () => {}) {
  const elements = [],
    transfers = [],
    skipped = [];
  let triangles = 0;
  api.StreamAllMeshes(modelID, (flat) => {
    const line = api.GetLine(modelID, flat.expressID);
    const type = api.GetNameFromTypeCode(line.type).toUpperCase();
    if (type === "IFCOPENINGELEMENT") return;
    const parts = [];
    for (let i = 0; i < flat.geometries.size(); i++) {
      const placed = flat.geometries.get(i);
      const geo = api.GetGeometry(modelID, placed.geometryExpressID);
      try {
        const vertices = api
          .GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize())
          .slice();
        const indices = api
          .GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize())
          .slice();
        if (!vertices.length || !indices.length) continue;
        if (vertices.some((v) => !Number.isFinite(v)))
          throw new Error("Invalid IFC geometry");
        parts.push({
          vertices,
          indices,
          matrix: Array.from(placed.flatTransformation),
          color: [
            placed.color.x,
            placed.color.y,
            placed.color.z,
            placed.color.w,
          ],
        });
        transfers.push(vertices.buffer, indices.buffer);
        triangles += indices.length / 3;
      } finally {
        geo.delete();
      }
    }
    if (parts.length)
      elements.push({
        id: flat.expressID,
        guid: String(value(line.GlobalId)),
        name: String(value(line.Name) || type),
        type,
        parts,
      });
    else skipped.push(flat.expressID);
    if (elements.length % 20 === 0) progress(elements.length);
  });
  if (!elements.length)
    throw new Error("IFC faylida ko‘rsatiladigan 3D geometriya topilmadi.");
  return {
    elements,
    transfers,
    triangles,
    skipped,
    schema: api.GetModelSchema(modelID),
  };
}

export async function elementProperties(api, modelID, id) {
  const line = api.GetLine(modelID, id);
  const basic = {};
  for (const [key, v] of Object.entries(line)) {
    if (
      [
        "expressID",
        "type",
        "ObjectPlacement",
        "Representation",
        "OwnerHistory",
      ].includes(key)
    )
      continue;
    if (v && v.type === 5) continue; // handle references, not values
    const val = value(v);
    if (val !== "") basic[key] = val;
  }
  const groups = [{ name: "IFC ma’lumotlari", values: basic }];
  const psets = await api.properties.getPropertySets(modelID, id, true, false);
  // web-ifc's includeTypeProperties=true returns ONLY type psets, not both.
  for (const type of await api.properties.getTypeProperties(
    modelID,
    id,
    false,
  )) {
    for (const ref of type.HasPropertySets || [])
      psets.push(api.GetLine(modelID, ref.value, true));
  }
  for (const pset of psets) {
    const values = {};
    for (const p of pset.HasProperties || pset.Quantities || []) {
      let val = p.NominalValue;
      if (val == null) val = p.ListValues || p.EnumerationValues;
      if (val == null) {
        const key = Object.keys(p).find(
          (k) => /Value$/.test(k) && k !== "NominalValue",
        );
        if (key) val = p[key];
      }
      if (val != null) values[String(value(p.Name))] = value(val);
    }
    if (Object.keys(values).length)
      groups.push({ name: String(value(pset.Name) || "Xususiyatlar"), values });
  }
  return groups;
}
