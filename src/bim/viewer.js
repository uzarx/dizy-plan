import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const $ = (id) => document.getElementById(id);
const typeNames = {
  IFCWALL: "Devorlar",
  IFCWALLSTANDARDCASE: "Devorlar",
  IFCDOOR: "Eshiklar",
  IFCWINDOW: "Derazalar",
  IFCFURNITURE: "Mebellar",
  IFCFURNISHINGELEMENT: "Mebellar",
  IFCSANITARYTERMINAL: "Santexnika",
  IFCELECTRICAPPLIANCE: "Elektr jihozlari",
  IFCSLAB: "Pol plitalari",
  IFCCOVERING: "Qoplamalar",
  IFCRAILING: "To‘siqlar",
  IFCSPACE: "Xonalar",
  IFCBEAM: "To‘sinlar",
  IFCCOLUMN: "Ustunlar",
  IFCSTAIR: "Zinalar",
  IFCBUILDINGELEMENTPROXY: "Boshqa elementlar",
};
const stage = $("stage"),
  viewport = $("viewport");
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
} catch (err) {
  $("welcome").innerHTML =
    "<h1>WebGL 2 kerak</h1><p>3D ko‘rinish uchun brauzerning apparat tezlashtirishini yoqing.</p>";
  throw err;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;
renderer.localClippingEnabled = true;
renderer.domElement.tabIndex = 0;
renderer.domElement.setAttribute("aria-label", "Interaktiv 3D BIM model");
viewport.append(renderer.domElement);
const scene = new THREE.Scene();
const perspective = new THREE.PerspectiveCamera(38, 1, 0.01, 10000);
perspective.up.set(0, 0, 1);
const ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.01, 10000);
ortho.up.set(0, 1, 0);
let camera = perspective;
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.1;
controls.screenSpacePanning = true;
controls.maxPolarAngle = Math.PI * 0.495;
const hemi = new THREE.HemisphereLight(0xffffff, 0x929a80, 2.4);
hemi.up.set(0, 0, 1);
hemi.position.set(0, 0, 30);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff9ed, 3.0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.012;
sun.shadow.bias = -0.0001;
sun.shadow.radius = 3;
scene.add(sun, sun.target);
const fill = new THREE.DirectionalLight(0xcbdbe7, 1.0);
fill.position.set(-10, 15, 20);
scene.add(fill);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.ShadowMaterial({ color: 0x304236, opacity: 0.19 }),
);
ground.receiveShadow = true;
scene.add(ground);
let root = new THREE.Group();
scene.add(root);
const measurement = new THREE.Group();
scene.add(measurement);
const raycaster = new THREE.Raycaster();
const cutPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1.2);
let records = new Map(),
  pickMeshes = [],
  modelBox = new THREE.Box3(),
  modelCenter = new THREE.Vector3(),
  modelSize = new THREE.Vector3(10, 10, 3),
  radius = 10;
let activeWorker = null,
  pendingWorker = null,
  loadGeneration = 0,
  selectedID = null,
  tool = "orbit",
  sectionOn = false,
  explodeOn = false,
  points = [],
  measureLabel = null,
  loadedName = "",
  pointerStart = null,
  toastTimer;
let treeSearchTimer;

