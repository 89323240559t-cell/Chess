/* Локальное зрение: гомография, трекинг Лукаса–Канаде, привязка к узлам доски */
const V = (() => {
  // ---------- гомография ----------
  const apply = (H, x, y) => {
    const w = H[6] * x + H[7] * y + H[8];
    return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
  };
  const mul = (A, B) => {
    const C = new Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
      C[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
    return C;
  };
  function solve(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      if (Math.abs(A[p][i]) < 1e-10) return null;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let r = i + 1; r < n; r++) {
        const f = A[r][i] / A[i][i];
        for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
        b[r] -= f * b[i];
      }
    }
    const x = new Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let s = b[i];
      for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c];
      x[i] = s / A[i][i];
    }
    return x;
  }
  function norm(pts) {
    let cx = 0, cy = 0, d = 0;
    for (const p of pts) { cx += p[0]; cy += p[1]; }
    cx /= pts.length; cy /= pts.length;
    for (const p of pts) d += Math.hypot(p[0] - cx, p[1] - cy);
    const s = Math.SQRT2 / (d / pts.length || 1);
    return { T: [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1], Ti: [1 / s, 0, cx, 0, 1 / s, cy, 0, 0, 1], p: pts.map(p => [s * (p[0] - cx), s * (p[1] - cy)]) };
  }
  // МНК-гомография src -> dst
  function fit(src, dst) {
    if (src.length < 4) return null;
    const a = norm(src), b = norm(dst);
    const M = Array.from({ length: 8 }, () => new Array(8).fill(0)), v = new Array(8).fill(0);
    for (let i = 0; i < src.length; i++) {
      const [x, y] = a.p[i], [X, Y] = b.p[i];
      for (const [row, t] of [[[x, y, 1, 0, 0, 0, -x * X, -y * X], X], [[0, 0, 0, x, y, 1, -x * Y, -y * Y], Y]])
        for (let r = 0; r < 8; r++) { v[r] += row[r] * t; for (let c = 0; c < 8; c++) M[r][c] += row[r] * row[c]; }
    }
    const h = solve(M, v);
    return h && mul(b.Ti, mul([...h, 1], a.T));
  }
  function ransac(src, dst, tol, iters = 200) {
    const n = src.length;
    if (n < 4) return null;
    let best = [], seed = 12345;
    const rnd = () => (seed = (seed * 48271) % 2147483647) % n;
    const inliersOf = H => {
      const r = [];
      for (let i = 0; i < n; i++) {
        const p = apply(H, src[i][0], src[i][1]);
        if (Math.hypot(p[0] - dst[i][0], p[1] - dst[i][1]) < tol) r.push(i);
      }
      return r;
    };
    for (let k = 0; k < iters; k++) {
      const s = new Set(); let g = 0;
      while (s.size < 4 && g++ < 40) s.add(rnd());
      const ids = [...s];
      const H = fit(ids.map(i => src[i]), ids.map(i => dst[i]));
      if (!H) continue;
      const inl = inliersOf(H);
      if (inl.length > best.length) best = inl;
    }
    if (best.length < 4) return null;
    let H = fit(best.map(i => src[i]), best.map(i => dst[i]));
    if (!H) return null;
    const again = inliersOf(H);
    if (again.length >= best.length) { best = again; H = fit(best.map(i => src[i]), best.map(i => dst[i])) || H; }
    return { H, inliers: best };
  }

  // ---------- изображения ----------
  function gray(rgba, w, h) {
    const g = new Float32Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = rgba[j] * .299 + rgba[j + 1] * .587 + rgba[j + 2] * .114;
    return { d: g, w, h };
  }
  function half(im) {
    const w = im.w >> 1, h = im.h >> 1, d = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = 2 * y * im.w + 2 * x;
      d[y * w + x] = (im.d[i] + im.d[i + 1] + im.d[i + im.w] + im.d[i + im.w + 1]) / 4;
    }
    return { d, w, h };
  }
  const pyramid = im => { const a = [im]; for (let i = 0; i < 2; i++) a.push(half(a[i])); return a; };
  function at(im, x, y) {
    if (x < 0) x = 0; else if (x > im.w - 1.001) x = im.w - 1.001;
    if (y < 0) y = 0; else if (y > im.h - 1.001) y = im.h - 1.001;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * im.w + x0, d = im.d;
    return (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fy) + (d[i + im.w] * (1 - fx) + d[i + im.w + 1] * fx) * fy;
  }

  // ---------- точки для трекинга (Ши–Томаси) ----------
  function corners(im, inside, max = 90) {
    const { w, h, d } = im, cell = Math.max(10, Math.round(Math.max(w, h) / 28)), out = [];
    for (let cy = 8; cy < h - 8 - cell; cy += cell) for (let cx = 8; cx < w - 8 - cell; cx += cell) {
      let best = 0, bx = 0, by = 0;
      for (let y = cy; y < cy + cell; y += 2) for (let x = cx; x < cx + cell; x += 2) {
        if (inside && !inside(x, y)) continue;
        let a = 0, b = 0, c = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const i = (y + dy) * w + x + dx, gx = d[i + 1] - d[i - 1], gy = d[i + w] - d[i - w];
          a += gx * gx; b += gx * gy; c += gy * gy;
        }
        const s = (a + c - Math.sqrt((a - c) * (a - c) + 4 * b * b)) / 2;
        if (s > best) { best = s; bx = x; by = y; }
      }
      if (best > 1500) out.push({ p: [bx, by], s: best });
    }
    return out.sort((a, b) => b.s - a.s).slice(0, max).map(o => o.p);
  }

  // ---------- пирамидальный Лукас–Канаде ----------
  function lkOne(A, B, p) {
    const R = 5, N = (2 * R + 1) ** 2, T = new Float32Array(N), GX = new Float32Array(N), GY = new Float32Array(N);
    let gx = 0, gy = 0, err = 0;
    for (let L = A.length - 1; L >= 0; L--) {
      const a = A[L], b = B[L], s = 1 << L, px = p[0] / s, py = p[1] / s;
      let xx = 0, xy = 0, yy = 0, k = 0;
      for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++, k++) {
        T[k] = at(a, px + x, py + y);
        GX[k] = (at(a, px + x + 1, py + y) - at(a, px + x - 1, py + y)) / 2;
        GY[k] = (at(a, px + x, py + y + 1) - at(a, px + x, py + y - 1)) / 2;
        xx += GX[k] * GX[k]; xy += GX[k] * GY[k]; yy += GY[k] * GY[k];
      }
      const det = xx * yy - xy * xy;
      if (det > 1e-3) for (let it = 0; it < 12; it++) {
        let bx = 0, by = 0; err = 0; k = 0;
        for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++, k++) {
          const e = T[k] - at(b, px + gx + x, py + gy + y);
          bx += e * GX[k]; by += e * GY[k]; err += Math.abs(e);
        }
        const dx = (yy * bx - xy * by) / det, dy = (xx * by - xy * bx) / det;
        gx += dx; gy += dy;
        if (dx * dx + dy * dy < .001) break;
      }
      if (L) { gx *= 2; gy *= 2; }
    }
    return { q: [p[0] + gx, p[1] + gy], err: err / N };
  }
  // движение между кадрами как гомография (prev -> cur)
  function motion(A, B, pts) {
    const src = [], dst = [], w = B[0].w, h = B[0].h;
    for (const p of pts) {
      const f = lkOne(A, B, p);
      if (f.err > 30 || f.q[0] < 2 || f.q[1] < 2 || f.q[0] > w - 3 || f.q[1] > h - 3) continue;
      const back = lkOne(B, A, f.q);
      if (Math.hypot(back.q[0] - p[0], back.q[1] - p[1]) > 1) continue;
      src.push(p); dst.push(f.q);
    }
    if (src.length < 8) return null;
    const r = ransac(src, dst, 2, 120);
    if (!r || r.inliers.length < 8 || r.inliers.length < src.length * .35) return null;
    return { H: r.H, pts: r.inliers.map(i => dst[i]) };
  }

  // ---------- привязка сетки: H переводит (u,v) из 0..8 в пиксели ----------
  function snapOnce(im, H, radius) {
    const found = [];
    for (let j = 0; j <= 8; j++) for (let i = 0; i <= 8; i++) {
      const c = apply(H, i, j);
      if (c[0] < 3 || c[1] < 3 || c[0] > im.w - 4 || c[1] > im.h - 4) continue;
      const ux = apply(H, i + .5, j), uy = apply(H, i, j + .5);
      const ax = ux[0] - c[0], ay = ux[1] - c[1], bx = uy[0] - c[0], by = uy[1] - c[1];
      const sq = 2 * Math.min(Math.hypot(ax, ay), Math.hypot(bx, by));
      if (sq < 9) continue;
      // только внутренние узлы дают «седло»
      if (i < 1 || i > 7 || j < 1 || j > 7) continue;
      const R = Math.max(2, Math.round(sq * radius)), parity = (i + j) & 1 ? -1 : 1;
      const score = (x, y) => {
        let q = [0, 0, 0, 0], k = 0;
        for (const [sa, sb] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          for (const t of [.22, .42]) for (const s of [.22, .42])
            q[k] += at(im, x + sa * t * ax + sb * s * bx, y + sa * t * ay + sb * s * by);
          q[k++] /= 4;
        }
        const diag = (q[0] + q[3] - q[1] - q[2]) / 2;
        return { v: Math.abs(diag) - .7 * (Math.abs(q[0] - q[3]) + Math.abs(q[1] - q[2])) / 2, sign: Math.sign(diag) * parity };
      };
      // грубый поиск по отклику, затем уточнение по симметрии точки относительно узла
      let best = null;
      const step = R > 6 ? 2 : 1;
      for (let dy = -R; dy <= R; dy += step) for (let dx = -R; dx <= R; dx += step) {
        const s = score(c[0] + dx, c[1] + dy), v = s.v - .4 * Math.hypot(dx, dy) / R;
        if (!best || v > best.v) best = { v, raw: s.v, sign: s.sign, x: c[0] + dx, y: c[1] + dy };
      }
      if (best.raw < 14) continue;
      const r = Math.max(3, Math.min(6, Math.round(sq * .16)));
      const asym = (x, y) => {
        let e = 0;
        for (let v = -r; v <= 0; v++) for (let u = -r; u <= r; u++) {
          if (v === 0 && u >= 0) break;
          e += Math.abs(at(im, x + u, y + v) - at(im, x - u, y - v));
        }
        return e;
      };
      let bx0 = best.x, by0 = best.y, bm = Infinity;
      const W = 3;
      for (let dy = -W; dy <= W; dy++) for (let dx = -W; dx <= W; dx++) {
        const m = asym(best.x + dx, best.y + dy);
        if (m < bm) { bm = m; bx0 = best.x + dx; by0 = best.y + dy; }
      }
      const sub = (m1, p1) => { const den = m1 - 2 * bm + p1; return den > 0 ? Math.max(-.5, Math.min(.5, .5 * (m1 - p1) / den)) : 0; };
      const sx = sub(asym(bx0 - 1, by0), asym(bx0 + 1, by0)), sy = sub(asym(bx0, by0 - 1), asym(bx0, by0 + 1));
      found.push({ b: [i, j], p: [bx0 + sx, by0 + sy], sign: best.sign });
    }
    // чередование цветов должно совпадать: это защищает от сдвига на клетку
    const major = found.reduce((s, f) => s + f.sign, 0) >= 0 ? 1 : -1;
    const ok = found.filter(f => f.sign === major);
    if (ok.length < 8) return null;
    const sqPx = Math.hypot(...[0, 1].map(k => apply(H, 5, 4)[k] - apply(H, 4, 4)[k]));
    const r = ransac(ok.map(f => f.b), ok.map(f => f.p), Math.max(1.6, sqPx * .07), 250);
    if (!r || r.inliers.length < 8) return null;
    // узлы должны покрывать доску, а не лежать в одном углу
    const is = r.inliers.map(i => ok[i].b[0]), js = r.inliers.map(i => ok[i].b[1]);
    if (Math.max(...is) - Math.min(...is) < 3 || Math.max(...js) - Math.min(...js) < 3) return null;
    return { H: r.H, n: r.inliers.length, contrast: major };
  }
  // наибольшее смещение угла доски в долях клетки
  function drift(a, b) {
    const q = [[0, 0], [8, 0], [8, 8], [0, 8]], pa = q.map(p => apply(a, ...p)), pb = q.map(p => apply(b, ...p));
    const side = i => Math.hypot(pa[i][0] - pa[(i + 1) % 4][0], pa[i][1] - pa[(i + 1) % 4][1]) / 8;
    return Math.max(...pa.map((p, i) => Math.hypot(p[0] - pb[i][0], p[1] - pb[i][1]) / Math.min(side(i), side((i + 3) % 4))));
  }
  function snap(im, H, radii = [.2]) {
    let cur = H, res = null;
    for (const r of radii) {
      const s = snapOnce(im, cur, r);
      // поправка по части узлов не должна уводить углы доски: это признак неверной подгонки
      if (s && drift(H, s.H) < .45) { cur = s.H; res = s; }
    }
    return res;
  }

  // ---------- сравнение клеток ----------
  const S = 12;
  function patches(im, H) {
    const all = [];
    let sum = 0, sum2 = 0, n = 0;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = new Float32Array(S * S);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const q = apply(H, c + .14 + .72 * x / (S - 1), r + .14 + .72 * y / (S - 1));
        const v = at(im, q[0], q[1]);
        p[y * S + x] = v; sum += v; sum2 += v * v; n++;
      }
      all.push(p);
    }
    const m = sum / n, sd = Math.sqrt(Math.max(1, sum2 / n - m * m));
    for (const p of all) for (let i = 0; i < p.length; i++) p[i] = (p[i] - m) / sd;
    return all;
  }
  // различие 64 клеток, терпимое к дрожанию на один отсчёт
  function diff(a, b) {
    return a.map((p, k) => {
      const q = b[k];
      let best = Infinity;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        let s = 0;
        for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) s += Math.abs(p[y * S + x] - q[(y + oy) * S + x + ox]);
        best = Math.min(best, s / ((S - 2) * (S - 2)));
      }
      return best;
    });
  }
  return { apply, mul, fit, ransac, gray, pyramid, corners, motion, snap, patches, diff };
})();
if (typeof module !== 'undefined') module.exports = V;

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

