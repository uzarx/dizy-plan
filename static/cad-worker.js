/* Worker transport is MIT; LibreDWG dependency remains GPL-3.0. See /about.html. */
let enginePromise;
let dwgPromise;
function progress(text) { postMessage({ progress: text }); }
async function engine() {
  if (!enginePromise) enginePromise = (async () => {
    progress('CAD dvigateli yuklanmoqda. Birinchi ochilish biroz vaqt oladi…');
    importScripts('/runtime/pyodide.js');
    const py = await loadPyodide({ indexURL: '/runtime/' });
    await py.loadPackage(['numpy', 'pyparsing', 'typing-extensions', 'fonttools']);
    const wheel = await fetch('/runtime/ezdxf-1.4.2-py3-none-any.whl');
    if (!wheel.ok) throw Error('CAD kutubxonasi yuklanmadi.');
    const site = py.runPython("import site; site.getsitepackages()[0]");
    py.unpackArchive(await wheel.arrayBuffer(), 'zip', { extractDir: site });
    const core = await fetch('/cad-core.py');
    if (!core.ok) throw Error('CAD kodi yuklanmadi.');
    await py.runPythonAsync(await core.text());
    return py;
  })().catch(error => { enginePromise = null; throw error; });
  return enginePromise;
}
async function convertDWG(bytes) {
  progress('DWG chizmasi ochilmoqda…');
  if (!dwgPromise) dwgPromise = import('/dwg/libredwg-web.js')
    .then(({ LibreDwg }) => LibreDwg.create('/dwg'))
    .catch(error => { dwgPromise = null; throw error; });
  const dwg = await dwgPromise;
  const result = dwg.dwg_write_dxf(bytes);
  if (!result?.length) throw Error('Bu DWG faylni ochib bo‘lmadi. AutoCAD’dan DXF nusxa olib qayta oching.');
  return result;
}
async function execute(action, payload) {
  if (action === 'import') {
    if (!payload.bytes?.byteLength || payload.bytes.byteLength > 40 * 1024 * 1024)
      throw Error('Fayl chegarasi: 40 MB.');
    if (!/\.(dxf|dwg)$/i.test(payload.name)) throw Error('DWG yoki DXF tanlang.');
    const isDWG = /\.dwg$/i.test(payload.name);
    const bytes = isDWG ? await convertDWG(payload.bytes) : new Uint8Array(payload.bytes);
    const py = await engine();
    progress('Chizma obyektlari tayyorlanmoqda…');
    py.globals.set('input_bytes', bytes);
    py.globals.set('input_name', payload.name);
    try {
      const result = JSON.parse(await py.runPythonAsync('json.dumps(scene(bytes(input_bytes), input_name), ensure_ascii=False)'));
      if (isDWG) result.warnings.push('DWG importi tajriba rejimida. Murakkab obyektlarni tekshiring; eksport DXF formatida.');
      return result;
    } finally { py.globals.delete('input_bytes'); py.globals.delete('input_name'); }
  }
  if (action === 'export') {
    if (!['dxf', 'zip'].includes(payload.format)) throw Error('Hozircha DXF, SVG yoki ZIP eksportini tanlang.');
    const py = await engine();
    progress('Tahrirlangan CAD fayli tayyorlanmoqda…');
    py.globals.set('export_payload', JSON.stringify(payload));
    try {
      const encoded = await py.runPythonAsync(`
payload = json.loads(export_payload)
project = payload['project']
result = doc_bytes(export_doc(project))
if payload['format'] == 'zip':
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('plan-edited.dxf', result)
        archive.writestr('project.dizy.json', json.dumps(project, ensure_ascii=False))
        archive.writestr('VAZIFA.md', instructions(project))
        if payload.get('preview'):
            archive.writestr('preview.svg', payload['preview'])
    result = out.getvalue()
base64.b64encode(result).decode()
`);
      return Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    } finally {
      py.globals.delete('export_payload');
      py.runPython("for key in ('payload', 'project', 'result', 'out', 'archive'):\n    globals().pop(key, None)");
    }
  }
  throw Error('Noma’lum amal.');
}
// Python and the converter share virtual filesystems; serialize requests.
let queue = Promise.resolve();
self.onmessage = ({ data: { id, action, payload } }) => {
  queue = queue.then(async () => {
    try {
      const result = await execute(action, payload);
      postMessage({ id, result }, result instanceof Uint8Array ? [result.buffer] : []);
    } catch (error) {
      console.error('CAD operation failed:', action, error.message);
      postMessage({ id, error: error.message || 'Faylni qayta ishlashda xato.' });
    }
  });
};