function toast(text, duration = 4200) {
  clearTimeout(toastTimer);
  $("toast").textContent = text;
  $("toast").hidden = false;
  toastTimer = setTimeout(() => {
    $("toast").hidden = true;
  }, duration);
}
function download(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
function busy(on, text = "IFC ochilmoqda…") {
  $("busy").hidden = !on;
  $("busy-text").textContent = text;
  $("open").disabled = on;
  $("sample").disabled = on;
}
function resize() {
  const { width, height } = viewport.getBoundingClientRect();
  if (!width || !height) return;
  renderer.setSize(width, height);
  perspective.aspect = width / height;
  perspective.updateProjectionMatrix();
  if (camera === ortho) {
    const h = ortho.top;
    ortho.left = (-h * width) / height;
    ortho.right = (h * width) / height;
    ortho.updateProjectionMatrix();
  }
}
new ResizeObserver(resize).observe(viewport);
function setCamera(cam) {
  camera = cam;
  controls.object = cam;
  controls.update();
  resize();
}
function currentBounds() {
  const box = new THREE.Box3();
  for (const rec of records.values())
    if (rec.group.visible && rec.type !== "IFCSPACE")
      box.union(new THREE.Box3().setFromObject(rec.group));
  return box.isEmpty() ? modelBox.clone() : box;
}
function fit(box = currentBounds(), direction = null) {
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3()),
    size = box.getSize(new THREE.Vector3());
  const r = Math.max(size.length() / 2, 0.05);
  if (camera === ortho) {
    let h = Math.max(size.y, size.x / perspective.aspect) * 0.61;
    ortho.top = h;
    ortho.bottom = -h;
    ortho.left = -h * perspective.aspect;
    ortho.right = h * perspective.aspect;
    ortho.zoom = 1;
    ortho.position.copy(center).add(new THREE.Vector3(0, 0, r * 5));
    ortho.near = 0.001;
    ortho.far = r * 30 + 100;
    ortho.updateProjectionMatrix();
  } else {
    const dir =
      direction || camera.position.clone().sub(controls.target).normalize();
    if (dir.length() < 0.1) dir.set(1, -1, 1);
    dir.normalize();
    const vf = THREE.MathUtils.degToRad(perspective.fov / 2),
      hf = Math.atan(Math.tan(vf) * perspective.aspect),
      right = new THREE.Vector3().crossVectors(camera.up, dir).normalize(),
      up = new THREE.Vector3().crossVectors(dir, right).normalize();
    let distance = 0.1;
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const p = new THREE.Vector3(x, y, z).sub(center);
          distance = Math.max(
            distance,
            p.dot(dir) +
              Math.max(
                Math.abs(p.dot(right)) / Math.tan(hf),
                Math.abs(p.dot(up)) / Math.tan(vf),
              ),
          );
        }
    camera.position.copy(center).addScaledVector(dir, distance * 1.22);
    camera.near = Math.max(r / 10000, 0.001);
    camera.far = Math.max(r * 100, 1000);
    camera.updateProjectionMatrix();
  }
  controls.target.copy(center);
  controls.minDistance = r * 0.04;
  controls.maxDistance = r * 20;
  controls.update();
}
function view(name) {
  if (!records.size) return;
  if (name === "top") {
    setCamera(ortho);
    controls.enableRotate = false;
    fit();
    $("view-name").textContent = "Yuqoridan · ortografik";
  } else {
    setCamera(perspective);
    controls.enableRotate = tool !== "pan";
    fit(
      currentBounds(),
      name === "front"
        ? new THREE.Vector3(0, -1, 0.02)
        : name === "right"
          ? new THREE.Vector3(1, 0, 0.02)
          : new THREE.Vector3(1, -1.45, 1.3),
    );
    $("view-name").textContent =
      name === "front"
        ? "Old ko‘rinish"
        : name === "right"
          ? "O‘ng ko‘rinish"
          : "Perspektiva";
  }
}
function disposeGroup(group) {
  group.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      for (const m of Array.isArray(obj.material)
        ? obj.material
        : [obj.material])
        m.dispose();
    }
  });
  group.clear();
}
function makeModel(elements) {
  const next = new THREE.Group(),
    nextRecords = new Map(),
    meshes = [];
  // web-ifc produces Y-up rendering coordinates; the Dizy viewer uses IFC Z-up.
  const zUp = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  for (const el of elements) {
    const group = new THREE.Group();
    group.name = el.name;
    group.userData.id = el.id;
    for (const part of el.parts) {
      const geometry = new THREE.BufferGeometry();
      const buf = new THREE.InterleavedBuffer(part.vertices, 6);
      geometry.setAttribute(
        "position",
        new THREE.InterleavedBufferAttribute(buf, 3, 0),
      );
      geometry.setAttribute(
        "normal",
        new THREE.InterleavedBufferAttribute(buf, 3, 3),
      );
      geometry.setIndex(new THREE.BufferAttribute(part.indices, 1));
      geometry.applyMatrix4(new THREE.Matrix4().fromArray(part.matrix));
      geometry.applyMatrix4(zUp);
      geometry.computeBoundingBox();
      const c = part.color;
      const material = new THREE.MeshStandardMaterial({
        color: new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace),
        roughness: 0.82,
        metalness: 0,
        side: THREE.DoubleSide,
        transparent: c[3] < 0.99,
        opacity: Math.max(0.18, c[3]),
        depthWrite: c[3] >= 0.99,
        clippingPlanes: [],
      });
      if (el.type === "IFCSPACE") {
        material.transparent = true;
        material.opacity = 0.13;
        material.depthWrite = false;
      }
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = c[3] > 0.8;
      mesh.receiveShadow = true;
      mesh.userData.id = el.id;
      group.add(mesh);
      meshes.push(mesh);
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry, 28),
        new THREE.LineBasicMaterial({
          color: 0x526459,
          transparent: true,
          opacity: 0.25,
          clippingPlanes: [],
        }),
      );
      edges.raycast = () => {};
      group.add(edges);
    }
    const box = new THREE.Box3().setFromObject(group);
    group.visible = el.type !== "IFCSPACE";
    next.add(group);
    nextRecords.set(el.id, {
      ...el,
      parts: undefined,
      group,
      center: box.getCenter(new THREE.Vector3()),
      size: box.getSize(new THREE.Vector3()),
      baseVisible: el.type !== "IFCSPACE",
    });
  }
  return { root: next, records: nextRecords, meshes };
}
function installModel(data, name, worker) {
  let built;
  try {
    built = makeModel(data.elements);
  } catch (err) {
    toast("Modelni chizishda xato: " + err.message);
    worker.terminate();
    pendingWorker = null;
    busy(false);
    return;
  }
  activeWorker?.terminate();
  activeWorker = worker;
  pendingWorker = null;
  scene.remove(root);
  disposeGroup(root);
  root = built.root;
  records = built.records;
  pickMeshes = built.meshes;
  scene.add(root);
  loadedName = name;
  selectedID = null;
  sectionOn = false;
  explodeOn = false;
  $("section").classList.remove("active");
  $("section").setAttribute("aria-pressed", "false");
  $("section-panel").hidden = true;
  $("explode").classList.remove("active");
  $("explode").setAttribute("aria-pressed", "false");
  $("explode-panel").hidden = true;
  $("explode-range").value = 0;
  $("explode-value").textContent = "0%";
  clearMeasure();
  setTool("orbit", false);
  $("search").value = "";
  modelBox = currentBounds();
  modelCenter = modelBox.getCenter(new THREE.Vector3());
  modelSize = modelBox.getSize(new THREE.Vector3());
  radius = Math.max(modelSize.length() / 2, 0.1);
  ground.position.set(modelCenter.x, modelCenter.y, modelBox.min.z - 0.008);
  ground.scale.setScalar(radius * 10);
  sun.position
    .copy(modelCenter)
    .add(new THREE.Vector3(-radius, -radius * 0.7, radius * 2));
  sun.target.position.copy(modelCenter);
  Object.assign(sun.shadow.camera, {
    left: -radius * 1.6,
    right: radius * 1.6,
    top: radius * 1.6,
    bottom: -radius * 1.6,
    near: 0.05,
    far: radius * 8,
  });
  sun.shadow.camera.updateProjectionMatrix();
  $("cut-height").min = Math.floor((modelBox.min.z * 1000 + 0.001) / 10) * 10;
  $("cut-height").max = Math.ceil((modelBox.max.z * 1000 - 0.001) / 10) * 10;
  $("cut-height").value =
    Math.round((modelBox.min.z + modelSize.z * 0.47) * 100) * 10;
  updateCut();
  $("welcome").hidden = true;
  $("file-name").textContent = name;
  $("file-detail").textContent =
    `${data.schema} · ${records.size} element · lokal model`;
  $("element-count").textContent = records.size;
  $("schema").textContent = data.schema + " · model ochildi";
  $("stats").textContent =
    `${records.size} element · ${new Intl.NumberFormat("en").format(data.triangles)} uchburchak`;
  renderTree();
  showOverview();
  view("iso");
  busy(false);
  if (data.skipped.length)
    toast(
      `${data.skipped.length} element geometriyasiz o‘tkazib yuborildi.`,
      7000,
    );
  else toast("Model ochildi. Elementni bosib xususiyatlarini ko‘ring.");
}
async function openBytes(buffer, name) {
  const bytes = new Uint8Array(buffer);
  if (buffer.byteLength > 80 * 1024 * 1024) {
    toast("Hozircha 80 MB gacha IFC fayl tanlang.");
    return;
  }
  if (
    !new TextDecoder().decode(bytes.slice(0, 1000)).includes("ISO-10303-21")
  ) {
    toast("Bu STEP IFC fayli emas. .ifc formatini tanlang.");
    return;
  }
  const generation = ++loadGeneration;
  pendingWorker?.terminate();
  busy(true);
  const worker = new Worker("/bim/worker.js", { type: "module" });
  pendingWorker = worker;
  worker.onmessage = ({ data }) => {
    if (generation !== loadGeneration && worker !== activeWorker) return;
    if (data.type === "progress")
      $("busy-text").textContent = `${data.count} element o‘qildi…`;
    else if (data.type === "loaded") installModel(data, name, worker);
    else if (
      data.type === "properties" &&
      worker === activeWorker &&
      data.id === selectedID
    )
      renderProperties(records.get(data.id), data.groups);
    else if (data.type === "error") {
      if (data.operation === "load") {
        worker.terminate();
        pendingWorker = null;
        busy(false);
        toast(data.message, 7000);
      } else if (worker === activeWorker)
        toast("Xususiyatlarni o‘qib bo‘lmadi: " + data.message);
    }
  };
  worker.onerror = (err) => {
    if (worker === pendingWorker) {
      worker.terminate();
      pendingWorker = null;
      busy(false);
    }
    toast(
      "IFC o‘qish xatosi: " + (err.message || "Qayta urinib ko‘ring."),
      7000,
    );
  };
  worker.postMessage({ type: "load", buffer }, [buffer]);
}
async function openFile(file) {
  if (!file) return;
  if (file.size > 80 * 1024 * 1024) {
    toast("Hozircha 80 MB gacha IFC fayl tanlang.");
    return;
  }
  if (!/\.ifc$/i.test(file.name)) {
    toast("IFC fayl tanlang. RVT uchun avval Revit’dan IFC eksport qiling.");
    return;
  }
  try {
    await openBytes(await file.arrayBuffer(), file.name);
  } catch (err) {
    toast("Fayl ochilmadi: " + err.message);
    busy(false);
  }
}
async function openSample() {
  try {
    const info = await fetch("/bim/info.json").then((r) => r.json());
    if (!info.sample) {
      toast("Lokal model topilmadi. IFC ochish tugmasidan foydalaning.");
      return;
    }
    const res = await fetch("/bim/sample.ifc");
    if (!res.ok) throw Error("Model topilmadi");
    await openBytes(await res.arrayBuffer(), info.name);
  } catch (err) {
    toast(err.message);
    busy(false);
  }
}
$("open").onclick = $("welcome-open").onclick = () => $("ifc-file").click();
$("ifc-file").onchange = (ev) => {
  openFile(ev.target.files[0]);
  ev.target.value = "";
};
$("sample").onclick = openSample;
$("cancel-load").onclick = () => {
  loadGeneration++;
  pendingWorker?.terminate();
  pendingWorker = null;
  busy(false);
  toast("Yuklash bekor qilindi.");
};
let dragCount = 0;
document.addEventListener("dragenter", (ev) => {
  if (ev.dataTransfer?.types.includes("Files")) {
    ev.preventDefault();
    dragCount++;
    document.body.classList.add("dragging");
  }
});
document.addEventListener("dragleave", () => {
  if (--dragCount <= 0) document.body.classList.remove("dragging");
});
document.addEventListener("dragover", (ev) => ev.preventDefault());
document.addEventListener("drop", (ev) => {
  ev.preventDefault();
  dragCount = 0;
  document.body.classList.remove("dragging");
  openFile(ev.dataTransfer.files[0]);
});