/* Поиск доски по внутренним углам и привязка фигур к клеткам */
const Board = (() => {
  const inv = h => {
    const [a, b, c, d, e, f, g, i, j] = h;
    const A = e * j - f * i, B = c * i - b * j, C = b * f - c * e;
    const D = f * g - d * j, E = a * j - c * g, F = c * d - a * f;
    const G = d * i - e * g, H = b * g - a * i, I = a * e - b * d;
    return [A, B, C, D, E, F, G, H, I];
  };
  // решётка внутренних углов по набору точек (с выбросами и пропусками)
  function lattice(pts) {
    let best = null;
    const score = H => {
      const Hi = inv(H), cells = new Map();
      pts.forEach((p, k) => {
        const q = V.apply(Hi, p[0], p[1]), r = [Math.round(q[0]), Math.round(q[1])];
        const e = Math.hypot(q[0] - r[0], q[1] - r[1]);
        if (e < .22 && Math.abs(r[0]) <= 7 && Math.abs(r[1]) <= 7 && (!cells.has('' + r) || cells.get('' + r).e > e)) cells.set('' + r, { r, k, e });
      });
      const list = [...cells.values()];
      if (!list.length) return { list, n: 0 };
      // наибольшее число узлов в окне 7x7
      let win = null;
      const us = list.map(c => c.r[0]), vs = list.map(c => c.r[1]);
      for (let u = Math.min(...us); u <= Math.max(...us); u++) for (let v = Math.min(...vs); v <= Math.max(...vs); v++) {
        const inside = list.filter(c => c.r[0] >= u && c.r[0] <= u + 6 && c.r[1] >= v && c.r[1] <= v + 6);
        if (!win || inside.length > win.length) win = inside;
      }
      return { list: win, n: win.length, err: win.reduce((s, c) => s + c.e, 0) };
    };
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const near = pts.map((q, k) => ({ q, k, d: Math.hypot(q[0] - p[0], q[1] - p[1]) })).filter(o => o.k !== i && o.d > 3).sort((a, b) => a.d - b.d).slice(0, 6);
      for (let a = 0; a < near.length; a++) for (let b = a + 1; b < near.length; b++) {
        const q = near[a].q, r = near[b].q;
        const cross = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
        if (Math.abs(cross) < .5 * near[a].d * near[b].d) continue;
        const guess = [q[0] + r[0] - p[0], q[1] + r[1] - p[1]];
        const s = pts.find(t => Math.hypot(t[0] - guess[0], t[1] - guess[1]) < .25 * near[b].d);
        if (!s) continue;
        let H = V.fit([[0, 0], [1, 0], [1, 1], [0, 1]], [p, q, s, r]);
        if (!H) continue;
        let res = score(H);
        for (let it = 0; it < 3 && res.n >= 4; it++) {
          const next = V.fit(res.list.map(c => c.r), res.list.map(c => pts[c.k]));
          if (!next) break;
          const n2 = score(next);
          if (n2.n < res.n) break;
          H = next; res = n2;
        }
        if (!best || res.n > best.n || (res.n === best.n && res.err < best.err)) best = { H, ...res };
      }
    }
    return best;
  }
  // перевод решётки в координаты доски 0..8 с осями «как на снимке»: u вправо, v вниз
  function orient(H) {
    const c = [[0, 0], [8, 0], [8, 8], [0, 8]].map(p => V.apply(H, ...p));
    // по часовой стрелке (ось y вниз)
    let area = 0;
    for (let i = 0; i < 4; i++) area += c[i][0] * c[(i + 1) % 4][1] - c[(i + 1) % 4][0] * c[i][1];
    if (area < 0) c.reverse();
    let k = 0, bs = Infinity;
    for (let s = 0; s < 4; s++) {
      // верхняя сторона должна идти слева направо
      const a = c[s], b = c[(s + 1) % 4], ang = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]));
      if (ang < bs) { bs = ang; k = s; }
    }
    return V.fit([[0, 0], [8, 0], [8, 8], [0, 8]], [0, 1, 2, 3].map(i => c[(k + i) % 4]));
  }
  const anchor = d => [(d.x1 + d.x2) / 2, d.y2 - (d.x2 - d.x1) / 3];

  // pts — углы клеток, dets — фигуры, gray — изображение в тех же пикселях
  function find(pts, dets, gray) {
    const L = lattice(pts);
    if (!L || L.n < 9) return null;
    const us = L.list.map(c => c.r[0]), vs = L.list.map(c => c.r[1]);
    const u0 = Math.min(...us), v0 = Math.min(...vs), su = Math.max(...us) - u0, sv = Math.max(...vs) - v0;
    const Hi = inv(L.H), feet = dets.filter(d => d.score > .3).map(d => V.apply(Hi, ...anchor(d)));
    // если видны не все 7 рядов узлов, окно выбирается по фигурам и по рисунку клеток
    let best = null;
    // ложные точки (на фигурах) могут растянуть решётку, поэтому перебираются и соседние окна
    for (let a = u0 - (6 - su) - 2; a <= u0 + 2; a++) for (let b = v0 - (6 - sv) - 2; b <= v0 + 2; b++) {
      const H = V.mul(L.H, [1, 0, a - 1, 0, 1, b - 1, 0, 0, 1]);
      const inside = feet.filter(f => f[0] > a - 1 && f[0] < a + 7 && f[1] > b - 1 && f[1] < b + 7).length;
      // крайние ряды обязаны чередоваться: рамка доски этого не делает
      const s = edges(gray, H) * 20 + inside + checker(gray, H) / 20;
      if (!best || s > best.s) best = { s, H };
    }
    let H = orient(best.H);
    const fine = V.snap(gray, H, [.14, .09]);
    if (fine && checker(gray, fine.H) >= .9 * checker(gray, H)) H = fine.H;
    const quality = checker(gray, H);
    if (quality < 12) return null;
    return { H, n: L.n, quality, contrast: fine?.contrast || 0 };
  }
  // насколько ровно чередуются светлые и тёмные клетки (уголки клеток не закрыты фигурами)
  function checker(im, H) {
    const d = [];
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      let s = 0, n = 0;
      for (const [x, y] of [[.12, .12], [.88, .12], [.12, .88], [.88, .88]]) {
        const p = V.apply(H, i + x, j + y);
        if (p[0] < 0 || p[1] < 0 || p[0] >= im.w - 1 || p[1] >= im.h - 1) continue;
        s += im.d[(p[1] | 0) * im.w + (p[0] | 0)]; n++;
      }
      // край доски может чуть выходить за кадр
      if (n >= 2) d.push({ v: s / n, g: (i + j) & 1 });
    }
    if (d.length < 56) return 0;
    const med = a => a.sort((x, y) => x - y)[a.length >> 1];
    const a = med(d.filter(o => !o.g).map(o => o.v)), b = med(d.filter(o => o.g).map(o => o.v));
    const th = (a + b) / 2, ok = d.filter(o => (o.v > th) === (o.g ? b > a : a > b)).length / d.length;
    return ok > .75 ? Math.abs(a - b) * ok : 0;
  }
  // доля клеток крайних рядов и колонок, правильно отличающихся от соседней внутренней клетки (0..4)
  function edges(im, H) {
    const cell = (i, j) => {
      const v = [];
      for (const [x, y] of [[.15, .15], [.5, .12], [.85, .15], [.12, .5], [.88, .5], [.15, .85], [.5, .88], [.85, .85]]) {
        const p = V.apply(H, i + x, j + y);
        if (p[0] >= 0 && p[1] >= 0 && p[0] < im.w - 1 && p[1] < im.h - 1) v.push(im.d[(p[1] | 0) * im.w + (p[0] | 0)]);
      }
      return v.length > 2 ? v.sort((a, b) => a - b)[v.length >> 1] : null;
    };
    const all = [];
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) all.push(cell(i, j));
    // знак и сила чередования берутся по центру доски
    const diffs = [];
    for (let j = 1; j < 7; j++) for (let i = 1; i < 6; i++) {
      const a = all[j * 8 + i], c = all[j * 8 + i + 1];
      if (a !== null && c !== null) diffs.push((i + j) & 1 ? a - c : c - a);
    }
    if (diffs.length < 15) return 0;
    const typ = diffs.sort((a, b) => a - b)[diffs.length >> 1];
    if (Math.abs(typ) < 8) return 0;
    const ok = (i, j, ni, nj) => {
      const a = all[j * 8 + i], c = all[nj * 8 + ni];
      return a !== null && c !== null && ((i + j) & 1 ? a - c : c - a) / typ > .35 ? 1 : 0;
    };
    let total = 0;
    for (let k = 0; k < 8; k++) total += ok(k, 0, k, 1) + ok(k, 7, k, 6) + ok(0, k, 1, k) + ok(7, k, 6, k);
    return total / 8;
  }
  // 64 клетки (ряды сверху вниз) x 12 классов
  function read(H, dets) {
    const Hi = inv(H), grid = Array.from({ length: 64 }, () => new Array(12).fill(0));
    for (const d of dets) {
      const q = V.apply(Hi, ...anchor(d)), c = Math.floor(q[0]), r = Math.floor(q[1]);
      if (c < 0 || c > 7 || r < 0 || r > 7) continue;
      const cell = grid[r * 8 + c];
      for (let k = 0; k < 12; k++) cell[k] = Math.max(cell[k], d.scores[k]);
    }
    return grid;
  }
  // три полосы доски крупным планом: на целой доске модель пропускает часть фигур.
  // H в пикселях снимка img, pieces(img, roi) -> найденные фигуры
  async function scan(img, H, pieces) {
    const found = [];
    for (const [v0, v1] of [[0, 3.2], [2.4, 5.6], [4.8, 8]]) {
      const q = [[-.3, v0 - 1.1], [8.3, v0 - 1.1], [8.3, v1 + .3], [-.3, v1 + .3]].map(p => V.apply(H, ...p));
      const xs = q.map(p => p[0]), ys = q.map(p => p[1]);
      const x0 = Math.max(0, Math.min(...xs)), y0 = Math.max(0, Math.min(...ys));
      const dets = await pieces(img, [x0, y0, Math.min(img.width, Math.max(...xs)) - x0, Math.min(img.height, Math.max(...ys)) - y0]);
      const Hi = inv(H);
      // фигуры, обрезанные краем половины, отбрасываются: они есть в соседней
      found.push(...dets.filter(d => { const r = V.apply(Hi, ...anchor(d))[1]; return r >= v0 - .1 && r <= v1 + .1; }));
    }
    return found;
  }
  return { scan, lattice, find, read, inv, anchor, checker, edges };
})();

