/* ListenEcho v3: one row per sentence with ▶; a sticky bar with Play full audio + seek, Back · Play · Again · Next,
   0.6× / 0.8× / 1× and Show text; the text is blurred on every load and one row can be tapped open.
   A sentence plays by seeking within the one full recording and stops by itself at its end. One voice per player.
     const player = ListenEcho.mount(element, { sentences: [...], audio: { full: url, segments: [{ start, end }, ...] } });
     player.pause(); player.destroy();
   Space plays or pauses the current sentence of the player last used, → next, ← back (not while typing). */
(() => {
  'use strict';
  const players = new Set(), byHost = new WeakMap();
  let active = null;
  const CSS = `
:where(.lr) button{font:inherit;font-size:14px;color:var(--ink);background:var(--surface,#fff);border:1px solid var(--line);border-radius:7px;padding:5px 11px;cursor:pointer}
:where(.lr) button:hover,:where(.lr) button:focus-visible{border-color:var(--accent)}
:where(.lr) button:focus-visible,:where(.lr) .lr-seek:focus-visible{outline:3px solid color-mix(in srgb,var(--accent) 45%,transparent);outline-offset:2px}
.lr{container-type:inline-size;margin:4px 0 6px}
.lr-bar{position:sticky;top:0;z-index:5;background:var(--surface,#fff);padding:8px 0 10px;margin:0 0 6px}
.lr-card{background:var(--paper,#f4f6fa);border-radius:10px;padding:10px 14px;display:grid;gap:8px}
@container (min-width:620px){.lr-card{grid-template-columns:minmax(0,1fr) auto;column-gap:14px}.lr-full{grid-area:1/1}.lr-opts{grid-area:1/2}.lr-step{grid-area:2/1/3/3}}
.lr-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
.lr-bar button{min-height:42px;padding:6px 14px;font-size:15px;font-weight:600;border-radius:8px}
.lr-bar button[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:var(--surface,#fff)}
.lr-full button{flex:0 0 auto;min-width:10.5em}
.lr-seek{flex:1 1 140px;min-width:0;height:42px;margin:0;accent-color:var(--accent)}
.lr-step button{flex:1 1 0;min-width:0;padding-left:4px;padding-right:4px}
.lr-step button.lr-primary{border-color:var(--accent);color:var(--accent)}
.lr-speed{display:flex;gap:6px;flex:0 0 auto}
.lr-speed button{min-width:3.3em;padding-left:8px;padding-right:8px;font-variant-numeric:tabular-nums}
.lr-opts{justify-content:space-between}
.lr-list{list-style:none;margin:0;padding:0}
.lr-item{display:grid;grid-template-columns:1.9em minmax(0,1fr) auto;column-gap:10px;align-items:center;padding:6px 8px;border-radius:8px;scroll-margin:var(--lr-top,190px) 0 24px}
.lr-item.is-current{background:color-mix(in srgb,var(--accent) 13%,var(--surface,#fff))}
.lr-n{color:var(--muted);font-size:13px;text-align:right;font-variant-numeric:tabular-nums}
.lr-body{min-width:0}
.lr-t{font-size:18px;line-height:1.5;overflow-wrap:break-word;cursor:pointer;border-radius:4px}
.lr:not(.lr-show) .lr-t:not(.shown){color:transparent;text-shadow:0 0 10px color-mix(in srgb,var(--ink) 70%,transparent);user-select:none;-webkit-user-select:none}
.lr-go{min-width:44px;min-height:40px;padding:0 10px;font-size:15px;line-height:1;border-radius:8px}
.lr-item.is-playing .lr-go{background:var(--accent);border-color:var(--accent);color:var(--surface,#fff)}
.lr-status{margin:6px 0 0;font-size:14px;color:var(--bad,#9a2f2f)}
@container (max-width:560px){.lr-card{padding:8px 10px;gap:6px}.lr-row{gap:6px}.lr-bar button{padding-left:10px;padding-right:10px}.lr-full button{min-width:0;flex:0 0 auto}
 .lr-item{column-gap:8px;padding:6px 4px}.lr-t{font-size:17px}}
@media print{.lr-bar,.lr-go,.lr-status{display:none!important}.lr-t{color:inherit!important;text-shadow:none!important}.lr-item{background:none!important;break-inside:avoid;padding:2px 0}}
`;
  function addStyle() {
    if (document.getElementById('lr-style')) return;
    const s = document.createElement('style');
    s.id = 'lr-style'; s.textContent = CSS;
    document.head.append(s);
  }
  function validate(lesson) {
    if (!lesson || !Array.isArray(lesson.sentences) || !lesson.sentences.length ||
        !lesson.sentences.every((text) => typeof text === 'string' && text.trim())) throw new Error('Provide a non-empty sentences array of text strings.');
    const track = lesson.audio;
    if (!track || typeof track.full !== 'string' || !track.full.trim() || !Array.isArray(track.segments) || track.segments.length !== lesson.sentences.length ||
        !track.segments.every((s, i) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.start >= 0 && s.end > s.start && (!i || s.start >= track.segments[i - 1].end))) {
      throw new Error('Provide the full audio and ordered, non-overlapping start/end seconds for every sentence.');
    }
  }
  const visible = (p) => p.root.isConnected && p.root.getClientRects().length > 0;

  function mount(host, lesson) {
    if (!(host instanceof Element)) throw new TypeError('ListenEcho.mount requires a DOM element.');
    validate(lesson);
    addStyle();
    const old = byHost.get(host);
    if (old) old.destroy();
    const root = document.createElement('div');
    root.className = 'lr';
    root.innerHTML = '<section class="lr-bar" aria-label="Player"><div class="lr-card"><audio preload="auto"></audio>'
      + '<div class="lr-row lr-full"><button type="button" data-lr="full" aria-pressed="false">Play full audio</button><input type="range" class="lr-seek" min="0" max="1000" step="1" value="0" aria-label="Position in the recording"></div>'
      + '<div class="lr-row lr-step" role="group" aria-label="One sentence at a time"><button type="button" data-lr="back">Back</button><button type="button" data-lr="play" class="lr-primary">Play</button><button type="button" data-lr="again">Again</button><button type="button" data-lr="next">Next</button></div>'
      + '<div class="lr-row lr-opts"><span class="lr-speed" role="group" aria-label="Speed"><button type="button" data-rate="0.6" aria-pressed="false">0.6×</button><button type="button" data-rate="0.8" aria-pressed="false">0.8×</button><button type="button" data-rate="1" aria-pressed="true">1×</button></span><button type="button" data-lr="text" aria-pressed="false">Show text</button></div>'
      + '</div></section><ol class="lr-list"></ol><p class="lr-status" role="status" hidden></p>';
    const list = root.querySelector('.lr-list');
    lesson.sentences.forEach((text, i) => {
      const li = document.createElement('li');
      li.className = 'lr-item';
      li.innerHTML = `<span class="lr-n">${i + 1}</span><span class="lr-body"><span class="lr-t" lang="en"></span></span><button type="button" class="lr-go" aria-label="Play ${i + 1}">▶</button>`;
      li.querySelector('.lr-t').textContent = text;
      list.append(li);
    });
    host.append(root);

    const q = (s) => root.querySelector(s), a = q('audio'), rows = [...root.querySelectorAll('.lr-item')];
    const S = lesson.audio.segments.map((s) => s.start), En = lesson.audio.segments.map((s) => s.end);
    const bar = q('.lr-bar'), bFull = q('[data-lr=full]'), bPlay = q('[data-lr=play]'), bText = q('[data-lr=text]'), seek = q('.lr-seek'), status = q('.lr-status');
    let cur = 0, started = false, mode = '', stopAt = null, rate = 1, raf = 0, dragging = false, destroyed = false;
    const top = () => root.style.setProperty('--lr-top', (bar.offsetHeight + 12) + 'px');
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(top) : null;
    if (sizes) sizes.observe(bar); else addEventListener('resize', top);
    top();
    const at = (t) => { let i = 0; for (let k = 0; k < S.length; k++) { if (t >= S[k] - 0.001) i = k; else break; } return i; };
    const show = (i, scroll) => {
      rows.forEach((r, k) => { r.classList.toggle('is-current', k === i); r.classList.toggle('is-playing', k === i && !a.paused && mode !== ''); });
      if (scroll) {
        const r = rows[i];
        let d = r.closest('details');
        while (d) { d.open = true; d = d.parentElement && d.parentElement.closest('details'); }
        r.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    };
    const ui = () => {
      const on = !a.paused;
      bFull.textContent = on && mode === 'full' ? 'Pause' : 'Play full audio';
      bFull.setAttribute('aria-pressed', on && mode === 'full');
      bPlay.textContent = on && mode === 'chunk' ? 'Pause' : 'Play';
      show(cur, false);
      if (!dragging && a.duration) seek.value = Math.round(a.currentTime / a.duration * 1000);
    };
    const halt = () => { stopAt = null; a.pause(); cancelAnimationFrame(raf); };
    const tick = () => {
      cancelAnimationFrame(raf);
      const step = () => {
        if (a.paused) { ui(); return; }
        const t = a.currentTime;
        if (stopAt !== null && t >= stopAt - 0.012 * a.playbackRate) { halt(); ui(); return; }
        if (mode === 'full') { const i = at(t); if (i !== cur) { cur = i; show(cur, true); } }
        if (!dragging && a.duration) seek.value = Math.round(t / a.duration * 1000);
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    const start = (from, to, m) => {
      players.forEach((p) => { if (p !== self) p.api.pause(); });
      active = self;
      cancelAnimationFrame(raf); mode = m; stopAt = to; started = true; status.hidden = true;
      const go = () => {
        try { a.currentTime = from; } catch (e) { /* not seekable yet */ }
        a.playbackRate = rate; a.muted = false;
        const p = a.play(); if (p && p.catch) p.catch(() => {});
        tick(); ui();
      };
      if (a.readyState >= 1) go();
      else { a.addEventListener('loadedmetadata', go, { once: true }); a.muted = true; const p = a.play(); if (p && p.catch) p.catch(() => {}); }
    };
    const playChunk = (i) => { cur = Math.max(0, Math.min(rows.length - 1, i)); show(cur, true); start(S[cur], En[cur], 'chunk'); };
    const toggleChunk = (any) => { if (!a.paused && (any || mode === 'chunk')) { halt(); ui(); } else playChunk(cur); };
    const next = () => playChunk(started ? cur + 1 : cur), back = () => playChunk(started ? cur - 1 : cur);
    const full = () => {
      if (!a.paused && mode === 'full') { halt(); ui(); return; }
      let from = mode === 'full' && !a.ended ? a.currentTime : (started && cur > 0 ? S[cur] : 0);
      if (from >= a.duration - 0.05) from = 0;
      cur = at(from); show(cur, true); start(from, null, 'full');
    };
    bFull.onclick = full;
    bPlay.onclick = () => toggleChunk(false);
    q('[data-lr=again]').onclick = () => playChunk(cur);
    q('[data-lr=next]').onclick = next;
    q('[data-lr=back]').onclick = back;
    rows.forEach((r, i) => {
      r.querySelector('.lr-go').onclick = () => playChunk(i);
      r.querySelector('.lr-t').onclick = () => { if (!root.classList.contains('lr-show')) r.querySelector('.lr-t').classList.toggle('shown'); };
    });
    root.querySelectorAll('[data-rate]').forEach((b) => { b.onclick = () => {
      rate = +b.dataset.rate; a.defaultPlaybackRate = rate; a.playbackRate = rate;
      root.querySelectorAll('[data-rate]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    }; });
    bText.onclick = () => {
      const on = !root.classList.contains('lr-show');
      root.classList.toggle('lr-show', on);
      root.querySelectorAll('.lr-t.shown').forEach((x) => x.classList.remove('shown'));
      bText.textContent = on ? 'Hide text' : 'Show text'; bText.setAttribute('aria-pressed', on);
    };
    let byPointer = false;
    root.querySelectorAll('.lr-bar button,.lr-go').forEach((b) => b.addEventListener('click', (e) => { if (e.detail > 0) b.blur(); }));
    seek.addEventListener('pointerdown', () => { dragging = true; byPointer = true; });
    seek.addEventListener('input', () => {
      if (!a.duration) return;
      dragging = true; if (mode === 'chunk') halt(); mode = 'full'; stopAt = null;
      a.currentTime = seek.value / 1000 * a.duration; cur = at(a.currentTime); started = true; show(cur, false);
    });
    seek.addEventListener('change', () => { dragging = false; if (byPointer) { byPointer = false; seek.blur(); } show(cur, true); ui(); });
    a.addEventListener('timeupdate', () => { if (stopAt !== null && a.currentTime >= stopAt) halt(); ui(); });
    a.addEventListener('pause', ui); a.addEventListener('play', ui);
    a.addEventListener('ended', () => { stopAt = null; mode = ''; cur = 0; started = false; ui(); });
    a.addEventListener('error', () => { if (destroyed) return; status.textContent = 'The recording could not be played. 录音无法播放。'; status.hidden = false; ui(); });
    a.preservesPitch = true; a.webkitPreservesPitch = true;
    root.addEventListener('pointerdown', () => { active = self; });
    root.addEventListener('focusin', () => { active = self; });
    a.src = lesson.audio.full;
    show(cur, false);

    const api = Object.freeze({
      pause() { if (!destroyed) { halt(); ui(); } },
      destroy() {
        if (destroyed) return;
        destroyed = true; halt();
        if (sizes) sizes.disconnect(); else removeEventListener('resize', top);
        a.removeAttribute('src'); a.load(); root.remove();
        players.delete(self); byHost.delete(host);
        if (active === self) active = null;
      }
    });
    const self = { api, root, key: { toggle: () => toggleChunk(true), next, back } };
    players.add(self); byHost.set(host, api);
    return api;
  }

  // One keyboard handler for every player on the page: it drives the player last used, or else the first one shown.
  addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target, tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    const p = active && visible(active) ? active : [...players].find(visible);
    if (!p) return;
    if (e.key === ' ' || e.code === 'Space') { if (tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'A') return; e.preventDefault(); p.key.toggle(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); p.key.next(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); p.key.back(); }
  });
  window.ListenEcho = Object.freeze({ mount, version: '3.0.0' });
})();