function renderTree() {
  const filter = $("search").value.trim().toLocaleLowerCase(),
    container = $("tree");
  container.replaceChildren();
  const groups = new Map();
  for (const rec of records.values()) {
    if (
      filter &&
      !`${rec.name} ${rec.type} ${typeNames[rec.type] || ""}`
        .toLocaleLowerCase()
        .includes(filter)
    )
      continue;
    if (!groups.has(rec.type)) groups.set(rec.type, []);
    groups.get(rec.type).push(rec);
  }
  for (const [type, list] of groups) {
    const detail = document.createElement("details");
    detail.open =
      Boolean(filter) || ["IFCWALL", "IFCDOOR", "IFCWINDOW"].includes(type);
    const summary = document.createElement("summary"),
      label = document.createElement("span"),
      count = document.createElement("small"),
      eye = document.createElement("button");
    label.textContent = typeNames[type] || type;
    count.textContent = list.length;
    eye.textContent = list.some((r) => r.group.visible) ? "◉" : "○";
    eye.className = "type-eye";
    eye.setAttribute(
      "aria-label",
      `${typeNames[type] || type} ko‘rinishini almashtirish`,
    );
    eye.onclick = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const visible = !list.some((r) => r.group.visible);
      list.forEach((r) => (r.group.visible = visible));
      clearMeasure();
      renderTree();
    };
    summary.append(label, count, eye);
    detail.append(summary);
    for (const rec of list) {
      const row = document.createElement("div");
      row.className =
        "tree-row" +
        (rec.id === selectedID ? " selected" : "") +
        (!rec.group.visible ? " dim" : "");
      row.dataset.id = rec.id;
      const button = document.createElement("button");
      button.className = "element-name";
      button.title = rec.name;
      button.textContent = rec.name;
      button.onclick = () => select(rec.id);
      const visibility = document.createElement("button");
      visibility.className = "type-eye";
      visibility.textContent = rec.group.visible ? "◉" : "○";
      visibility.setAttribute(
        "aria-label",
        rec.name + " — " + (rec.group.visible ? "yashirish" : "ko‘rsatish"),
      );
      visibility.onclick = () => {
        rec.group.visible = !rec.group.visible;
        clearMeasure();
        renderTree();
      };
      row.append(button, visibility);
      detail.append(row);
    }
    container.append(detail);
  }
  if (!groups.size) {
    const p = document.createElement("p");
    p.className = "muted empty-tree";
    p.textContent = "Mos element topilmadi.";
    container.append(p);
  }
}
$("search").addEventListener("input", () => {
  clearTimeout(treeSearchTimer);
  treeSearchTimer = setTimeout(renderTree, 120);
});
function propertyGroup(name, values) {
  const group = document.createElement("section");
  group.className = "property-group";
  const title = document.createElement("h3");
  title.textContent = name;
  group.append(title);
  for (const [key, val] of Object.entries(values)) {
    const row = document.createElement("div");
    row.className = "property-row";
    const k = document.createElement("span"),
      v = document.createElement("span");
    k.textContent = key;
    v.textContent =
      typeof val === "boolean" ? (val ? "Ha" : "Yo‘q") : String(val);
    row.append(k, v);
    group.append(row);
  }
  return group;
}
function showOverview() {
  const panel = $("inspector");
  panel.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = "Model ochildi.";
  const p = document.createElement("p");
  p.textContent =
    "Elementni tanlang: uning nomi, GUID va IFC xususiyatlari shu yerda ko‘rinadi.";
  panel.append(
    title,
    p,
    propertyGroup("Model haqida", {
      Fayl: loadedName,
      Elementlar: records.size,
      "Gabarit X": (modelSize.x * 1000).toFixed(0) + " mm",
      "Gabarit Y": (modelSize.y * 1000).toFixed(0) + " mm",
      "Gabarit Z": (modelSize.z * 1000).toFixed(0) + " mm",
    }),
  );
  $("selection-actions").hidden = true;
  $("selection-tag").textContent = "BIM";
}
function renderProperties(rec, groups) {
  if (!rec) return;
  const panel = $("inspector");
  panel.replaceChildren();
  const label = document.createElement("div");
  label.className = "element-type";
  label.textContent = rec.type;
  const title = document.createElement("h2");
  title.textContent = rec.name;
  panel.append(label, title);
  panel.append(
    propertyGroup("Geometrik gabarit", {
      X: (rec.size.x * 1000).toFixed(0) + " mm",
      Y: (rec.size.y * 1000).toFixed(0) + " mm",
      Z: (rec.size.z * 1000).toFixed(0) + " mm",
      GUID: rec.guid,
    }),
  );
  if (groups)
    groups.forEach((g) => panel.append(propertyGroup(g.name, g.values)));
  else {
    const p = document.createElement("p");
    p.textContent = "BIM xususiyatlari o‘qilmoqda…";
    panel.append(p);
  }
  $("selection-tag").textContent = "#" + rec.id;
  $("selection-actions").hidden = false;
}
function select(id) {
  selectedID = id;
  for (const rec of records.values())
    rec.group.traverse((obj) => {
      if (obj.isMesh)
        obj.material.emissive.setHex(rec.id === id ? 0x335e39 : 0x000000);
    });
  document
    .querySelectorAll(".tree-row")
    .forEach((r) =>
      r.classList.toggle("selected", Number(r.dataset.id) === id),
    );
  const rec = records.get(id);
  if (!rec) {
    showOverview();
    return;
  }
  $("properties-panel").hidden = false;
  $("toggle-properties").classList.add("active");
  $("toggle-properties").setAttribute("aria-pressed", "true");
  if (innerWidth < 930) {
    $("tree-panel").hidden = true;
    $("toggle-tree").classList.remove("active");
    $("toggle-tree").setAttribute("aria-pressed", "false");
  }
  renderProperties(rec);
  activeWorker.postMessage({ type: "properties", id });
}
function restore() {
  records.forEach((rec) => {
    rec.group.visible = rec.baseVisible;
  });
  clearMeasure();
  renderTree();
}
$("restore").onclick = restore;
$("hide").onclick = () => {
  const rec = records.get(selectedID);
  if (rec) {
    rec.group.visible = false;
    clearMeasure();
    renderTree();
  }
};
$("isolate").onclick = () => {
  if (selectedID == null) return;
  records.forEach((rec) => (rec.group.visible = rec.id === selectedID));
  clearMeasure();
  renderTree();
  fit();
  toast("Qaytarish uchun “Hammasini ko‘rsatish” ni bosing.");
};
$("focus").onclick = () => {
  const rec = records.get(selectedID);
  if (rec) {
    rec.group.visible = true;
    fit(new THREE.Box3().setFromObject(rec.group));
    renderTree();
  }
};
for (const name of ["tree", "properties"])
  $("toggle-" + name).onclick = () => {
    const panel = $(name + "-panel");
    panel.hidden = !panel.hidden;
    $("toggle-" + name).classList.toggle("active", !panel.hidden);
    $("toggle-" + name).setAttribute("aria-pressed", String(!panel.hidden));
  };