'use strict';
const { Chess } = ChessLib;
const $ = id => document.getElementById(id);
const API = 'https://api.groq.com/openai/v1/';
// предпочтительные модели Groq для текстового объяснения
const PREFERRED = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b'];
const GLYPH = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' };
const RU = { p: 'пешка', n: 'конь', b: 'слон', r: 'ладья', q: 'ферзь', k: 'король' };
const FILES = 'abcdefgh';
const store = {
  get(k, d) { try { return localStorage.getItem('gcv_' + k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('gcv_' + k, v); } catch { } },
  del(k) { try { localStorage.removeItem('gcv_' + k); } catch { } }
};

const S = {
  key: '', model: store.get('groq_model', ''), cooldownUntil: 0,
  me: store.get('me', 'w'), turn: 'w',
  game: null,          // подтверждённая история партии (chess.js)
  rot: 0, running: false, epoch: 0,
  H: null, lockN: 0, lastLock: 0, lastStrong: 0, contrast: 0,
  turns: 0, reorient: false, result: null, threat: null, manual: null, lastMove: '', lastFen: '',
  probs: null,         // сглаженные оценки модели: 64 клетки x 12 классов
  reads: 0, base: null, cand: null, offSince: 0, paused: '', calib: 0, synced: false, promo: null
};

/* ================= подключение ================= */
// ключ и настройки прежней версии удаляются
store.del('key'); store.del('model');

// ключ на диске только в зашифрованном виде: AES-GCM, ключ шифрования из пароля через PBKDF2
const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function derive(pass, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function saveKey(key, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await derive(pass, salt), new TextEncoder().encode(key));
  store.set('groq_enc', JSON.stringify({ salt: b64(salt), iv: b64(iv), ct: b64(ct) }));
}
async function loadKey(pass) {
  try {
    const o = JSON.parse(store.get('groq_enc'));
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, await derive(pass, unb64(o.salt)), unb64(o.ct));
    return new TextDecoder().decode(pt);
  } catch { throw new Error('Неверный пароль. Если забыли его, удалите сохранённый ключ и введите заново.'); }
}

function apiError(status, body, retryHeader) {
  const e = body.error || {}, m = e.message || '', code = e.code || '';
  let text = { 401: 'Ключ не принят. Проверьте его в console.groq.com', 403: 'Доступ запрещён: ключ, регион или модель отключена в настройках организации', 413: 'Снимок или запрос слишком большой для лимита', 498: 'Мощности Groq заняты, повторите позже', 500: 'Внутренняя ошибка Groq', 502: 'Groq временно недоступен', 503: 'Сервис Groq перегружен, повторите' }[status] || 'Ошибка Groq API';
  if (code === 'model_not_found' || code === 'model_decommissioned' || status === 404) text = 'Модель недоступна или отключена Groq. Откройте ⚙ и выберите другую';
  else if (/must be a string|does not support (image|vision)|image.*not supported/i.test(m)) text = 'Эта модель не принимает изображения. Откройте ⚙ и выберите другую';
  else if (code === 'json_validate_failed') text = 'Модель не смогла вернуть корректный JSON. Повторите распознавание';
  let wait = 0;
  if (status === 429) {
    const t = m.match(/try again in\s+(?:(\d+)h)?\s*(?:(\d+)m(?!s))?\s*(?:([\d.]+)(ms|s))?/i);
    wait = Number(retryHeader) || (t ? (+t[1] || 0) * 3600 + (+t[2] || 0) * 60 + (+t[3] || 0) / (t[4] === 'ms' ? 1000 : 1) : 0) || 30;
    wait = Math.ceil(wait);
    text = `Исчерпан лимит Groq. Повторите через ${wait >= 120 ? Math.ceil(wait / 60) + ' мин' : wait + ' с'}`;
  }
  const err = new Error(`${text} (${status})${m ? ': ' + m.slice(0, 160) : ''}`);
  err.status = status; err.wait = wait; err.apiMessage = m;
  return err;
}
async function api(path, body, signal) {
  let r;
  try {
    r = await fetch(API + path, {
      method: body ? 'POST' : 'GET', signal,
      headers: { Authorization: 'Bearer ' + S.key, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body)
    });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'Groq не ответил за 60 секунд' : 'Нет соединения с Groq: проверьте интернет или VPN');
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = apiError(r.status, j, r.headers.get('retry-after'));
    if (err.wait) S.cooldownUntil = Date.now() + err.wait * 1000;
    throw err;
  }
  return j;
}

