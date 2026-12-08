/*
 * 日記アプリ 中核ロジック（DiaryCore）
 * - 画面（DOM）・保存先（IndexedDB等）に一切依存しない純粋なロジックのみを置く。
 * - ネイティブ版へ移植する際は、このファイルと docs/SPEC.md を仕様の正本として扱う。
 * - ブラウザでは window.DiaryCore、Node.js では require('./core.js') で利用できる。
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiaryCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FORMAT = 'diary-app-export';
  var SCHEMA_VERSION = 1;

  /* ---------- 日付 ---------- */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function isValidYMD(y, m, d) {
    if (y < 1000 || y > 9999 || m < 1 || m > 12 || d < 1) return false;
    var daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return d <= daysInMonth;
  }

  function formatYMD(y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); }

  /** 端末のローカル時刻で今日の日付（YYYY-MM-DD） */
  function todayString(now) {
    now = now || new Date();
    return formatYMD(now.getFullYear(), now.getMonth() + 1, now.getDate());
  }

  function isDateString(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var p = s.split('-').map(Number);
    return isValidYMD(p[0], p[1], p[2]);
  }

  function addDays(dateStr, n) {
    var p = dateStr.split('-').map(Number);
    var dt = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
    return formatYMD(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  var WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];
  function weekdayJa(dateStr) {
    var p = dateStr.split('-').map(Number);
    return WEEKDAYS_JA[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()];
  }

  /** 全角数字・全角記号を半角へ */
  function toHalfWidth(s) {
    return String(s).replace(/[０-９／－．：]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    });
  }

  var DATE_PATTERNS = [
    // 2026-12-08 / 2026/12/8 / 2026.12.08 / 2026年12月8日
    /^(\d{4})\s*(?:[-\/.]|年)\s*(\d{1,2})\s*(?:[-\/.]|月)\s*(\d{1,2})(?!\d)\s*日?/,
    // 20261208
    /^(\d{4})(\d{2})(\d{2})(?!\d)/
  ];

  /**
   * 文字列の先頭から日付を読み取る。
   * 戻り値: { date: 'YYYY-MM-DD', rest: 日付の後ろの文字列 } / 読めなければ null
   */
  function parseDatePrefix(input) {
    if (input == null) return null;
    var s = toHalfWidth(input).replace(/^\s+/, '');
    for (var i = 0; i < DATE_PATTERNS.length; i++) {
      var m = DATE_PATTERNS[i].exec(s);
      if (m) {
        var y = +m[1], mo = +m[2], d = +m[3];
        if (!isValidYMD(y, mo, d)) return null;
        return { date: formatYMD(y, mo, d), rest: s.slice(m[0].length) };
      }
    }
    return null;
  }

  /** 日付の後ろに付く曜日・時刻・区切り記号を取り除く */
  function stripDateDecorations(rest) {
    var s = rest;
    var prev;
    do {
      prev = s;
      s = s.replace(/^\s*[(（][^)）]{1,8}[)）]/, '')
        .replace(/^\s*,?\s*(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?/i, '')
        .replace(/^\s*[T\s]?\d{1,2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?/, '')
        .replace(/^\s*[日月火水木金土]曜日?/, '')
        .replace(/^[\s:：\-–—|｜]+/, '');
    } while (s !== prev);
    return s.trim();
  }

  /* ---------- 日記エントリ ---------- */

  function generateId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    var hex = '';
    for (var i = 0; i < 32; i++) hex += Math.floor(Math.random() * 16).toString(16);
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-4' + hex.slice(13, 16) + '-' +
      ((parseInt(hex[16], 16) & 3) | 8).toString(16) + hex.slice(17, 20) + '-' + hex.slice(20, 32);
  }

  function nowIso(now) { return (now || new Date()).toISOString(); }

  function isIsoDateTime(s) {
    return typeof s === 'string' && !isNaN(Date.parse(s)) && /^\d{4}-\d{2}-\d{2}T/.test(s);
  }

  function normalizeTags(tags) {
    var list = Array.isArray(tags) ? tags : (typeof tags === 'string' ? tags.split(/[,、;；#＃\s]+/) : []);
    var seen = {};
    var out = [];
    list.forEach(function (t) {
      t = String(t).trim();
      if (t && !seen[t]) { seen[t] = true; out.push(t); }
    });
    return out;
  }

  /** 新規エントリを作る */
  function createEntry(fields, now) {
    fields = fields || {};
    var ts = nowIso(now);
    var date = isDateString(fields.date) ? fields.date : todayString(now);
    return {
      id: generateId(),
      date: date,
      title: String(fields.title || ''),
      body: String(fields.body || ''),
      tags: normalizeTags(fields.tags),
      createdAt: ts,
      updatedAt: ts,
      source: fields.source ? String(fields.source) : 'app'
    };
  }

  /** エントリを更新した新しいオブジェクトを返す（元は変更しない） */
  function updateEntry(entry, changes, now) {
    var next = Object.assign({}, entry);
    if (changes.date !== undefined) {
      if (!isDateString(changes.date)) throw new Error('日付の形式が正しくありません: ' + changes.date);
      next.date = changes.date;
    }
    if (changes.title !== undefined) next.title = String(changes.title);
    if (changes.body !== undefined) next.body = String(changes.body);
    if (changes.tags !== undefined) next.tags = normalizeTags(changes.tags);
    next.updatedAt = nowIso(now);
    return next;
  }

  function isEmptyEntry(entry) {
    return !entry.title.trim() && !entry.body.trim();
  }

  /**
   * 外部から来たデータをスキーマに合わせて正規化する。
   * 不正な場合は Error を投げる。
   */
  function normalizeEntry(raw, now) {
    if (!raw || typeof raw !== 'object') throw new Error('エントリがオブジェクトではありません');
    var date = isDateString(raw.date) ? raw.date : (parseDatePrefix(raw.date) || {}).date;
    if (!date) throw new Error('日付が読み取れません: ' + raw.date);
    var ts = nowIso(now);
    var createdAt = isIsoDateTime(raw.createdAt) ? raw.createdAt : ts;
    var updatedAt = isIsoDateTime(raw.updatedAt) ? raw.updatedAt : createdAt;
    return {
      id: (typeof raw.id === 'string' && raw.id.trim()) ? raw.id.trim() : generateId(),
      date: date,
      title: raw.title == null ? '' : String(raw.title),
      body: raw.body == null ? '' : String(raw.body),
      tags: normalizeTags(raw.tags),
      createdAt: createdAt,
      updatedAt: updatedAt,
      source: raw.source ? String(raw.source) : 'import'
    };
  }

  /** 日付の新しい順、同じ日付内は作成の新しい順 */
  function sortEntries(entries) {
    return entries.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    });
  }

  function entriesForDate(entries, date) {
    return sortEntries(entries.filter(function (e) { return e.date === date; })).reverse();
  }

  /** 空白区切りの全語を含むもの（AND・大文字小文字無視） */
  function searchEntries(entries, query) {
    var words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    var list = sortEntries(entries);
    if (!words.length) return list;
    return list.filter(function (e) {
      var hay = (e.date + '\n' + e.title + '\n' + e.body + '\n' + e.tags.join(' ')).toLowerCase();
      return words.every(function (w) { return hay.indexOf(w) !== -1; });
    });
  }

  /** 'YYYY-MM' ごとにまとめる（新しい月が先） */
  function groupByMonth(entries) {
    var groups = [];
    var map = {};
    sortEntries(entries).forEach(function (e) {
      var key = e.date.slice(0, 7);
      if (!map[key]) { map[key] = { month: key, entries: [] }; groups.push(map[key]); }
      map[key].entries.push(e);
    });
    return groups;
  }

  /** 日記が1件以上ある日付の集合 */
  function datesWithEntries(entries) {
    var set = {};
    entries.forEach(function (e) { set[e.date] = true; });
    return set;
  }

  /* ---------- 書き出し ---------- */

  function buildExport(entries, now) {
    return {
      format: FORMAT,
      version: SCHEMA_VERSION,
      exportedAt: nowIso(now),
      entryCount: entries.length,
      entries: sortEntries(entries).reverse()
    };
  }

  function serializeExport(entries, now) {
    return JSON.stringify(buildExport(entries, now), null, 2);
  }

  function exportFileName(now) {
    var d = now || new Date();
    return 'diary-export-' + todayString(d) + '-' + pad2(d.getHours()) + pad2(d.getMinutes()) + '.json';
  }

  /** 人が読む用・他アプリ向けのCSV（UTF-8 BOM付き） */
  function serializeCsv(entries) {
    function q(v) { return '"' + String(v).replace(/"/g, '""') + '"'; }
    var lines = ['date,title,body,tags,createdAt,updatedAt,id'];
    sortEntries(entries).reverse().forEach(function (e) {
      lines.push([e.date, e.title, e.body, e.tags.join(' '), e.createdAt, e.updatedAt, e.id].map(q).join(','));
    });
    return '﻿' + lines.join('\r\n') + '\r\n';
  }

  /* ---------- 取り込み ---------- */

  var HEADER_ALIASES = {
    date: ['date', '日付', '日時', 'day', 'created', 'createdat', 'creationdate', 'entrydate', '作成日', '作成日時', '年月日', '記録日', 'datetime', 'timestamp'],
    title: ['title', 'タイトル', '件名', '見出し', 'subject', 'heading'],
    body: ['body', '本文', 'content', 'contents', 'text', 'entry', '内容', 'note', 'notes', 'メモ', '日記', 'diary', 'description', 'markdown'],
    tags: ['tags', 'tag', 'タグ', 'labels', 'label', 'ラベル']
  };

  function normalizeHeaderName(s) {
    return toHalfWidth(String(s)).toLowerCase().replace(/[\s_\-.]/g, '').replace(/^﻿/, '');
  }

  function headerField(name) {
    var n = normalizeHeaderName(name);
    for (var key in HEADER_ALIASES) {
      if (HEADER_ALIASES[key].indexOf(n) !== -1) return key;
    }
    return null;
  }

  function detectDelimiter(text) {
    var firstLine = text.split(/\r?\n/).find(function (l) { return l.trim() !== ''; }) || '';
    var best = ',', bestCount = 0;
    ['\t', ',', ';'].forEach(function (d) {
      var c = firstLine.split(d).length - 1;
      if (c > bestCount) { best = d; bestCount = c; }
    });
    return bestCount > 0 ? best : null;
  }

  /** RFC 4180 準拠のCSV解析（引用符内の改行・"" エスケープ対応） */
  function parseCsv(text, delimiter) {
    var rows = [], row = [], field = '', inQuotes = false, i = 0, n = text.length;
    var fieldStarted = false;
    while (i < n) {
      var c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          inQuotes = false; i++; continue;
        }
        field += c; i++; continue;
      }
      if (c === '"' && !fieldStarted) { inQuotes = true; fieldStarted = true; i++; continue; }
      if (c === delimiter) { row.push(field); field = ''; fieldStarted = false; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; fieldStarted = false; i++; continue; }
      field += c; fieldStarted = true; i++;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (f) { return f.trim() !== ''; }); });
  }

  function importFromCsv(text, delimiter, now) {
    var rows = parseCsv(text, delimiter);
    var warnings = [];
    var entries = [];
    if (!rows.length) return { kind: 'csv', entries: entries, warnings: ['データ行がありません'] };

    var header = rows[0].map(headerField);
    var hasHeader = header.indexOf('date') !== -1;
    var map = {};
    var startRow = 0;
    if (hasHeader) {
      header.forEach(function (key, idx) { if (key && map[key] === undefined) map[key] = idx; });
      startRow = 1;
    } else {
      var dateCol = rows[0].findIndex(function (f) { return parseDatePrefix(f); });
      if (dateCol === -1) {
        return { kind: 'csv', entries: entries, warnings: ['日付の列が見つかりません（見出し行に「date」「日付」などの列名が必要です）'] };
      }
      map.date = dateCol;
      warnings.push('見出し行が無いため、' + (dateCol + 1) + '列目を日付、残りの列を本文として読みました');
    }

    var usedCols = {};
    Object.keys(map).forEach(function (k) { usedCols[map[k]] = true; });

    for (var r = startRow; r < rows.length; r++) {
      var row = rows[r];
      var lineLabel = (r + 1) + '行目';
      var parsed = parseDatePrefix(row[map.date]);
      if (!parsed) { warnings.push(lineLabel + '：日付が読めないためスキップ（' + String(row[map.date] || '').slice(0, 30) + '）'); continue; }
      var body;
      if (map.body !== undefined) {
        body = row[map.body] || '';
      } else {
        var parts = [];
        row.forEach(function (f, idx) {
          if (usedCols[idx] || !f.trim()) return;
          parts.push(hasHeader ? rows[0][idx].trim() + '：' + f : f);
        });
        body = parts.join('\n');
      }
      var title = map.title !== undefined ? (row[map.title] || '') : '';
      if (!title.trim() && !body.trim()) { warnings.push(lineLabel + '：本文が空のためスキップ'); continue; }
      var e = createEntry({
        date: parsed.date,
        title: title.trim(),
        body: body.replace(/\s+$/, ''),
        tags: map.tags !== undefined ? row[map.tags] : [],
        source: 'import-csv'
      }, now);
      entries.push(e);
    }
    return { kind: 'csv', entries: entries, warnings: warnings };
  }

  function isSeparatorLine(line) { return /^\s*([-=_*~＝ー─━])\1{2,}\s*$/.test(line); }

  /**
   * テキスト／Markdownの取り込み。
   * 行頭が日付の行（「# 」などの見出し記号は無視）を区切りとして、次の日付行までを本文とする。
   * 日付行の残り（曜日・時刻を除く）が60文字以内ならタイトルとして扱う。
   */
  function importFromText(text, now, fallbackDate) {
    var lines = text.split(/\r?\n/);
    var warnings = [];
    var entries = [];
    var current = null;
    var preamble = [];

    function flush() {
      if (!current) return;
      var bodyLines = current.lines;
      while (bodyLines.length && (!bodyLines[0].trim() || isSeparatorLine(bodyLines[0]))) bodyLines.shift();
      while (bodyLines.length && (!bodyLines[bodyLines.length - 1].trim() || isSeparatorLine(bodyLines[bodyLines.length - 1]))) bodyLines.pop();
      var body = bodyLines.join('\n');
      if (!current.title && !body.trim()) {
        warnings.push(current.date + '：本文が空のためスキップ');
      } else {
        entries.push(createEntry({ date: current.date, title: current.title, body: body, source: 'import-text' }, now));
      }
      current = null;
    }

    lines.forEach(function (line) {
      var headLine = line.replace(/^\s*(#{1,6}|[■□●○◆◇▼▽【\[])\s*/, '');
      var parsed = parseDatePrefix(headLine);
      if (parsed) {
        var rest = stripDateDecorations(parsed.rest.replace(/^\s*[】\]]/, ''));
        if (rest.length <= 60) {
          flush();
          current = { date: parsed.date, title: rest, lines: [] };
          return;
        }
      }
      if (current) current.lines.push(line);
      else preamble.push(line);
    });
    flush();

    var preambleText = preamble.join('\n').trim();
    if (!entries.length && preambleText) {
      var d = isDateString(fallbackDate) ? fallbackDate : todayString(now);
      entries.push(createEntry({ date: d, body: preambleText, source: 'import-text' }, now));
      warnings.push('日付の行が見つからなかったため、全体を ' + d + ' の1件として読みました');
    } else if (preambleText) {
      warnings.push('最初の日付行より前の文章（' + preambleText.length + '文字）は取り込みません');
    }
    return { kind: 'text', entries: entries, warnings: warnings };
  }

  function mapLooseObject(obj) {
    var out = {};
    Object.keys(obj).forEach(function (k) {
      var key = headerField(k);
      if (key && out[key] === undefined) out[key] = obj[k];
    });
    ['id', 'createdAt', 'updatedAt', 'source'].forEach(function (k) { if (obj[k] !== undefined) out[k] = obj[k]; });
    return out;
  }

  function importFromJson(text, now) {
    var data;
    try { data = JSON.parse(text); } catch (err) {
      throw new Error('JSONとして読めません: ' + err.message);
    }
    var warnings = [];
    var list;
    var own = data && data.format === FORMAT;
    if (own) {
      if (typeof data.version !== 'number' || data.version > SCHEMA_VERSION) {
        throw new Error('このアプリより新しい形式（version ' + data.version + '）のため読めません。アプリを更新してください');
      }
      list = data.entries;
    } else if (Array.isArray(data)) {
      list = data;
    } else if (data && Array.isArray(data.entries)) {
      list = data.entries;
    } else {
      throw new Error('日記データの配列が見つかりません');
    }
    if (!Array.isArray(list)) throw new Error('entries が配列ではありません');
    var entries = [];
    list.forEach(function (raw, i) {
      try {
        var src = own ? raw : mapLooseObject(raw || {});
        var e = normalizeEntry(src, now);
        if (!own && !src.source) e.source = 'import-json';
        if (isEmptyEntry(e)) { warnings.push((i + 1) + '件目：本文が空のためスキップ'); return; }
        entries.push(e);
      } catch (err) {
        warnings.push((i + 1) + '件目：' + err.message);
      }
    });
    return { kind: own ? 'backup' : 'json', entries: entries, warnings: warnings };
  }

  /**
   * ファイル内容を解析して取り込み候補を返す（保存はしない）。
   * options: { fileName, now, fallbackDate }
   * 戻り値: { kind: 'backup'|'json'|'csv'|'text', entries: Entry[], warnings: string[] }
   */
  function parseImport(text, options) {
    options = options || {};
    var now = options.now;
    var name = String(options.fileName || '').toLowerCase();
    text = String(text).replace(/^﻿/, '');
    var trimmed = text.trim();
    if (!trimmed) return { kind: 'text', entries: [], warnings: ['ファイルが空です'] };

    if (/\.json$/.test(name) || /^[\[{]/.test(trimmed)) return importFromJson(trimmed, now);

    if (/\.tsv$/.test(name)) return importFromCsv(text, '\t', now);
    if (/\.csv$/.test(name)) return importFromCsv(text, detectDelimiter(text) || ',', now);

    // 拡張子で決まらない場合：1行目が見出し付きの区切りデータならCSVとして扱う
    var delim = detectDelimiter(text);
    if (delim) {
      var firstRow = parseCsv(text.split(/\r?\n/)[0], delim)[0] || [];
      if (firstRow.map(headerField).indexOf('date') !== -1) return importFromCsv(text, delim, now);
    }
    return importFromText(text, now, options.fallbackDate);
  }

  function fingerprint(e) {
    return e.date + '\u0000' + e.title.trim() + '\u0000' + e.body.replace(/\s+/g, ' ').trim();
  }

  /**
   * 既存データへ取り込み候補をマージする（純粋関数）。
   * - 同じ id：updatedAt が新しい方を採用
   * - 別 id でも 日付・タイトル・本文 が同じ：重複としてスキップ
   * 戻り値: { entries: マージ後の全件, added, updated, skipped, toSave: 保存すべきエントリ }
   */
  function mergeEntries(existing, incoming) {
    var byId = {};
    var prints = {};
    existing.forEach(function (e) { byId[e.id] = e; prints[fingerprint(e)] = true; });
    var added = 0, updated = 0, skipped = 0;
    var toSave = [];
    incoming.forEach(function (e) {
      var cur = byId[e.id];
      if (cur) {
        if (e.updatedAt > cur.updatedAt) { byId[e.id] = e; toSave.push(e); updated++; }
        else skipped++;
        return;
      }
      var fp = fingerprint(e);
      if (prints[fp]) { skipped++; return; }
      byId[e.id] = e; prints[fp] = true; toSave.push(e); added++;
    });
    var all = Object.keys(byId).map(function (k) { return byId[k]; });
    return { entries: all, added: added, updated: updated, skipped: skipped, toSave: toSave };
  }

  return {
    FORMAT: FORMAT,
    SCHEMA_VERSION: SCHEMA_VERSION,
    // 日付
    todayString: todayString,
    isDateString: isDateString,
    addDays: addDays,
    weekdayJa: weekdayJa,
    parseDatePrefix: parseDatePrefix,
    // エントリ
    generateId: generateId,
    createEntry: createEntry,
    updateEntry: updateEntry,
    isEmptyEntry: isEmptyEntry,
    normalizeEntry: normalizeEntry,
    normalizeTags: normalizeTags,
    sortEntries: sortEntries,
    entriesForDate: entriesForDate,
    searchEntries: searchEntries,
    groupByMonth: groupByMonth,
    datesWithEntries: datesWithEntries,
    // 書き出し
    buildExport: buildExport,
    serializeExport: serializeExport,
    serializeCsv: serializeCsv,
    exportFileName: exportFileName,
    // 取り込み
    parseCsv: parseCsv,
    parseImport: parseImport,
    mergeEntries: mergeEntries
  };
});
