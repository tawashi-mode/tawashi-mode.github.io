/* 麻雀精算アプリ 中核ロジック（UI・DOM・保存処理に依存しない純粋関数のみ）
 * ネイティブ移植時はこのファイルを docs/SPEC.md と合わせて置き換え・移植する。 */
(function (root) {
  'use strict';
  var SCHEMA_VERSION = 1;

  function uid(p) { return (p || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function ceil100(x) { return Math.ceil(x / 100) * 100; }

  /* ---------- 標準役（han=門前翻数, open=鳴き翻数 0は門前限定, yakuman=役満倍数） ---------- */
  var STANDARD_YAKU = [
    ['riichi', '立直', 1, 0], ['ippatsu', '一発', 1, 0], ['tsumo', '門前清自摸和', 1, 0],
    ['tanyao', '断么九', 1, 1], ['pinfu', '平和', 1, 0], ['iipeiko', '一盃口', 1, 0],
    ['haku', '役牌 白', 1, 1], ['hatsu', '役牌 發', 1, 1], ['chun', '役牌 中', 1, 1],
    ['jikaze', '役牌 自風', 1, 1], ['bakaze', '役牌 場風', 1, 1],
    ['rinshan', '嶺上開花', 1, 1], ['chankan', '槍槓', 1, 1], ['haitei', '海底摸月', 1, 1], ['houtei', '河底撈魚', 1, 1],
    ['doubleriichi', 'ダブル立直', 2, 0], ['chiitoi', '七対子', 2, 0], ['sanshoku', '三色同順', 2, 1],
    ['ittsu', '一気通貫', 2, 1], ['chanta', '混全帯么九', 2, 1], ['toitoi', '対々和', 2, 2],
    ['sanankou', '三暗刻', 2, 2], ['sanshokudoukou', '三色同刻', 2, 2], ['sankantsu', '三槓子', 2, 2],
    ['shousangen', '小三元', 2, 2], ['honroutou', '混老頭', 2, 2],
    ['ryanpeiko', '二盃口', 3, 0], ['honitsu', '混一色', 3, 2], ['junchan', '純全帯么九', 3, 2],
    ['chinitsu', '清一色', 6, 5]
  ].map(function (r) { return { id: r[0], name: r[1], han: r[2], open: r[3], yakuman: 0, standard: true }; })
  .concat([
    ['kokushi', '国士無双', 0], ['suuankou', '四暗刻', 0], ['daisangen', '大三元', 1], ['tsuuiisou', '字一色', 1],
    ['ryuuiisou', '緑一色', 1], ['chinroutou', '清老頭', 1], ['shousuushii', '小四喜', 1], ['daisuushii', '大四喜', 1],
    ['chuuren', '九蓮宝燈', 0], ['suukantsu', '四槓子', 1], ['tenhou', '天和', 0], ['chiihou', '地和', 0]
  ].map(function (r) { return { id: r[0], name: r[1], han: 0, open: 0, yakuman: 1, openOk: !!r[2], standard: true }; }));

  /* 初期ローカル役（カスタムで有効化・編集・削除可。既定は無効） */
  var DEFAULT_LOCAL_YAKU = [
    { id: 'l_renhou', name: '人和', han: 5, open: 0, yakuman: 0, enabled: false },
    { id: 'l_sanrenkou', name: '三連刻', han: 2, open: 2, yakuman: 0, enabled: false },
    { id: 'l_isshokusanjun', name: '一色三順', han: 3, open: 2, yakuman: 0, enabled: false },
    { id: 'l_tsubame', name: '燕返し', han: 1, open: 0, yakuman: 0, enabled: false },
    { id: 'l_kanburi', name: '槓振り', han: 1, open: 1, yakuman: 0, enabled: false },
    { id: 'l_daisharin', name: '大車輪', han: 0, open: 0, yakuman: 1, enabled: false },
    { id: 'l_shiisanputaa', name: '十三不塔', han: 0, open: 0, yakuman: 1, enabled: false },
    { id: 'l_benikujaku', name: '紅孔雀', han: 0, open: 0, yakuman: 1, openOk: true, enabled: false }
  ];

  /* ---------- ルール ---------- */
  function defaultRule(players, mode) {
    var p4 = players !== 3;
    return {
      id: uid('rule'), name: (mode === 'custom' ? 'カスタム' : '基本ルール') + (p4 ? '（4人）' : '（3人）'),
      mode: mode || 'basic',            // 'basic' | 'custom'
      players: p4 ? 4 : 3,
      startPoints: p4 ? 25000 : 35000,  // 配給原点
      returnPoints: p4 ? 30000 : 40000, // 返し（オカの基準）
      uma: p4 ? [20, 10, -10, -20] : [20, 0, -20], // 順位点（1000点=1pt単位）
      rate: 100,                        // 1pt（=1000点）あたりの金額。50/100など自由
      chipValue: 0,                     // チップ1枚の金額
      rounding: 'none',                 // 'none' | 'round'（pt を整数に四捨五入、合計差はトップで調整）
      useFu: true,                      // 符計算あり/なし
      noFuFixed: 30,                    // 符計算なし時の固定符
      kiriage: false,                   // 切り上げ満貫
      kazoe: true,                      // 数え役満（13翻以上）
      bonusTile: p4 ? 'none' : 'north', // 'none' | 'north'（北抜き・三麻のみ） | 'flower'（花牌 春夏秋冬）
      akaDora: true,
      localYaku: mode === 'custom' ? clone(DEFAULT_LOCAL_YAKU) : []
    };
  }
  function oka(rule) { return (rule.returnPoints - rule.startPoints) * rule.players / 1000; }
  function validateRule(r) {
    var e = [];
    if (r.players !== 3 && r.players !== 4) e.push('人数は3か4');
    if (!r.uma || r.uma.length !== r.players) e.push('順位点の数が人数と一致しません');
    if (r.bonusTile === 'north' && r.players !== 3) e.push('北抜きは三麻のみ');
    if (!(r.rate >= 0)) e.push('レートが不正');
    return e;
  }
  /* ルールで選択可能な役一覧（基本ルール=標準役のみ、カスタム=標準役＋有効なローカル役） */
  function yakuList(rule) {
    var list = STANDARD_YAKU.slice();
    if (rule.mode === 'custom') list = list.concat((rule.localYaku || []).filter(function (y) { return y.enabled; }));
    return list;
  }

  /* ---------- 翻数集計 ---------- */
  /* sel: { yakuIds:[], closed:bool, dora, aka, ura, bonus(北/花の枚数) } */
  function sumHan(rule, sel) {
    var list = yakuList(rule), han = 0, yakuman = 0, names = [], warn = [];
    (sel.yakuIds || []).forEach(function (id) {
      var y = list.filter(function (x) { return x.id === id; })[0];
      if (!y) return;
      if (y.yakuman) {
        if (!sel.closed && !y.openOk) { warn.push(y.name + 'は門前限定'); return; }
        yakuman += y.yakuman; names.push(y.name + (y.yakuman > 1 ? '(' + y.yakuman + '倍役満)' : '(役満)'));
      } else {
        var h = sel.closed ? y.han : y.open;
        if (!h) { warn.push(y.name + 'は門前限定'); return; }
        han += h; names.push(y.name + ' ' + h + '翻');
      }
    });
    var yakuHan = han;
    var bonus = rule.bonusTile === 'none' ? 0 : (sel.bonus || 0);
    var dora = (sel.dora || 0) + (rule.akaDora ? (sel.aka || 0) : 0) + (sel.ura || 0) + bonus;
    if (!yakuman && yakuHan === 0) warn.push('役がありません（ドラのみでは和了不可）');
    if (!yakuman) han += dora;
    return { han: han, yakuHan: yakuHan, dora: dora, bonus: bonus, yakuman: yakuman, names: names, warnings: warn };
  }

  /* ---------- 符計算補助 ----------
   * h: { win:'ron'|'tsumo', closed:bool, chiitoi:bool,
   *      melds:[{type:'shuntsu'|'koutsu'|'kantsu', open:bool, yaochu:bool}] (4組),
   *      wait:'ryanmen'|'shanpon'|'kanchan'|'penchan'|'tanki', pair:'normal'|'yakuhai'|'double' } */
  function calcFu(h) {
    if (h.chiitoi) return { fu: 25, raw: 25, detail: ['七対子 25符'] };
    var fu = 20, d = ['副底 20符'];
    var melds = h.melds || [];
    melds.forEach(function (m, i) {
      if (m.type === 'shuntsu') return;
      var v = m.type === 'kantsu' ? (m.open ? 8 : 16) : (m.open ? 2 : 4);
      if (m.yaochu) v *= 2;
      fu += v; d.push('面子' + (i + 1) + (m.type === 'kantsu' ? ' 槓子' : ' 刻子') + (m.open ? '(明)' : '(暗)') + (m.yaochu ? '么九' : '中張') + ' ' + v + '符');
    });
    if (h.wait === 'kanchan' || h.wait === 'penchan' || h.wait === 'tanki') { fu += 2; d.push('待ち 2符'); }
    if (h.pair === 'yakuhai') { fu += 2; d.push('雀頭(役牌) 2符'); }
    if (h.pair === 'double') { fu += 4; d.push('雀頭(連風) 4符'); }
    var noExtra = fu === 20;
    if (h.win === 'tsumo') {
      if (h.closed && noExtra) { d.push('平和ツモ（ツモ符なし）'); return { fu: 20, raw: 20, detail: d }; }
      fu += 2; d.push('ツモ 2符');
    } else if (h.closed) { fu += 10; d.push('門前ロン 10符'); }
    var raw = fu;
    fu = Math.ceil(fu / 10) * 10;
    if (fu < 30 && !h.closed) { fu = 30; d.push('喰い平和形 30符に'); }
    return { fu: fu, raw: raw, detail: d };
  }

  /* ---------- 点数計算 ----------
   * a: { han, fu, yakuman, dealer:bool, win:'ron'|'tsumo', honba, kyotaku }, rule */
  function calcPoints(rule, a) {
    var fu = rule.useFu ? a.fu : rule.noFuFixed;
    var han = a.han, base, label = '';
    if (a.yakuman > 0) { base = 8000 * a.yakuman; label = a.yakuman > 1 ? a.yakuman + '倍役満' : '役満'; }
    else if (han >= 13 && rule.kazoe) { base = 8000; label = '数え役満'; }
    else if (han >= 11) { base = 6000; label = '三倍満'; }
    else if (han >= 8) { base = 4000; label = '倍満'; }
    else if (han >= 6) { base = 3000; label = '跳満'; }
    else if (han >= 5) { base = 2000; label = '満貫'; }
    else {
      base = fu * Math.pow(2, han + 2);
      if (base >= 2000 || (rule.kiriage && base >= 1920)) { base = 2000; label = '満貫'; }
    }
    var honba = a.honba || 0, pool = (a.kyotaku || 0) * 1000, r = { base: base, label: label, fu: fu, han: han };
    if (a.win === 'ron') {
      r.ron = ceil100(base * (a.dealer ? 6 : 4)) + honba * 300;
      r.total = r.ron + pool;
    } else if (a.dealer) {
      r.all = ceil100(base * 2) + honba * 100;
      r.total = r.all * (rule.players - 1) + pool;
    } else {
      r.fromDealer = ceil100(base * 2) + honba * 100;
      r.fromChild = ceil100(base) + honba * 100;
      r.total = r.fromDealer + r.fromChild * (rule.players - 2) + pool; // 三麻はツモ損
    }
    return r;
  }

  /* 和了結果を持ち点へ反映。st: { points:[], dealer, honba, kyotaku }, w: { winner, loser(null=ツモ) } */
  function applyWin(st, w, pts) {
    var p = st.points.slice(), n = p.length, gain = 0;
    if (w.loser == null) {
      for (var i = 0; i < n; i++) {
        if (i === w.winner) continue;
        var pay = pts.all != null ? pts.all : (i === st.dealer ? pts.fromDealer : pts.fromChild);
        p[i] -= pay; gain += pay;
      }
    } else { p[w.loser] -= pts.ron; gain = pts.ron; }
    p[w.winner] += gain + st.kyotaku * 1000;
    var renchan = w.winner === st.dealer;
    return { points: p, kyotaku: 0, honba: renchan ? st.honba + 1 : 0, dealer: renchan ? st.dealer : (st.dealer + 1) % n };
  }
  /* 流局：tenpai=[bool]。ノーテン罰符 合計3000点（全員/全員ノーテンは移動なし） */
  function applyDraw(st, tenpai) {
    var p = st.points.slice(), n = p.length, t = tenpai.filter(Boolean).length;
    if (t > 0 && t < n) for (var i = 0; i < n; i++) p[i] += tenpai[i] ? 3000 / t : -3000 / (n - t);
    var renchan = !!tenpai[st.dealer];
    return { points: p, kyotaku: st.kyotaku, honba: st.honba + 1, dealer: renchan ? st.dealer : (st.dealer + 1) % n };
  }

  /* ---------- 半荘の精算 ----------
   * points:[最終持ち点]（席順）, chips:[枚数増減] → 各席の pt・順位・金額 */
  function scoreGame(rule, points, chips) {
    var n = points.length, order = points.map(function (v, i) { return i; });
    order.sort(function (a, b) { return points[b] - points[a] || a - b; }); // 同点は席順上位
    var res = points.map(function () { return {}; }), o = oka(rule);
    order.forEach(function (seat, rank) {
      var pt = (points[seat] - rule.returnPoints) / 1000 + rule.uma[rank] + (rank === 0 ? o : 0);
      res[seat] = { seat: seat, rank: rank + 1, points: points[seat], pt: pt };
    });
    if (rule.rounding === 'round') {
      var others = 0;
      order.slice(1).forEach(function (s) { res[s].pt = Math.round(res[s].pt); others += res[s].pt; });
      res[order[0]].pt = -others;
    } else res.forEach(function (r) { r.pt = Math.round(r.pt * 10) / 10; });
    res.forEach(function (r, i) {
      r.chips = (chips && chips[i]) || 0;
      r.chipYen = r.chips * (rule.chipValue || 0);
      r.yen = Math.round(r.pt * rule.rate) + r.chipYen;
    });
    return res;
  }

  /* ---------- 割り勘 ----------
   * expense: { amount, payerId, participantIds:[] } → { memberId: 増減 }（端数は先頭の参加者から1円ずつ負担） */
  function splitExpense(e) {
    var d = {}, ps = e.participantIds || [], n = ps.length;
    if (!n || !(e.amount > 0)) return d;
    var share = Math.floor(e.amount / n), rem = e.amount - share * n;
    ps.forEach(function (id, i) { d[id] = (d[id] || 0) - share - (i < rem ? 1 : 0); });
    d[e.payerId] = (d[e.payerId] || 0) + e.amount;
    return d;
  }

  /* ---------- 1日の最終精算 ----------
   * session: { memberIds, games:[{rule, seats:[memberId], points, chips}], expenses:[] } */
  function settleSession(session) {
    var b = {};
    session.memberIds.forEach(function (id) { b[id] = { game: 0, chip: 0, expense: 0, total: 0 }; });
    (session.games || []).forEach(function (g) {
      scoreGame(g.rule, g.points, g.chips).forEach(function (r, i) {
        var id = g.seats[i]; if (!b[id]) b[id] = { game: 0, chip: 0, expense: 0, total: 0 };
        b[id].game += r.yen - r.chipYen; b[id].chip += r.chipYen;
      });
    });
    (session.expenses || []).forEach(function (e) {
      var d = splitExpense(e);
      Object.keys(d).forEach(function (id) { if (!b[id]) b[id] = { game: 0, chip: 0, expense: 0, total: 0 }; b[id].expense += d[id]; });
    });
    Object.keys(b).forEach(function (id) { b[id].total = b[id].game + b[id].chip + b[id].expense; });
    return { balances: b, transfers: minTransfers(b) };
  }

  /* 支払いの組み合わせ（最大の支払い側→最大の受け取り側の貪欲法。件数は最大 人数-1） */
  function minTransfers(b) {
    var cr = [], db = [], out = [];
    Object.keys(b).forEach(function (id) {
      var t = Math.round(b[id].total);
      if (t > 0) cr.push({ id: id, v: t }); else if (t < 0) db.push({ id: id, v: -t });
    });
    while (cr.length && db.length) {
      cr.sort(function (x, y) { return y.v - x.v; }); db.sort(function (x, y) { return y.v - x.v; });
      var c = cr[0], d = db[0], v = Math.min(c.v, d.v);
      out.push({ from: d.id, to: c.id, amount: v });
      c.v -= v; d.v -= v;
      if (!c.v) cr.shift(); if (!d.v) db.shift();
    }
    return out;
  }

  /* ---------- 成績集計（全日程・メンバー別） ---------- */
  function memberStats(data) {
    var s = {};
    (data.members || []).forEach(function (m) { s[m.id] = { id: m.id, name: m.name, games: 0, rankSum: 0, ranks: [0, 0, 0, 0], ptSum: 0, yenSum: 0, sessions: 0 }; });
    (data.sessions || []).forEach(function (ss) {
      var st = settleSession(ss);
      Object.keys(st.balances).forEach(function (id) { if (s[id]) { s[id].yenSum += st.balances[id].total; s[id].sessions++; } });
      ss.games.forEach(function (g) {
        scoreGame(g.rule, g.points, g.chips).forEach(function (r, i) {
          var m = s[g.seats[i]]; if (!m) return;
          m.games++; m.rankSum += r.rank; m.ranks[r.rank - 1]++; m.ptSum += r.pt;
        });
      });
    });
    return Object.keys(s).map(function (k) {
      var m = s[k];
      m.avgRank = m.games ? Math.round(m.rankSum / m.games * 100) / 100 : null;
      m.topRate = m.games ? Math.round(m.ranks[0] / m.games * 1000) / 10 : null;
      m.ptSum = Math.round(m.ptSum * 10) / 10;
      return m;
    });
  }

  /* ---------- データ全体 ---------- */
  function emptyData() {
    return { schemaVersion: SCHEMA_VERSION, members: [], rules: [defaultRule(4, 'basic'), defaultRule(3, 'basic')], sessions: [], activeSessionId: null };
  }
  function migrate(d) {
    if (!d || typeof d !== 'object') throw new Error('データ形式が不正です');
    if (!d.schemaVersion) throw new Error('schemaVersion がありません');
    if (d.schemaVersion > SCHEMA_VERSION) throw new Error('新しい版のデータです（schemaVersion ' + d.schemaVersion + '）');
    ['members', 'rules', 'sessions'].forEach(function (k) { if (!Array.isArray(d[k])) throw new Error(k + ' が配列ではありません'); });
    return d;
  }
  function exportData(d) { return JSON.stringify({ app: 'mahjong-seisan', exportedAt: new Date().toISOString(), data: d }, null, 2); }
  function importData(text) { var o = JSON.parse(text); return migrate(o.data || o); }

  var api = {
    SCHEMA_VERSION: SCHEMA_VERSION, STANDARD_YAKU: STANDARD_YAKU, DEFAULT_LOCAL_YAKU: DEFAULT_LOCAL_YAKU,
    uid: uid, clone: clone, defaultRule: defaultRule, oka: oka, validateRule: validateRule, yakuList: yakuList,
    sumHan: sumHan, calcFu: calcFu, calcPoints: calcPoints, applyWin: applyWin, applyDraw: applyDraw,
    scoreGame: scoreGame, splitExpense: splitExpense, settleSession: settleSession, minTransfers: minTransfers,
    memberStats: memberStats, emptyData: emptyData, migrate: migrate, exportData: exportData, importData: importData
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MJCore = api;
})(this);