async function probe() { await chat('Reply with the single word OK.', { max: 20 }); }

let checking = false;
async function checkConnection() {
  if (checking) return;
  checking = true;
  const typed = $('key').value.trim(), pass = $('pin').value;
  $('modelBox').classList.add('hide');
  try {
    if (pass && pass.length < 6) throw new Error('Пароль должен быть не короче 6 символов (или оставьте поле пустым).');
    if (typed) S.key = typed;
    else if (!S.key && store.get('groq_enc')) {
      if (!pass) throw new Error('Введите пароль, которым зашифрован сохранённый ключ.');
      S.key = await loadKey(pass);
    }
    if (!S.key) throw new Error('Вставьте ключ.');
    setupMsg('Проверяю…');
    const list = (await api('models')).data || [];
    const names = list.filter(m => m.active !== false && !/whisper|guard|tts|orpheus/i.test(m.id)).map(m => m.id);
    if (!names.length) throw new Error('Для этого ключа нет доступных моделей.');
    S.model = [S.model, ...PREFERRED].find(n => names.includes(n)) || names[0];
    $('model').innerHTML = '';
    for (const n of names) $('model').add(new Option(n, n, false, n === S.model));
    if (typed) await probe();
    let note = '';
    if (pass) { await saveKey(S.key, pass); note = ' Ключ сохранён в зашифрованном виде.'; }
    else if (typed) { store.del('groq_enc'); note = ' Пароль не задан: ключ забудется после закрытия страницы.'; }
    $('key').value = ''; $('pin').value = '';
    showKeyState();
    $('modelBox').classList.remove('hide');
    setupMsg('✓ Подключение работает.' + note);
  } catch (e) {
    if (e.status === 401) S.key = '';
    setupMsg(e.message, true);
  } finally { checking = false; }
}
function showKeyState() {
  const saved = !!store.get('groq_enc');
  $('key').placeholder = S.key ? '•••••••• ключ загружен (для замены вставьте новый)' : saved ? 'ключ сохранён — введите пароль ниже' : 'API-ключ Groq (gsk_…)';
  $('forget').classList.toggle('hide', !saved && !S.key);
}
function setupMsg(t, bad) { $('setupMsg').textContent = t; $('setupMsg').className = bad ? 'err' : 'mut'; }

/* ================= камера ================= */
const video = $('video'), overlay = $('overlay');
const proc = document.createElement('canvas'), pctx = proc.getContext('2d', { willReadFrequently: true });
let stream = null, wake = null;

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Камера недоступна. Откройте файл в Chrome по адресу https:// (см. инструкцию).');
  if (stream?.active) return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  } catch (e) {
    const t = { NotAllowedError: 'Нет разрешения на камеру. Разрешите его в настройках сайта.', NotFoundError: 'Камера не найдена.', NotReadableError: 'Камера занята другим приложением.' }[e.name] || e.message;
    throw new Error(t);
  }
  video.srcObject = stream;
  await video.play();
  stream.getVideoTracks()[0].onended = () => { stream = null; say('Камера отключилась. Нажмите «Старт».'); setRunning(false); };
  try { wake = await navigator.wakeLock?.request('screen'); } catch { }
}
function stopCamera() { stream?.getTracks().forEach(t => t.stop()); stream = null; wake?.release?.(); }

/* ================= трекинг ================= */
let prevPyr = null, pts = [], frameNo = 0;
const pending = [];   // накопители движения камеры, пока модель думает

function grab() {
  const k = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
  const w = Math.round(video.videoWidth * k), h = Math.round(video.videoHeight * k);
  if (proc.width !== w || proc.height !== h) { proc.width = w; proc.height = h; prevPyr = null; }
  pctx.drawImage(video, 0, 0, w, h);
  return V.gray(pctx.getImageData(0, 0, w, h).data, w, h);
}
function boardArea(H) {
  const q = [[-.7, -.7], [8.7, -.7], [8.7, 8.7], [-.7, 8.7]].map(p => V.apply(H, ...p));
  return (x, y) => {
    let inside = false;
    for (let i = 0, j = 3; i < 4; j = i++)
      if ((q[i][1] > y) !== (q[j][1] > y) && x < (q[j][0] - q[i][0]) * (y - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) inside = !inside;
    return inside;
  };
}

function tick() {
  if (!stream || video.readyState < 2 || !video.videoWidth || S.manual || document.hidden) return;
  const im = grab(), pyr = V.pyramid(im);
  frameNo++;
  if (prevPyr) {
    const m = pts.length >= 8 ? V.motion(prevPyr, pyr, pts) : null;
    if (m) {
      pts = m.pts;
      if (S.H) S.H = V.mul(m.H, S.H);
      for (const a of pending) a.M = V.mul(m.H, a.M);
    } else {
      for (const a of pending) a.broken = true;
      pts = [];
    }
  }
  prevPyr = pyr;
  lastGray = im;
  if (S.H && frameNo % 3 === 0) {
    const sn = V.snap(im, S.H, frameNo % 24 === 0 ? [.3, .12] : [.14]);
    if (sn && (!S.contrast || sn.contrast === S.contrast)) {
      S.H = steady(S.H, sn.H); S.lockN = sn.n; S.contrast = sn.contrast; S.lastLock = Date.now();
    } else S.lockN = 0;
    if (S.lockN >= 18) S.lastStrong = Date.now();
    if (Date.now() - S.lastLock > 2500 || Date.now() - S.lastStrong > 6000) loseBoard();
  }
  if (pts.length < 45 || frameNo % 20 === 0) pts = V.corners(im, S.H ? boardArea(S.H) : null);
  setStatus();
}
// подавление дрожания сетки: мелкие поправки сглаживаются, крупные применяются сразу
function steady(a, b) {
  const q = [[0, 0], [8, 0], [8, 8], [0, 8]];
  const pa = q.map(p => V.apply(a, ...p)), pb = q.map(p => V.apply(b, ...p));
  if (pa.some((p, i) => Math.hypot(p[0] - pb[i][0], p[1] - pb[i][1]) > 2)) return b;
  return V.fit(q, pa.map((p, i) => [(p[0] + pb[i][0]) / 2, (p[1] + pb[i][1]) / 2])) || b;
}
const locked = () => !!S.H && Date.now() - S.lastLock < 700;
function loseBoard() { S.H = null; S.contrast = 0; S.probs = null; S.reads = 0; S.cand = null; }

function loop() {
  const t = performance.now();
  try { tick(); } catch (e) { console.error(e); say('Ошибка обработки кадра: ' + e.message); }
  draw();
  setTimeout(() => requestAnimationFrame(loop), Math.max(0, 90 - (performance.now() - t)));
}

/* ================= восприятие: локальные нейросети ================= */
let lastGray = null;
const hi = document.createElement('canvas');
function grabHi() {
  const k = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  hi.width = Math.round(video.videoWidth * k); hi.height = Math.round(video.videoHeight * k);
  hi.getContext('2d').drawImage(video, 0, 0, hi.width, hi.height);
  return proc.width / hi.width;   // hi -> координаты трекера
}
const scaleDet = (d, f) => ({ ...d, x1: d.x1 * f, y1: d.y1 * f, x2: d.x2 * f, y2: d.y2 * f });

// области поиска: модель смотрит в кадр 5:3, поэтому вертикальный кадр просматривается по частям
function searchRoi(n) {
  const w = hi.width, h = hi.height;
  const band = y => { const bh = Math.min(h, w * .75); return [0, Math.max(0, Math.min(h - bh, y * h - bh / 2)), w, bh]; };
  const square = y => { const bh = Math.min(h, w * 1.15); return [0, Math.max(0, Math.min(h - bh, y * h - bh / 2)), w, bh]; };
  return [square(.45), band(.45), [0, 0, w, h], band(.3), band(.65)][n % 5];
}
// нейросеть перепроверяет сетку: после резкого движения трекер может прилипнуть к соседним клеткам
async function verifyGrid() {
  const f = grabHi(), gray = grab();
  const acc = { M: [1, 0, 0, 0, 1, 0, 0, 0, 1], broken: false };
  pending.push(acc);
  try {
    // область вокруг нынешней сетки с большим запасом: сдвиг бывает на пару клеток
    const cs = [[0, 0], [8, 0], [8, 8], [0, 8]].map(p => V.apply(S.H, ...p).map(v => v / f));
    const xs = cs.map(p => p[0]), ys = cs.map(p => p[1]), m = S.calib++ % 2 ? .45 : .28;
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    const x0 = Math.max(0, Math.min(...xs) - w * m), y0 = Math.max(0, Math.min(...ys) - h * m);
    const roi = [x0, y0, Math.min(hi.width - x0, w * (1 + 2 * m)), Math.min(hi.height - y0, h * (1 + 2 * m))];
    const found = await Brain.corners(hi, roi);
    if (found.length < 20 || !S.H) return;
    const dets = (await Brain.pieces(hi, roi)).map(d => scaleDet(d, f));
    const b = Board.find(found.map(p => [p[0] * f, p[1] * f]), dets, gray);
    if (!b || b.n < 24 || acc.broken || !S.H) return;
    const quad = [[0, 0], [8, 0], [8, 8], [0, 8]];
    const now = V.mul(acc.M, b.H), a = quad.map(p => V.apply(S.H, ...p)), c = quad.map(p => V.apply(now, ...p));
    // сопоставляем углы по близости, чтобы названия клеток не поменялись
    let best = null;
    for (let k = 0; k < 4; k++) {
      const d = a.reduce((sum, p, i) => sum + Math.hypot(p[0] - c[(i + k) % 4][0], p[1] - c[(i + k) % 4][1]), 0) / 4;
      if (!best || d < best.d) best = { k, d };
    }
    const square = Math.hypot(a[1][0] - a[0][0], a[1][1] - a[0][1]) / 8;
    if (best.d < .3 * square) return;
    S.H = V.fit(quad, quad.map((_, i) => c[(i + best.k) % 4]));
    S.contrast = V.snap(gray, S.H, [.12])?.contrast || 0; S.lastLock = S.lastStrong = Date.now();
    S.probs = null; S.reads = 0; S.cand = null; S.reorient = true; prevPatch = null; prevPyr = null;
  } finally { pending.splice(pending.indexOf(acc), 1); }
}
async function calibrate() {
  const f = grabHi(), gray = grab();
  const acc = { M: [1, 0, 0, 0, 1, 0, 0, 0, 1], broken: false };
  prevPyr = V.pyramid(gray); pts = V.corners(gray, null); pending.push(acc);
  try {
    const roi = searchRoi(S.calib++);
    const found = await Brain.corners(hi, roi);
    if (found.length < 9) return;
    const dets = (await Brain.pieces(hi, roi)).map(d => scaleDet(d, f));
    const b = Board.find(found.map(p => [p[0] * f, p[1] * f]), dets, gray);
    if (!b || acc.broken) return;
    S.H = V.mul(acc.M, b.H); S.contrast = b.contrast; S.lockN = b.n; S.lastLock = S.lastStrong = Date.now();
    S.probs = null; S.reads = 0; S.synced = false; prevPyr = null;
  } finally { pending.splice(pending.indexOf(acc), 1); }
}

// чёткость: крутизна перепадов на границах клеток; свет: средняя яркость доски
function frameQuality(im, H) {
  const steep = []; let sum = 0, n = 0;
  for (let i = 1; i < 8; i++) for (let j = 0; j < 8; j++) for (const [a, b] of [[[i - .2, j + .12], [i + .2, j + .12]], [[j + .12, i - .2], [j + .12, i + .2]]]) {
    const p = V.apply(H, ...a), q = V.apply(H, ...b), L = Math.max(6, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1])));
    let prev = null, lo = 255, up = 0, max = 0;
    for (let k = 0; k <= L; k++) {
      const x = Math.round(p[0] + (q[0] - p[0]) * k / L), y = Math.round(p[1] + (q[1] - p[1]) * k / L);
      if (x < 0 || y < 0 || x >= im.w || y >= im.h) { prev = null; continue; }
      const v = im.d[y * im.w + x];
      if (prev !== null) max = Math.max(max, Math.abs(v - prev));
      prev = v; lo = Math.min(lo, v); up = Math.max(up, v); sum += v; n++;
    }
    if (up - lo > 30) steep.push(max / (up - lo));
  }
  steep.sort((a, b) => a - b);
  return { light: n ? sum / n : 0, sharp: steep.length > 10 ? steep[steep.length >> 1] : 0 };
}

