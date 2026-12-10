// Practice & Mock: Listen & Echo first, then practice by paper and part, then mock exams by set. Homework is not
// listed here: it is on its class page and in the home To do. Listen & Echo (teacher, 2026-10-29/30: 跟练, nothing
// to submit): the checked homework questions with their released sample answers, one fold per class; a fold loads
// its recordings (assets/listen-echo.js) when it is opened, and an answer without recordings yet shows its text.
// Each answer plays its British English recording.
(() => {
  const N = window.Erin, app = document.getElementById('app');
  const cards = (list) => `<div class="nd-cards">${list.map(N.taskCard).join('')}</div>`;
  const voiceOf = (lesson) => lesson.audio && lesson.audio.british;
  const players = new Map();
  async function mountEcho(box, lesson) {
    const body = box.querySelector('[data-echo-body]'), message = box.querySelector('.nd-msg'), voice = voiceOf(lesson);
    if (!voice || voice.missing) {
      body.innerHTML = `<details class="nd-fold" data-echo-text><summary>Sample answer 示范答案</summary><div class="nd-fold-body"><p>${N.esc(lesson.sentences.join(' '))}</p></div></details><p class="nd-note">The recordings will be added soon. 录音稍后添加。</p>`;
      return;
    }
    body.innerHTML = '<div class="nd-progress"><i></i></div>';
    const fill = body.querySelector('.nd-progress i');
    message.textContent = 'Loading… 正在加载'; message.className = 'nd-msg';
    try {
      const blob = await N.loadMedia(voice.media, (f) => { fill.style.width = Math.round(f * 100) + '%'; });
      body.innerHTML = '';
      players.set(box, window.ListenEcho.mount(body, { sentences: lesson.sentences, audio: { full: URL.createObjectURL(blob), segments: voice.segments } }));
      message.textContent = '';
    } catch (error) {
      body.innerHTML = '<div class="nd-actions"><button class="nd-btn quiet" type="button" data-retry>Try again<small>重新加载</small></button></div>';
      message.textContent = 'The recordings could not be loaded. Please try again.'; message.className = 'nd-msg error';
      body.querySelector('[data-retry]').addEventListener('click', () => mountEcho(box, lesson));
    }
  }
  N.A.ready.then(async () => {
    try {
      const data = await N.A.request('getCatalogue', {});
      N.previewNote(data.env);
      const of = (group) => data.tasks.filter((t) => t.group === group);
      const practice = of('practice'), mock = of('mock');
      const parts = data.parts || {};
      // Practice: one block per paper, one sub-heading per part; tasks without a part come last in their paper.
      const byPaper = Object.keys(data.papers).map((paper) => {
        const list = practice.filter((t) => t.paper === paper);
        if (!list.length) return '';
        const known = (parts[paper] || []).map(([id]) => id);
        const groups = (parts[paper] || []).map(([id, label]) => [label, list.filter((t) => t.part === id)])
          .concat([['Other · 其他', list.filter((t) => known.indexOf(t.part) < 0)]])
          .filter(([, l]) => l.length);
        const inner = groups.map(([label, l]) => (groups.length > 1 || label !== 'Other · 其他' ? `<h4 class="nd-part">${N.esc(label)}</h4>` : '') + cards(l)).join('');
        return `<details class="nd-paper" open><summary><h3 class="nd-sub">${N.esc(data.papers[paper])}</h3><span class="nd-paper-count">${list.length}</span></summary>${inner}</details>`;
      }).join('');
      // Mocks: one block per set, papers in exam order.
      const order = (t) => ['P1', 'P2', 'P3', 'P4'].indexOf(t.paper) * 10 + ['', 'A', 'B', 'B1', 'B2'].indexOf(t.part);
      const sets = (data.mockSets || []).map((m) => [m, mock.filter((t) => t.mockSet === m.id).sort((a, b) => order(a) - order(b))])
        .concat([[{ id: '', label: 'Other mocks · 其他模考', note: '' }, mock.filter((t) => !(data.mockSets || []).some((m) => m.id === t.mockSet))]])
        .filter(([, l]) => l.length);
      // One set at a time: the next set opens by itself when the one before is finished.
      const state = (m) => m.status === 'finished' ? `<p class="nd-note">Finished 已完成 ✓</p>`
        : m.status === 'open' ? `<p class="nd-note">${m.done} / ${m.total} done 已完成 (Part B1 or B2: do one 二选一)</p>`
        : m.status === 'locked' ? `<p class="nd-note">${m.after ? `Opens when you finish ${N.esc(m.after)}. 完成上一套后自动解锁。` : 'Not open yet. 暂未开放。'}</p>` : '';
      const mocks = sets.map(([m, l]) => `<details class="nd-paper"${m.status === 'open' ? ' open' : ''}><summary><h3 class="nd-sub">${N.esc(m.label)}${m.status === 'locked' ? ' 🔒' : m.status === 'finished' ? ' ✓' : ''}</h3><span class="nd-paper-count">${l.length}</span></summary>${state(m)}${m.note ? `<p class="nd-note">${N.esc(m.note)}</p>` : ''}${cards(l)}</details>`).join('');
      // Listen & Echo: one closed fold per class, the latest class first.
      const lessons = data.echo || [], groups = [];
      lessons.forEach((e) => { let g = groups.find((x) => x.id === e.classId); if (!g) groups.push(g = { id: e.classId, label: e.classLabel, list: [] }); g.list.push(e); });
      groups.sort((a, b) => (a.id < b.id ? 1 : -1));
      // Each class's samples link back to that homework's checked work, where the score and comments are (2026-11-12).
      const checkedLinks = (g) => (data.echoChecked || []).filter((k) => g.list.some((e) => e.taskId === k.id)).map((k) =>
        `<p class="nd-echo-link"><a href="${N.taskHref(k.id)}">✓ Your checked homework 你的作业批改${k.outOf !== '' && k.outOf !== undefined ? ` · ${N.esc(k.score)} / ${N.esc(k.outOf)}` : ''} →</a></p>`).join('');
      // Titles, controls and text only.
      const echo = groups.map((g) => `<details class="nd-paper" data-echo-group="${N.esc(g.id)}"><summary><h3 class="nd-sub">${N.esc(g.label)}</h3></summary>${checkedLinks(g)}${
        g.list.map((e) => `<div class="nd-echo" data-echo="${N.esc(e.id)}"><h4 class="nd-sub">${N.esc(e.title)}</h4><div data-echo-body></div><p class="nd-msg" role="status"></p></div>`).join('')}</details>`).join('');
      // A section shows only when it has something; with nothing at all, the two placeholders stay.
      const empty = !echo && !byPaper && !mocks;
      app.innerHTML = `
        <p class="nd-kicker">Erin · DSE Oral</p>
        <h1>Practice &amp; Mock</h1>
        ${byPaper || mocks ? '<p class="nd-lead">所有题目都在网页上完成：打字作答、听录音、录音或上传音频。答案会自动保存，换手机、平板或电脑可以接着做。</p>' : ''}
        ${echo ? `<section class="nd-section"><h2>Listen &amp; Echo <small>示范答案跟读</small></h2>${echo}</section>` : ''}
        ${byPaper || empty ? `<section class="nd-section"><h2>Practice <small>分卷分部分练习</small></h2>${byPaper || '<p class="nd-empty">Practice sets will appear here. 练习题稍后发布。</p>'}</section>` : ''}
        ${mocks || empty ? `<section class="nd-section"><h2>Mock exams <small>模考</small></h2>${mocks || '<p class="nd-empty">Mock papers will appear here. 模考卷稍后发布。</p>'}</section>` : ''}`;
      app.querySelectorAll('[data-echo-group]').forEach((fold) => fold.addEventListener('toggle', () => {
        // Closing a class stops its recordings.
        if (!fold.open) { fold.querySelectorAll('[data-echo]').forEach((box) => { const p = players.get(box); if (p) p.pause(); }); return; }
        if (fold.dataset.loaded) return;
        fold.dataset.loaded = '1';
        fold.querySelectorAll('[data-echo]').forEach((box) => mountEcho(box, lessons.find((e) => e.id === box.dataset.echo)));
      }));
    } catch (error) { N.fail(app, error); }
  });
})();
