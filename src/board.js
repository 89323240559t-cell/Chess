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