let prevPatch = null, lastMotion = 0;
async function look() {
  const f = grabHi(), gray = grab(), H = S.H.slice();
  const q = frameQuality(gray, H);
  if (q.light < 45) { S.paused = 'Слишком темно: добавьте света'; return; }
  if (q.sharp < .22) { S.paused = 'Кадр размыт: задержите телефон'; return; }
  // пока картинка на доске меняется (рука, перенос фигуры), позиция не читается
  const patch = V.patches(gray, H);
  const moving = prevPatch && V.diff(patch, prevPatch).filter(v => v > .4).length > 0;
  prevPatch = patch;
  if (moving) { lastMotion = Date.now(); S.paused = 'Движение над доской: жду'; return; }
  const Hh = V.mul([1 / f, 0, 0, 0, 1 / f, 0, 0, 0, 1], H);   // сетка в пикселях крупного кадра
  const cs = [[0, 0], [8, 0], [8, 8], [0, 8]].map(p => V.apply(Hh, ...p));
  const xs = cs.map(p => p[0]), ys = cs.map(p => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const x0 = Math.max(0, Math.min(...xs) - w * .05), y0 = Math.max(0, Math.min(...ys) - h * .15);
  // вся доска плюс три полосы крупным планом
  const dets = (await Brain.pieces(hi, [x0, y0, Math.min(hi.width - x0, w * 1.1), Math.min(hi.height - y0, h * 1.22)])).concat(await Board.scan(hi, Hh, Brain.pieces));
  const grid = Board.read(Hh, dets);
  S.probs = S.probs ? S.probs.map((c, i) => c.map((v, k) => .35 * v + .65 * grid[i][k])) : grid;
  S.reads++; S.paused = '';
  if (S.reads >= 3) judge();
}

let perceiving = false;
async function perceive() {
  if (!perceiving && S.running && stream && video.videoWidth && !S.manual && !S.promo && Brain.ready && !document.hidden && $('editor').classList.contains('hide')) {
    perceiving = true;
    try {
      if (!S.H) await calibrate();
      else if (++S.turns % (S.paused ? 2 : 6) === 0) await verifyGrid();
      else if (locked()) await look();
    } catch (e) { console.error(e); say('Ошибка распознавания: ' + e.message); }
    perceiving = false;
  }
  setTimeout(perceive, 250);
}

/* ================= объяснение хода (необязательно, Groq) ================= */
async function chat(content, { max = 400 } = {}) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 60000);
  const body = { model: S.model, messages: [{ role: 'user', content }], temperature: 0, max_completion_tokens: max };
  if (/^qwen\//.test(S.model)) body.reasoning_effort = 'none';
  try {
    const j = await api('chat/completions', body, ctl.signal);
    return (j.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  } finally { clearTimeout(timer); }
}

// (ряд, колонка) картинки -> поле при повороте rot
function squareOf(r, c, rot) {
  const [f, rank] = [[c, 8 - r], [7 - r, 8 - c], [7 - c, r + 1], [r, c + 1]][rot];
  return FILES[f] + rank;
}
function cellOf(sq, rot) {
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (squareOf(r, c, rot) === sq) return [r, c];
}
const toMap = (rows, rot) => {
  const m = {};
  rows.forEach((s, r) => [...s].forEach((ch, c) => { if (ch !== '.') m[squareOf(r, c, rot)] = ch; }));
  return m;
};
const mapOf = game => {
  const m = {};
  for (const row of game.board()) for (const p of row) if (p) m[p.square] = p.color === 'w' ? p.type.toUpperCase() : p.type;
  return m;
};
/* ================= позиция на доске и ходы ================= */
const WHITE = [6, 7, 8, 9, 10, 11];
// что видно в клетке: цвет фигуры, пусто или «не уверен»
function observe() {
  return S.probs.map(c => {
    const b = Math.max(...c.slice(0, 6)), w = Math.max(...c.slice(6));
    const m = Math.max(b, w);
    return m < .12 ? '.' : m < .3 ? '?' : w > b ? 'w' : 'b';
  });
}
const lean = i => Math.max(...S.probs[i].slice(6)) > Math.max(...S.probs[i].slice(0, 6)) ? 'w' : 'b';
// расстановка цветов по клеткам картинки для позиции при повороте rot
function colours(game, rot) {
  const out = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) out.push(game.get(squareOf(r, c, rot))?.color || '.');
  return out;
}
const differs = (seen, exp) => seen.reduce((a, v, i) => (v !== exp[i] && !(v === '?' && exp[i] !== '.' && lean(i) === exp[i]) ? a.concat(i) : a), []);
function bestRot(seen, game) {
  let best = null;
  for (let rot = 0; rot < 4; rot++) {
    const n = differs(seen, colours(game, rot)).length;
    if (!best || n < best.n) best = { rot, n };
  }
  return best;
}

// начальная расстановка: пустые ряды пусты, цвета не перепутаны, не более 6 фигур не разглядено
function startLike(seen, exp) {
  let wrong = 0, missing = 0;
  seen.forEach((v, i) => {
    if (v === 'w' || v === 'b') { if (v !== exp[i]) wrong++; }
    else if (exp[i] !== '.') missing++;
  });
  return wrong <= 1 && missing <= 6;
}
// привязка увиденного к истории: продолжить сохранённую партию или начать новую с начальной расстановки
function sync(seen) {
  const fresh = new Chess();
  const s = bestRot(seen, fresh), g = S.game && bestRot(seen, S.game);
  if (startLike(seen, colours(fresh, s.rot)) && (!g || s.n <= g.n)) {
    if (!S.game || S.game.history().length) newGame(fresh);
    S.rot = s.rot;
  } else if (g && g.n <= 2) S.rot = g.rot;
  else {
    S.paused = S.game ? 'Доска не совпадает с партией: «⟳ Синхронизировать»' : 'Это не начальная расстановка: «⟳ Синхронизировать»';
    return;
  }
  S.synced = true; S.base = seen; S.cand = null; say('');
  analyse();
}
function newGame(game) { S.game = game; S.turn = game.turn(); S.lastMove = ''; S.result = null; save(); updateButtons(); }