function updateCut() {
  cutPlane.constant = Number($("cut-height").value) / 1000;
  $("cut-value").textContent =
    new Intl.NumberFormat("en").format(Number($("cut-height").value)) + " mm";
  root.traverse((obj) => {
    if (obj.material) obj.material.clippingPlanes = sectionOn ? [cutPlane] : [];
  });
  renderer.shadowMap.needsUpdate = true;
}
$("cut-height").oninput = () => {
  clearMeasure();
  updateCut();
};
$("section").onclick = () => {
  sectionOn = !sectionOn;
  $("section").classList.toggle("active", sectionOn);
  $("section").setAttribute("aria-pressed", String(sectionOn));
  $("section-panel").hidden = !sectionOn;
  $("explode-panel").hidden = true;
  $("measure-panel").hidden = true;
  clearMeasure();
  updateCut();
};
function explode(amount) {
  for (const rec of records.values()) {
    const direction = rec.center.clone().sub(modelCenter);
    rec.group.position.copy(direction).multiplyScalar(amount * 0.7);
  }
  clearMeasure();
  $("explode-value").textContent = Math.round(amount * 100) + "%";
}
$("explode").onclick = () => {
  explodeOn = !explodeOn;
  $("explode").classList.toggle("active", explodeOn);
  $("explode").setAttribute("aria-pressed", String(explodeOn));
  $("explode-panel").hidden = !explodeOn;
  $("section-panel").hidden = true;
  $("measure-panel").hidden = true;
  if (!explodeOn) {
    $("explode-range").value = 0;
    explode(0);
  } else if (tool === "measure") setTool("orbit");
};
$("explode-range").oninput = () =>
  explode(Number($("explode-range").value) / 100);
