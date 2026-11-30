import { IfcAPI } from "web-ifc";
import { extractModel, elementProperties } from "./ifc-data.mjs";
let api, modelID;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === "load") {
      api = new IfcAPI();
      await api.Init((path) => new URL(path, self.location.href).href, true);
      modelID = api.OpenModel(new Uint8Array(data.buffer), {
        COORDINATE_TO_ORIGIN: true,
        CIRCLE_SEGMENTS: 24,
      });
      if (modelID < 0) throw new Error("IFC faylini o‘qib bo‘lmadi.");
      const result = extractModel(api, modelID, (count) =>
        self.postMessage({ type: "progress", count }),
      );
      self.postMessage(
        {
          type: "loaded",
          elements: result.elements,
          schema: result.schema,
          triangles: result.triangles,
          skipped: result.skipped,
        },
        result.transfers,
      );
    } else if (data.type === "properties") {
      const groups = await elementProperties(api, modelID, data.id);
      self.postMessage({ type: "properties", id: data.id, groups });
    }
  } catch (err) {
    self.postMessage({
      type: "error",
      operation: data.type,
      message: String(err.message || err),
    });
  }
};