// подходит ли ход к увиденному: изменившиеся клетки обязаны совпасть, остальные не должны отличаться от прежней картины
function fits(seen, before, after) {
  let changed = 0, noise = 0, weak = 0, missed = 0;
  for (let i = 0; i < 64; i++) {
    if (before[i] !== after[i]) {
      if (seen[i] !== after[i]) {
        // фигура видна слабо: допускается одна такая клетка, цвет обязан совпасть
        if (after[i] === '.' || seen[i] !== '?' || lean(i) !== after[i] || ++weak > 1) return false;
      }
      changed++;
    }
    else if (seen[i] !== after[i] && seen[i] !== S.base[i]) {
      // стоящую фигуру модель иногда не замечает; чужой цвет или фигура на пустой клетке недопустимы
      if (after[i] !== '.' && (seen[i] === '.' || seen[i] === '?')) { if (++missed > 4) return false; }
      else if (seen[i] !== '?' || ++noise > 2) return false;
    }
  }
  return changed > 0;
}
function matches(seen, game, depth) {
  const hits = [], before = colours(game, S.rot);
  for (const a of game.moves({ verbose: true })) {
    if (a.promotion && a.promotion !== 'q') continue;
    game.move(a);
    if (depth === 1) { if (fits(seen, before, colours(game, S.rot))) hits.push([a]); }
    else for (const b of game.moves({ verbose: true })) {
      if (b.promotion && b.promotion !== 'q') continue;
      game.move(b);
      if (fits(seen, before, colours(game, S.rot))) hits.push([a, b]);
      game.undo();
    }
    game.undo();
  }
  return hits.length === 1 ? hits[0] : null;
}

const cellIndex = sq => { const [r, c] = cellOf(sq, S.rot); return r * 8 + c; };
function judge() {
  const seen = observe(), now = Date.now();
  if (!S.synced) { if (!S.probs) return; return sync(seen); }
  if (S.reorient) {
    S.reorient = false;
    const g = bestRot(seen, S.game);
    if (g.n <= 3) S.rot = g.rot;
  }
  const expected = colours(S.game, S.rot);
  // пропавшая фигура сама по себе не ход: любой ход даёт фигуру там, где её не ждали
  const off = differs(seen, expected).filter(i => seen[i] !== S.base[i] && seen[i] !== '?' && seen[i] !== '.');
  if (!off.length) { S.cand = null; S.offSince = 0; return; }
  if (off.length > 8) { S.paused = 'Доска перекрыта или фигуры сдвинуты: жду'; S.cand = null; S.offSince ||= now; return; }
  if (!S.offSince) S.offSince = now;
  let kind = 'one', moves = matches(seen, S.game, 1);
  if (!moves && S.game.history().length) {
    // последний ход мог быть принят рано (например, при рокировке сначала переставили ладью)
    const prev = new Chess(); prev.loadPgn(S.game.pgn()); prev.undo();
    const m = matches(seen, prev, 1);
    if (m) { kind = 'redo'; moves = m; }
  }
  if (!moves && now - S.offSince > 3000) { moves = matches(seen, S.game, 2); kind = 'two'; }
  if (!moves) {
    S.cand = null;
    if (now - S.offSince > 6000) S.paused = 'Изменение не похоже на легальный ход: поправьте фигуры или «⟳ Синхронизировать»';
    return;
  }
  const id = kind + moves.map(m => m.san).join(' ');
  if (S.cand?.id !== id) { S.cand = { id, n: 1, since: now }; return; }
  S.cand.n++;
  const unsure = moves.some(m => seen[cellIndex(m.to)] === '?');
  if (S.cand.n < (unsure ? 3 : 2) || now - S.cand.since < (unsure ? 3000 : kind === 'one' ? 900 : 2000)) return;
  if (kind === 'redo') S.game.undo();
  const last = moves[moves.length - 1];
  S.cand = null; S.offSince = 0;
  if (last.promotion) return askPromotion(moves, seen);
  apply(moves, seen);
}
function apply(moves, seen) {
  for (const m of moves) S.game.move({ from: m.from, to: m.to, promotion: m.promotion });
  S.turn = S.game.turn(); S.lastMove = moves.map(m => m.san).join(' '); S.result = null; S.base = seen; S.paused = '';
  save(); say(''); navigator.vibrate?.(60); updateButtons(); analyse();
}
// тип новой фигуры по цвету клетки не определить, а модель в типах ошибается — спрашиваем
function askPromotion(moves, seen) {
  S.promo = { moves, seen };
  $('promo').classList.remove('hide');
}
function pickPromotion(p) {
  const { moves, seen } = S.promo; S.promo = null; $('promo').classList.add('hide');
  moves[moves.length - 1] = { ...moves[moves.length - 1], promotion: p };
  apply(moves, seen);
}
function save() { if (S.game) store.set('game', S.game.pgn()); else store.del('game'); }

// кнопка синхронизации: если доска совпадает с партией — только переориентируемся, иначе редактор
function resync() {
  if (!S.probs || S.reads < 2) return say(S.H ? 'Секунду: читаю доску.' : 'Доска ещё не найдена. Наведите камеру на всю доску.');
  const seen = observe();
  if (S.game) {
    const g = bestRot(seen, S.game);
    if (g.n === 0) { S.rot = g.rot; S.base = seen; S.synced = true; S.cand = null; S.offSince = 0; S.paused = ''; say('Позиция совпадает с партией.'); return analyse(); }
  }
  const rows = [];
  for (let r = 0; r < 8; r++) {
    let t = '';
    for (let c = 0; c < 8; c++) {
      const p = S.probs[r * 8 + c], m = Math.max(...p);
      t += seen[r * 8 + c] === '.' ? '.' : seen[r * 8 + c] === '?' ? '?' : Brain.LABELS[p.indexOf(m)];
    }
    rows.push(t);
  }
  // ориентация: белые там, где в среднем больше белых фигур
  const centre = ch => { let x = 0, y = 0, n = 0; rows.forEach((t, r) => [...t].forEach((v, c) => { if (v !== '.' && v !== '?' && (v === v.toUpperCase()) === ch) { x += c; y += r; n++; } })); return n ? [x / n, y / n] : [3.5, 3.5]; };
  const w = centre(true), b = centre(false), dx = w[0] - b[0], dy = w[1] - b[1];
  const rot = Math.abs(dy) >= Math.abs(dx) ? (dy >= 0 ? 0 : 2) : (dx >= 0 ? 1 : 3);
  openEditor(rows, rot);
  $('edMsg').textContent = 'Проверьте типы фигур: по ним модель ошибается чаще всего.';
}

/* ================= Stockfish ================= */
const engine = (() => {
  let w, ready = false, job = null, next = null, last = null;
  function init() {
    try {
      // wasm передаётся прямо в исходник воркера: при открытии из файла воркер не может скачать blob
      const prelude = 'const WB=Uint8Array.from(atob("' + $('sf-wasm').textContent.trim() + '"),c=>c.charCodeAt(0));' +
        'self.fetch=async()=>new Response(WB,{headers:{"Content-Type":"application/wasm"}});\n';
      const js = URL.createObjectURL(new Blob([prelude, $('sf-js').textContent], { type: 'text/javascript' }));
      w = new Worker(js + '#stockfish.wasm');
      w.onerror = e => say('Stockfish не запустился: ' + (e.message || 'браузер блокирует Web Worker'));
      w.onmessage = onLine;
      w.postMessage('uci'); w.postMessage('isready');
    } catch (e) { say('Stockfish не запустился: ' + e.message); }
  }
  function onLine(e) {
    const t = String(e.data);
    if (t === 'readyok') { ready = true; pump(); }
    else if (t.startsWith('info') && job) {
      const m = t.match(/depth (\d+).* score (cp|mate) (-?\d+)(?! \S*bound).* pv (.+)/);
      if (m) last = { depth: +m[1], type: m[2], val: +m[3], pv: m[4].split(' ') };
    } else if (t.startsWith('bestmove')) {
      const j = job; job = null;
      if (j && !j.dead) j.done({ ...last, best: t.split(' ')[1] });
      pump();
    }
  }
  function pump() {
    if (!ready || job || !next) return;
    job = next; next = null; last = null;
    w.postMessage('position fen ' + job.fen);
    w.postMessage('go movetime ' + job.ms);
  }
  return {
    init,
    go(fen, ms) {
      return new Promise(done => {
        next = { fen, ms, done };
        if (job) { job.dead = true; w.postMessage('stop'); } else pump();
      });
    },
    cancel() { next = null; if (job) { job.dead = true; w.postMessage('stop'); } }
  };
})();

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
// сколько материала выигрывает сторона «ходящих», начав размен на поле sq
function gain(game, sq) {
  const caps = game.moves({ verbose: true }).filter(m => m.to === sq && m.captured).sort((a, b) => VALUE[a.piece] - VALUE[b.piece]);
  if (!caps.length) return 0;
  const m = caps[0];
  game.move(m);
  const g = Math.max(0, VALUE[m.captured] - gain(game, sq));
  game.undo();
  return g;
}
// реальные угрозы: фигуры, которые соперник может выгодно взять, и мат в один ход
function threats(game) {
  const p = game.fen().split(' '); p[1] = p[1] === 'w' ? 'b' : 'w'; p[3] = '-';
  if (game.inCheck()) return { hanging: [], mate: null };
  const them = new Chess(); them.load(p.join(' '), { skipValidation: true });
  const hanging = [...new Set(them.moves({ verbose: true }).filter(m => m.captured).map(m => m.to))].filter(sq => gain(them, sq) > 0);
  const mate = them.moves({ verbose: true }).find(m => m.san.endsWith('#')) || null;
  return { hanging, mate };
}
async function analyse() {
  S.result = null; S.threat = null;
  if (!S.game) return showResult();
  const fen = S.game.fen(), epoch = ++S.epoch;
  if (S.game.turn() !== S.me || S.game.isGameOver()) { engine.cancel(); return showResult(); }
  S.threat = threats(S.game);
  showResult();
  S.lastFen = fen;
  const r = await engine.go(fen, 1500);
  if (epoch !== S.epoch || S.game.fen() !== fen || !r.best || r.best === '(none)') return;
  const sign = S.game.turn() === 'w' ? 1 : -1;
  const res = { from: r.best.slice(0, 2), to: r.best.slice(2, 4), promo: r.best[4], type: r.type, val: r.val * sign, depth: r.depth, pv: r.pv };
  // ход движка обязан быть легальным в этой позиции
  if (!S.game.moves({ verbose: true }).some(m => m.from === res.from && m.to === res.to)) return;
  S.result = res;
  showResult();
}

