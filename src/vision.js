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
