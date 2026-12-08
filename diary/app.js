/*
 * 日記アプリ 画面（UI）層
 * - 表示と操作の受付だけを担当し、データ処理は DiaryCore、保存は DiaryStorage に任せる。
 */
(function () {
  'use strict';
  var Core = window.DiaryCore;

  var state = {
    storage: null,
    entries: [],
    view: 'day',
    date: Core.todayString(),
    editing: null,      // 編集中のエントリ（未保存の新規も含む）
    query: '',
    pendingImport: null // { result, merge, fileName }
  };

  var app = document.getElementById('app');
  var toastEl = document.getElementById('toast');

  /* ---------- 小道具 ---------- */

  function h(tag, props, children) {
    var el = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v == null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else if (k === 'value') el.value = v;
        else el.setAttribute(k, v === true ? '' : v);
      });
    }
    (children || []).forEach(function (c) {
      if (c == null || c === false) return;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }

  var toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2600);
  }

  function formatDateJa(date) {
    var p = date.split('-');
    return p[0] + '年' + (+p[1]) + '月' + (+p[2]) + '日（' + Core.weekdayJa(date) + '）';
  }

  function download(fileName, text, mime) {
    var blob = new Blob([text], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = h('a', { href: url, download: fileName });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
  }

  function replaceEntry(entry) {
    var i = state.entries.findIndex(function (e) { return e.id === entry.id; });
    if (i === -1) state.entries.push(entry); else state.entries[i] = entry;
  }

  /* ---------- 保存（編集中の自動保存） ---------- */

  var saveTimer = null;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveEditing, 700);
  }

  function saveEditing() {
    clearTimeout(saveTimer);
    var e = state.editing;
    if (!e || Core.isEmptyEntry(e)) return Promise.resolve();
    replaceEntry(e);
    return state.storage.put(e).then(function () {
      var s = document.getElementById('save-status');
      if (s) s.textContent = '保存しました';
    }, function (err) {
      toast('保存に失敗しました：' + err.message);
    });
  }

  /* ---------- 画面切り替え ---------- */

  function setView(view) {
    var leave = state.editing ? saveEditing() : Promise.resolve();
    leave.then(function () {
      state.editing = null;
      state.view = view;
      render();
      window.scrollTo(0, 0);
    });
  }

  function render() {
    document.querySelectorAll('.tab').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-view') === state.view && !state.editing);
    });
    app.textContent = '';
    if (state.editing) app.appendChild(renderEditor());
    else if (state.view === 'list') app.appendChild(renderList());
    else if (state.view === 'data') app.appendChild(renderData());
    else app.appendChild(renderDay());
  }

  /* ---------- 日付画面 ---------- */

  function renderDay() {
    var list = Core.entriesForDate(state.entries, state.date);
    var dateInput = h('input', {
      type: 'date', value: state.date, 'aria-label': '日付を選ぶ',
      onchange: function (ev) { if (Core.isDateString(ev.target.value)) { state.date = ev.target.value; render(); } }
    });
    var nav = h('div', { class: 'datenav' }, [
      h('button', { type: 'button', class: 'icon', 'aria-label': '前の日', text: '◀', onclick: function () { state.date = Core.addDays(state.date, -1); render(); } }),
      dateInput,
      h('button', { type: 'button', class: 'icon', 'aria-label': '次の日', text: '▶', onclick: function () { state.date = Core.addDays(state.date, 1); render(); } }),
      h('button', { type: 'button', class: 'small', text: '今日', onclick: function () { state.date = Core.todayString(); render(); } })
    ]);

    var cards = list.map(function (e) {
      return h('article', { class: 'card' }, [
        e.title ? h('h3', { text: e.title }) : null,
        h('div', { class: 'body', text: e.body }),
        e.tags.length ? h('div', { class: 'tags', text: e.tags.map(function (t) { return '#' + t; }).join(' ') }) : null,
        h('div', { class: 'actions' }, [
          h('button', { type: 'button', class: 'small', text: '編集', onclick: function () { openEditor(e); } })
        ])
      ]);
    });

    return h('section', null, [
      nav,
      h('h2', { class: 'dayhead', text: formatDateJa(state.date) }),
      cards.length ? h('div', null, cards) : h('p', { class: 'muted', text: 'この日の日記はまだありません。' }),
      h('button', { type: 'button', class: 'primary wide', text: '＋ この日の日記を書く', onclick: function () { openEditor(null); } })
    ]);
  }

  /* ---------- 編集画面 ---------- */

  function openEditor(entry) {
    state.editing = entry ? Object.assign({}, entry) : Core.createEntry({ date: state.date });
    render();
    var ta = document.getElementById('body-input');
    if (ta && !entry) ta.focus();
  }

  function renderEditor() {
    var e = state.editing;
    var isSaved = state.entries.some(function (x) { return x.id === e.id; });

    function onField(field) {
      return function (ev) {
        try {
          state.editing = Core.updateEntry(state.editing, (function () { var c = {}; c[field] = ev.target.value; return c; })());
        } catch (err) { toast(err.message); return; }
        var s = document.getElementById('save-status');
        if (s) s.textContent = '入力中…';
        scheduleSave();
      };
    }

    return h('section', { class: 'editor' }, [
      h('div', { class: 'editor-head' }, [
        h('input', { type: 'date', value: e.date, 'aria-label': '日付', onchange: onField('date') }),
        h('span', { id: 'save-status', class: 'muted', text: isSaved ? '保存済み' : '未保存（入力すると自動で保存）' })
      ]),
      h('input', { type: 'text', class: 'title-input', placeholder: 'タイトル（任意）', value: e.title, oninput: onField('title') }),
      h('textarea', { id: 'body-input', placeholder: '今日のこと', rows: '14', oninput: onField('body') }, [e.body]),
      h('input', { type: 'text', placeholder: 'タグ（任意・空白か読点で区切る）', value: e.tags.join(' '), onchange: onField('tags') }),
      h('div', { class: 'actions' }, [
        h('button', { type: 'button', class: 'primary', text: '完了', onclick: function () {
          var d = state.editing.date;
          saveEditing().then(function () { state.editing = null; state.date = d; state.view = 'day'; render(); });
        } }),
        isSaved ? h('button', { type: 'button', class: 'danger', text: '削除', onclick: function () {
          if (!confirm('この日記を削除しますか？（元に戻せません）')) return;
          var id = state.editing.id;
          clearTimeout(saveTimer);
          state.storage.remove(id).then(function () {
            state.entries = state.entries.filter(function (x) { return x.id !== id; });
            state.editing = null;
            render();
            toast('削除しました');
          }, function (err) { toast('削除に失敗しました：' + err.message); });
        } }) : null
      ])
    ]);
  }

  /* ---------- 一覧・検索画面 ---------- */

  function renderList() {
    var results = Core.searchEntries(state.entries, state.query);
    var container = h('div');

    function fill() {
      container.textContent = '';
      results = Core.searchEntries(state.entries, state.query);
      container.appendChild(h('p', { class: 'muted', text: (state.query ? '該当 ' : '全 ') + results.length + ' 件' }));
      Core.groupByMonth(results).forEach(function (g) {
        var p = g.month.split('-');
        container.appendChild(h('h3', { class: 'month', text: p[0] + '年' + (+p[1]) + '月' }));
        g.entries.forEach(function (e) {
          var preview = (e.title ? e.title + ' — ' : '') + e.body.replace(/\s+/g, ' ');
          container.appendChild(h('button', { type: 'button', class: 'row', onclick: function () {
            state.date = e.date; state.view = 'day'; render();
          } }, [
            h('span', { class: 'row-date', text: (+e.date.slice(8)) + '日(' + Core.weekdayJa(e.date) + ')' }),
            h('span', { class: 'row-text', text: preview.slice(0, 120) })
          ]));
        });
      });
    }

    var search = h('input', { type: 'search', placeholder: '検索（空白区切りで絞り込み）', value: state.query,
      oninput: function (ev) { state.query = ev.target.value; fill(); } });
    fill();
    return h('section', null, [search, container]);
  }

  /* ---------- データ画面（書き出し・取り込み） ---------- */

  function renderData() {
    var fileInput = h('input', {
      type: 'file', accept: '.json,.csv,.tsv,.txt,.md,.text,application/json,text/csv,text/plain',
      onchange: function (ev) {
        var f = ev.target.files && ev.target.files[0];
        if (!f) return;
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var result = Core.parseImport(reader.result, { fileName: f.name });
            state.pendingImport = { result: result, merge: Core.mergeEntries(state.entries, result.entries), fileName: f.name };
          } catch (err) {
            state.pendingImport = { error: err.message, fileName: f.name };
          }
          render();
        };
        reader.onerror = function () { toast('ファイルを読めませんでした'); };
        reader.readAsText(f, 'utf-8');
      }
    });

    var children = [
      h('h2', { text: 'バックアップ・端末間の移行' }),
      h('p', { text: '保存件数：' + state.entries.length + ' 件（この端末内に保存' + (state.storage.kind === 'localstorage' ? '・簡易保存モード' : '') + '）' }),
      h('div', { class: 'actions' }, [
        h('button', { type: 'button', class: 'primary', text: '全データを書き出す（JSON）', onclick: function () {
          download(Core.exportFileName(), Core.serializeExport(state.entries), 'application/json');
        } }),
        h('button', { type: 'button', text: 'CSVで書き出す', onclick: function () {
          download(Core.exportFileName().replace(/\.json$/, '.csv'), Core.serializeCsv(state.entries), 'text/csv');
        } })
      ]),
      h('p', { class: 'muted', text: '別の端末へ移すときは、JSONを書き出して、移行先の端末でそのファイルを取り込みます。' }),

      h('h2', { text: '取り込み' }),
      h('p', { class: 'muted', text: 'このアプリのJSON、ほかのアプリから書き出したCSV／テキストを取り込めます。取り込む前に内容を確認できます。' }),
      h('label', { class: 'file' }, ['ファイルを選ぶ', fileInput])
    ];

    var p = state.pendingImport;
    if (p && p.error) {
      children.push(h('div', { class: 'panel error' }, [h('strong', { text: p.fileName + '：読み込めませんでした' }), h('p', { text: p.error })]));
    } else if (p) {
      var kindLabel = { backup: 'このアプリのバックアップ', json: 'JSON', csv: 'CSV', text: 'テキスト' }[p.result.kind];
      var sample = Core.sortEntries(p.result.entries).slice(0, 5);
      children.push(h('div', { class: 'panel' }, [
        h('strong', { text: p.fileName + '（' + kindLabel + 'として読み込み）' }),
        h('p', { text: '読み取り ' + p.result.entries.length + ' 件 → 追加 ' + p.merge.added + ' 件／更新 ' + p.merge.updated + ' 件／重複のため除外 ' + p.merge.skipped + ' 件' }),
        sample.length ? h('ul', { class: 'sample' }, sample.map(function (e) {
          return h('li', { text: e.date + '　' + (e.title ? e.title + '：' : '') + e.body.replace(/\s+/g, ' ').slice(0, 60) });
        })) : null,
        p.result.warnings.length ? h('details', null, [
          h('summary', { text: '注意 ' + p.result.warnings.length + ' 件' }),
          h('ul', null, p.result.warnings.slice(0, 200).map(function (w) { return h('li', { text: w }); }))
        ]) : null,
        h('div', { class: 'actions' }, [
          h('button', { type: 'button', class: 'primary', text: '取り込む', disabled: p.merge.toSave.length ? null : true, onclick: function () {
            state.storage.putMany(p.merge.toSave).then(function () {
              state.entries = p.merge.entries;
              state.pendingImport = null;
              render();
              toast(p.merge.added + ' 件追加・' + p.merge.updated + ' 件更新しました');
            }, function (err) { toast('取り込みに失敗しました：' + err.message); });
          } }),
          h('button', { type: 'button', text: 'やめる', onclick: function () { state.pendingImport = null; render(); } })
        ])
      ]));
    }

    children.push(
      h('h2', { text: '全データ削除' }),
      h('button', { type: 'button', class: 'danger', text: 'この端末の日記をすべて削除', onclick: function () {
        if (!confirm('この端末の日記をすべて削除します。先にJSONで書き出しましたか？')) return;
        if (!confirm('本当に削除しますか？（元に戻せません）')) return;
        state.storage.clear().then(function () { state.entries = []; render(); toast('削除しました'); });
      } })
    );
    return h('section', null, children);
  }

  /* ---------- 起動 ---------- */

  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () { setView(b.getAttribute('data-view')); });
  });

  // 画面を離れる・アプリを切り替えるときに編集中の内容を保存
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && state.editing) saveEditing();
  });

  window.DiaryStorage.open().then(function (storage) {
    state.storage = storage;
    return storage.getAll();
  }).then(function (entries) {
    state.entries = entries;
    render();
  }).catch(function (err) {
    app.textContent = '';
    app.appendChild(h('p', { class: 'panel error', text: '保存領域を開けませんでした：' + err.message }));
  });

  // オフライン対応（HTTPS か localhost で配信したときだけ有効）
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