// взятия, доступные вам
function tactics() {
  const g = S.game;
  const caps = g.turn() === S.me ? g.moves({ verbose: true }).filter(m => m.captured) : [];
  const capSq = [...new Set(caps.map(m => m.flags.includes('e') ? m.to[0] + m.from[1] : m.to))];
  return { capSq, caps };
}

function sanOf(res) {
  try { return new Chess(S.game.fen()).move({ from: res.from, to: res.to, promotion: res.promo }).san; } catch { return res.from + res.to; }
}
const pieceName = sq => RU[S.game.get(sq)?.type] || '';
const sideName = c => c === 'w' ? 'белых' : 'чёрных';

function showResult() {
  const g = S.game, res = S.result;
  let move = '—', ev = 'оценка —', fill = 50, info = '';
  if (g) {
    const mine = g.turn() === S.me;
    if (g.isCheckmate()) { move = 'Мат'; ev = g.turn() === 'w' ? '0–1' : '1–0'; fill = g.turn() === 'w' ? 0 : 100; info = `Победа ${sideName(g.turn() === 'w' ? 'b' : 'w')}.`; }
    else if (g.isStalemate()) { move = 'Пат'; ev = '½–½'; info = 'Ничья.'; }
    else if (g.isDraw()) { move = 'Ничья'; ev = '½–½'; info = g.isInsufficientMaterial() ? 'Недостаточно материала.' : 'Ничья по правилам.'; }
    else if (!mine) { move = 'Ход соперника'; info = g.inCheck() ? 'Вы объявили шах.' : 'Жду его ход на доске.'; }
    else {
      move = res ? `${pieceName(res.from)} ${res.from} → ${res.to}${res.promo ? ' =' + GLYPH[res.promo.toUpperCase()] : ''}` : 'считаю…';
      if (res) {
        if (res.type === 'mate') { ev = `мат в ${Math.abs(res.val)} (${res.val > 0 ? 'белые' : 'чёрные'})`; fill = res.val > 0 ? 100 : 0; }
        else { const v = res.val / 100; ev = (v > 0 ? '+' : '') + v.toFixed(2); fill = 50 + 50 * Math.tanh(v / 4); ev += Math.abs(v) < .3 ? ' равно' : v > 0 ? ' белые' : ' чёрные'; }
      }
      const t = tactics(), parts = [];
      if (g.inCheck()) parts.push('ШАХ вашему королю!');
      if (res) parts.push(`Ваш ход: ${sanOf(res)}, глубина ${res.depth}`);
      if (S.threat?.mate) parts.push('Угроза мата: ' + S.threat.mate.san);
      if (S.threat?.hanging.length) parts.push('Под боем: ' + S.threat.hanging.map(sq => pieceName(sq) + ' ' + sq).join(', '));
      if (t.caps.length) parts.push('Можно взять: ' + [...new Set(t.caps.map(m => RU[m.captured] + ' ' + (m.flags.includes('e') ? m.to[0] + m.from[1] : m.to)))].join(', '));
      info = parts.join(' · ');
    }
    if (S.lastMove) info = `Последний: ${S.lastMove} · ` + info;
  } else info = 'Расставьте начальную позицию, нажмите «Старт» и наведите камеру на всю доску.';
  $('move').textContent = move; $('eval').textContent = ev; $('evalfill').style.height = fill + '%'; $('info').textContent = info;
}

async function explain() {
  if (!S.key) return say('Объяснение необязательно и требует ключа Groq (⚙).');
  if (!S.game || !S.result) return say('Сначала дождитесь рекомендации.');
  const fen = S.game.fen();
  say('Groq объясняет ход…');
  try {
    const t = await chat(`Позиция FEN: ${fen}. Stockfish рекомендует ${sanOf(S.result)} (вариант: ${S.result.pv.slice(0, 6).join(' ')}). Объясни по-русски в 2-3 коротких предложениях идею хода и главную угрозу соперника. Без разметки. Не предлагай других ходов.`, { max: 400 });
    if (S.game?.fen() !== fen) return;
    $('info').textContent = t || 'Нет ответа.'; say('');
  } catch (e) { say(e.message); }
}

/* ================= отрисовка ================= */
function cover() {
  const cw = overlay.clientWidth, ch = overlay.clientHeight, vw = video.videoWidth || 1, vh = video.videoHeight || 1;
  const s = Math.min(cw / vw, ch / vh);
  return { s, ox: (cw - vw * s) / 2, oy: (ch - vh * s) / 2, k: vw / (proc.width || vw), cw, ch };
}
function draw() {
  const c = cover(), dpr = devicePixelRatio || 1;
  if (overlay.width !== Math.round(c.cw * dpr) || overlay.height !== Math.round(c.ch * dpr)) { overlay.width = Math.round(c.cw * dpr); overlay.height = Math.round(c.ch * dpr); }
  const x = overlay.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, c.cw, c.ch);
  const toScreen = p => [p[0] * c.k * c.s + c.ox, p[1] * c.k * c.s + c.oy];
  if (S.manual) {
    x.drawImage(S.manual.img, c.ox, c.oy, video.videoWidth * c.s, video.videoHeight * c.s);
    x.fillStyle = '#35d07f';
    for (const p of S.manual.pts) { x.beginPath(); x.arc(...toScreen(p), 7, 0, 7); x.fill(); }
    return;
  }
  if (!locked()) return;
  const P = (u, v) => toScreen(V.apply(S.H, u, v));
  const path = pts => { x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(...p) : x.moveTo(...p)); x.closePath(); };
  const quad = (sq, fill, stroke, width = 2, inset = 0) => {
    const [r, col] = cellOf(sq, S.rot);
    path([P(col + inset, r + inset), P(col + 1 - inset, r + inset), P(col + 1 - inset, r + 1 - inset), P(col + inset, r + 1 - inset)]);
    if (fill) { x.fillStyle = fill; x.fill(); }
    if (stroke) { x.strokeStyle = stroke; x.lineWidth = width; x.stroke(); }
  };
  path([P(0, 0), P(8, 0), P(8, 8), P(0, 8)]); x.strokeStyle = 'rgba(120,180,255,.8)'; x.lineWidth = 1.5; x.stroke();
  // пока позиция не подтверждена или картинка расходится с партией, ходы не рисуются
  if (!S.game || !S.running || !S.synced || S.offSince || S.paused) return;
  const t = tactics();
  for (const sq of S.threat?.hanging || []) quad(sq, 'rgba(255,60,75,.3)', '#ff5c67', 2);
  for (const sq of t.capSq) quad(sq, null, '#ffc14d', 3, .1);
  if (S.game.inCheck()) for (const row of S.game.board()) for (const p of row) if (p && p.type === 'k' && p.color === S.game.turn()) quad(p.square, 'rgba(255,0,0,.45)', '#f00', 4);
  if (S.result && !S.game.isGameOver() && S.game.turn() === S.me) {
    for (const sq of [S.result.from, S.result.to]) quad(sq, 'rgba(40,230,120,.38)', '#2bff8a', 4, .03);
    const center = sq => { const [r, col] = cellOf(sq, S.rot); return P(col + .5, r + .5); };
    const a = center(S.result.from), b = center(S.result.to), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    x.strokeStyle = '#2bff8a'; x.lineWidth = 3;
    x.beginPath(); x.moveTo(...a); x.lineTo(...b);
    for (const d of [-.5, .5]) { x.moveTo(...b); x.lineTo(b[0] - 13 * Math.cos(ang + d), b[1] - 13 * Math.sin(ang + d)); }
    x.stroke();
  }
}

function setStatus() {
  const [t, col] = !stream ? ['Камера выключена', 'var(--bad)']
    : !Brain.ready ? ['Загружаю нейросети…', 'var(--warn)']
      : !S.running ? ['Пауза', 'var(--warn)']
        : !S.H ? ['Ищу доску…', 'var(--warn)']
          : !locked() ? ['Доска перекрыта…', 'var(--warn)']
            : S.paused ? ['Жду', 'var(--warn)']
              : S.synced ? [`Слежу за партией · узлы ${S.lockN}/49`, 'var(--acc)'] : ['Читаю позицию…', 'var(--warn)'];
  $('status').textContent = t; $('dot').style.background = col;
  // доска уже не та, что в партии: старую подсказку не показываем, чтобы не сходить дважды
  const reading = S.synced && S.offSince && Date.now() - S.offSince > 1200;
  if (reading) { $('move').textContent = 'читаю ход…'; wasReading = true; }
  else if (wasReading) { wasReading = false; showResult(); }
  const p = S.running && S.paused ? S.paused : '';
  if (p !== shownPause) { if (p || $('msg').textContent === shownPause) say(p); shownPause = p; }
}
let shownPause = '', wasReading = false;
const say = t => { $('msg').textContent = t; };

