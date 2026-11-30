/* CAD documents stay in a worker on this device. Only public runtime assets are fetched. */
(() => {
  let worker, sequence = 0;
  const pending = new Map();
  function fail(message) {
    worker?.terminate();
    worker = null;
    for (const task of pending.values()) { clearTimeout(task.timer); task.reject(Error(message)); }
    pending.clear();
  }
  function start() {
    if (worker) return;
    worker = new Worker('/cad-worker.js');
    worker.onerror = () => fail('CAD dvigateli yuklanmadi. Internetni tekshirib, qayta urinib ko‘ring.');
    worker.onmessage = ({ data }) => {
      if (data.progress) {
        const label = document.querySelector('#busy-text');
        if (label) label.textContent = data.progress;
        return;
      }
      const task = pending.get(data.id);
      if (!task) return;
      clearTimeout(task.timer); pending.delete(data.id);
      data.error ? task.reject(Error(data.error)) : task.resolve(data.result);
    };
  }
  window.cad = {
    async request(action, payload = {}) {
      // A precomputed public demo makes the editor usable before loading the CAD engine.
      if (action === 'load') {
        if (payload.id !== 'demo') throw Error('Plan topilmadi.');
        const response = await fetch('/demo-scene.json');
        if (!response.ok) throw Error('Namuna plan yuklanmadi.');
        return response.json();
      }
      start();
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => fail('Faylni qayta ishlash vaqti tugadi. Kichikroq fayl bilan urinib ko‘ring.'), 180000);
        pending.set(id, { resolve, reject, timer });
        worker.postMessage({ id, action, payload }, payload.bytes ? [payload.bytes] : []);
      });
    }
  };
})();
