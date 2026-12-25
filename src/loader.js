// Загрузчик: качает части приложения по одной, показывает проценты, повторяет после обрыва.
(() => {
  const MANIFEST = /*MANIFEST*/;
  const btn = document.getElementById('enter'), note = document.getElementById('boot');
  const total = MANIFEST.files.reduce((s, f) => s + f.size, 0);
  let done = 0, failed = false;
  const fail = text => { failed = true; note.textContent = text; btn.disabled = false; btn.style.opacity = 1; btn.textContent = '↻ Повторить загрузку'; btn.onclick = () => location.reload(); };
  addEventListener('error', e => { if (e.message) note.textContent = 'Ошибка: ' + e.message + (e.lineno ? ' (строка ' + e.lineno + ')' : ''); });
  const show = (extra, label) => { btn.textContent = 'Загрузка ' + Math.min(99, Math.floor((done + extra) / total * 100)) + '% — ' + label; };

  async function download(f) {
    const ctl = new AbortController();
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(), 30000); };
    try {
      alive();
      const res = await fetch(f.url, { signal: ctl.signal });
      if (!res.ok) throw new Error('сервер ответил ' + res.status);
      const reader = res.body.getReader(), out = new Uint8Array(f.size);
      let n = 0;
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        if (n + value.length > f.size) throw new Error('версия файла изменилась, обновите страницу');
        out.set(value, n); n += value.length;
        alive(); show(n, f.label);
      }
      if (n !== f.size) throw new Error('файл получен не полностью');
      return out;
    } finally { clearTimeout(timer); }
  }

  async function get(f, cache) {
    const hit = cache && await cache.match(f.url).catch(() => null);
    if (hit) return new Uint8Array(await hit.arrayBuffer());
    for (let attempt = 1; ; attempt++) {
      try {
        const data = await download(f);
        if (cache) cache.put(f.url, new Response(data)).catch(() => {});
        return data;
      } catch (e) {
        const why = e.name === 'AbortError' ? '30 секунд не приходили данные' : e.message;
        if (attempt === 4) throw new Error(f.label + ': ' + why);
        note.textContent = 'Обрыв связи (' + why + '). Попытка ' + (attempt + 1) + ' из 4…';
        await new Promise(r => setTimeout(r, 2000));
      }
    }
  }

  const base64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const run = code => new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    s.onload = ok; s.onerror = () => bad(new Error('браузер не выполнил код приложения'));
    document.body.appendChild(s);
  });

  (async () => {
    let cache = null;
    try {
      const name = 'gcv-' + MANIFEST.version;
      for (const k of await caches.keys()) if (k.startsWith('gcv-') && k !== name) await caches.delete(k);
      cache = await caches.open(name);
    } catch {}
    const code = [];
    for (const f of MANIFEST.files) {
      show(0, f.label);
      const data = await get(f, cache);
      done += f.size; note.textContent = '';
      if (f.run) code.push(new TextDecoder().decode(data));
      else {
        const s = document.createElement('script');
        s.type = 'text/plain'; s.id = f.id;
        s.textContent = f.binary ? base64(data) : new TextDecoder().decode(data);
        document.body.appendChild(s);
      }
    }
    btn.textContent = 'Запуск…';
    for (const c of code) { await run(c); if (failed) return; }
    if (btn.disabled) fail(note.textContent || 'Приложение не запустилось. Обновите страницу в Chrome.');
  })().catch(e => fail('Не удалось загрузить. ' + e.message + '. Проверьте интернет или отключите VPN. Уже скачанное сохранится.'));
})();
