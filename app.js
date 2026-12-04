(function () {
  'use strict';

  var STORAGE_KEY = 'wordTest.settings.v1';
  var COVER_COLORS = ['#1f7a5a', '#2b6cb0', '#c0392b', '#8e44ad', '#d68910', '#16a085', '#7f5539', '#34495e'];
  var $ = function (id) { return document.getElementById(id); };
  var qsa = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };

  var state = {
    books: [],
    bookId: null,        // 선택한 교재
    book: null,          // {title, days:[{day, words}]}
    selected: new Set(), // 선택된 day 값
    lastClicked: null,   // Shift+클릭 기준 인덱스
    questions: null,
    questionKey: '',
    want: { m: 0, s: 0, all: true }, // 사용자가 원한 문항 수 (all: 뜻 100% 기본값)
    titleEdited: false      // 시험 제목을 직접 고쳤는지
  };

  // ---------- 저장/불러오기 ----------
  function loadSaved() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }
  function save() {
    try {
      var s = readSettings();
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        bookId: state.bookId,
        days: Array.from(state.selected),
        layout: s.mode, hint: s.hint, // 옛 mode 값은 예전 기본값(무작위)이 자동 저장된 것이라 읽지 않음
        title: state.titleEdited ? s.title : ''
      }));
    } catch (e) { /* 저장 불가(사생활 보호 모드 등) — 무시 */ }
  }

  // ---------- 유틸 ----------
  function esc(str) {
    return String(str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function todayStr() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function formatDate(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
    if (!m) return '';
    return m[1] + '년 ' + Number(m[2]) + '월 ' + Number(m[3]) + '일';
  }
  function toInt(v) {
    var n = parseInt(v, 10);
    return isNaN(n) || n < 0 ? 0 : n;
  }
  // [1,2,3,5] -> "1-3, 5"
  function rangeText(nums) {
    var sorted = nums.slice().sort(function (a, b) { return a - b; });
    var out = [], i = 0;
    while (i < sorted.length) {
      var j = i;
      while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
      out.push(j > i ? sorted[i] + '-' + sorted[j] : String(sorted[i]));
      i = j + 1;
    }
    return out.join(', ');
  }

  function fetchJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' (' + r.status + ')');
      return r.json();
    });
  }

  // ---------- 데이터 도우미 ----------
  function selectedDaysSorted() {
    if (!state.book) return [];
    return state.book.days.map(function (d) { return d.day; })
      .filter(function (d) { return state.selected.has(d); });
  }
  // 선택한 Day의 단어(영어 단어 기준 중복 제거)
  function wordPool() {
    return state.book ? poolFrom(state.book, state.selected) : [];
  }

  function radioValue(name) {
    var el = document.querySelector('input[name="' + name + '"]:checked');
    return el ? el.value : null;
  }
  function readSettings() {
    return {
      meaning: toInt($('meaningCount').value),
      spelling: toInt($('spellingCount').value),
      mode: radioValue('mode') || 'byday',
      columns: 3, // 시험지는 항상 3단
      fontSize: 14, // 글자 크기는 '보통'으로 고정
      hint: $('hint').checked,
      title: $('title').value.trim(),
      date: $('date').value
    };
  }
  function autoTitle() {
    if (!state.book) return '';
    var days = selectedDaysSorted();
    // 예: "수능2000 Day 1-2", 부록이 섞이면 "어원편 Day 1-2, 부록1" (books.json의 short가 있으면 약칭 사용)
    var nums = days.filter(function (d) { return !unitInfo(d).label; });
    var labels = days.filter(function (d) { return unitInfo(d).label; }).map(function (d) { return unitInfo(d).label; });
    var parts = [];
    if (nums.length) parts.push('Day ' + rangeText(nums));
    if (labels.length) parts.push(labels.join(', '));
    return (state.book.short || state.book.title) + (parts.length ? ' ' + parts.join(', ') : '');
  }
  // 단원 정보: 일반 Day는 {}, 부록 등은 {label:'부록1', name:'혼동어휘 1'}
  function unitInfo(day) {
    return (state.dayInfo && state.dayInfo[day]) || {};
  }
  function unitHeading(day) {
    var u = unitInfo(day);
    return u.name || u.label || 'Day ' + day;
  }

  // ---------- 교재 ----------
  function coverHTML(b, idx) {
    if (b.cover) {
      // 이미지를 못 불러오면 그 아래의 제목 글자가 보인다
      return '<div class="cover img"><span class="fallback">' + esc(b.title) + '</span>' +
        '<img src="' + esc(b.cover) + '" alt="" onerror="this.style.display=\'none\'">' +
        '<span class="check-mark">✓</span></div>';
    }
    var color = b.color || COVER_COLORS[idx % COVER_COLORS.length];
    return '<div class="cover gen" style="background:' + esc(color) + '">' +
      '<div class="c-top">VOCA</div>' +
      '<div class="c-main">' + esc(b.title) + '</div>' +
      '<div class="c-foot"></div><span class="check-mark">✓</span></div>';
  }
  function renderBooks() {
    var list = $('bookList');
    if (!state.books.length) {
      list.innerHTML = '<p class="muted">등록된 교재가 없습니다. data/books.json을 확인하세요.</p>';
      return;
    }
    list.innerHTML = '';
    state.books.forEach(function (b, idx) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'book-card' + (b.id === state.bookId ? ' active' : '');
      btn.innerHTML = coverHTML(b, idx) + '<span class="b-title">' + esc(b.title) + '</span>' +
        (b.scope ? '<span class="b-scope' + (b.scope.indexOf('파생어') >= 0 ? ' deriv' : '') + '">' + esc(b.scope) + '</span>' : '');
      btn.addEventListener('click', function () { if (!btn.classList.contains('active')) loadBook(b.id, null); });
      list.appendChild(btn);
    });
  }
  var loadNo = 0; // 늦게 온 교재가 나중에 고른 교재를 덮지 않게
  function loadBook(id, restoreDays) {
    var info = state.books.find(function (b) { return b.id === id; });
    if (!info) return Promise.resolve(false);
    var no = ++loadNo;
    var mark = function (on) { qsa('.book-card').forEach(function (el, i) { el.classList.toggle('active', state.books[i].id === on); }); };
    mark(id);
    return getBookData(id).then(function (data) {
      if (no !== loadNo) return false;
      var changed = state.bookId !== id;
      state.bookId = id;
      state.book = { title: data.title || info.title, short: info.short || '', days: (data.days || []).slice() };
      state.book.days.sort(function (a, b) { return a.day - b.day; });
      state.dayInfo = {};
      state.book.days.forEach(function (d) {
        if (d.label || d.name) state.dayInfo[d.day] = { label: d.label || '', name: d.name || '' };
      });
      state.selected = new Set();
      if (restoreDays) {
        var valid = new Set(state.book.days.map(function (d) { return d.day; }));
        restoreDays.forEach(function (d) { if (valid.has(d)) state.selected.add(d); });
      } else if (changed) {
        state.titleEdited = false;
      }
      state.lastClicked = null;
      state.questionKey = '';
      $('work').hidden = false;
      renderDays();
      update();
      return true;
    }).catch(function (err) {
      if (no !== loadNo) return false;
      mark(state.bookId); // 못 받은 교재는 다시 누를 수 있게
      if (view !== 'prog') {
        $('emptyMsg').textContent = bookErrorText(err);
        $('emptyMsg').hidden = false;
        $('previewArea').hidden = true;
      }
      return false;
    });
  }

  // ---------- Day ----------
  function renderDays() {
    var grid = $('dayGrid');
    grid.innerHTML = '';
    state.book.days.forEach(function (d, idx) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'day-btn' + (state.selected.has(d.day) ? ' on' : '');
      btn.title = unitHeading(d.day) + ' (' + d.words.length + '단어)';
      btn.innerHTML = esc(d.label || d.day) + '<small>' + d.words.length + '</small>';
      if (d.label) btn.classList.add('extra');
      btn.addEventListener('click', function (e) { onDayClick(idx, e.shiftKey); });
      grid.appendChild(btn);
    });
    $('dayCountText').textContent = state.selected.size + '/' + state.book.days.length;
  }
  function onDayClick(idx, shift) {
    var days = state.book.days;
    var day = days[idx].day;
    if (shift && state.lastClicked !== null) {
      var from = Math.min(state.lastClicked, idx), to = Math.max(state.lastClicked, idx);
      var turnOn = !state.selected.has(day);
      for (var i = from; i <= to; i++) {
        if (turnOn) state.selected.add(days[i].day); else state.selected.delete(days[i].day);
      }
    } else {
      if (state.selected.has(day)) state.selected.delete(day); else state.selected.add(day);
    }
    state.lastClicked = idx;
    renderDays();
    update();
  }

  // ---------- 문항 수 ----------
  // 화면 값은 선택한 단어 수에 맞춰 줄여서 보여 주고, Day를 더 고르면 원래 원한 값(state.want)으로 돌아간다.
  function clampCounts(changedId) {
    var total = wordPool().length;
    var m = $('meaningCount'), s = $('spellingCount');
    var mv = toInt(m.value), sv = toInt(s.value);
    var warn = '';
    if (changedId === 'meaningCount' || changedId === 'spellingCount') {
      if (total > 0 && mv + sv > total) {
        if (changedId === 'spellingCount') sv = Math.max(0, total - mv);
        else mv = Math.max(0, total - sv);
        warn = '두 유형의 합계는 선택한 단어 수(' + total + '개)를 넘을 수 없습니다.';
      }
      state.want = { m: mv, s: sv };
    } else {
      mv = state.want.m; sv = state.want.s;
      if (state.want.all) { mv = total; sv = 0; } // 기본값: 선택한 단어 전부 뜻 쓰기
      else if (total > 0 && mv + sv > total) {
        mv = Math.min(mv, total);
        sv = Math.max(0, Math.min(sv, total - mv));
        warn = '선택한 단어가 ' + total + '개라서 문항 수를 줄였습니다 (원래 설정: 뜻 ' +
          state.want.m + ' / 스펠링 ' + state.want.s + ').';
      }
    }
    if (String(mv) !== m.value) m.value = mv;
    if (String(sv) !== s.value) s.value = sv;
    $('countWarn').textContent = warn;
    $('countWarn').hidden = !warn;
  }
  function stepperAction(targetId, act) {
    var total = wordPool().length;
    var el = $(targetId);
    var other = toInt($(targetId === 'meaningCount' ? 'spellingCount' : 'meaningCount').value);
    var v = toInt(el.value);
    if (act === 'dec') v = Math.max(0, v - 1);
    else if (act === 'inc') v = v + 1;
    else if (act === 'max') v = Math.max(0, total - other);
    el.value = v;
    update(targetId);
  }
  function quick(kind) {
    var total = wordPool().length;
    var n = toInt($('meaningCount').value) + toInt($('spellingCount').value);
    if (n === 0 || n > total) n = total;
    var m = kind === 'meaning' ? n : kind === 'spelling' ? 0 : Math.ceil(n / 2);
    state.want = { m: m, s: n - m, all: kind === 'meaning' && n === total };
    update();
  }

  // ---------- 문항 만들기 ----------
  function buildQuestions(s, force) {
    var key = [state.bookId, selectedDaysSorted().join(','), s.meaning, s.spelling, s.mode].join('|');
    if (!force && key === state.questionKey && state.questions) return state.questions;
    var qs = makeQuestions(wordPool(), s.meaning, s.spelling, s.mode);
    state.questions = qs;
    state.questionKey = key;
    return qs;
  }

  // pool: [{en, ko, day}] → 번호가 붙은 문항 목록
  // from: 이 Day보다 앞 Day는 뒤로 (2겹 '60-1' 이면 Day 60 다음 Day 1)
  function makeQuestions(pool, nMeaning, nSpelling, mode, from) {
    pool = shuffle(pool);
    // 섞은 목록의 앞쪽은 뜻 쓰기, 그다음은 스펠링 쓰기 → 같은 단어가 두 유형에 중복되지 않음
    var meaning = pool.slice(0, nMeaning).map(function (w) { return { type: 'meaning', w: w }; });
    var spelling = pool.slice(nMeaning, nMeaning + nSpelling).map(function (w) { return { type: 'spelling', w: w }; });
    var qs = shuffle(meaning.concat(spelling)); // Day 구분 없이 무작위
    if (mode === 'byday') {
      // Day별로 무작위: Day 순서대로 묶고, 같은 Day 안에서는 섞인 순서 유지
      qs = qs.map(function (q, i) { return { q: q, i: i }; })
        .sort(function (a, b) { var o = function (d) { return d < (from || 0) ? d + 1e6 : d; }; return (o(a.q.w.day) - o(b.q.w.day)) || (a.i - b.i); })
        .map(function (x) { return x.q; });
    }
    qs.forEach(function (q, i) { q.no = i + 1; });
    return qs;
  }

  // 교재 데이터에서 days(Set)에 해당하는 단어 목록 (영어 단어 기준 중복 제거)
  function poolFrom(bookData, daySet) {
    var seen = new Set(), pool = [];
    bookData.days.forEach(function (d) {
      if (!daySet.has(d.day)) return;
      d.words.forEach(function (w) {
        var en = String(w[0] || '').trim(), ko = String(w[1] || '').trim();
        if (!en || seen.has(en.toLowerCase())) return;
        seen.add(en.toLowerCase());
        pool.push({ en: en, ko: ko, day: d.day });
      });
    });
    return pool;
  }

  // ---------- 페이지 나누기 ----------
  // 항목을 단 순서대로(세로 우선) 채우고 넘치면 다음 단/페이지로
  function paginate(container, makePage, elements) {
    var pages = [];
    var cur = makePage(0); pages.push(cur); container.appendChild(cur.page);
    var ci = 0;
    function nextCol() {
      ci++;
      if (ci >= cur.cols.length) {
        cur = makePage(pages.length); pages.push(cur); container.appendChild(cur.page);
        ci = 0;
      }
    }
    function overflows(col) { return col.scrollHeight > col.clientHeight + 1; }

    var grouped = false;
    elements.forEach(function (el, idx) {
      // 묶음 소제목(Day): 단 아래쪽에 소제목과 문항 2~3개만 덩그러니 남지 않도록,
      // 소제목 + 첫 3문항이 안 들어가면 다음 단에서 시작 (공간 낭비를 줄이려고 묶음 전체는 따지지 않음)
      var n = Number(el.getAttribute('data-group') || 0);
      if (n) {
        grouped = true;
        var c = cur.cols[ci];
        if (c.children.length > 0) {
          var group = elements.slice(idx, idx + 1 + Math.min(n, 3));
          group.forEach(function (g) { c.appendChild(g); });
          var over = overflows(c);
          group.forEach(function (g) { c.removeChild(g); });
          if (over) nextCol();
        }
      }
      for (;;) {
        var col = cur.cols[ci];
        col.appendChild(el);
        if (!overflows(col) || col.children.length === 1) break;
        col.removeChild(el);
        // 단 끝에 남은 소제목은 다음 단으로 함께 이동
        var carry = null;
        var last = col.lastElementChild;
        if (last && last.classList.contains('keep-next') && col.children.length > 1) {
          carry = last; col.removeChild(last);
        }
        nextCol();
        if (carry) cur.cols[ci].appendChild(carry);
      }
    });
    if (!grouped) balanceLastPage(pages[pages.length - 1]); // 묶음 배치는 단 맞추기를 하지 않음
    return pages;
  }

  // 마지막 페이지는 단 높이를 비슷하게 맞춰 한쪽 단만 길어지지 않게 한다
  function balanceLastPage(p) {
    var cols = p.cols;
    if (cols.length < 2) return;
    var items = [];
    cols.forEach(function (c) { Array.prototype.forEach.call(c.children, function (el) { items.push(el); }); });
    if (items.length < 2) return;
    var heights = items.map(function (el) { return el.offsetHeight; });
    var total = heights.reduce(function (a, b) { return a + b; }, 0);
    var backup = cols.map(function (c) { return Array.prototype.slice.call(c.children); });

    cols.forEach(function (c) { c.innerHTML = ''; });
    var ci = 0, acc = 0;
    items.forEach(function (el, i) {
      var target = total * (ci + 1) / cols.length;
      var prev = items[i - 1];
      if (ci < cols.length - 1 && cols[ci].children.length > 0 &&
          acc + heights[i] / 2 > target && !(prev && prev.classList.contains('keep-next'))) {
        ci++;
      }
      cols[ci].appendChild(el);
      acc += heights[i];
    });
    for (var k = 0; k < cols.length - 1; k++) {
      var last = cols[k].lastElementChild;
      if (last && last.classList.contains('keep-next')) cols[k + 1].insertBefore(last, cols[k + 1].firstChild);
    }
    var bad = cols.some(function (c) { return c.scrollHeight > c.clientHeight + 1; });
    if (bad) {
      cols.forEach(function (c, i) { c.innerHTML = ''; backup[i].forEach(function (el) { c.appendChild(el); }); });
    }
  }

  function makeCols(body, n) {
    body.style.gridTemplateColumns = 'repeat(' + n + ', minmax(0, 1fr))';
    var cols = [];
    for (var i = 0; i < n; i++) {
      var c = document.createElement('div');
      c.className = 'col';
      body.appendChild(c);
      cols.push(c);
    }
    return cols;
  }
  // gap: 문항 사이 간격(em). 만들어진 페이지 수를 돌려준다
  // opt: { into: 그릴 곳(기본 #testPages), name: 이름 칸에 미리 적을 이름, heading: Day 소제목 함수 }
  function renderTest(qs, s, title, gap, opt) {
    opt = opt || {};
    var heading = opt.heading || unitHeading;
    var container = opt.into || $('testPages');
    container.innerHTML = '';
    var total = qs.length;
    var dateText = formatDate(s.date);

    function makePage(idx) {
      var page = document.createElement('div');
      page.className = 'page test';
      page.style.fontSize = s.fontSize + 'px';
      page.style.setProperty('--qgap', gap + 'em');
      var head = document.createElement('div');
      if (idx === 0) {
        head.className = 'sheet-head';
        head.innerHTML =
          '<div class="sheet-top">' +
            '<img class="sheet-logo" src="img/logo.png" alt="강서해밀">' +
            '<h2 class="sheet-title">' + esc(title) + '</h2>' +
            '<span></span>' +
          '</div>' +
          '<div class="sheet-info">' +
            '<div><span class="lbl">날짜</span><span>' + esc(dateText) + '</span></div>' +
            '<div><span class="lbl">이름</span><span class="fill name">' + esc(opt.name || '') + '</span></div>' +
            '<div class="score"><span class="lbl">점수</span><span>/ ' + total + '</span></div>' +
          '</div>';
      } else {
        head.className = 'sheet-head cont';
        head.innerHTML = '<span>' + esc(title) + '</span><span>이름: ' + (opt.name ? esc(opt.name) : '______________') + '</span>';
      }
      page.appendChild(head);
      var body = document.createElement('div');
      body.className = 'page-body';
      page.appendChild(body);
      return { page: page, cols: makeCols(body, s.columns) };
    }

    var els = [];
    function qEl(q) {
      var d = document.createElement('div');
      d.className = q.type === 'spelling' ? 'q sp' : 'q';
      var prompt = q.type === 'meaning'
        ? '<span class="qp en">' + esc(q.w.en) + '</span>'
        : '<span class="qp">' + esc(q.w.ko) + '</span>';
      var hint = q.type === 'spelling' && s.hint
        ? '<span class="hint">' + esc(q.w.en.charAt(0)) + '</span>' : '';
      // 번호 | (문제 + 빈칸) — 줄이 넘어가도 번호 오른쪽에 들여쓰기된 채로 이어진다
      d.innerHTML = '<span class="qn">' + q.no + '.</span><span class="qc">' + prompt + '<span class="qb">' + hint + '</span></span>';
      els.push(d);
    }

    // Day별로 무작위일 때만 "Day 1" 같은 소제목을 넣는다
    var lastDay = null;
    qs.forEach(function (q) {
      if (s.mode === 'byday' && q.w.day !== lastDay) {
        var h = document.createElement('div');
        h.className = 'sec-head keep-next' + (lastDay !== null ? ' later' : '');
        h.textContent = heading(q.w.day);
        h.setAttribute('data-group', qs.filter(function (x) { return x.w.day === q.w.day; }).length);
        els.push(h);
        lastDay = q.w.day;
      }
      qEl(q);
    });

    return paginate(container, makePage, els).length;
  }

  function renderAnswers(qs, s, title, opt) {
    opt = opt || {};
    var heading = opt.heading || unitHeading;
    var container = opt.into || $('answerPages');
    container.innerHTML = '';
    var dateText = formatDate(s.date);
    var sub = (opt.name ? opt.name + ' · ' : '') + title + (dateText ? ' · ' + dateText : '');

    function makePage(idx) {
      var page = document.createElement('div');
      page.className = 'page answer';
      var head = document.createElement('div');
      head.className = 'ans-head';
      head.innerHTML = '<span class="t">정답' + (idx > 0 ? ' (계속)' : '') + '</span>' +
        '<span class="s">' + esc(sub) + '</span>';
      page.appendChild(head);
      var body = document.createElement('div');
      body.className = 'page-body';
      page.appendChild(body);
      return { page: page, cols: makeCols(body, 3) };
    }

    var els = [];
    var bothTypes = qs.some(function (q) { return q.type === 'meaning'; }) && qs.some(function (q) { return q.type === 'spelling'; });
    function secHead(text) {
      var h = document.createElement('div');
      h.className = 'a-sec keep-next';
      h.textContent = text;
      els.push(h);
    }
    function aEl(q) {
      var d = document.createElement('div');
      d.className = 'a';
      var body = q.type === 'meaning'
        ? esc(q.w.en) + ' — <span class="aw">' + esc(q.w.ko) + '</span>'
        : '<span class="aw">' + esc(q.w.en) + '</span> — ' + esc(q.w.ko);
      var tag = bothTypes ? '<span class="ty">' + (q.type === 'meaning' ? '뜻' : '철자') + '</span>' : '';
      d.innerHTML = '<span class="an">' + q.no + '.</span><span>' + tag + body + '</span>';
      els.push(d);
    }

    // Day별로 출제했으면 답지에 Day 구분을 넣어 채점하기 쉽게
    var lastDay = null;
    qs.forEach(function (q) {
      if (s.mode === 'byday' && q.w.day !== lastDay) { secHead(heading(q.w.day)); lastDay = q.w.day; }
      aEl(q);
    });

    paginate(container, makePage, els);
  }

  // 답지: 한 장에 다 들어가는 가장 큰 글자 크기로 (15px → 11px).
  //  11px로도 한 장을 넘으면 두 장에 맞춰 다시 가장 큰 크기로 (세 장, 네 장 … 마찬가지)
  var ANS_SIZES = [15, 14.5, 14, 13.5, 13, 12.5, 12, 11.5, 11];
  function renderAnswersFit(qs, s, title, opt) {
    var box = (opt && opt.into) || $('answerPages');
    var cur = -1;
    var pagesAt = function (i) {
      cur = i;
      box.style.setProperty('--afs', ANS_SIZES[i] + 'px');
      renderAnswers(qs, s, title, opt);
      return box.querySelectorAll('.page').length;
    };
    var last = ANS_SIZES.length - 1;
    var limit = Math.max(1, pagesAt(last)); // 가장 작은 크기일 때 장수 = 목표 장수
    // 그 장수 안에 들어가는 가장 큰 크기 (이진 탐색)
    var lo = 0, hi = last - 1, best = last;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (pagesAt(mid) <= limit) { best = mid; hi = mid - 1; } else lo = mid + 1;
    }
    if (cur !== best) pagesAt(best);
  }

  // 미리보기를 칸 너비에 맞게 축소
  function fitPreview() {
    var area = $('previewArea'), scaler = $('scaler'), sizer = $('sizer');
    var avail = area.clientWidth;
    if (!avail) return;
    var w = scaler.offsetWidth, h = scaler.offsetHeight;
    var scale = Math.min(1, avail / w);
    scaler.style.transform = 'scale(' + scale + ')';
    sizer.style.width = (w * scale) + 'px';
    sizer.style.height = (h * scale) + 'px';
  }

  // ---------- 전체 갱신 ----------
  var renderTimer = null;
  function update(changedId, force) {
    if (!state.book) return;
    clampCounts(changedId);
    var s = readSettings();
    var pool = wordPool();
    $('totalWords').textContent = pool.length;
    $('sumCount').textContent = s.meaning + s.spelling;
    // 직접 고치지 않았으면 제목 칸을 자동 제목으로 계속 채운다
    if (!state.titleEdited) $('title').value = autoTitle();
    $('title').placeholder = autoTitle();
    $('titleReset').hidden = !state.titleEdited;
    save();
    if (view === 'prog') return; // 진도표 화면에서는 미리보기를 건드리지 않음

    var msg = state.selected.size === 0 ? '왼쪽에서 시험에 낼 Day를 선택하세요.'
      : s.meaning + s.spelling === 0 ? '뜻 쓰기 또는 스펠링 쓰기 문항 수를 정하세요.' : '';
    $('emptyMsg').textContent = msg;
    $('emptyMsg').hidden = !msg;
    $('previewArea').hidden = !!msg;
    qsa('.toolbar button').forEach(function (b) { b.disabled = !!msg; });
    if (!msg) renderSoon(force);
  }
  function renderSoon(force) {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(function () { render(force); }, 60);
  }
  function render(force) {
    if (view === 'prog') return;
    var s = readSettings();
    if (!state.book || s.meaning + s.spelling === 0 || state.selected.size === 0) return;
    var qs = buildQuestions(s, force);
    var title = s.title || autoTitle();
    $('scaler').style.transform = 'none';
    $('testPages').innerHTML = '';
    $('answerPages').innerHTML = '';
    renderTestFit(qs, s, title, { into: $('testPages') });
    renderAnswersFit(qs, s, title, { into: $('answerPages') });
    fitPreview();
  }

  // 가장 좁은 간격으로 만들 때의 페이지 수를 넘지 않는 범위에서, 가장 넓은 간격을 고른다
  // (예: 80문항이면 1장에 들어가는 가장 넓은 간격)
  function renderTestFit(qs, s, title, opt) {
    var gaps = [1.5, 1.35, 1.2, 1.1, 1.0, 0.9, 0.8, 0.7];
    var minPages = renderTest(qs, s, title, gaps[gaps.length - 1], opt);
    for (var i = 0; i < gaps.length - 1; i++) {
      if (renderTest(qs, s, title, gaps[i], opt) <= minPages) return;
    }
    renderTest(qs, s, title, gaps[gaps.length - 1], opt);
  }

  // ---------- 인쇄 ----------
  // 양면 인쇄: 시험지와 답지가 각각 새 장(앞면)에서 시작하도록, 쪽 수가 홀수인 묶음 뒤에 빈 쪽을 넣는다
  //  - 묶음 = 시험지 만들기: 시험지 / 답지, 진도표: 학생별 시험지 / 학생별 답지
  //  - 시험지 뒷면에 답지가 인쇄되지 않고, 다음 학생도 새 장에서 시작
  //  - 진도표에서 답지를 맨 뒤에 모을 때와 "답지만" 인쇄할 때는 빈 쪽 없이 이어서 (선생님용)
  //  - 인쇄되는 마지막 쪽 뒤에는 넣지 않음
  function duplexOn() { return $('genDuplex').checked; }
  function addDuplexPads(kind) {
    qsa('.page.pad-page').forEach(function (p) { p.remove(); });
    if (!duplexOn() || kind === 'answer') return; // 답지만 인쇄(선생님용)는 빈 쪽 없이 이어서
    var shows = function (pg) { return kind === 'both' || pg.classList.contains(kind); };
    var groups;
    if (view === 'prog') {
      var ansEach = (radioValue('progAns') || 'each') === 'each';
      groups = qsa('#scaler .student-set').filter(function (w) {
        return w.getAttribute('data-kind') === 'test' || ansEach;
      });
    } else {
      groups = [$('testPages'), $('answerPages')];
    }
    var all = qsa('#scaler .page').filter(shows);
    var lastPrinted = all[all.length - 1];
    groups.forEach(function (g) {
      var pages = Array.prototype.slice.call(g.querySelectorAll('.page')).filter(shows);
      if (!pages.length || pages.length % 2 === 0) return;
      var last = pages[pages.length - 1];
      if (last === lastPrinted) return;
      var pad = document.createElement('div');
      pad.className = 'page pad-page ' + (last.classList.contains('answer') ? 'answer' : 'test');
      last.parentNode.insertBefore(pad, last.nextSibling);
    });
  }

  function doPrint(kind) {
    document.body.classList.remove('print-test', 'print-answer', 'print-both');
    document.body.classList.add('print-' + kind);
    addDuplexPads(kind);
    // 인쇄될 마지막 페이지 뒤에는 빈 페이지가 생기지 않도록 표시
    qsa('.page.last-printed').forEach(function (p) { p.classList.remove('last-printed'); });
    var pages = qsa('#scaler .page').filter(function (p) {
      return kind === 'both' || (kind === 'test' ? p.classList.contains('test') : p.classList.contains('answer'));
    });
    if (pages.length) pages[pages.length - 1].classList.add('last-printed');
    window.print();
  }

  // =====================================================================
  // 진도표 (구글 시트 연결)
  // =====================================================================
  // 학원 진도표 Apps Script 주소 (학원 안에서만 쓰는 사이트라 코드에 고정)
  var SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwV7Rh5ZPlqlChsNh7p897UNv7dJRSu0bABc1AfKPd9silYCJDRSo90AtN1RvEGyL_-fA/exec';
  var VIEW_KEY = 'wordTest.view';
  var prog = {
    data: null,          // { sheet, units:['1-2',...], rows:[{r, book, name, note, cells}] }
    selected: new Set(), // 체크한 학생의 행 번호(r)
    bookCache: {},       // 교재 id → 교재 데이터
    qcache: {},          // 학생별 문항 (다시 섞기 전까지 유지)
    sheetRows: []        // 마지막으로 시트에서 읽은 그대로의 학생 줄 (저장 요청의 행 번호용)
  };
  var view = 'gen';

  function lsGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 무시 */ } }

  // 교재 단어 데이터 (한 번 받으면 이 페이지에서는 다시 받지 않음)
  var bookLoading = {};
  function getBookData(id) {
    if (prog.bookCache[id]) return Promise.resolve(prog.bookCache[id]);
    if (bookLoading[id]) return bookLoading[id];
    var info = state.books.find(function (b) { return b.id === id; });
    bookLoading[id] = fetchJSON(info.file).then(function (d) {
      d.days.sort(function (a, b) { return a.day - b.day; });
      prog.bookCache[id] = d;
      delete bookLoading[id];
      return d;
    }, function (err) { delete bookLoading[id]; throw err; });
    return bookLoading[id];
  }
  function bookErrorText(err) {
    return '교재 단어를 불러오지 못했습니다: ' + err.message;
  }

  // 시트의 '교재' 칸 → books.json의 교재 (약칭·이름·id, 띄어쓰기·괄호 무시)
  function keyOf(s) { return String(s || '').replace(/\(.*?\)/g, '').replace(/\s+/g, '').toLowerCase(); }
  function matchBook(text) {
    var k = keyOf(text);
    if (!k) return null;
    var exact = state.books.find(function (b) { return [b.short, b.title, b.id].some(function (x) { return keyOf(x) === k; }); });
    if (exact) return exact;
    // 일부만 맞는 교재가 딱 하나일 때만 (여럿이면 엉뚱한 책의 시험지가 나오므로 못 찾은 것으로)
    var some = state.books.filter(function (b) {
      return [b.short, b.title].some(function (x) { var kx = keyOf(x); return kx && (k.indexOf(kx) >= 0 || kx.indexOf(k) >= 0); });
    });
    return some.length === 1 ? some[0] : null;
  }
  function parseUnit(label) {
    var m = /^(\d+)(?:-(\d+))?$/.exec(label);
    if (!m) return null;
    var a = +m[1], b = m[2] ? +m[2] : a;
    return { a: Math.min(a, b), b: Math.max(a, b), label: label };
  }
  function bookMaxDay(info) { return info && info.maxDay || 0; }

  // 학생별 "이번에 볼 칸 수"(Day 단위 시트면 Day 수). 이 PC 브라우저에 기억한다
  var COUNT_KEY = 'wordTest.dayCount';
  function countMap() { try { return JSON.parse(lsGet(COUNT_KEY) || '{}'); } catch (e) { return {}; } }
  // '2o' = 2겹: 2개씩 보되 하나씩 겹침 (1-2 → 2-3 → 3-4)
  var CNT_OPTS = [['1', '1개'], ['2', '2개'], ['3', '3개'], ['4', '4개'], ['2o', '2겹']];
  function cntOk(v) { return CNT_OPTS.some(function (o) { return o[0] === v; }); }
  function defaultCount() { var v = $('progDefault') && $('progDefault').value; return cntOk(v) ? v : '2'; }
  function getCount(row) { var v = String(countMap()[keyOf(row.book) + '|' + row.name] || ''); return cntOk(v) ? v : defaultCount(); }
  function setCount(row, n) { var m = countMap(); m[keyOf(row.book) + '|' + row.name] = n; lsSet(COUNT_KEY, JSON.stringify(m)); }

  // 여러 칸을 하나의 범위로: [{a,b,label}] → {a, b, label:'7-9', units:['7','8','9']}
  function joinUnits(list) {
    var a = list[0].a, b = list[list.length - 1].b;
    return { a: a, b: b, label: a === b ? String(a) : a + '-' + b, units: list.map(function (u) { return u.label; }) };
  }

  // 칸 하나에 적힌 통과 날짜들 ("11/18, 2/3" → ['11/18', '2/3'])
  //  '재11/18' 은 재시험 표시라 통과 날짜로 세지 않음
  function partsOf(row, u) { return splitCell(row.cells[u.label]); }
  function passesOf(row, u) {
    return partsOf(row, u).filter(isPass);
  }
  // 시트에 저장하기 전에 화면에 먼저 보일 칸 값 (Code.gs의 cellAfter_ / cellAfterUndo_와 같은 규칙)
  function todayMD() { var d = new Date(); return (d.getMonth() + 1) + '/' + d.getDate(); }
  function splitCell(v) { return String(v || '').split(/[,\n]/).map(function (s) { return s.trim(); }).filter(Boolean); }
  function cellAfterRecord(value, pass, clear, date) {
    var parts = splitCell(value).filter(function (s) { return s.charAt(0) !== '재'; });
    if (pass) parts.push(date); else if (!clear) parts.push('재' + date);
    return parts.join(', ');
  }
  // 통과 날짜인지: 재시험 표시('재11/18')와 숫자 없는 글('결석')은 통과가 아님
  function isPass(s) { return s.charAt(0) !== '재' && /\d/.test(s); }
  function cellAfterUndo(value) {
    var parts = splitCell(value), i = parts.length - 1;
    while (i >= 0 && !isPass(parts[i])) i--;
    if (i >= 0) parts.splice(i, 1);
    return parts.join(', ');
  }
  // '11/18' 이 며칠 전인지 (연도가 없으므로 내일보다 뒤면 작년으로 봄. 날짜가 아니면 Infinity)
  function daysAgo(s) {
    var m = String(s).match(/\d+/g), now = new Date();
    if (!m || m.length < 2) return Infinity;
    var ago = function (y) { return Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(y, m[m.length - 2] - 1, +m[m.length - 1])) / 864e5); };
    var n = ago(now.getFullYear());
    return n < -1 ? ago(now.getFullYear() - 1) : n;
  }

  // 다음 범위에 재시험 표시가 있으면 그 날짜 ('11/18'), 없으면 ''
  function retestOf(row, st) {
    if (!st.next) return '';
    var d = '';
    st.next.units.forEach(function (label) {
      partsOf(row, { label: label }).forEach(function (s) { if (s.charAt(0) === '재') d = s.slice(1); });
    });
    return d;
  }

  // 학생 한 줄의 상태
  //  회독(round): 모든 Day 칸의 날짜 개수 중 가장 작은 값 + 1 (1회독을 다 마치면 2회독 Day 1부터)
  //  다음 범위: 이번 회독에서 아직 통과하지 않은 첫 칸부터 '칸 수'만큼 (이어진 칸만)
  //  최근: 가장 최근 날짜에 통과한 칸과, 그 앞에 이어진 같은 날짜·같은 회독 칸들
  function studentInfo(row) {
    var book = matchBook(row.book);
    var units = prog.data.units.map(parseUnit).filter(Boolean).sort(function (x, y) { return x.a - y.a; });
    var max = book ? bookMaxDay(book) : 0;
    var inRange = units.filter(function (u) { return !max || u.a <= max; });
    var cnt = function (u) { return passesOf(row, u).length; };
    var round = inRange.length ? Math.min.apply(null, inRange.map(cnt)) + 1 : 1;
    var count = getCount(row), overlap = count === '2o', n = overlap ? 2 : +count;
    var done = inRange.filter(function (u) { return cnt(u) >= round; }).length;

    var next = null, i = inRange.findIndex(function (u) { return cnt(u) < round; });
    if (i >= 0) {
      var pick = [inRange[i]];
      // 2겹: 바로 앞 칸(이미 통과)을 한 번 더 봄 (1-2 → 2-3 → … → 59-60 → 60-1). 통과하면 그 칸 날짜를 오늘로 바꿈
      var back = !overlap ? null : i > 0 ? inRange[i - 1] : round > 1 && inRange.length > 1 ? inRange[inRange.length - 1] : null;
      if (back && (i === 0 || back.b + 1 === pick[0].a)) pick.unshift(back);
      else {
        back = null;
        for (var k = i + 1; k < inRange.length && pick.length < n; k++) {
          if (cnt(inRange[k]) >= round || inRange[k].a !== pick[pick.length - 1].b + 1) break;
          pick.push(inRange[k]);
        }
      }
      next = joinUnits(pick);
      next.parts = pick;
      next.over = back ? [back.label] : [];
    }

    var lastDate = function (u) { return passesOf(row, u)[cnt(u) - 1]; };
    var last = null, li = -1;
    inRange.forEach(function (u, x) {
      if (!cnt(u)) return;
      var a = daysAgo(lastDate(u)), b = li < 0 ? 0 : daysAgo(lastDate(inRange[li]));
      // 같은 날이면 회독이 많은 칸 (교재 끝 → Day 1로 넘어간 날은 Day 1이 마지막에 친 칸)
      if (li < 0 || a < b || (a === b && cnt(u) >= cnt(inRange[li]))) li = x;
    });
    if (li >= 0) {
      var date = lastDate(inRange[li]), n = cnt(inRange[li]), grp = [inRange[li]];
      for (var y = li - 1; y >= 0 && cnt(inRange[y]) === n && lastDate(inRange[y]) === date && inRange[y].b === grp[0].a - 1; y--) grp.unshift(inRange[y]);
      last = { range: joinUnits(grp), date: date, round: n };
    }
    return { book: book, next: next, last: last, done: done, total: inRange.length, count: count, round: round };
  }

  // 자체 점검: 주소 뒤에 ?selftest 를 붙여 열면 콘솔에 결과 (가짜 학생으로만 계산, 시트에는 쓰지 않음)
  function selfTest() {
    var saved = { data: prog.data, books: state.books, dflt: $('progDefault').value };
    prog.data = { units: ['1', '2', '3', '4', '5'], rows: [] };
    state.books = [{ id: 't', title: '점검용', short: '점검', maxDay: 4 }]; // Day 5는 범위 밖
    $('progDefault').value = '2';
    var fail = 0;
    function check(name, cells, want) {
      var row = { r: 1, book: '점검', name: '__selftest__', cells: cells };
      var st = studentInfo(row);
      var got = {
        next: st.next ? st.next.label : '', round: st.round, done: st.done,
        last: st.last ? st.last.range.label + '@' + st.last.date : '', retest: retestOf(row, st),
        over: st.next ? st.next.over.join(',') : ''
      };
      Object.keys(want).forEach(function (k) {
        if (got[k] !== want[k]) { fail++; console.error('selftest ' + name + ': ' + k + ' = ' + got[k] + ', 기대 ' + want[k]); }
      });
    }
    try {
      check('처음', {}, { next: '1-2', round: 1, done: 0, last: '' });
      check('1-2 통과', { 1: '11/1', 2: '11/1' }, { next: '3-4', done: 2, last: '1-2@11/1' });
      check('재시험', { 1: '11/1', 2: '11/1', 3: '재11/5' }, { next: '3-4', retest: '11/5', last: '1-2@11/1' });
      check('중간 빈칸', { 1: '11/1', 3: '11/1' }, { next: '2', done: 2 });
      check('1회독 끝', { 1: '11/1', 2: '11/1', 3: '11/1', 4: '11/1' }, { next: '1-2', round: 2, done: 0, last: '1-4@11/1' });
      // 날짜 순서를 따지는 점검은 오늘을 기준으로 (연도가 없는 날짜라 고정하면 해가 바뀔 때 깨짐)
      var ago = function (n) { var d = new Date(); d.setDate(d.getDate() - n); return (d.getMonth() + 1) + '/' + d.getDate(); };
      var A = ago(20), B = ago(9);
      check('2회독 중', { 1: A + ', ' + B, 2: A + ', ' + B, 3: A, 4: A }, { next: '3-4', round: 2, done: 2, last: '1-2@' + B });
      check('빈칸을 나중에 채움', { 1: A, 2: ago(0), 3: B, 4: B }, { last: '2@' + ago(0) });
      check('빈칸 + 2회독 날짜', { 1: A + ', ' + B, 3: A + ', ' + B }, { next: '2', last: '3@' + B });
      $('progDefault').value = '2o';
      check('2겹 처음', {}, { next: '1-2', over: '' });
      check('2겹 1-2 통과', { 1: '11/1', 2: '11/1' }, { next: '2-3', over: '2', done: 2 });
      check('2겹 재시험', { 1: '11/1', 2: '11/1', 3: '재11/3' }, { next: '2-3', over: '2', retest: '11/3' });
      check('2겹 마지막', { 1: '11/1', 2: '11/1', 3: '11/1' }, { next: '3-4', over: '3' });
      check('2겹 끝 → 첫 칸으로', { 1: '11/1', 2: '11/1', 3: '11/1', 4: '11/1' }, { next: '4-1', over: '4', round: 2 });
      check('2겹 2회독 중', { 1: '11/1, 12/1', 2: '11/1', 3: '11/1', 4: '11/1' }, { next: '1-2', over: '1', round: 2 });
      check('2겹 빈칸', { 1: '11/1', 3: '11/1' }, { next: '1-2', over: '1' });
      check('2겹 처음 칸 빔', { 2: '11/1' }, { next: '1', over: '' });
      // 교재 끝 → Day 1로 넘어간 날: 최근·↶는 Day 1 (Day 4의 1회독 날짜를 지우면 안 됨)
      var T = ago(0), st3 = studentInfo({ r: 1, book: '점검', name: '__selftest__', cells: { 1: A + ', ' + T, 2: A, 3: A, 4: T } });
      if (st3.last.range.label + '@' + st3.last.date !== '1@' + T || undoRange(st3).label !== '1') { fail++; console.error('selftest 2겹 4-1 ↶: ' + st3.last.range.label); }      if (cellAfterRecord(cellAfterUndo('11/1, 재11/3'), true, false, '12/5') !== '12/5') { fail++; console.error('selftest 2겹 덮어쓰기'); }
      var st2 = studentInfo({ r: 1, book: '점검', name: '__selftest__', cells: { 1: '11/1', 2: '11/9', 3: '11/9' } });
      if (undoRange(st2).label !== '3') { fail++; console.error('selftest 2겹 ↶: ' + undoRange(st2).label); }
      if (recUnits(st2.next, false, false).join() !== '4' || recUnits(st2.next, true, false).join() !== '3,4') { fail++; console.error('selftest 2겹 재시험 칸'); }
      if (makeQuestions([{ en: 'a', ko: 'a', day: 1 }, { en: 'b', ko: 'b', day: 4 }], 2, 0, 'byday', 4)[0].w.day !== 4) { fail++; console.error('selftest 4-1 순서'); }
      $('progDefault').value = '2';
      check('결석은 통과 아님', { 1: A, 2: '결석' }, { next: '2-3', last: '1@' + A });
      check('같은 날 3-4 → 1-2(2회독)', { 1: A + ', ' + B, 2: A + ', ' + B, 3: B, 4: B }, { next: '3-4', round: 2, last: '1-2@' + B });
      if (daysAgo(ago(0)) !== 0 || daysAgo(ago(300)) !== 300) { fail++; console.error('selftest daysAgo'); }
      // 교재 이름: 일부만 맞을 때는 딱 한 권일 때만
      state.books = [{ id: 'a', title: '수능필수', short: '' }, { id: 'b', title: '수능2000', short: '' }];
      if (matchBook('수능') || (matchBook('필수') || {}).id !== 'a') { fail++; console.error('selftest 교재 이름'); }
      state.books = [{ id: 't', title: '점검용', short: '점검', maxDay: 4 }];
      [[cellAfterRecord('', true, false, '11/20'), '11/20'],
       [cellAfterRecord('11/1, 재11/5', true, false, '11/20'), '11/1, 11/20'],
       [cellAfterRecord('11/1', false, false, '11/20'), '11/1, 재11/20'],
       [cellAfterRecord('재11/5', false, true, '11/20'), ''],
       [cellAfterUndo('11/1, 11/9'), '11/1'],
       [cellAfterUndo('11/1'), ''],
       [cellAfterUndo('11/1, 재11/5'), '재11/5']].forEach(function (c, i) {
        if (c[0] !== c[1]) { fail++; console.error('selftest 칸 계산 ' + i + ': ' + c[0] + ', 기대 ' + c[1]); }
      });
      if (!/^\d{1,2}\/\d{1,2}$/.test(todayMD())) { fail++; console.error('selftest todayMD: ' + todayMD()); }
      // 같은 교재에 같은 이름이 둘: 두 번째 학생은 두 번째 줄로 찾아야 함
      var savedSheet = prog.sheetRows;
      prog.data.rows = [{ r: 3, name: '동명', book: '점검', cells: {} }, { r: 4, name: '동명', book: '점검', cells: {} }];
      prog.sheetRows = JSON.parse(JSON.stringify(prog.data.rows));
      var who2 = whoOf(prog.data.rows[1]);
      if (findRow(who2).r !== 4 || sheetRow(who2).r !== 4) { fail++; console.error('selftest 동명이인: 두 번째 학생을 못 찾음'); }
      prog.sheetRows = savedSheet;
    } catch (e) {
      fail++; console.error('selftest 오류: ' + e.message);
    } finally {
      prog.data = saved.data; state.books = saved.books; $('progDefault').value = saved.dflt;
    }
    console.log('selftest: ' + (fail ? fail + '개 실패' : '모두 통과'));
    return fail;
  }

  function api(method, body) {
    var opt = method === 'POST'
      ? { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) }
      : { method: 'GET' };
    return fetch(SCRIPT_URL + (method === 'GET' ? '?t=' + Date.now() : ''), opt)
      .then(function (r) {
        if (!r.ok) throw new Error('시트 응답 오류 (' + r.status + ')');
        return r.json();
      })
      .then(function (j) {
        if (!j || j.ok === false) throw new Error((j && j.error) || '시트 응답을 읽지 못했습니다.');
        return j;
      });
  }

  function setStatus(text, kind) {
    var el = $('sheetStatus');
    el.textContent = text;
    el.className = 'tiny status ' + (kind || '');
  }

  // 관리 키: 이 PC 브라우저에만 저장 (학생 추가·수정·삭제용)
  function saveAdminKey() {
    prog.adminKey = $('adminKey').value.trim();
    lsSet('wordTest.adminKey', prog.adminKey);
    renderProgList();
    setStatus(prog.adminKey ? '관리 키를 저장했습니다.' : '관리 키를 지웠습니다.', 'ok');
  }


  // fromQueue: 저장 줄이 부른 다시 읽기. 그 밖의 다시 읽기는 저장 중이면 미룬다 (옛 값으로 화면을 덮지 않게)
  function loadSheet(fromQueue) {
    if (!fromQueue && saveQ.length) { setStatus('저장 중 ' + saveQ.length + '건 — 끝난 뒤에 다시 불러오세요.'); return Promise.resolve(); }
    if (!fromQueue) setStatus('불러오는 중…');
    $('progRefresh').disabled = true;
    var at = saveDone;
    return api('GET').then(function (j) {
      // 읽는 동안 저장이 있었으면 옛 값일 수 있으므로 버리고, 저장이 끝난 뒤 다시 읽는다
      if (!fromQueue && saveQ.length) { reloadAfter = true; return; }
      if (!fromQueue && at !== saveDone) return loadSheet();
      // 체크한 학생은 이름+교재로 다시 찾는다 (학생 추가·삭제로 행 번호가 바뀌어도 같은 학생 유지)
      var oldRows = prog.data ? prog.data.rows : [];
      var selWho = oldRows.filter(function (x) { return prog.selected.has(x.r); }).map(function (x) { return whoOf(x, oldRows); });
      prog.data = j;
      prog.sheetRows = JSON.parse(JSON.stringify(j.rows));
      prog.selected = new Set(selWho.map(function (w) { return nthOf(j.rows, w); }).filter(Boolean).map(function (x) { return x.r; }));
      saveQ.forEach(function (job) { job.apply(); }); // 아직 저장 안 된 변경은 화면에 다시 얹는다
      if (!fromQueue) setStatus('연결됨 · ' + j.sheet + ' · 학생 ' + j.rows.length + '명', 'ok');
      renderProgList();
      renderBatchSoon();
    }).catch(function (err) {
      setStatus('불러오지 못했습니다: ' + err.message, 'err');
      if (fromQueue) throw err;
    }).then(function () { $('progRefresh').disabled = false; }, function (err) { $('progRefresh').disabled = false; throw err; });
  }

  // ---------- 저장 줄: 화면은 먼저 바꾸고, 시트 저장은 뒤에서 하나씩 ----------
  //  job: { label, apply(): 화면 데이터에 변경 얹기(다시 읽은 뒤에도 다시 부름), run(): 시트 저장 Promise, reload: 저장 뒤 다시 읽기 }
  var saveQ = [], saveRunning = false;
  var saveDone = 0;        // 끝난(성공·실패) 저장 수
  var reloadAfter = false; // 저장이 다 끝나면 시트를 다시 읽을지
  // 학생 찾기: 이름+교재, 같은 이름+교재가 여럿이면 그중 몇 번째인지(n)까지
  function whoKey(x) { return x.name + '|' + x.book; }
  function nthOf(rows, who) { return rows.filter(function (x) { return whoKey(x) === whoKey(who); })[who.n] || null; }
  function whoOf(row, rows) {
    var same = (rows || prog.data.rows).filter(function (x) { return whoKey(x) === whoKey(row); });
    return { name: row.name, book: row.book, n: Math.max(0, same.indexOf(row)) };
  }
  function findRow(who) { return nthOf(prog.data.rows, who); }
  // 시트에 실제로 있는 줄 (행 번호·이름은 이것으로 보낸다)
  function sheetRow(who) {
    var x = nthOf(prog.sheetRows, who);
    if (!x) throw new Error('시트에서 ' + who.name + ' 학생을 찾지 못했습니다.');
    return x;
  }
  function queueSave(job) {
    job.apply();
    saveQ.push(job);
    renderProgList(); renderBatchSoon();
    if (!saveRunning) nextSave();
    else setStatus('저장 중 ' + saveQ.length + '건…');
  }
  function nextSave(lastLabel) {
    var job = saveQ[0];
    if (!job) {
      saveRunning = false;
      setStatus('저장됨: ' + lastLabel, 'ok');
      if (reloadAfter) { reloadAfter = false; loadSheet(); }
      return;
    }
    saveRunning = true;
    setStatus('저장 중 ' + saveQ.length + '건… ' + job.label);
    Promise.resolve().then(job.run).then(function () {
      saveDone++;
      saveQ.shift();
      // 저장은 끝났으니, 다시 읽기가 실패해도 저장 실패로 치지 않는다 (다시 누르면 학생이 두 번 들어감)
      return job.reload ? loadSheet(true).catch(function () { job.label += ' (시트를 다시 읽지 못함 — ↻ 를 눌러 주세요)'; }) : renderProgList();
    }).then(function () { nextSave(job.label); }, function (err) {
      saveDone++;
      var dropped = saveQ.length - 1;
      saveQ = []; // 남은 변경은 버리고 시트의 실제 상태로 되돌린다
      loadSheet(true).then(function () { return '화면을 시트 상태로 되돌렸습니다'; }, function () { return '시트를 다시 읽지 못했습니다. ↻ 를 눌러 확인하세요'; })
        .then(function (after) {
          saveRunning = false;
          var msg = '저장 실패: ' + job.label + ' — ' + err.message + (dropped ? ' · 뒤에 있던 ' + dropped + '건도 저장하지 않음' : '') + ' (' + after + ')';
          setStatus(msg, 'err');
          alert(msg); // 상태 줄은 다음 저장 글에 덮이므로 창으로도 알린다
          if (saveQ.length) nextSave(); // 되돌리는 동안 새로 누른 것은 저장
        });
    });
  }
  window.addEventListener('beforeunload', function (e) {
    if (saveQ.length) { e.preventDefault(); e.returnValue = ''; }
  });

  // 시트에 있는 학년 목록 (중1 → 고3 순서, 그 밖의 값은 뒤에)
  var GRADE_ORDER = ['초4', '초5', '초6', '중1', '중2', '중3', '고1', '고2', '고3'];
  function gradeList() {
    var set = [];
    prog.data.rows.forEach(function (r) { if (r.grade && set.indexOf(r.grade) < 0) set.push(r.grade); });
    return set.sort(function (a, b) {
      var ia = GRADE_ORDER.indexOf(a), ib = GRADE_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    });
  }
  // 분반 목록 (학년 하나를 골랐을 때 그 학년 안에서만)
  function clsList(g) {
    var set = [];
    if (!g) return set;
    prog.data.rows.forEach(function (r) { if (r.grade === g && r.cls && set.indexOf(r.cls) < 0) set.push(r.cls); });
    return set.sort(function (a, b) { return a.localeCompare(b); });
  }
  // 지금 칩으로 고른 학년·분반 (시트에 없는 값이면 '전체')
  function viewFilter() {
    var gf = gradeList().indexOf(prog.grade) >= 0 ? prog.grade : '';
    var cf = clsList(gf).indexOf(prog.cls) >= 0 ? prog.cls : '';
    return { g: gf, c: cf, has: function (r) { return (!gf || r.grade === gf) && (!cf || r.cls === cf); } };
  }
  function setGrade(g) {
    prog.grade = g;
    lsSet('wordTest.grade', g);
    setCls('');
  }
  function setCls(c) {
    prog.cls = c;
    lsSet('wordTest.cls', c);
    // 다른 학년·분반으로 바꾸면, 보이지 않는 학생의 선택은 풀어서 엉뚱하게 같이 인쇄되지 않게
    var f = viewFilter();
    prog.data.rows.forEach(function (r) { if (!f.has(r)) prog.selected.delete(r.r); });
    renderProgList(); renderBatchSoon();
  }

  function renderProgList() {
    var box = $('progTable');
    if (!prog.data) {
      box.innerHTML = '<p class="muted pad">구글 시트를 연결하면 학생 목록이 나타납니다.</p>';
      $('progCount').textContent = '';
      $('gradeChips').innerHTML = '';
      $('clsChips').innerHTML = '';
      return;
    }
    // 학년 필터 (시트에 학년 칸이 있을 때만)
    var grades = gradeList();
    var vf = viewFilter(), gf = vf.g;
    $('gradeChips').innerHTML = grades.length ? ['', ].concat(grades).map(function (g) {
      var n = prog.data.rows.filter(function (r) { return !g || r.grade === g; }).length;
      return '<button type="button" class="chip' + (g === gf ? ' on' : '') + '" data-grade="' + esc(g) + '">' + esc(g || '전체') + ' <small>' + n + '</small></button>';
    }).join('') : '';
    var clss = clsList(gf);
    $('clsChips').innerHTML = clss.length ? [''].concat(clss).map(function (c) {
      var n = prog.data.rows.filter(function (r) { return r.grade === gf && (!c || r.cls === c); }).length;
      return '<button type="button" class="chip' + (c === vf.c ? ' on' : '') + '" data-cls="' + esc(c) + '">' + esc(c || gf + ' 전체') + ' <small>' + n + '</small></button>';
    }).join('') : '';
    var visible = prog.data.rows.filter(vf.has);

    // 학년·분반·교재별로 묶기 (시트 순서 유지)
    var groups = [], byKey = {};
    visible.forEach(function (row) {
      var k = (row.grade || '') + '|' + (row.cls || '') + '|' + (row.book || '(교재 없음)');
      if (!byKey[k]) { byKey[k] = { grade: row.grade || '', cls: row.cls || '', name: row.book || '(교재 없음)', rows: [] }; groups.push(byKey[k]); }
      byKey[k].rows.push(row);
    });
    // 학년 순서(중3 → 고1 → 고2 …)로, 같은 학년 안에서는 시트 순서대로
    var gidx = function (g) { var i = grades.indexOf(g); return i < 0 ? 99 : i; };
    groups = groups.map(function (g, i) { return { g: g, i: i }; })
      .sort(function (a, b) { return gidx(a.g.grade) - gidx(b.g.grade) || a.i - b.i; })
      .map(function (x) { return x.g; });
    var canAdmin = !!prog.adminKey;
    $('stuAdd').hidden = !canAdmin;
    var html = '';
    groups.forEach(function (g, gi) {
      var info0 = studentInfo(g.rows[0]);
      var allOn = g.rows.every(function (r) { return prog.selected.has(r.r); });
      html += '<div class="pgroup">' +
        '<div class="pgroup-head"><label class="check"><input type="checkbox" data-group="' + gi + '"' + (allOn ? ' checked' : '') + '> ' +
        (g.grade ? '<span class="grade-tag">' + esc(g.grade) + '</span>' : '') +
        (g.cls ? '<span class="grade-tag">' + esc(g.cls) + '</span>' : '') +
        esc(info0.book ? (info0.book.short || info0.book.title) : g.name) + '</label>' +
        (info0.book ? '<span class="tiny">' + esc(info0.book.title) + ' · ' + g.rows.length + '명</span>'
                    : '<span class="warn">교재를 찾지 못했습니다: "' + esc(g.name) + '"</span>') +
        '</div><table class="ptable"><tbody>';
      g.rows.forEach(function (row) {
        var st = studentInfo(row);
        var on = prog.selected.has(row.r);
        var lock = row.pending ? ' disabled' : ''; // 추가·수정을 저장하는 중인 학생
        var nextTxt = !st.book ? '-' : st.next ? 'Day ' + st.next.label : (st.total ? '완료' : '-');
        var lastTxt = st.last ? 'Day ' + st.last.range.label + ' · ' + st.last.date + (st.last.round < st.round ? ' (' + st.last.round + '회독)' : '') : '기록 없음';
        var cntOpts = '';
        CNT_OPTS.forEach(function (o) { cntOpts += '<option value="' + o[0] + '"' + (o[0] === st.count ? ' selected' : '') + '>' + o[1] + '</option>'; });
        html += '<tr class="' + (on ? 'on' : '') + '">' +
          '<td class="c-chk"><input type="checkbox" data-r="' + row.r + '"' + (on ? ' checked' : '') + (st.book && st.next ? lock : ' disabled') + '></td>' +
          '<td class="c-name">' + esc(row.name) + (row.pending ? '<span class="note">저장 중</span>' : '') + (st.round > 1 ? '<span class="round">' + st.round + '회독</span>' : '') + (retestOf(row, st) ? '<span class="retest" title="재시험 ' + esc(retestOf(row, st)) + '">재 ' + esc(retestOf(row, st)) + '</span>' : '') + (row.note ? '<span class="note" title="' + esc(row.note) + '">' + esc(row.note) + '</span>' : '') + '</td>' +
          '<td class="c-cnt"><select data-cnt="' + row.r + '" title="이번에 볼 Day 수"' + (st.book ? lock : ' disabled') + '>' + cntOpts + '</select></td>' +
          '<td class="c-next"><span class="lbl">다음</span> <b>' + esc(nextTxt) + '</b></td>' +
          '<td class="c-last" title="' + esc(lastTxt) + '"><span class="lbl">최근</span> ' + esc(lastTxt) + '</td>' +
          '<td class="c-prog"><span class="bar"><i style="width:' + (st.total ? Math.round(st.done / st.total * 100) : 0) + '%"></i></span> ' + st.done + '/' + st.total + '</td>' +
          '<td class="c-act">' +
            '<button type="button" class="btn small pass" data-pass="' + row.r + '"' + (st.book && st.next ? lock : ' disabled') + ' title="' + (st.next ? 'Day ' + esc(st.next.label) + ' 통과로 오늘 날짜 기록' : '') + '">통과 ✓</button>' +
            '<button type="button" class="btn small retest-btn' + (retestOf(row, st) ? ' on' : '') + '" data-retest="' + row.r + '"' + (st.book && st.next ? lock : ' disabled') + ' title="' + (retestOf(row, st) ? '재시험 표시 지우기' : '다음 범위를 재시험으로 표시 (진도표 칸에 재+날짜)') + '">재시험</button>' +
            '<button type="button" class="btn small undo" data-undo="' + row.r + '"' + (st.last ? lock : ' disabled') + ' title="마지막 통과 기록 지우기">↶</button>' +
            (canAdmin ? '<button type="button" class="btn small edit" data-edit="' + row.r + '"' + lock + ' title="학생 정보 수정·삭제">✎</button>' : '') +
          '</td></tr>';
      });
      html += '</tbody></table></div>';
    });
    box.innerHTML = html;
    $('progCount').textContent = prog.selected.size ? '· ' + prog.selected.size + '명 선택' : '';

    // 이벤트
    qsa('#gradeChips [data-grade]').forEach(function (b) {
      b.addEventListener('click', function () { setGrade(b.getAttribute('data-grade')); });
    });
    qsa('#clsChips [data-cls]').forEach(function (b) {
      b.addEventListener('click', function () { setCls(b.getAttribute('data-cls')); });
    });
    qsa('#progTable input[data-r]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var r = +cb.getAttribute('data-r');
        if (cb.checked) prog.selected.add(r); else prog.selected.delete(r);
        renderProgList(); renderBatchSoon();
      });
    });
    qsa('#progTable input[data-group]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var g = groups[+cb.getAttribute('data-group')];
        g.rows.forEach(function (row) {
          var st = studentInfo(row);
          if (cb.checked && st.book && st.next && !row.pending) prog.selected.add(row.r); else prog.selected.delete(row.r);
        });
        renderProgList(); renderBatchSoon();
      });
    });
    qsa('#progTable select[data-cnt]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        var row = prog.data.rows.find(function (x) { return x.r === +sel.getAttribute('data-cnt'); });
        setCount(row, sel.value);
        renderProgList(); renderBatchSoon();
      });
    });
    qsa('#progTable [data-pass]').forEach(function (b) {
      b.addEventListener('click', function () { markPass(+b.getAttribute('data-pass'), false); });
    });
    qsa('#progTable [data-edit]').forEach(function (b) {
      b.addEventListener('click', function () { openStudent(prog.data.rows.find(function (x) { return x.r === +b.getAttribute('data-edit'); })); });
    });
    qsa('#progTable [data-retest]').forEach(function (b) {
      b.addEventListener('click', function () {
        var row = prog.data.rows.find(function (x) { return x.r === +b.getAttribute('data-retest'); });
        var st = studentInfo(row);
        if (!st.next) return;
        if (retestOf(row, st)) {
          if (!confirm(row.name + ' — Day ' + st.next.label + ' 재시험 표시를 지울까요?')) return;
          recordJob(row, st, false, true);
        } else recordJob(row, st, false, false);
      });
    });
    qsa('#progTable [data-undo]').forEach(function (b) {
      b.addEventListener('click', function () { markPass(+b.getAttribute('data-undo'), true); });
    });
  }

  // 2겹은 앞 칸 날짜를 덮어써서 예전 날짜가 없으므로 ↶는 마지막 칸만 지움 (2-3 ↶ → 다음 범위 다시 2-3)
  function undoRange(st) {
    var r = st.last.range;
    return st.count === '2o' && r.units.length > 1 ? joinUnits([parseUnit(r.units[r.units.length - 1])]) : r;
  }
  // 칸에 적을 범위: 2겹 재시험은 이미 통과한 앞 칸을 빼고 (Day 수를 바꾸면 '재'가 지울 일 없이 남으므로)
  function recUnits(next, pass, clear) {
    return pass || clear ? next.units : next.units.filter(function (u) { return next.over.indexOf(u) < 0; });
  }

  // 통과: 다음 범위의 칸 전부에 오늘 날짜 / 되돌리기: 마지막에 같은 날짜로 통과한 칸들을 지움
  function markPass(r, undo) {
    var row = prog.data.rows.find(function (x) { return x.r === r; });
    var st = studentInfo(row);
    if (!undo) { recordJob(row, st, true, false); return; }
    var range = st.last && undoRange(st);
    if (!range) return;
    if (!confirm(row.name + ' — Day ' + range.label + ' 통과 기록(' + st.last.date + ')을 지울까요?')) return;
    var who = whoOf(row);
    queueSave({
      label: row.name + ' Day ' + range.label + ' 통과 지움',
      apply: function () {
        var x = findRow(who);
        if (x) range.units.forEach(function (u) { x.cells[u] = cellAfterUndo(x.cells[u]); });
      },
      run: function () {
        var s = sheetRow(who);
        return api('POST', { action: 'undo', r: s.r, name: s.name, units: range.units });
      }
    });
  }

  // 진도표 인쇄 (A4 가로): 지금 보이는 학년의 학생들, Day 30개씩 끊어서 표로
  function printSheet() {
    if (!prog.data || !prog.data.rows.length) { setStatus('인쇄할 학생이 없습니다.', 'err'); return; }
    var grades = gradeList();
    var vf = viewFilter(), gf = vf.g;
    var gidx = function (g) { var i = grades.indexOf(g); return i < 0 ? 99 : i; };
    var gkey = function (r) { return r.grade + '|' + (r.cls || '') + '|' + r.book; };
    var rows = prog.data.rows.filter(vf.has)
      .map(function (r, i) { return { r: r, i: i }; });
    var withCls = rows.some(function (x) { return x.r.cls; });
    // 학년 → 분반·교재(시트에 처음 나온 순서) → 시트 순서
    var firstAt = {};
    rows.forEach(function (x) { var k = gkey(x.r); if (!(k in firstAt)) firstAt[k] = x.i; });
    rows.sort(function (a, b) {
      return gidx(a.r.grade) - gidx(b.r.grade) || firstAt[gkey(a.r)] - firstAt[gkey(b.r)] || a.i - b.i;
    });
    rows = rows.map(function (x) { return x.r; });
    var units = prog.data.units.map(parseUnit).filter(Boolean).sort(function (x, y) { return x.a - y.a; });
    var infos = rows.map(studentInfo);
    // 실제로 쓰는 범위까지만 (교재 최대 Day 중 가장 큰 값)
    var maxAll = infos.reduce(function (m, st) { return Math.max(m, bookMaxDay(st.book) || 0); }, 0);
    if (maxAll) units = units.filter(function (u) { return u.a <= maxAll; });
    var chunks = [];
    for (var i = 0; i < units.length; i += 30) chunks.push(units.slice(i, i + 30));
    var today = formatDate(todayStr());
    var html = '';
    chunks.forEach(function (ch, ci) {
      html += '<section class="sp-page">' +
        '<div class="sp-head"><b>VOCA 진도표</b>' + (gf ? ' <span>' + esc(gf + (vf.c ? ' ' + vf.c : '')) + '</span>' : '') +
        ' <span>Day ' + ch[0].a + '–' + ch[ch.length - 1].b + '</span>' +
        '<em>' + esc(today) + ' · 초록 = 통과(날짜) · 진초록 = 2회독 이상 · 빨강 = 재시험</em></div>' +
        '<table class="sp-table"><colgroup><col class="sp-g">' + (withCls ? '<col class="sp-g">' : '') + '<col class="sp-b"><col class="sp-n">' +
        ch.map(function () { return '<col>'; }).join('') + '</colgroup><thead><tr><th>학년</th>' + (withCls ? '<th>분반</th>' : '') + '<th>교재</th><th>이름</th>' +
        ch.map(function (u) { return '<th' + (u.b % 5 ? '' : ' class="b5"') + '>' + esc(u.label) + '</th>'; }).join('') + '</tr></thead>';
      var k = 0;
      while (k < rows.length) {
        var e = k;
        while (e + 1 < rows.length && gkey(rows[e + 1]) === gkey(rows[k])) e++;
        html += '<tbody>';
        for (var j = k; j <= e; j++) {
          var row = rows[j], st = infos[j], max = bookMaxDay(st.book);
          html += '<tr>' + (j === k ? '<td rowspan="' + (e - k + 1) + '" class="sp-gc">' + esc(row.grade || '') + '</td>' +
            (withCls ? '<td rowspan="' + (e - k + 1) + '" class="sp-gc">' + esc(row.cls || '') + '</td>' : '') +
            '<td rowspan="' + (e - k + 1) + '" class="sp-bc">' + esc(st.book ? (st.book.short || st.book.title) : row.book) + '</td>' : '') +
            '<td class="sp-nc">' + esc(row.name) + '</td>' +
            ch.map(function (u) {
              var b5 = u.b % 5 ? '' : ' b5';
              if (max && u.a > max) return '<td class="out' + b5 + '"></td>';
              var ps = passesOf(row, u), re = partsOf(row, u).filter(function (s) { return s.charAt(0) === '재'; });
              if (re.length) return '<td class="re' + b5 + '">' + esc(re[re.length - 1]) + '</td>';
              if (!ps.length) return b5 ? '<td class="b5"></td>' : '<td></td>';
              return '<td class="' + (ps.length > 1 ? 'p2' : 'p1') + b5 + '">' + esc(ps[ps.length - 1]) + (ps.length > 1 ? '<sup>' + ps.length + '</sup>' : '') + '</td>';
            }).join('') + '</tr>';
        }
        html += '</tbody>';
        k = e + 1;
      }
      html += '</table></section>';
    });
    var box = $('sheetPrint');
    box.innerHTML = html;
    document.body.classList.add('print-sheet');
    var done = function () { document.body.classList.remove('print-sheet'); box.innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }

  // 통과(pass) / 재시험 표시 / 재시험 표시 지우기(clear)
  function recordJob(row, st, pass, clear) {
    if (!st.next) return;
    var who = whoOf(row), next = st.next, date = todayMD(), units = recUnits(next, pass, clear);
    queueSave({
      label: row.name + ' Day ' + next.label + (pass ? ' 통과' : clear ? ' 재시험 표시 지움' : ' 재시험'),
      apply: function () {
        var x = findRow(who);
        if (!x) return;
        units.forEach(function (u) {
          var v = pass && next.over.indexOf(u) >= 0 ? cellAfterUndo(x.cells[u]) : x.cells[u]; // 2겹 앞 칸: 날짜를 덮어씀
          x.cells[u] = cellAfterRecord(v, pass, clear, date);
        });
        prog.selected.delete(x.r);
      },
      run: function () {
        var s = sheetRow(who);
        var rec = function () { return api('POST', { action: 'record', r: s.r, name: s.name, units: units, range: next.label, pass: pass, clear: clear }); };
        // shortcut: 지우기·쓰기 두 요청이라 사이에서 실패하면 앞 칸 날짜만 빠짐(다음 범위가 그 칸부터 다시 나옴), 자주 생기면 Code.gs record_에 합치기
        return pass && next.over.length ? api('POST', { action: 'undo', r: s.r, name: s.name, units: next.over }).then(rec) : rec();
      }
    });
  }

  function progSettings() {
    return {
      type: radioValue('progType') || 'meaning',
      mode: radioValue('progMode') || 'byday',
      ans: radioValue('progAns') || 'each',
      date: $('progDate').value,
      hint: false,
      fontSize: 14,
      columns: 3
    };
  }

  var batchTimer = null;
  function renderBatchSoon(force) {
    clearTimeout(batchTimer);
    batchTimer = setTimeout(function () { renderBatch(force); }, 80);
  }

  // 선택한 학생들의 시험지를 학생 순서대로 이어서 만든다
  var batchNo = 0; // 늦게 온 교재가 나중 선택을 덮지 않게, 마지막 요청만 그린다
  function renderBatch(force) {
    if (view !== 'prog') return;
    var no = ++batchNo;
    var ps = progSettings();
    var rows = prog.data ? prog.data.rows.filter(function (x) { return prog.selected.has(x.r); }) : [];
    var jobs = rows.map(function (row) { return { row: row, st: studentInfo(row) }; })
      .filter(function (j) { return j.st.book && j.st.next; });
    var msg = !prog.data ? '구글 시트를 연결하고 학생을 체크하면 시험지가 여기에 나타납니다.'
      : !jobs.length ? '학생을 체크하면 각자 다음 범위의 시험지가 여기에 나타납니다.' : '';
    $('emptyMsg').textContent = msg;
    $('emptyMsg').hidden = !msg;
    $('previewArea').hidden = !!msg;
    qsa('.toolbar button').forEach(function (b) { b.disabled = !!msg; });
    if (msg) { $('testPages').innerHTML = ''; $('answerPages').innerHTML = ''; return; }

    Promise.all(jobs.map(function (j) { return getBookData(j.st.book.id); })).then(function (datas) {
      if (view !== 'prog' || no !== batchNo) return;
      $('scaler').style.transform = 'none';
      var testBox = $('testPages'), ansBox = $('answerPages');
      testBox.innerHTML = ''; ansBox.innerHTML = '';
      jobs.forEach(function (j, i) {
        var data = datas[i], u = j.st.next;
        var days = new Set();
        data.days.forEach(function (d) { if (u.parts.some(function (p) { return d.day >= p.a && d.day <= p.b; })) days.add(d.day); });
        var pool = poolFrom(data, days);
        var n = pool.length;
        var nm = ps.type === 'meaning' ? n : ps.type === 'spelling' ? 0 : Math.ceil(n / 2);
        // 줄 번호는 학생 추가·삭제로 바뀌므로 쓰지 않는다 (나중에 뽑은 답지의 순서가 달라짐)
        var key = [whoOf(j.row).n, j.row.name, j.row.book, j.st.book.id, j.st.round, u.label, ps.type, ps.mode].join('|');
        if (force || !prog.qcache[key]) prog.qcache[key] = makeQuestions(pool, nm, n - nm, ps.mode, u.a);
        var qs = prog.qcache[key];
        var title = (j.st.book.short || j.st.book.title) + ' Day ' + u.label + (j.st.round > 1 ? ' (' + j.st.round + '회독)' : '');
        var heading = function (d) { return 'Day ' + d; };
        var tw = document.createElement('div'); tw.className = 'student-set';
        tw.setAttribute('data-kind', 'test');
        testBox.appendChild(tw);
        renderTestFit(qs, ps, title, { into: tw, name: j.row.name, heading: heading });
        var aw = document.createElement('div'); aw.className = 'student-set';
        aw.setAttribute('data-kind', 'answer');
        (ps.ans === 'each' ? testBox : ansBox).appendChild(aw);
        renderAnswersFit(qs, ps, title, { into: aw, name: j.row.name, heading: heading });
        // 끝난 학생은 잠깐 숨긴다 (보이는 채로 두면 다음 학생 크기를 맞출 때마다 함께 다시 계산되어 매우 느림)
        tw.hidden = aw.hidden = true;
      });
      qsa('.student-set').forEach(function (w) { w.hidden = false; });
      fitPreview();
    }).catch(function (err) {
      if (view !== 'prog' || no !== batchNo) return;
      $('emptyMsg').textContent = bookErrorText(err);
      $('emptyMsg').hidden = false;
    });
  }

  // ---------- 진도표: 목록 / 시트(구글 시트 화면 그대로) ----------
  var pmode = 'list';
  // 학원 진도표 시트 (시트 화면·새 창에서 열기)
  var DEFAULT_SHEET_DOC = 'https://docs.google.com/spreadsheets/d/16lVrtnWMEm_ZWxBh4jsvx45KuEK4KlYu9Mim2xLMEPg/edit?usp=sharing';
  function setPMode(m) {
    var was = pmode;
    pmode = m === 'sheet' ? 'sheet' : 'list';
    lsSet('wordTest.pmode', pmode);
    qsa('input[name="pmode"]').forEach(function (r) { r.checked = r.value === pmode; });
    $('progGrid').hidden = pmode === 'sheet';
    document.body.classList.toggle('pmode-sheet', pmode === 'sheet'); // 시트 화면에서는 미리보기 숨기고 넓게
    setTimeout(fitPreview, 50);
    $('sheetFrameBox').hidden = pmode !== 'sheet';
    $('pmodeNote').textContent = pmode === 'sheet' ? '시트에서 고친 내용은 "목록"으로 돌아오면 반영됩니다.' : '';
    if (pmode === 'sheet') {
      if ($('sheetFrame').getAttribute('src') !== DEFAULT_SHEET_DOC) $('sheetFrame').setAttribute('src', DEFAULT_SHEET_DOC);
    } else if (was === 'sheet') {
      loadSheet(); // 시트에서 고친 내용 반영
    }
  }

  // ---------- 학생 관리 (관리 키 필요) ----------
  var editing = null; // 수정 중인 학생 줄 (추가면 null)
  function maxDaysMap() {
    var m = {};
    state.books.forEach(function (b) { if (b.maxDay) { m[b.short || b.title] = b.maxDay; m[b.title] = b.maxDay; } });
    return m;
  }
  function openStudent(row) {
    editing = row || null;
    var sel = $('stuBook');
    sel.innerHTML = state.books.map(function (b) {
      var v = b.short || b.title;
      return '<option value="' + esc(v) + '">' + esc(v) + ' — ' + esc(b.title) + '</option>';
    }).join('');
    $('stuDlgTitle').textContent = row ? '학생 정보 수정' : '학생 추가';
    var fg = prog.grade || (prog.data && prog.data.rows.length ? prog.data.rows[prog.data.rows.length - 1].grade : '');
    $('stuGrade').value = row ? row.grade : fg;
    // 분반: 시트에 '분반' 칸이 있을 때만
    $('stuClsField').hidden = !prog.data.hasCls;
    $('clsOptions').innerHTML = prog.data.rows.reduce(function (a, r) { if (r.cls && a.indexOf(r.cls) < 0) a.push(r.cls); return a; }, [])
      .sort().map(function (c) { return '<option value="' + esc(c) + '">'; }).join('');
    $('stuCls').value = row ? (row.cls || '') : (fg === prog.grade ? prog.cls || '' : '');
    var b = row ? matchBook(row.book) : null;
    sel.value = b ? (b.short || b.title) : (row ? row.book : sel.value);
    if (row && !b) sel.insertAdjacentHTML('afterbegin', '<option value="' + esc(row.book) + '" selected>' + esc(row.book) + '</option>');
    $('stuName').value = row ? row.name : '';
    $('stuNote').value = row ? row.note : '';
    $('stuDelete').hidden = !row;
    $('stuErr').hidden = true;
    $('stuDlg').showModal();
    $('stuName').focus();
  }
  function stuError(msg) { $('stuErr').textContent = msg; $('stuErr').hidden = false; }
  function adminCall(body) {
    body.key = prog.adminKey;
    body.maxDays = maxDaysMap();
    // 진도표 '교재' 칸 색 (books.json의 sheetColor)
    body.bookColors = {};
    state.books.forEach(function (b) { if (b.sheetColor) { body.bookColors[b.short || b.title] = b.sheetColor; body.bookColors[b.title] = b.sheetColor; } });
    return api('POST', body);
  }
  function saveStudent() {
    var grade = $('stuGrade').value.trim(), cls = prog.data.hasCls ? $('stuCls').value.trim() : '', book = $('stuBook').value, name = $('stuName').value.trim(), note = $('stuNote').value.trim();
    if (!name) { stuError('이름을 적어 주세요.'); return; }
    // 학년이 비면 시트에서 위 학생의 학년으로 읽히므로 막는다 (Code.gs setRow_와 같은 규칙)
    if (!grade && prog.data.rows.some(function (r) { return r.grade; }) && (!editing || editing.grade)) { stuError('학년을 적어 주세요.'); return; }
    // 반이 있는 학년인데 분반이 비면 시트에서 위 학생의 반으로 읽히므로 막는다 (Code.gs needCls_와 같은 규칙)
    if (prog.data.hasCls && !cls && prog.data.rows.some(function (r) { return r !== editing && r.grade === grade && r.cls; })) {
      stuError('분반을 적어 주세요 (' + (grade || '이 학년') + '에는 반이 있습니다).'); return;
    }
    $('stuDlg').close();
    if (!editing) {
      queueSave({
        label: name + ' 추가', reload: true,
        apply: function () { prog.data.rows.push({ r: 0, pending: true, grade: grade, cls: cls, book: book, name: name, note: note, cells: {} }); },
        run: function () { return adminCall({ action: 'addStudent', grade: grade, cls: cls, book: book, name: name, note: note }); }
      });
      return;
    }
    var who = whoOf(editing);
    queueSave({
      label: who.name + ' 수정', reload: true,
      apply: function () {
        var x = findRow(who);
        if (x) { x.grade = grade; x.cls = cls; x.book = book; x.name = name; x.note = note; x.pending = true; }
      },
      run: function () {
        var s = sheetRow(who);
        return adminCall({ action: 'updateStudent', r: s.r, name: s.name, set: { grade: grade, cls: cls, book: book, name: name, note: note } });
      }
    });
  }
  function deleteStudent() {
    if (!editing) return;
    if (!confirm(editing.name + ' 학생을 진도표에서 삭제할까요? 그 학생의 통과 기록도 함께 지워집니다.')) return;
    var who = whoOf(editing);
    $('stuDlg').close();
    queueSave({
      label: who.name + ' 삭제', reload: true,
      apply: function () {
        var x = findRow(who);
        if (x) { prog.data.rows.splice(prog.data.rows.indexOf(x), 1); prog.selected.delete(x.r); }
      },
      run: function () { var s = sheetRow(who); return adminCall({ action: 'deleteStudent', r: s.r, name: s.name }); }
    });
  }

  function setView(v) {
    view = v === 'prog' ? 'prog' : 'gen';
    lsSet(VIEW_KEY, view);
    qsa('.tabs [data-view]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === view); });
    document.body.classList.toggle('view-prog', view === 'prog');
    $('progView').hidden = view !== 'prog';
    if (view === 'prog') {
      renderProgList();
      renderBatch();
    } else {
      $('testPages').innerHTML = ''; $('answerPages').innerHTML = '';
      if (state.book) update(); else {
        $('emptyMsg').textContent = '교재를 고르면 여기에 시험지 미리보기가 나타납니다.';
        $('emptyMsg').hidden = false;
        $('previewArea').hidden = true;
        qsa('.toolbar button').forEach(function (b) { b.disabled = true; });
      }
    }
  }

  function bindProgress() {
    qsa('.tabs [data-view]').forEach(function (b) {
      b.addEventListener('click', function () { setView(b.getAttribute('data-view')); });
    });
    $('adminKeySave').addEventListener('click', saveAdminKey);
    $('adminKey').addEventListener('keydown', function (e) { if (e.key === 'Enter') saveAdminKey(); });
    $('progRefresh').addEventListener('click', function () { loadSheet(); });
    $('printSheet').addEventListener('click', printSheet);
    $('progNone').addEventListener('click', function () { prog.selected.clear(); renderProgList(); renderBatchSoon(); });
    $('progShuffle').addEventListener('click', function () { renderBatchSoon(true); });
    qsa('input[name="progType"], input[name="progMode"], input[name="progAns"]').forEach(function (el) {
      el.addEventListener('change', function () { renderBatchSoon(); });
    });
    $('progDate').addEventListener('change', function () { renderBatchSoon(); });
    $('progDate').value = autoDate;
    // 양면 인쇄 스위치: 시험지 만들기 탭과 진도표 탭이 같은 설정을 쓴다
    var dup = lsGet('wordTest.duplex') !== 'off';
    ['genDuplex', 'progDuplex'].forEach(function (id) {
      $(id).checked = dup;
      $(id).addEventListener('change', function () {
        var on = $(id).checked;
        $('genDuplex').checked = on; $('progDuplex').checked = on;
        lsSet('wordTest.duplex', on ? 'on' : 'off');
      });
    });
    var dflt = lsGet('wordTest.dayDefault');
    if (dflt) $('progDefault').value = dflt;
    $('progDefault').addEventListener('change', function () {
      lsSet('wordTest.dayDefault', $('progDefault').value);
      renderProgList(); renderBatchSoon();
    });
    prog.grade = lsGet('wordTest.grade');
    prog.cls = lsGet('wordTest.cls');
    prog.adminKey = lsGet('wordTest.adminKey');
    $('adminKey').value = prog.adminKey;
    $('sheetOpen').href = DEFAULT_SHEET_DOC;
    qsa('input[name="pmode"]').forEach(function (r) { r.addEventListener('change', function () { setPMode(r.value); }); });
    setPMode(lsGet('wordTest.pmode') || 'list');
    $('stuAdd').addEventListener('click', function () { openStudent(null); });
    $('stuForm').addEventListener('submit', function (e) { e.preventDefault(); saveStudent(); });
    $('stuCancel').addEventListener('click', function () { $('stuDlg').close(); });
    $('stuDelete').addEventListener('click', deleteStudent);
  }
  window.addEventListener('afterprint', function () {
    document.body.classList.remove('print-test', 'print-answer', 'print-both');
    qsa('.page.pad-page').forEach(function (p) { p.remove(); });
  });

  // 창을 밤새 열어 두었다가 돌아오면 날짜를 오늘로 (직접 고친 날짜는 그대로)
  var autoDate = todayStr();
  function freshDate() {
    var t = todayStr(), old = autoDate;
    if (t === old) return;
    autoDate = t;
    ['date', 'progDate'].forEach(function (id) { if ($(id).value === old) $(id).value = t; });
    if (view === 'prog') renderBatchSoon(); else update();
  }
  window.addEventListener('focus', freshDate);
  document.addEventListener('visibilitychange', freshDate);

  // ---------- 초기화 ----------
  function applySaved(sv) {
    // 문항 수는 저장하지 않고 항상 '뜻 100%'로 시작
    $('meaningCount').value = 0;
    $('spellingCount').value = 0;
    if (sv.layout) { var r = document.querySelector('input[name="mode"][value="' + sv.layout + '"]'); if (r) r.checked = true; }
    $('hint').checked = !!sv.hint;
    if (sv.title) { $('title').value = sv.title; state.titleEdited = true; }
  }

  // ---------- 라이트/다크 모드 ----------
  function currentTheme() {
    var t = document.documentElement.getAttribute('data-theme');
    if (t) return t;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function updateThemeBtn() {
    $('themeBtn').textContent = currentTheme() === 'dark' ? '☀️ 라이트 모드' : '🌙 다크 모드';
  }
  function toggleTheme() {
    var next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('wordTest.theme', next); } catch (e) { /* 무시 */ }
    updateThemeBtn();
  }

  function bind() {
    $('themeBtn').addEventListener('click', toggleTheme);
    updateThemeBtn();
    $('selectAll').addEventListener('click', function () {
      state.book.days.forEach(function (d) { state.selected.add(d.day); });
      renderDays(); update();
    });
    $('selectNone').addEventListener('click', function () {
      state.selected.clear(); state.lastClicked = null;
      renderDays(); update();
    });
    ['meaningCount', 'spellingCount'].forEach(function (id) {
      $(id).addEventListener('input', function () { update(id); });
    });
    qsa('.stepper').forEach(function (st) {
      var target = st.getAttribute('data-target');
      st.querySelectorAll('[data-act]').forEach(function (b) {
        b.addEventListener('click', function () { stepperAction(target, b.getAttribute('data-act')); });
      });
    });
    qsa('[data-quick]').forEach(function (b) {
      b.addEventListener('click', function () { quick(b.getAttribute('data-quick')); });
    });
    ['hint', 'date'].forEach(function (id) {
      $(id).addEventListener('change', function () { update(); });
    });
    $('title').addEventListener('input', function () {
      // 칸을 비우면 다시 자동 제목으로
      state.titleEdited = $('title').value.trim() !== '' && $('title').value.trim() !== autoTitle();
      update();
    });
    $('titleReset').addEventListener('click', function () {
      state.titleEdited = false;
      update();
    });
    qsa('input[name="mode"]').forEach(function (el) {
      el.addEventListener('change', function () { update(); });
    });
    ['shuffleBtn', 'shuffleBtn2'].forEach(function (id) {
      $(id).addEventListener('click', function () { if (view === 'prog') renderBatchSoon(true); else update(null, true); });
    });
    qsa('[data-print]').forEach(function (b) {
      b.addEventListener('click', function () { doPrint(b.getAttribute('data-print')); });
    });
    var rt = null;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(fitPreview, 100);
    });
  }

  function init() {
    var sv = loadSaved();
    qsa('.toolbar button').forEach(function (b) { b.disabled = true; }); // 교재를 고르기 전에는 비활성
    applySaved(sv);
    $('date').value = autoDate;
    bind();
    bindProgress();
    fetchJSON('data/books.json').then(function (books) {
      state.books = Array.isArray(books) ? books : [];
      renderBooks();
      if (/[?&]selftest\b/.test(location.search)) selfTest();
      setView(lsGet(VIEW_KEY) || 'gen');
      loadSheet();
      var saved = sv.bookId && state.books.some(function (b) { return b.id === sv.bookId; }) ? sv.bookId : null;
      if (saved) return loadBook(saved, sv.days || []);
    }).catch(function (err) {
      $('bookList').innerHTML = '<p class="warn">교재 목록을 불러오지 못했습니다 (' + esc(err.message) + ').<br>' +
        '파일을 직접 열지 말고 웹 주소(또는 로컬 서버)로 접속하세요.</p>';
    });
  }

  if (document.fonts && document.fonts.ready) document.fonts.ready.then(init); else init();
})();
