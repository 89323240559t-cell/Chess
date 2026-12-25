/* Локальные нейросети: фигуры и внутренние углы клеток (веса из проекта ChessCam, AGPL-3.0) */
const Brain = (() => {
  const MW = 480, MH = 288;
  // порядок классов модели
  const LABELS = ['b', 'k', 'n', 'p', 'q', 'r', 'B', 'K', 'N', 'P', 'Q', 'R'];
  let pieces = null, xcorners = null, backend = '';
  const box = document.createElement('canvas'); box.width = MW; box.height = MH;
  const bx = box.getContext('2d', { willReadFrequently: true });

  const bytes = id => Uint8Array.from(atob(document.getElementById(id).textContent.trim()), c => c.charCodeAt(0));
  async function loadOne(name) {
    const m = JSON.parse(document.getElementById(name + '-json').textContent);
    return tf.loadGraphModel(tf.io.fromMemory({
      modelTopology: m.modelTopology,
      weightSpecs: m.weightsManifest.flatMap(g => g.weights),
      weightData: bytes(name + '-bin').buffer
    }));
  }
  async function load() {
    for (const b of ['webgl', 'cpu']) {
      try { if (await tf.setBackend(b)) { await tf.ready(); backend = b; break; } } catch { }
    }
    if (!backend) throw new Error('TensorFlow.js не запустился');
    pieces = await loadOne('pieces');
    xcorners = await loadOne('xc');
    // прогрев: первый запуск компилирует шейдеры
    for (const m of [pieces, xcorners]) { const t = tf.zeros([1, MH, MW, 3]), o = m.predict(t); await o.data(); t.dispose(); o.dispose(); }
    return backend;
  }
  const iou = (a, b) => {
    const w = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1), h = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
    if (w <= 0 || h <= 0) return 0;
    return w * h / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - w * h);
  };
  // src — canvas; roi — [x, y, w, h] в его пикселях; координаты результата тоже в пикселях src
  async function run(model, src, roi, minScore) {
    const [rx, ry, rw, rh] = roi || [0, 0, src.width, src.height];
    const k = Math.min(MW / rw, MH / rh), dw = Math.round(rw * k), dh = Math.round(rh * k);
    const px = Math.ceil((MW - dw) / 2), py = Math.ceil((MH - dh) / 2);
    bx.fillStyle = 'rgb(114,114,114)'; bx.fillRect(0, 0, MW, MH);
    bx.imageSmoothingQuality = 'high';
    bx.drawImage(src, rx, ry, rw, rh, px, py, dw, dh);
    const out = tf.tidy(() => model.predict(tf.browser.fromPixels(box).toFloat().div(255).expandDims(0)));
    const data = await out.data(), [, C, N] = out.shape;
    out.dispose();
    const found = [];
    for (let i = 0; i < N; i++) {
      let best = 0;
      for (let c = 4; c < C; c++) best = Math.max(best, data[c * N + i]);
      if (best < minScore) continue;
      const cx = (data[i] - px) / k + rx, cy = (data[N + i] - py) / k + ry, w = data[2 * N + i] / k, h = data[3 * N + i] / k;
      const scores = [];
      for (let c = 4; c < C; c++) scores.push(data[c * N + i]);
      found.push({ x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2, score: best, scores });
    }
    found.sort((a, b) => b.score - a.score);
    const keep = [];
    for (const f of found) if (keep.every(o => iou(o, f) < .4)) keep.push(f);
    return keep;
  }
  return {
    LABELS, load,
    get ready() { return !!xcorners; },
    pieces: (src, roi) => run(pieces, src, roi, .1),
    corners: async (src, roi) => (await run(xcorners, src, roi, .1)).map(d => [(d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2])
  };
})();