/* ================= редактор позиции ================= */
let ed = null;
function openEditor(rows, rot) {
  const map = rows ? toMap(rows, rot) : S.game ? mapOf(S.game) : {};
  ed = { map, turn: S.turn, brush: 'P', rot, imgRot: rot };
  $('edTitle').textContent = rows ? 'Проверьте распознанную позицию' : 'Редактор позиции';
  $('edMsg').textContent = '';
  renderEditor();
  $('editor').classList.remove('hide');
}
function renderEditor() {
  const b = $('board'); b.innerHTML = '';
  for (let r = 8; r >= 1; r--) for (let f = 0; f < 8; f++) {
    const sq = FILES[f] + r, p = ed.map[sq], el = document.createElement('button');
    if ((f + r) % 2 === 0) el.classList.add('l');
    if (p === '?') { el.textContent = '?'; el.classList.add('q'); }
    else if (p) paint(el, p);
    el.setAttribute('aria-label', sq);
    el.onclick = () => { if (ed.brush === '.') delete ed.map[sq]; else ed.map[sq] = ed.brush; renderEditor(); };
    b.append(el);
  }
  const pal = $('pal'); pal.innerHTML = '';
  for (const p of 'KQRBNP.kqrbnp') {
    const el = document.createElement('button');
    if (p === '.') el.textContent = '⌫'; else paint(el, p);
    if (ed.brush === p) el.classList.add('on');
    el.onclick = () => { ed.brush = p; renderEditor(); };
    pal.append(el);
  }
  $('edTurn').textContent = 'Ход: ' + sideName(ed.turn);
}
function paint(el, p) {
  const white = p === p.toUpperCase();
  el.textContent = GLYPH[p.toUpperCase()] + '\uFE0E';
  el.style.color = white ? '#fff' : '#000';
  el.style.textShadow = white ? '0 0 2px #000,0 0 2px #000,0 0 2px #000' : 'none';
}
function buildFen(map, turn) {
  if (Object.values(map).includes('?')) throw new Error('Исправьте клетки со знаком «?».');
  const all = Object.values(map);
  for (const [k, n] of [['K', 'белый'], ['k', 'чёрный']]) if (all.filter(p => p === k).length !== 1) throw new Error(`Должен быть ровно один ${n} король.`);
  for (const [s, p] of Object.entries(map)) if (/p/i.test(p) && /[18]$/.test(s)) throw new Error('Пешка не может стоять на 1-й или 8-й горизонтали.');
  for (const white of [true, false]) {
    const own = all.filter(p => (p === p.toUpperCase()) === white);
    if (own.length > 16 || own.filter(p => /p/i.test(p)).length > 8) throw new Error('Слишком много фигур одного цвета.');
  }
  const rows = [];
  for (let r = 8; r >= 1; r--) {
    let s = '', e = 0;
    for (const f of FILES) { const p = map[f + r]; if (p) { s += (e || '') + p; e = 0; } else e++; }
    rows.push(s + (e || ''));
  }
  let c = '';
  if (map.e1 === 'K') c += (map.h1 === 'R' ? 'K' : '') + (map.a1 === 'R' ? 'Q' : '');
  if (map.e8 === 'k') c += (map.h8 === 'r' ? 'k' : '') + (map.a8 === 'r' ? 'q' : '');
  const fen = `${rows.join('/')} ${turn} ${c || '-'} - 0 1`;
  const other = new Chess(); other.load(fen.replace(` ${turn} `, turn === 'w' ? ' b ' : ' w '), { skipValidation: true });
  if (other.inCheck()) throw new Error('Король стороны, которая не ходит, под шахом. Проверьте «Ход» и расстановку.');
  return fen;
}
function applyEditor() {
  try {
    const game = new Chess(buildFen(ed.map, ed.turn));
    const same = S.game && S.game.fen().split(' ').slice(0, 2).join() === game.fen().split(' ').slice(0, 2).join();
    if (!same) newGame(game);
    S.turn = ed.turn; S.rot = ed.rot;
    S.synced = !!S.probs; if (S.probs) S.base = observe(); S.cand = null; S.offSince = 0; S.paused = '';
    $('editor').classList.add('hide'); say('');
    updateButtons(); analyse();
  } catch (e) { $('edMsg').textContent = e.message; }
}
// «Повернуть»: те же клетки картинки получают другие названия
function rotateEditor() {
  const nr = (ed.rot + 1) % 4, m = {};
  for (const [sq, p] of Object.entries(ed.map)) m[squareOf(...cellOf(sq, ed.rot), nr)] = p;
  ed.map = m; ed.rot = nr; renderEditor();
}

/* ================= ручные углы ================= */
function startManual() {
  if (!stream) return say('Сначала включите камеру.');
  const img = document.createElement('canvas');
  img.width = video.videoWidth; img.height = video.videoHeight; img.getContext('2d').drawImage(video, 0, 0);
  S.manual = { img, im: grab(), pts: [] };
  $('panel').classList.add('hide');
  say(''); $('status').textContent = 'Углы: ↖ ↗ ↘ ↙ по очереди';
}
function tapCorner(e) {
  if (!S.manual) return;
  const c = cover(), box = overlay.getBoundingClientRect();
  S.manual.pts.push([(e.clientX - box.left - c.ox) / c.s / c.k, (e.clientY - box.top - c.oy) / c.s / c.k]);
  if (S.manual.pts.length < 4) return;
  const H0 = V.fit([[0, 0], [8, 0], [8, 8], [0, 8]], S.manual.pts), im = S.manual.im;
  S.manual = null; $('panel').classList.remove('hide');
  const s = H0 && V.snap(im, H0, [.3, .18, .12]);
  if (!H0) return say('Углы заданы неверно.');
  S.H = s ? s.H : H0; S.contrast = s?.contrast || 0; S.lockN = s?.n || 0; S.lastLock = S.lastStrong = Date.now();
  prevPyr = V.pyramid(im); pts = V.corners(im, boardArea(S.H)); S.probs = null; S.reads = 0; S.synced = false;
  say(s ? 'Сетка привязана.' : 'Узлы сетки не видны — проверьте углы.');
}

/* ================= кнопки ================= */
function updateButtons() {
  $('turn').textContent = 'Ход: ' + sideName(S.turn);
  $('side').textContent = 'Я: ' + (S.me === 'w' ? 'белые' : 'чёрные');
  $('start').textContent = S.running ? '■ Стоп' : '▶ Старт анализа';
}
async function setRunning(on) {
  S.running = on;
  if (on) {
    try { await startCamera(); } catch (e) { S.running = false; say(e.message); updateButtons(); return; }
    updateButtons(); say('');
    if (S.synced) analyse();
  } else { S.epoch++; engine.cancel(); updateButtons(); }
}
$('check').onclick = checkConnection;
$('model').onchange = e => { S.model = e.target.value; store.set('groq_model', S.model); };
$('enter').onclick = async () => {
  $('setup').classList.add('hide'); $('app').classList.remove('hide');
  try { await startCamera(); say(''); setRunning(true); } catch (e) { say(e.message); }
};
$('forget').onclick = () => { store.del('groq_enc'); S.key = ''; location.reload(); };
$('settings').onclick = () => { setRunning(false); stopCamera(); loseBoard(); S.synced = false; $('app').classList.add('hide'); $('setup').classList.remove('hide'); showKeyState(); };
$('start').onclick = () => setRunning(!S.running);
$('scan').onclick = async () => { if (!S.running) await setRunning(true); resync(); };
$('side').onclick = () => { S.me = S.me === 'w' ? 'b' : 'w'; store.set('me', S.me); updateButtons(); analyse(); };
$('turn').onclick = () => say('Очередь хода берётся из истории партии. Исправить: «✎ Позиция».');
$('edit').onclick = () => openEditor(null, S.rot);
$('edOk').onclick = applyEditor;
$('edCancel').onclick = () => { $('editor').classList.add('hide'); };
$('rot').onclick = rotateEditor;
$('edTurn').onclick = () => { ed.turn = ed.turn === 'w' ? 'b' : 'w'; renderEditor(); };
$('startpos').onclick = () => { ed.map = mapOf(new Chess()); ed.turn = 'w'; renderEditor(); };
$('manual').onclick = startManual;
$('undo').onclick = () => {
  if (!S.game?.undo()) return say('Нет хода для отмены.');
  S.turn = S.game.turn(); S.lastMove = ''; S.synced = false; S.probs = null; S.reads = 0; save(); updateButtons(); analyse();
  say('Ход отменён. Верните фигуры на доске в это положение.');
};
for (const b of document.querySelectorAll('#promo [data-p]')) b.onclick = () => pickPromotion(b.dataset.p);
// камера занимает всё место над панелью, чтобы края доски не обрезались и не прятались под кнопками
new ResizeObserver(() => {
  const h = $('panel').offsetHeight;
  if (h) video.style.height = overlay.style.height = `calc(100% - ${h}px)`;
}).observe($('panel'));
$('head').onclick = () => $('panel').classList.toggle('min');
$('explain').onclick = explain;
$('reset').onclick = () => {
  S.epoch++; engine.cancel(); Object.assign(S, { game: null, result: null, threat: null, turn: 'w', lastMove: '', rot: 0, synced: false, cand: null, offSince: 0, paused: '', base: null });
  loseBoard(); save(); updateButtons(); say('Партия сброшена.'); showResult();
};
overlay.addEventListener('pointerdown', tapCorner);
document.addEventListener('visibilitychange', async () => {
  if (!document.hidden && stream) { try { wake = await navigator.wakeLock?.request('screen'); } catch { } video.play().catch(() => { }); prevPyr = null; }
});

// сохранённая партия восстанавливается вместе с историей
try {
  const pgn = store.get('game');
  if (pgn) { const g = new Chess(); g.loadPgn(pgn); S.game = g; S.turn = g.turn(); S.lastMove = g.history().slice(-1)[0] || ''; }
} catch { store.del('game'); }
engine.init(); updateButtons(); showResult(); loop(); perceive(); showKeyState();
Object.assign($('enter'), { disabled: false, textContent: 'Открыть камеру' }); $('enter').style.opacity = 1;
Brain.load().then(b => { if (b === 'cpu') say('Нет аппаратного ускорения: распознавание будет медленным.'); })
  .catch(e => say('Нейросети не загрузились: ' + e.message));