function setTool(name, changeView = true) {
  tool = name;
  document.querySelectorAll("[data-tool]").forEach((b) => {
    b.classList.toggle("active", b.dataset.tool === name);
    b.setAttribute("aria-pressed", String(b.dataset.tool === name));
  });
  controls.mouseButtons.LEFT =
    name === "pan" ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
  controls.enableRotate = name !== "pan" && camera !== ortho;
  if (name === "orbit" && camera === ortho && changeView) view("iso");
  $("measure-panel").hidden = name !== "measure";
  if (name === "measure") {
    $("section-panel").hidden = true;
    $("explode-panel").hidden = true;
    if (Number($("explode-range").value) > 0) {
      $("explode-range").value = 0;
      explode(0);
      toast("O‘lchash uchun ajratilgan elementlar asl joyiga qaytarildi.");
    }
    $("hint").textContent =
      "Ikki sirt nuqtasini bosing · burchakka yaqin bosilsa nuqtaga yopishadi";
  } else
    $("hint").textContent =
      name === "pan"
        ? "Chap tugma — ko‘rinishni surish · scroll — masshtab"
        : "Chap tugma — aylantirish · o‘ng tugma — surish · scroll — masshtab";
  renderer.domElement.style.cursor =
    name === "measure" ? "crosshair" : name === "pan" ? "grab" : "default";
}
document
  .querySelectorAll("[data-tool]")
  .forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
