(() => {
  const DATA = window.LEXICON_DATA;
  const STORE_KEY = 'lexicon-state-v1';
  const defaults = { records: [], notes: [], favorites: [], settings: { ruby: 'hard', font: 'normal', theme: 'light' } };
  let state = loadState();
  let activeView = 'home';
  let activePrompt = null;
  let practiceStage = 'idle';
  let hintCount = 0;
  let selectedConcept = null;
  let conceptQuery = '';
  let activeAxis = 'all';
  let toastTimer;

  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const dateString = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const today = () => dateString(new Date());
  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY));
      if (saved && saved.schemaVersion === 1) return { ...defaults, ...saved, settings: { ...defaults.settings, ...saved.settings } };
    } catch (_) { /* Recover with a clean local state. */ }
    return { ...defaults, settings: { ...defaults.settings } };
  }
  function saveState() {
    localStorage.setItem(STORE_KEY, JSON.stringify({ schemaVersion: 1, ...state }));
  }
  function ruby(text) {
    const mode = state.settings.ruby;
    if (mode === 'none') return esc(text);
    const reading = new Map(DATA.concepts.map((item) => [item.term, item.reading]));
    const terms = [...reading.keys()].sort((a, b) => b.length - a.length);
    const pattern = new RegExp(`(${terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
    return String(text).split(pattern).map((part) => {
      const kana = reading.get(part);
      if (!kana || (mode === 'hard' && part.length < 2)) return esc(part);
      return `<ruby>${esc(part)}<rt>${esc(kana)}</rt></ruby>`;
    }).join('');
  }
  function toast(message) {
    const node = document.querySelector('#toast');
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 2400);
  }
  function setView(view) {
    activeView = view;
    document.querySelectorAll('.view').forEach((node) => node.classList.toggle('active', node.id === `view-${view}`));
    document.querySelectorAll('.nav-item').forEach((node) => node.classList.toggle('active', node.dataset.view === view));
    if (view === 'home') renderHome();
    if (view === 'concepts') renderConcepts();
    if (view === 'notes') renderNotes();
    if (view === 'records') renderRecords();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function dueCount() {
    return state.records.filter((record) => record.nextReview && record.nextReview <= today()).length;
  }
  function latestPrompt() {
    const dueConceptIds = new Set(state.records.filter((record) => record.nextReview && record.nextReview <= today()).map((record) => record.conceptId).filter(Boolean));
    if (dueConceptIds.size) {
      const matching = DATA.prompts.find((prompt) => prompt.candidates.some((term) => {
        const concept = DATA.concepts.find((item) => item.term === term);
        return concept && dueConceptIds.has(concept.id);
      }));
      if (matching) return matching;
    }
    const lastId = state.records[0]?.promptId;
    const choices = DATA.prompts.filter((prompt) => prompt.id !== lastId);
    return choices[Math.floor(Math.random() * choices.length)] || DATA.prompts[0];
  }
  function homeIntro() {
    const count = state.records.length;
    const note = count === 0
      ? '一つの情景から、まずは素朴な言葉を探してみましょう。答えは一つに決まりません。'
      : '物語の余韻を短く味わう時間です。思いつく範囲で、ゆっくりどうぞ。';
    return `<section class="welcome"><p class="eyebrow">A QUIET PLACE FOR WORDS</p><h1>物語の余韻から、<br><em>自分の言葉</em>を見つける。</h1><p>${note}</p></section>
      <section class="daily-card"><div class="daily-top"><span class="eyebrow">TODAY'S PRACTICE</span><span class="time-label">3分ほど</span></div><h2>情景や意味から、言葉を探す</h2><p>まずは自分で思い出してみます。必要なら手がかりを開き、最後に原文や意味へ戻ります。</p><button class="button primary" data-action="start">今日の一問をひらく <span aria-hidden="true">→</span></button></section>
      <div class="quick-grid"><button class="quick-card" data-goto="concepts"><span class="quick-icon">◉</span><strong>概念をたどる</strong><small>意味とニュアンスから探す</small></button><button class="quick-card" data-goto="notes"><span class="quick-icon">▤</span><strong>読書の余韻を残す</strong><small>引用や気づきを端末に記録</small></button></div>
      <section class="gentle-note"><span class="note-mark">✳</span><p><strong>すべての言葉を覚えなくて大丈夫です。</strong><br>心に残った一節だけ、短い残響として味わってください。</p></section>
      <div class="home-footer"><span>これまでの練習 <strong>${count}</strong></span><span>今日の復習 <strong>${dueCount()}</strong></span><button data-goto="records">記録を見る →</button></div>`;
  }
  function renderHome() {
    const host = document.querySelector('#view-home');
    if (practiceStage === 'idle' || !activePrompt) { host.innerHTML = `<div class="page-wrap">${homeIntro()}</div>`; return; }
    host.innerHTML = `<div class="page-wrap practice-wrap"><button class="text-back" data-action="leave">← 書斎へ戻る</button><div class="practice-heading"><p class="eyebrow">${activePrompt.type === 'meaning' ? 'MEANING TO WORD' : 'SCENE TO WORD'}</p><h1>${activePrompt.type === 'meaning' ? '意味から、言葉を探す' : '情景から、言葉を探す'}</h1><p>${activePrompt.type === 'meaning' ? '見覚えのある語を、手がかりなしで思い出してみます。' : 'ひと呼吸おいて、場面を心の中に置いてみてください。'}</p></div>
      <article class="scene-card"><span class="scene-label">${activePrompt.type === 'meaning' ? '意味の手がかり' : '情景'}</span><blockquote>${ruby(activePrompt.text)}</blockquote><div class="scene-question">${esc(activePrompt.question)}</div></article>
      <label class="field-label" for="answer-input">まずは、浮かんだことを自分の言葉で</label><textarea id="answer-input" class="answer-area" placeholder="例：輪郭がぼやけて、現実ではないような感じ……" ${practiceStage === 'revealed' || practiceStage === 'saved' ? 'disabled' : ''}>${esc(activePrompt.answer || '')}</textarea>
      ${practiceStage === 'idle' ? `<div class="practice-actions"><button class="button primary" data-action="answer">考えを置いてみる</button><button class="text-button" data-action="skip">今日は読むだけにする</button></div>` : ''}
      ${practiceStage === 'answered' ? `<div class="hint-area"><p class="hint-caption">${hintCount ? `手がかり ${hintCount} / ${activePrompt.hints.length}` : '自力で浮かんだことを大切に。必要なら手がかりをひとつ開けます。'}</p>${hintCount ? `<div class="hint-card">${esc(activePrompt.hints[hintCount - 1])}</div>` : ''}<div class="practice-actions">${hintCount < activePrompt.hints.length ? `<button class="button secondary" data-action="hint">${hintCount ? '次の手がかり' : '手がかりをひとつ見る'}</button>` : ''}<button class="text-button" data-action="reveal">候補と解説を見る</button></div></div>` : ''}
      ${practiceStage === 'revealed' ? `<section class="explanation-card"><p class="eyebrow">A FEW WAYS TO READ</p><h2>この情景から広がる言葉</h2><div class="candidate-list">${activePrompt.candidates.map((term) => `<button class="candidate-chip" data-term="${esc(term)}">${ruby(term)} <span>↗</span></button>`).join('')}</div><p>${esc(activePrompt.explanation)}</p><p class="quiet small">候補は読みの入口です。本文の根拠や前後の文脈に照らして、ご自身の解釈を確かめてください。</p><label class="field-label" for="reflection-input">自分の見つけた言葉と、本文の根拠（任意）</label><textarea id="reflection-input" class="answer-area compact" placeholder="どの言葉が近かったでしょう。そう感じた箇所は……">${esc(activePrompt.reflection || '')}</textarea><label class="field-label" for="transfer-input">同じ表現の動きを、別の場面で使ってみる（任意）</label><textarea id="transfer-input" class="answer-area compact" placeholder="例：別のものの輪郭が、何によって揺らぐだろう……">${esc(activePrompt.transfer || '')}</textarea><div class="rating-row"><span>今日はどんな手応えでしたか</span><button data-rate="easy">自分で見つけた</button><button data-rate="some">手がかりのあと</button><button data-rate="hard">解説を読んで</button></div></section>` : ''}
      ${practiceStage === 'saved' ? `<section class="saved-card"><span>✓</span><h2>今日の一問を記録しました</h2><p>言葉を自分で探し、原文に戻った経験が残っています。</p><div class="practice-actions"><button class="button primary" data-action="start">もう一問</button><button class="button secondary" data-action="leave">書斎へ戻る</button></div></section>` : ''}</div>`;
  }
  function beginPractice() {
    activePrompt = { ...latestPrompt() };
    practiceStage = 'idle';
    hintCount = 0;
    renderHome();
  }
  function savePractice(level) {
    const answer = document.querySelector('#answer-input')?.value.trim() || '';
    const reflection = document.querySelector('#reflection-input')?.value.trim() || '';
    const transfer = document.querySelector('#transfer-input')?.value.trim() || '';
    const candidate = activePrompt.candidates.find((term) => answer.includes(term) || reflection.includes(term));
    const concept = DATA.concepts.find((item) => item.term === candidate);
    const days = level === 'easy' ? 7 : level === 'some' ? 3 : 1;
    const next = new Date(); next.setDate(next.getDate() + days);
    state.records.unshift({ id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}`, promptId: activePrompt.id, conceptId: concept?.id || null, answer, reflection, transfer, hintCount, level, date: today(), nextReview: dateString(next) });
    saveState();
    practiceStage = 'saved';
    renderHome();
  }
  function conceptCard(item) {
    return `<button class="concept-row" data-concept="${esc(item.id)}"><span class="concept-term">${ruby(item.term)}</span><span class="concept-reading">${esc(item.reading)}</span><span class="concept-definition">${esc(item.definition)}</span><span class="row-arrow">→</span></button>`;
  }
  function renderConcepts() {
    const host = document.querySelector('#view-concepts');
    if (selectedConcept) {
      const item = DATA.concepts.find((concept) => concept.id === selectedConcept);
      if (!item) { selectedConcept = null; renderConcepts(); return; }
      const axisNames = item.axes.map((id) => DATA.axes.find((axis) => axis.id === id)?.name).filter(Boolean);
      const related = item.related.map((id) => DATA.concepts.find((concept) => concept.id === id)).filter(Boolean);
      host.innerHTML = `<div class="page-wrap"><button class="text-back" data-action="concept-back">← 概念一覧</button><article class="concept-detail"><p class="eyebrow">CONCEPT NOTE</p><h1>${ruby(item.term)}</h1><p class="detail-reading">${esc(item.reading)}</p><p class="detail-definition">${esc(item.definition)}</p><div class="tag-row">${axisNames.map((name) => `<span class="tag">${esc(name)}</span>`).join('')}</div><h3>ニュアンス</h3><p>${esc(item.nuance)}</p><h3>情景の一例</h3><blockquote class="example-quote">${ruby(item.example)}</blockquote><p class="source-state">読み確認済み・語義は学習用の要約</p><h3>つながる言葉</h3><div class="related-list">${related.map((other) => `<button class="candidate-chip" data-concept="${esc(other.id)}">${ruby(other.term)} <span>→</span></button>`).join('')}</div><button class="button ${state.favorites.includes(item.id) ? 'secondary' : 'primary'} favorite-button" data-action="favorite" data-id="${esc(item.id)}">${state.favorites.includes(item.id) ? '★ お気に入りから外す' : '☆ この概念を保存'}</button></article></div>`;
      return;
    }
    const query = conceptQuery.trim().toLocaleLowerCase();
    const filtered = DATA.concepts.filter((item) => (activeAxis === 'all' || item.axes.includes(activeAxis)) && (!query || `${item.term} ${item.reading} ${item.definition} ${item.nuance}`.toLocaleLowerCase().includes(query)));
    host.innerHTML = `<div class="page-wrap"><div class="page-heading"><p class="eyebrow">CONCEPT LIBRARY</p><h1>概念を、たどる。</h1><p>言葉から情景へ。情景から言葉へ。どちらからも開ける小さな索引です。</p></div><label class="search-box"><span>⌕</span><input id="concept-search" type="search" value="${esc(conceptQuery)}" placeholder="言葉・読み・意味で検索"><button id="clear-search" aria-label="検索を消す">×</button></label><div class="axis-filter"><button class="axis-chip ${activeAxis === 'all' ? 'selected' : ''}" data-axis="all">すべて</button>${DATA.axes.map((axis) => `<button class="axis-chip ${activeAxis === axis.id ? 'selected' : ''}" data-axis="${esc(axis.id)}">${esc(axis.name)}</button>`).join('')}</div><div class="list-caption">${filtered.length} 語 <span>— 意味をひらいて、関連する言葉へ</span></div><div class="concept-list">${filtered.length ? filtered.map(conceptCard).join('') : '<p class="empty-state">見つかりませんでした。別の言葉でも探してみてください。</p>'}</div><p class="data-note">初期版の代表語彙です。読みを確認しています。語義は学習用の要約であり、詳細な用法は辞書や文脈と照らしてご利用ください。</p></div>`;
    host.querySelector('#concept-search').addEventListener('input', (event) => { conceptQuery = event.target.value; renderConcepts(); const input = host.querySelector('#concept-search'); input.focus(); input.setSelectionRange(input.value.length, input.value.length); });
    host.querySelector('#clear-search').addEventListener('click', () => { conceptQuery = ''; renderConcepts(); host.querySelector('#concept-search').focus(); });
  }
  function renderNotes() {
    const host = document.querySelector('#view-notes');
    host.innerHTML = `<div class="page-wrap"><div class="page-heading"><p class="eyebrow">READING JOURNAL</p><h1>読書の余韻を、残す。</h1><p>印象に残った一節や、言葉になる前の感覚を。記録はこの端末内だけに保存されます。</p></div><form id="note-form" class="note-form"><div class="form-grid"><label>書名<input name="title" placeholder="本の名前"></label><label>著者<input name="author" placeholder="著者名"></label><label>ページ<input name="page" placeholder="例：p. 42"></label><label>日付<input name="date" type="date" value="${today()}"></label></div><label>心に残った一節<textarea name="quote" placeholder="引用は短く、一節だけでも。"></textarea></label><label>感じたこと・情景の性質<textarea name="thought" placeholder="まずは平易な言葉で。まだ言葉にならない感覚でも構いません。"></textarea></label><label>自分の表現にしてみる<textarea name="rewrite" placeholder="別の情景で、表現の動きを試してみる。"></textarea></label><button class="button primary" type="submit">ノートに残す</button></form><div class="notes-heading"><h2>これまでのノート</h2><span>${state.notes.length} 件</span></div><div class="note-list">${state.notes.length ? state.notes.map((note) => `<article class="note-card"><div class="note-card-top"><span>${esc(note.title || '書名なし')}${note.author ? ` · ${esc(note.author)}` : ''}</span><button data-delete-note="${esc(note.id)}" aria-label="ノートを削除">×</button></div>${note.quote ? `<blockquote>${esc(note.quote)}</blockquote>` : ''}${note.thought ? `<p>${esc(note.thought)}</p>` : ''}${note.rewrite ? `<p class="rewrite-text">${esc(note.rewrite)}</p>` : ''}<small>${esc(note.date || '')}${note.page ? ` · ${esc(note.page)}` : ''}</small></article>`).join('') : '<p class="empty-state">まだノートはありません。読書のあとに一節だけ残してみましょう。</p>'}</div></div>`;
    host.querySelector('#note-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const note = Object.fromEntries(form.entries());
      if (![note.title, note.quote, note.thought, note.rewrite].some((value) => value.trim())) { toast('書名か、何か一つ記入してください。'); return; }
      note.id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}`;
      state.notes.unshift(note); saveState(); renderNotes(); toast('ノートを端末に保存しました。');
    });
  }
  function renderRecords() {
    const host = document.querySelector('#view-records');
    const total = state.records.length;
    const independent = state.records.filter((record) => record.level === 'easy').length;
    const transferCount = state.records.filter((record) => record.transfer).length;
    const records = state.records.slice(0, 30);
    host.innerHTML = `<div class="page-wrap"><div class="page-heading"><p class="eyebrow">YOUR TRACE</p><h1>歩みを、静かに振り返る。</h1><p>点数ではなく、自分で言葉を探した経験や、別の場面で試した記録を眺めます。</p></div><div class="record-stats"><article><strong>${total}</strong><span>練習した回数</span></article><article><strong>${independent}</strong><span>自分で見つけた回</span></article><article><strong>${transferCount}</strong><span>別の表現を試した回</span></article></div><section class="review-box"><div><p class="eyebrow">GENTLE REMINDER</p><h2>今日、思い出してみる言葉</h2><p>${dueCount() ? `${dueCount()} 件の復習がそっと待っています。` : 'いま復習する言葉はありません。思い出したときに、概念一覧から辿れます。'}</p></div><button class="button secondary" data-action="review">${dueCount() ? '一問をひらく' : '情景をひらく'}</button></section><div class="notes-heading"><h2>最近の練習</h2><span>新しい順</span></div><div class="record-list">${records.length ? records.map((record) => { const prompt = DATA.prompts.find((item) => item.id === record.promptId); const concept = DATA.concepts.find((item) => item.id === record.conceptId); const level = record.level === 'easy' ? '自分で想起' : record.level === 'some' ? '手がかり後' : '解説後'; return `<article class="record-row"><div class="record-date">${esc(record.date)}</div><div><strong>${concept ? ruby(concept.term) : esc(prompt?.text || '情景練習')}</strong><p>${esc(record.answer || '自由回答なし')} <span class="record-level">${level}</span></p>${record.transfer ? `<small>転用：${esc(record.transfer)}</small>` : ''}</div></article>`; }).join('') : '<p class="empty-state">記録はまだありません。まずは書斎で一問どうぞ。</p>'}</div><div class="backup-inline"><button class="text-button" id="open-settings">バックアップ・表示設定 →</button></div></div>`;
    host.querySelector('#open-settings').addEventListener('click', () => document.querySelector('#settings-dialog').showModal());
  }
  document.addEventListener('click', (event) => {
    const nav = event.target.closest('.nav-item'); if (nav) return setView(nav.dataset.view);
    const goto = event.target.closest('[data-goto]'); if (goto) return setView(goto.dataset.goto);
    const concept = event.target.closest('[data-concept]'); if (concept) { selectedConcept = concept.dataset.concept; return renderConcepts(); }
    const term = event.target.closest('[data-term]'); if (term) { const found = DATA.concepts.find((item) => item.term === term.dataset.term); if (found) { setView('concepts'); selectedConcept = found.id; renderConcepts(); } else toast('概念一覧から関連する言葉を探せます。'); return; }
    const axis = event.target.closest('[data-axis]'); if (axis) { activeAxis = axis.dataset.axis; return renderConcepts(); }
    const rate = event.target.closest('[data-rate]'); if (rate) return savePractice(rate.dataset.rate);
    const del = event.target.closest('[data-delete-note]'); if (del) { state.notes = state.notes.filter((note) => note.id !== del.dataset.deleteNote); saveState(); return renderNotes(); }
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'start' || action === 'review') return beginPractice();
    if (action === 'leave') { practiceStage = 'idle'; activePrompt = null; return renderHome(); }
    if (action === 'answer') {
      const field = document.querySelector('#answer-input');
      if (!field.value.trim()) { field.focus(); return toast('思いついたことを、ひとこと置いてみてください。'); }
      activePrompt.answer = field.value.trim(); practiceStage = 'answered'; return renderHome();
    }
    if (action === 'skip') { practiceStage = 'answered'; activePrompt.answer = ''; return renderHome(); }
    if (action === 'hint') { hintCount = Math.min(hintCount + 1, activePrompt.hints.length); return renderHome(); }
    if (action === 'reveal') { practiceStage = 'revealed'; return renderHome(); }
    if (action === 'concept-back') { selectedConcept = null; return renderConcepts(); }
    if (action === 'favorite') {
      const id = event.target.closest('[data-id]').dataset.id;
      state.favorites = state.favorites.includes(id) ? state.favorites.filter((item) => item !== id) : [...state.favorites, id]; saveState(); return renderConcepts();
    }
  });
  document.querySelector('#settings-button').addEventListener('click', () => document.querySelector('#settings-dialog').showModal());
  for (const [key, selector] of [['ruby', '#ruby-setting'], ['font', '#font-setting'], ['theme', '#theme-setting']]) {
    const select = document.querySelector(selector); select.value = state.settings[key];
    select.addEventListener('change', () => { state.settings[key] = select.value; saveState(); applySettings(); renderCurrent(); });
  }
  function applySettings() {
    document.documentElement.dataset.theme = state.settings.theme;
    document.documentElement.dataset.font = state.settings.font;
  }
  function renderCurrent() {
    if (activeView === 'home') renderHome();
    if (activeView === 'concepts') renderConcepts();
    if (activeView === 'notes') renderNotes();
    if (activeView === 'records') renderRecords();
  }
  document.querySelector('#export-button').addEventListener('click', () => {
    const bundle = { app: 'Lexicon', schemaVersion: 1, exportedAt: new Date().toISOString(), data: state };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `lexicon-backup-${today()}.json`; link.click(); URL.revokeObjectURL(url); toast('バックアップを保存しました。');
  });
  document.querySelector('#import-file').addEventListener('change', async (event) => {
    const file = event.target.files[0]; if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const incoming = parsed.data;
      if (!incoming || parsed.schemaVersion !== 1 || !Array.isArray(incoming.records) || !Array.isArray(incoming.notes) || !Array.isArray(incoming.favorites)) throw new Error('形式が一致しません');
      state = { ...defaults, ...incoming, settings: { ...defaults.settings, ...incoming.settings } }; saveState(); applySettings();
      for (const [key, selector] of [['ruby', '#ruby-setting'], ['font', '#font-setting'], ['theme', '#theme-setting']]) document.querySelector(selector).value = state.settings[key];
      document.querySelector('#settings-dialog').close(); renderCurrent(); toast('バックアップを復元しました。');
    } catch (_) { toast('このファイルはLexiconのバックアップとして読み込めませんでした。'); }
    event.target.value = '';
  });
  applySettings();
  renderHome();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => {});
})();