document
  .querySelectorAll("[data-view]")
  .forEach((b) => (b.onclick = () => view(b.dataset.view)));
$("fit").onclick = () => fit();
$("home").onclick = () => {
  restore();
  sectionOn = false;
  $("section").classList.remove("active");
  $("section").setAttribute("aria-pressed", "false");
  $("section-panel").hidden = true;
  updateCut();
  explodeOn = false;
  $("explode-range").value = 0;
  explode(0);
  $("explode-panel").hidden = true;
  $("explode").classList.remove("active");
  $("explode").setAttribute("aria-pressed", "false");
  setTool("orbit");
  view("iso");
};

function hitAt(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  raycaster.setFromCamera(
    new THREE.Vector2(
      ((ev.clientX - r.left) / r.width) * 2 - 1,
      (-(ev.clientY - r.top) / r.height) * 2 + 1,
    ),
    camera,
  );
  const visible = pickMeshes.filter(
    (m) =>
      records.get(m.userData.id).group.visible &&
      records.get(m.userData.id).type !== "IFCSPACE",
  );
  return raycaster
    .intersectObjects(visible, false)
    .find((hit) => !sectionOn || cutPlane.distanceToPoint(hit.point) >= -1e-7);
}
function snap(hit, ev) {
  let best = hit.point.clone(),
    distance = 12;
  const r = renderer.domElement.getBoundingClientRect(),
    attr = hit.object.geometry.attributes.position;
  for (const index of [hit.face.a, hit.face.b, hit.face.c]) {
    const v = new THREE.Vector3()
      .fromBufferAttribute(attr, index)
      .applyMatrix4(hit.object.matrixWorld);
    if (sectionOn && cutPlane.distanceToPoint(v) < -1e-7) continue;
    const p = v.clone().project(camera);
    const d = Math.hypot(
      ((p.x + 1) * r.width) / 2 + r.left - ev.clientX,
      ((-p.y + 1) * r.height) / 2 + r.top - ev.clientY,
    );
    if (d < distance) {
      distance = d;
      best = v;
    }
  }
  return best;
}
function clearMeasure() {
  points = [];
  disposeGroup(measurement);
  $("labels").replaceChildren();
  measureLabel = null;
  $("measure-value").textContent = "Ikki sirt nuqtasini tanlang";
  $("measure-detail").textContent =
    "O‘lchov model birligidan millimetrga o‘giriladi.";
}
function addPoint(point) {
  if (points.length === 2) clearMeasure();
  points.push(point);
  const marker = new THREE.Mesh(
    new THREE.SphereGeometry(Math.max(radius * 0.003, 0.012), 12, 10),
    new THREE.MeshBasicMaterial({ color: 0x3b815b, depthTest: false }),
  );
  marker.position.copy(point);
  marker.renderOrder = 20;
  measurement.add(marker);
  if (points.length === 1) {
    $("measure-value").textContent = "Ikkinchi nuqtani tanlang";
    return;
  }
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color: 0x285e45, depthTest: false }),
  );
  line.renderOrder = 20;
  measurement.add(line);
  const delta = points[1].clone().sub(points[0]),
    length = delta.length() * 1000,
    text =
      new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(length) +
      " mm";
  $("measure-value").textContent = text;
  $("measure-detail").textContent =
    `3D masofa · ΔX ${Math.abs(delta.x * 1000).toFixed(0)} · ΔY ${Math.abs(delta.y * 1000).toFixed(0)} · ΔZ ${Math.abs(delta.z * 1000).toFixed(0)} mm`;
  measureLabel = document.createElement("div");
  measureLabel.className = "measure-label";
  measureLabel.textContent = text;
  $("labels").append(measureLabel);
}
$("clear-measure").onclick = clearMeasure;
renderer.domElement.addEventListener("pointerdown", (ev) => {
  if (ev.button === 0) pointerStart = [ev.clientX, ev.clientY];
});
renderer.domElement.addEventListener("pointerup", (ev) => {
  if (ev.button !== 0 || !pointerStart) return;
  const distance = Math.hypot(
    ev.clientX - pointerStart[0],
    ev.clientY - pointerStart[1],
  );
  pointerStart = null;
  if (distance > 5 || !records.size) return;
  const hit = hitAt(ev);
  if (!hit) {
    if (tool !== "measure") select(null);
    return;
  }
  if (tool === "measure") addPoint(snap(hit, ev));
  else if (tool === "orbit") select(hit.object.userData.id);
});
renderer.domElement.addEventListener("dblclick", (ev) => {
  if (tool === "measure") return;
  const hit = hitAt(ev);
  if (hit) {
    select(hit.object.userData.id);
    fit(
      new THREE.Box3().setFromObject(records.get(hit.object.userData.id).group),
    );
  }
});
$("screenshot").onclick = () => {
  if (!records.size) {
    toast("Avval model oching.");
    return;
  }
  renderer.render(scene, camera);
  const out = document.createElement("canvas");
  out.width = renderer.domElement.width;
  out.height = renderer.domElement.height;
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#eff0e9";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(renderer.domElement, 0, 0);
  ctx.fillStyle = "#3e6048";
  ctx.font = "18px sans-serif";
  ctx.fillText("dizyCAD / " + loadedName, 24, 34);
  out.toBlob((blob) =>
    download(blob, loadedName.replace(/\.ifc$/i, "") + "-view.png"),
  );
};
document.addEventListener("keydown", (ev) => {
  if (["INPUT", "TEXTAREA", "SELECT"].includes(ev.target.tagName)) return;
  if (ev.key.toLowerCase() === "f") {
    ev.preventDefault();
    fit();
  }
  if (ev.key === "Escape") {
    clearMeasure();
    select(null);
    setTool("orbit");
  }
  if (ev.key.toLowerCase() === "m") setTool("measure");
});
if (innerWidth < 930) {
  $("tree-panel").hidden = true;
  $("properties-panel").hidden = true;
  for (const id of ["toggle-tree", "toggle-properties"]) {
    $(id).classList.remove("active");
    $(id).setAttribute("aria-pressed", "false");
  }
}
function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
  if (measureLabel && points.length === 2) {
    const p = points[0]
      .clone()
      .add(points[1])
      .multiplyScalar(0.5)
      .project(camera);
    measureLabel.style.left = ((p.x + 1) / 2) * viewport.clientWidth + "px";
    measureLabel.style.top =
      ((-p.y + 1) / 2) * viewport.clientHeight - 18 + "px";
    measureLabel.hidden = p.z > 1 || p.z < -1;
  }
}
resize();
animate();
// A local, ignored sample is convenient on this workstation; no client plan is bundled.
fetch("/bim/info.json")
  .then((r) => r.json())
  .then((info) => {
    if (info.sample) openSample();
    else $("sample").hidden = true;
  })
  .catch(() => {
    $("sample").hidden = true;
  });
