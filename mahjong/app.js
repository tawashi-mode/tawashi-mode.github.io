/* 麻雀精算アプリ 画面（UI）層。計算はすべて core.js（MJCore）に委譲し、ここは表示・入力・保存のみ。 */
(function () {
  'use strict';
  var C = window.MJCore, KEY = 'mahjong-seisan.v1', WINDS = ['東', '南', '西', '北'];
  var D = load();
  var ui = { tab: 'today', ruleEditId: null, histId: null, calcRuleId: null, drawMode: false, tenpai: [], calc: newCalc() };
  var view = document.getElementById('view');

  /* ---------- 保存（端末内 localStorage・JSON） ---------- */
  function load() {
    try { var t = localStorage.getItem(KEY); return t ? C.migrate(JSON.parse(t)) : C.emptyData(); }
    catch (e) { alert('保存データを読み込めませんでした：' + e.message); return C.emptyData(); }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { alert('保存に失敗しました：' + e.message); }
  }

  /* ---------- 小道具 ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function name(id) { var m = D.members.filter(function (x) { return x.id === id; })[0]; return m ? m.name : '(削除済み)'; }
  function rule(id) { return D.rules.filter(function (r) { return r.id === id; })[0] || D.rules[0]; }
  function sess(id) { return D.sessions.filter(function (s) { return s.id === (id || D.activeSessionId); })[0] || null; }
  function yen(v) { v = Math.round(v); return '<span class="' + (v > 0 ? 'plus' : v < 0 ? 'minus' : '') + '">' + (v > 0 ? '+' : '') + v.toLocaleString() + '</span>'; }
  function ptf(v) { return (v > 0 ? '+' : '') + v; }
  function opts(list, sel) { return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(sel) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function newCalc() {
    return { dealer: false, win: 'ron', closed: true, yaku: {}, dora: 0, aka: 0, ura: 0, bonus: 0, fu: 30, fuMode: 'pick',
      build: { melds: [0, 1, 2, 3].map(function () { return { type: 'shuntsu', open: false, yaochu: false }; }), wait: 'ryanmen', pair: 'normal' },
      winner: 0, loser: 1 };
  }
  function addMember(n) {
    n = (n || '').trim(); if (!n) return null;
    var ex = D.members.filter(function (m) { return m.name === n; })[0];
    if (ex) return ex.id;
    var m = { id: C.uid('m'), name: n }; D.members.push(m); return m.id;
  }

  /* ---------- 描画 ---------- */
  function render() {
    document.querySelectorAll('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === ui.tab); });
    view.innerHTML = ({ today: vToday, calc: vCalc, rules: vRules, stats: vStats, data: vData })[ui.tab]();
  }

  /* === 今日 === */
  function vToday() {
    var S = sess();
    if (!S) {
      return '<section><h2>今日の精算を始める</h2>' +
        '<div class="row">日付 <input type="date" id="s-date" value="' + today() + '"></div>' +
        '<div class="row">ルール <select id="s-rule">' + opts(D.rules.map(function (r) { return [r.id, r.name]; })) + '</select></div>' +
        '<h3>参加メンバー（4人超でも可・対局ごとに着席者を選択）</h3><div>' +
        (D.members.map(function (m) { return '<label><input type="checkbox" class="s-mem" value="' + m.id + '"> ' + esc(m.name) + '</label>'; }).join('') || '<span class="note">まだメンバーがいません</span>') +
        '</div><div class="row"><input id="new-member" placeholder="名前を追加"><button data-act="addMember">追加</button></div>' +
        '<button class="pri" data-act="startSession">開始</button></section>';
    }
    var R = rule(S.ruleId);
    var h = '<section><h2>' + esc(S.date) + ' の精算</h2><div class="note">ルール：' + esc(R.name) + '／メンバー：' +
      S.memberIds.map(name).map(esc).join('、') + '</div>' +
      '<div class="row">ルール変更 <select data-ch="sessRule">' + opts(D.rules.map(function (r) { return [r.id, r.name]; }), S.ruleId) + '</select>' +
      '<input id="add-sess-member" placeholder="メンバー追加"><button data-act="addSessMember">追加</button></div></section>';
    h += vLive(S, R) + vGames(S) + vExpenses(S) + vSettle(S, true);
    return h;
  }

  function vLive(S, R) {
    var L = S.live;
    if (!L) {
      return '<section><h2>半荘を始める</h2>' + WINDS.slice(0, R.players).map(function (w, i) {
        return '<div class="row">' + w + '家（起家=東） <select class="seat">' + opts(S.memberIds.map(function (id) { return [id, name(id)]; }), S.memberIds[i]) + '</select></div>';
      }).join('') + '<button class="pri" data-act="startGame">開始</button><div class="note">開始後、持ち点の欄は直接修正できます（終局結果だけ入力する使い方も可）。</div></section>';
    }
    var sum = L.points.reduce(function (a, b) { return a + b; }, 0) + L.kyotaku * 1000, expect = L.rule.startPoints * L.seats.length;
    var h = '<section><h2>対局中（' + WINDS[0] + '家起家）</h2><div class="note">' + L.honba + '本場／供託 ' + L.kyotaku + '本</div><div class="pts">';
    L.seats.forEach(function (id, i) {
      var wind = WINDS[(i - L.dealer + L.seats.length) % L.seats.length];
      h += '<div class="pt' + (i === L.dealer ? ' dealer' : '') + '"><div><b>' + esc(name(id)) + '</b> ' + wind + (i === L.dealer ? '（親）' : '') + '</div>' +
        '<input type="number" step="100" data-ch="livePt" data-i="' + i + '" value="' + L.points[i] + '">' +
        '<div class="row" style="justify-content:center"><button data-act="riichi" data-i="' + i + '">リーチ</button>' +
        (ui.drawMode ? '<button class="tg' + (ui.tenpai[i] ? ' on' : '') + '" data-act="tenpai" data-i="' + i + '">聴牌</button>' : '') + '</div>' +
        '<div>チップ <input type="number" data-ch="liveChip" data-i="' + i + '" value="' + L.chips[i] + '"></div></div>';
    });
    h += '</div>';
    if (sum !== expect) h += '<div class="warn">持ち点合計（供託含む）が ' + sum + ' 点で、原点合計 ' + expect + ' 点と一致しません。</div>';
    if (R.chipValue && L.chips.reduce(function (a, b) { return a + b; }, 0) !== 0) h += '<div class="warn">チップ増減の合計が0になっていません。</div>';
    h += '<div class="row"><button class="pri" data-act="goCalc">和了を入力</button>' +
      (ui.drawMode ? '<button class="pri" data-act="drawOk">流局を確定</button><button data-act="drawCancel">やめる</button>' : '<button data-act="drawStart">流局</button>') +
      '<button data-act="undo"' + (L.history.length ? '' : ' disabled') + '>1手戻す</button></div>' +
      '<div class="row"><button class="pri" data-act="finishGame">終局して記録</button><button class="danger" data-act="abortGame">中止</button></div>' +
      '<div class="note">終局時に残った供託はトップに加算します。</div></section>';
    return h;
  }

  function vGames(S) {
    if (!S.games.length) return '';
    return '<section><h2>対局結果（' + S.games.length + '半荘）</h2>' + S.games.map(function (g, gi) {
      var res = C.scoreGame(g.rule, g.points, g.chips).slice().sort(function (a, b) { return a.rank - b.rank; });
      return '<h3>第' + (gi + 1) + '半荘 <button class="danger" data-act="delGame" data-i="' + gi + '">削除</button></h3><table><tr><th>順位</th><th>持ち点</th><th>pt</th><th>金額</th></tr>' +
        res.map(function (r) { return '<tr><td>' + r.rank + '位 ' + esc(name(g.seats[r.seat])) + '</td><td>' + r.points.toLocaleString() + '</td><td>' + ptf(r.pt) + '</td><td>' + yen(r.yen) + '</td></tr>'; }).join('') + '</table>';
    }).join('') + '</section>';
  }

  function vExpenses(S) {
    var mem = S.memberIds.map(function (id) { return [id, name(id)]; });
    var h = '<section><h2>場代・食事代など（立替・割り勘）</h2>' +
      '<div class="row"><select id="e-cat">' + opts([['食事代', '食事代'], ['場代', '場代'], ['飲み物', '飲み物'], ['その他', 'その他']]) + '</select>' +
      '<input id="e-title" placeholder="メモ（任意）"><input type="number" id="e-amount" placeholder="金額"></div>' +
      '<div class="row">立て替えた人 <select id="e-payer">' + opts(mem) + '</select></div><div>割る人：' +
      S.memberIds.map(function (id) { return '<label><input type="checkbox" class="e-p" value="' + id + '" checked> ' + esc(name(id)) + '</label>'; }).join('') +
      '</div><button class="pri" data-act="addExpense">追加</button>';
    if (S.expenses.length) h += '<table><tr><th>内容</th><th>金額</th><th>立替</th><th>人数</th><th></th></tr>' + S.expenses.map(function (e, i) {
      return '<tr><td>' + esc(e.category + (e.title ? '：' + e.title : '')) + '</td><td>' + e.amount.toLocaleString() + '</td><td>' + esc(name(e.payerId)) + '</td><td>' + e.participantIds.length + '</td><td><button class="danger" data-act="delExpense" data-i="' + i + '">×</button></td></tr>';
    }).join('') + '</table><div class="note">端数（1円未満の割り切れない分）は、割る人の先頭から1円ずつ負担します。</div>';
    return h + '</section>';
  }

  function vSettle(S, active) {
    var st = C.settleSession(S), ids = Object.keys(st.balances);
    var h = '<section><h2>最終精算</h2><table><tr><th>メンバー</th><th>対局</th><th>チップ</th><th>立替・割り勘</th><th>合計</th></tr>' +
      ids.map(function (id) { var b = st.balances[id]; return '<tr><td>' + esc(name(id)) + '</td><td>' + yen(b.game) + '</td><td>' + yen(b.chip) + '</td><td>' + yen(b.expense) + '</td><td class="big">' + yen(b.total) + '</td></tr>'; }).join('') +
      '</table><h3>支払い（誰が誰へ）</h3>' +
      (st.transfers.length ? st.transfers.map(function (t) { return '<div class="big">' + esc(name(t.from)) + ' → ' + esc(name(t.to)) + '　' + t.amount.toLocaleString() + '円</div>'; }).join('') : '<div class="note">支払いはありません</div>') +
      '<div class="note">対局金額は ウマ（順位点）・オカ・素点 を合算し、レートで換算しています。</div>' +
      '<div class="row"><button class="pri" data-act="shareImg" data-id="' + S.id + '">精算結果を画像で共有</button>' +
      (active ? '<button data-act="endSession">今日を終了（履歴へ）</button>' : '<button data-act="resume" data-id="' + S.id + '">この日を再開</button><button class="danger" data-act="delSession" data-id="' + S.id + '">この日を削除</button>') +
      '</div></section>';
    return h;
  }

  /* === 点数計算 === */
  function calcCtx() {
    var S = sess(), L = S && S.live;
    var R = L ? L.rule : rule(ui.calcRuleId || D.rules[0].id);
    return { S: S, L: L, R: R };
  }
  function vCalc() {
    var x = calcCtx(), R = x.R, L = x.L, c = ui.calc;
    if (L) c.dealer = c.winner === L.dealer;
    var h = '<section>';
    if (L) {
      var seatOpts = L.seats.map(function (id, i) { return [i, name(id)]; });
      h += '<h2>対局中の和了</h2><div class="row">和了者 <select data-ch="cWinner">' + opts(seatOpts, c.winner) + '</select>' +
        (c.win === 'ron' ? '放銃者 <select data-ch="cLoser">' + opts(seatOpts.filter(function (o) { return o[0] !== c.winner; }), c.loser) + '</select>' : '') + '</div>';
    } else {
      h += '<h2>点数計算</h2><div class="row">ルール <select data-ch="cRule">' + opts(D.rules.map(function (r) { return [r.id, r.name]; }), R.id) + '</select></div>' +
        '<div class="row"><button class="tg' + (c.dealer ? ' on' : '') + '" data-act="cSet" data-k="dealer" data-v="1">親</button><button class="tg' + (!c.dealer ? ' on' : '') + '" data-act="cSet" data-k="dealer" data-v="">子</button></div>';
    }
    h += '<div class="row"><button class="tg' + (c.win === 'ron' ? ' on' : '') + '" data-act="cSet" data-k="win" data-v="ron">ロン</button><button class="tg' + (c.win === 'tsumo' ? ' on' : '') + '" data-act="cSet" data-k="win" data-v="tsumo">ツモ</button>' +
      '　<button class="tg' + (c.closed ? ' on' : '') + '" data-act="cSet" data-k="closed" data-v="1">門前</button><button class="tg' + (!c.closed ? ' on' : '') + '" data-act="cSet" data-k="closed" data-v="">鳴きあり</button>' +
      '　<button data-act="cReset">クリア</button></div>';
    h += '<h3>役（タップで選択・翻数は自動集計）</h3>';
    var list = C.yakuList(R);
    [['通常役', list.filter(function (y) { return !y.yakuman && y.standard; })], ['役満', list.filter(function (y) { return y.yakuman && y.standard; })], ['ローカル役', list.filter(function (y) { return !y.standard; })]].forEach(function (g) {
      if (!g[1].length) return;
      h += '<div class="note">' + g[0] + '</div><div class="grid">' + g[1].map(function (y) {
        var lab = y.yakuman ? (y.yakuman > 1 ? y.yakuman + '倍' : '役満') : (c.closed ? y.han : (y.open || '門前のみ')) + (c.closed || y.open ? '翻' : '');
        return '<button class="tg yk' + (c.yaku[y.id] ? ' on' : '') + '" data-act="yk" data-id="' + y.id + '">' + esc(y.name) + '<small>' + lab + '</small></button>';
      }).join('') + '</div>';
    });
    if (R.mode !== 'custom') h += '<div class="note">基本ルールのため標準役のみ表示。ローカル役はルール画面で「カスタム」にすると使えます。</div>';
    var counters = [['dora', 'ドラ'], ['ura', '裏ドラ']];
    if (R.akaDora) counters.splice(1, 0, ['aka', '赤ドラ']);
    if (R.bonusTile === 'north') counters.push(['bonus', '抜き北']);
    if (R.bonusTile === 'flower') counters.push(['bonus', '花牌']);
    h += '<h3>ドラ</h3><div class="row">' + counters.map(function (k) {
      return '<span>' + k[1] + ' <button data-act="cnt" data-k="' + k[0] + '" data-v="-1">−</button><b>' + c[k[0]] + '</b><button data-act="cnt" data-k="' + k[0] + '" data-v="1">＋</button></span>';
    }).join('　') + '</div>';
    if (R.bonusTile !== 'none') h += '<div class="note">抜いた' + (R.bonusTile === 'north' ? '北' : '花牌（春夏秋冬）') + 'の枚数は1枚1翻のドラとして加算します。</div>';

    var fu = c.fu, fuInfo = null;
    if (R.useFu) {
      h += '<h3>符</h3><div class="row"><button class="tg' + (c.fuMode === 'pick' ? ' on' : '') + '" data-act="cSet" data-k="fuMode" data-v="pick">符を選ぶ</button><button class="tg' + (c.fuMode === 'build' ? ' on' : '') + '" data-act="cSet" data-k="fuMode" data-v="build">手の構成から算出</button></div>';
      if (c.yaku.chiitoi) { fu = 25; h += '<div class="note">七対子：25符固定</div>'; }
      else if (c.fuMode === 'pick') {
        h += '<div class="grid">' + [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110].map(function (f) { return '<button class="tg' + (c.fu === f ? ' on' : '') + '" data-act="cSet" data-k="fu" data-v="' + f + '">' + f + '符</button>'; }).join('') + '</div>';
      } else {
        var b = c.build;
        h += b.melds.map(function (m, i) {
          return '<div class="meld">面子' + (i + 1) + '：' + [['shuntsu', '順子'], ['koutsu', '刻子'], ['kantsu', '槓子']].map(function (t) { return '<button class="tg' + (m.type === t[0] ? ' on' : '') + '" data-act="meld" data-i="' + i + '" data-k="type" data-v="' + t[0] + '">' + t[1] + '</button>'; }).join('') +
            (m.type !== 'shuntsu' ? '<button class="tg' + (m.open ? ' on' : '') + '" data-act="meld" data-i="' + i + '" data-k="open">明（鳴き・ロン牌で完成）</button><button class="tg' + (m.yaochu ? ' on' : '') + '" data-act="meld" data-i="' + i + '" data-k="yaochu">么九牌</button>' : '') + '</div>';
        }).join('') +
          '<div class="row">待ち ' + [['ryanmen', '両面'], ['shanpon', 'シャンポン'], ['kanchan', '嵌張'], ['penchan', '辺張'], ['tanki', '単騎']].map(function (t) { return '<button class="tg' + (b.wait === t[0] ? ' on' : '') + '" data-act="bSet" data-k="wait" data-v="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
          '<div class="row">雀頭 ' + [['normal', '数牌・客風'], ['yakuhai', '役牌'], ['double', '連風牌']].map(function (t) { return '<button class="tg' + (b.pair === t[0] ? ' on' : '') + '" data-act="bSet" data-k="pair" data-v="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>';
        fuInfo = C.calcFu({ win: c.win, closed: c.closed, chiitoi: false, melds: b.melds, wait: b.wait, pair: b.pair });
        fu = fuInfo.fu;
        h += '<div class="note">' + fuInfo.detail.map(esc).join('／') + '（計' + fuInfo.raw + '符→' + fuInfo.fu + '符）</div>';
      }
    } else h += '<div class="note">符計算なし：' + R.noFuFixed + '符固定で計算します。</div>';

    var sel = { yakuIds: Object.keys(c.yaku).filter(function (k) { return c.yaku[k]; }), closed: c.closed, dora: c.dora, aka: c.aka, ura: c.ura, bonus: c.bonus };
    var hs = C.sumHan(R, sel);
    var p = C.calcPoints(R, { han: hs.han, fu: fu, yakuman: hs.yakuman, dealer: c.dealer, win: c.win, honba: L ? L.honba : 0, kyotaku: L ? L.kyotaku : 0 });
    h += '</section><section><h2>結果</h2><div class="big">' + (hs.yakuman ? '' : hs.han + '翻' + (R.useFu ? ' ' + p.fu + '符' : '') + ' ') + (p.label || '') + '</div>' +
      '<div>' + (c.win === 'ron' ? 'ロン ' + p.ron.toLocaleString() + '点' : (p.all != null ? p.all.toLocaleString() + '点オール' : '子 ' + p.fromChild.toLocaleString() + '点／親 ' + p.fromDealer.toLocaleString() + '点')) +
      (L && (L.honba || L.kyotaku) ? '（' + L.honba + '本場・供託' + L.kyotaku + '本込み 計' + p.total.toLocaleString() + '点）' : '') + '</div>' +
      '<div class="note">' + hs.names.map(esc).join('、') + (hs.dora ? '、ドラ類 ' + hs.dora + '翻' : '') + '</div>' +
      hs.warnings.map(function (w) { return '<div class="warn">' + esc(w) + '</div>'; }).join('') +
      (R.players === 3 && c.win === 'tsumo' ? '<div class="note">三麻のツモはツモ損（北家分なし）で計算しています。</div>' : '');
    if (L) h += '<button class="pri" data-act="applyWin"' + (hs.han || hs.yakuman ? '' : ' disabled') + '>持ち点に反映</button>';
    return h + '</section>';
  }

  /* === ルール === */
  function vRules() {
    var h = '<section><h2>ルールのプリセット</h2><table>' + D.rules.map(function (r) {
      return '<tr><td>' + esc(r.name) + ' <span class="note">' + (r.mode === 'custom' ? 'カスタム' : '基本') + '・' + r.players + '人</span></td><td>' +
        '<button data-act="editRule" data-id="' + r.id + '">編集</button><button data-act="dupRule" data-id="' + r.id + '">複製</button><button class="danger" data-act="delRule" data-id="' + r.id + '">削除</button></td></tr>';
    }).join('') + '</table><div class="row">新規：<button data-act="newRule" data-p="4" data-m="basic">基本ルール4人</button><button data-act="newRule" data-p="3" data-m="basic">基本ルール3人</button>' +
      '<button data-act="newRule" data-p="4" data-m="custom">カスタム4人</button><button data-act="newRule" data-p="3" data-m="custom">カスタム3人</button></div>' +
      '<div class="note">記録済みの半荘には開始時点のルールが保存されるため、ここで変更しても過去の結果は変わりません。</div></section>';
    var R = D.rules.filter(function (r) { return r.id === ui.ruleEditId; })[0];
    if (!R) return h;
    function num(k, label, step) { return '<label>' + label + ' <input type="number" step="' + (step || 1) + '" data-ch="rule" data-k="' + k + '" value="' + R[k] + '"></label>'; }
    function chk(k, label) { return '<label><input type="checkbox" data-ch="rule" data-k="' + k + '"' + (R[k] ? ' checked' : '') + '> ' + label + '</label>'; }
    var err = C.validateRule(R);
    h += '<section><h2>ルール編集</h2><div class="row"><label>名前 <input data-ch="rule" data-k="name" value="' + esc(R.name) + '"></label></div>' +
      '<div class="row">種類 <button class="tg' + (R.mode === 'basic' ? ' on' : '') + '" data-act="ruleMode" data-v="basic">基本ルール</button><button class="tg' + (R.mode === 'custom' ? ' on' : '') + '" data-act="ruleMode" data-v="custom">カスタム</button></div>' +
      '<div class="row">人数 <button class="tg' + (R.players === 4 ? ' on' : '') + '" data-act="rulePlayers" data-v="4">4人</button><button class="tg' + (R.players === 3 ? ' on' : '') + '" data-act="rulePlayers" data-v="3">3人</button></div>' +
      '<div class="row">' + num('startPoints', '持ち点（配給原点）', 1000) + num('returnPoints', '返し', 1000) + '<span class="note">オカ ' + C.oka(R) + 'pt（トップへ）</span></div>' +
      '<div class="row">順位点（ウマ） ' + R.uma.map(function (u, i) { return (i + 1) + '位 <input type="number" data-ch="uma" data-i="' + i + '" value="' + u + '">'; }).join(' ') + '</div>' +
      '<div class="row">' + num('rate', '1000点あたりの金額（ポイント）', 10) + num('chipValue', 'チップ1枚', 10) +
      '<label>pt端数 <select data-ch="rule" data-k="rounding">' + opts([['none', '小数のまま'], ['round', '整数に四捨五入（差はトップで調整）']], R.rounding) + '</select></label></div>' +
      '<div class="row">' + chk('useFu', '符計算あり') + num('noFuFixed', '符計算なし時の固定符', 10) + chk('kiriage', '切り上げ満貫') + chk('kazoe', '数え役満') + chk('akaDora', '赤ドラ') + '</div>' +
      '<div class="row">ボーナス牌（抜きドラ） <select data-ch="rule" data-k="bonusTile">' + opts([['none', 'なし'], ['north', '北抜き（三麻）'], ['flower', '花牌（春夏秋冬）']], R.bonusTile) + '</select></div>' +
      err.map(function (e) { return '<div class="warn">' + esc(e) + '</div>'; }).join('');
    if (R.mode === 'custom') {
      h += '<h3>ローカル役（追加・名前と翻数の編集・有効／無効）</h3><table class="lyt"><tr><th>役名</th><th>門前翻</th><th>鳴き翻</th><th>役満</th><th>有効</th><th></th></tr>' +
        R.localYaku.map(function (y, i) {
          return '<tr><td><input data-ch="ly" data-i="' + i + '" data-k="name" value="' + esc(y.name) + '"></td>' +
            '<td><input type="number" data-ch="ly" data-i="' + i + '" data-k="han" value="' + y.han + '"></td>' +
            '<td><input type="number" data-ch="ly" data-i="' + i + '" data-k="open" value="' + y.open + '"></td>' +
            '<td><input type="checkbox" data-ch="ly" data-i="' + i + '" data-k="yakuman"' + (y.yakuman ? ' checked' : '') + '></td>' +
            '<td><button class="tg' + (y.enabled ? ' on' : '') + '" data-act="lyToggle" data-i="' + i + '">' + (y.enabled ? '有効' : '無効') + '</button></td>' +
            '<td><button class="danger" data-act="lyDel" data-i="' + i + '">×</button></td></tr>';
        }).join('') + '</table><button data-act="lyAdd">ローカル役を追加</button><div class="note">鳴き翻を0にすると門前限定。役満にチェックすると翻数は無視され役満扱い。</div>';
    } else h += '<div class="note">基本ルールでは標準役のみをタップ選択できます。ローカル役を使う場合は「カスタム」に切り替えてください。</div>';
    return h + '</section>';
  }

  /* === 成績 === */
  function vStats() {
    var st = C.memberStats(D).filter(function (m) { return m.games || m.sessions; }).sort(function (a, b) { return b.yenSum - a.yenSum; });
    var h = '<section><h2>メンバー別成績（全期間）</h2>' + (st.length ? '<table><tr><th>名前</th><th>半荘</th><th>平均順位</th><th>トップ率</th><th>累計pt</th><th>累計収支</th></tr>' +
      st.map(function (m) { return '<tr><td>' + esc(m.name) + '</td><td>' + m.games + '</td><td>' + (m.avgRank == null ? '-' : m.avgRank) + '</td><td>' + (m.topRate == null ? '-' : m.topRate + '%') + '</td><td>' + ptf(m.ptSum) + '</td><td>' + yen(m.yenSum) + '</td></tr>'; }).join('') + '</table><div class="note">累計収支は対局・チップ・割り勘を含む最終精算の合計です。</div>' : '<div class="note">記録がありません</div>') + '</section>';
    h += '<section><h2>履歴</h2>' + (D.sessions.slice().reverse().map(function (s) {
      return '<div class="row"><button data-act="hist" data-id="' + s.id + '">' + esc(s.date) + '（' + s.games.length + '半荘・' + s.memberIds.length + '人）' + (s.id === D.activeSessionId ? ' 進行中' : '') + '</button></div>';
    }).join('') || '<div class="note">なし</div>') + '</section>';
    var S = ui.histId && sess(ui.histId);
    if (S) h += vGames(S) + vSettle(S, S.id === D.activeSessionId);
    return h;
  }

  /* === データ === */
  function vData() {
    return '<section><h2>書き出し・読み込み（バックアップ／移行用 JSON）</h2><button class="pri" data-act="export">全データを書き出す</button>' +
      '<div class="row">読み込み（現在のデータを置き換え）<input type="file" accept="application/json,.json" id="imp"></div>' +
      '<div class="note">データはこの端末のブラウザ内（localStorage）にのみ保存されます。ブラウザのデータ削除で消えるため、定期的に書き出してください。</div></section>' +
      '<section><h2>メンバー名の変更</h2>' + D.members.map(function (m) { return '<div class="row"><input data-ch="memberName" data-id="' + m.id + '" value="' + esc(m.name) + '"></div>'; }).join('') + '</section>' +
      '<section><h2>初期化</h2><button class="danger" data-act="resetAll">全データを消去</button></section>';
  }

  /* ---------- 画像共有 ---------- */
  function shareImage(S) {
    var st = C.settleSession(S), lines = [['麻雀精算 ' + S.date, 30, '#1f5f3f'], [S.games.length + '半荘', 20, '#666'], ['', 12]];
    Object.keys(st.balances).forEach(function (id) {
      var b = st.balances[id], t = Math.round(b.total);
      lines.push([name(id) + '　' + (t > 0 ? '+' : '') + t.toLocaleString() + '円（対局' + Math.round(b.game + b.chip).toLocaleString() + '／割り勘' + Math.round(b.expense).toLocaleString() + '）', 22, t < 0 ? '#c62828' : '#1565c0']);
    });
    lines.push(['', 12], ['支払い', 24, '#222']);
    st.transfers.forEach(function (t) { lines.push([name(t.from) + ' → ' + name(t.to) + '　' + t.amount.toLocaleString() + '円', 24, '#222']); });
    if (!st.transfers.length) lines.push(['支払いなし', 22, '#666']);
    var W = 800, H = 40 + lines.reduce(function (a, l) { return a + l[1] * 1.6; }, 0) + 30;
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var g = cv.getContext('2d'); g.fillStyle = '#fffdf6'; g.fillRect(0, 0, W, H);
    var y = 40;
    lines.forEach(function (l) { g.font = (l[1] >= 24 ? 'bold ' : '') + l[1] + 'px sans-serif'; g.fillStyle = l[2] || '#222'; y += l[1] * 1.6; g.fillText(l[0], 30, y - l[1] * 0.4); });
    cv.toBlob(function (blob) {
      var fn = 'mahjong-' + S.date + '.png', file = typeof File === 'function' ? new File([blob], fn, { type: 'image/png' }) : null;
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file], title: '麻雀精算 ' + S.date }).catch(function () {});
      else download(blob, fn);
    }, 'image/png');
  }
  function download(blob, fn) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fn;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ---------- 操作 ---------- */
  function snap(L) { L.history.push(JSON.stringify({ points: L.points, dealer: L.dealer, honba: L.honba, kyotaku: L.kyotaku })); if (L.history.length > 50) L.history.shift(); }
  var A = {
    addMember: function () { var id = addMember($('new-member').value); if (id) { save(); render(); } },
    startSession: function () {
      var ids = [].map.call(document.querySelectorAll('.s-mem:checked'), function (e) { return e.value; });
      var R = rule($('s-rule').value);
      if (ids.length < R.players) return alert('メンバーを' + R.players + '人以上選んでください');
      var S = { id: C.uid('s'), date: $('s-date').value || today(), ruleId: R.id, memberIds: ids, games: [], expenses: [], live: null };
      D.sessions.push(S); D.activeSessionId = S.id; save(); render();
    },
    addSessMember: function () { var S = sess(), id = addMember($('add-sess-member').value); if (id && S.memberIds.indexOf(id) < 0) S.memberIds.push(id); save(); render(); },
    startGame: function () {
      var S = sess(), R = rule(S.ruleId), err = C.validateRule(R);
      if (err.length) return alert('ルールに問題があります：' + err.join('、'));
      var seats = [].map.call(document.querySelectorAll('.seat'), function (e) { return e.value; });
      if (new Set(seats).size !== seats.length) return alert('同じ人が複数の席にいます');
      S.live = { rule: C.clone(R), seats: seats, points: seats.map(function () { return R.startPoints; }), chips: seats.map(function () { return 0; }), dealer: 0, honba: 0, kyotaku: 0, history: [] };
      ui.calc = newCalc(); save(); render();
    },
    riichi: function (d) { var L = sess().live; snap(L); L.points[+d.i] -= 1000; L.kyotaku++; save(); render(); },
    drawStart: function () { ui.drawMode = true; ui.tenpai = []; render(); },
    drawCancel: function () { ui.drawMode = false; render(); },
    tenpai: function (d) { ui.tenpai[+d.i] = !ui.tenpai[+d.i]; render(); },
    drawOk: function () {
      var L = sess().live; snap(L);
      var t = L.seats.map(function (_, i) { return !!ui.tenpai[i]; }), r = C.applyDraw(L, t);
      L.points = r.points; L.honba = r.honba; L.dealer = r.dealer; L.kyotaku = r.kyotaku; ui.drawMode = false; save(); render();
    },
    undo: function () { var L = sess().live, s = L.history.pop(); if (!s) return; s = JSON.parse(s); L.points = s.points; L.dealer = s.dealer; L.honba = s.honba; L.kyotaku = s.kyotaku; save(); render(); },
    goCalc: function () { var L = sess().live; ui.calc = newCalc(); ui.calc.winner = 0; ui.calc.loser = 1; ui.calc.dealer = L.dealer === 0; ui.tab = 'calc'; render(); },
    finishGame: function () {
      var S = sess(), L = S.live;
      if (!confirm('この半荘を記録しますか？')) return;
      var pts = L.points.slice();
      if (L.kyotaku) { var top = 0; pts.forEach(function (v, i) { if (v > pts[top]) top = i; }); pts[top] += L.kyotaku * 1000; }
      S.games.push({ id: C.uid('g'), at: new Date().toISOString(), rule: L.rule, seats: L.seats, points: pts, chips: L.chips.slice() });
      S.live = null; save(); render();
    },
    abortGame: function () { if (confirm('対局中のデータを破棄しますか？')) { sess().live = null; save(); render(); } },
    delGame: function (d) { if (confirm('この半荘を削除しますか？')) { sess(ui.tab === 'stats' ? ui.histId : null).games.splice(+d.i, 1); save(); render(); } },
    addExpense: function () {
      var S = sess(), amt = Math.round(+$('e-amount').value);
      var ps = [].map.call(document.querySelectorAll('.e-p:checked'), function (e) { return e.value; });
      if (!(amt > 0)) return alert('金額を入力してください');
      if (!ps.length) return alert('割る人を選んでください');
      S.expenses.push({ id: C.uid('e'), category: $('e-cat').value, title: $('e-title').value.trim(), amount: amt, payerId: $('e-payer').value, participantIds: ps });
      save(); render();
    },
    delExpense: function (d) { sess().expenses.splice(+d.i, 1); save(); render(); },
    shareImg: function (d) { shareImage(sess(d.id)); },
    endSession: function () { if (sess().live) return alert('対局中の半荘を記録または中止してください'); if (confirm('今日の精算を終了して履歴に移しますか？')) { D.activeSessionId = null; save(); render(); } },
    resume: function (d) { D.activeSessionId = d.id; ui.tab = 'today'; save(); render(); },
    delSession: function (d) { if (confirm('この日の記録をすべて削除しますか？')) { D.sessions = D.sessions.filter(function (s) { return s.id !== d.id; }); ui.histId = null; save(); render(); } },
    hist: function (d) { ui.histId = d.id; render(); },
    cSet: function (d) { var c = ui.calc; c[d.k] = d.k === 'fu' ? +d.v : (d.k === 'dealer' || d.k === 'closed') ? !!d.v : d.v; render(); },
    cReset: function () { var w = ui.calc.winner, l = ui.calc.loser; ui.calc = newCalc(); ui.calc.winner = w; ui.calc.loser = l; render(); },
    yk: function (d) { ui.calc.yaku[d.id] = !ui.calc.yaku[d.id]; render(); },
    cnt: function (d) { var c = ui.calc; c[d.k] = Math.max(0, c[d.k] + (+d.v)); render(); },
    meld: function (d) { var m = ui.calc.build.melds[+d.i]; if (d.k === 'type') m.type = d.v; else m[d.k] = !m[d.k]; render(); },
    bSet: function (d) { ui.calc.build[d.k] = d.v; render(); },
    applyWin: function () {
      var x = calcCtx(), L = x.L, c = ui.calc;
      if (c.win === 'ron' && c.loser === c.winner) return alert('放銃者を選んでください');
      var sel = { yakuIds: Object.keys(c.yaku).filter(function (k) { return c.yaku[k]; }), closed: c.closed, dora: c.dora, aka: c.aka, ura: c.ura, bonus: c.bonus };
      var hs = C.sumHan(L.rule, sel), fu = c.yaku.chiitoi ? 25 : (c.fuMode === 'build' ? C.calcFu({ win: c.win, closed: c.closed, melds: c.build.melds, wait: c.build.wait, pair: c.build.pair }).fu : c.fu);
      var p = C.calcPoints(L.rule, { han: hs.han, fu: fu, yakuman: hs.yakuman, dealer: c.winner === L.dealer, win: c.win, honba: L.honba, kyotaku: L.kyotaku });
      snap(L);
      var r = C.applyWin(L, { winner: c.winner, loser: c.win === 'ron' ? c.loser : null }, p);
      L.points = r.points; L.honba = r.honba; L.dealer = r.dealer; L.kyotaku = r.kyotaku;
      save(); ui.tab = 'today'; render();
    },
    newRule: function (d) { var r = C.defaultRule(+d.p, d.m); D.rules.push(r); ui.ruleEditId = r.id; save(); render(); },
    editRule: function (d) { ui.ruleEditId = d.id; render(); },
    dupRule: function (d) { var r = C.clone(rule(d.id)); r.id = C.uid('rule'); r.name += '（コピー）'; D.rules.push(r); ui.ruleEditId = r.id; save(); render(); },
    delRule: function (d) {
      if (D.rules.length <= 1) return alert('ルールは最低1つ必要です');
      if (D.sessions.some(function (s) { return s.ruleId === d.id && s.id === D.activeSessionId; })) return alert('進行中の日で使用中のルールです');
      if (confirm('このルールを削除しますか？')) { D.rules = D.rules.filter(function (r) { return r.id !== d.id; }); save(); render(); }
    },
    ruleMode: function (d) { var R = rule(ui.ruleEditId); R.mode = d.v; if (d.v === 'custom' && !R.localYaku.length) R.localYaku = C.clone(C.DEFAULT_LOCAL_YAKU); save(); render(); },
    rulePlayers: function (d) {
      var R = rule(ui.ruleEditId), n = +d.v; if (R.players === n) return;
      var def = C.defaultRule(n, R.mode);
      ['players', 'startPoints', 'returnPoints', 'uma', 'bonusTile'].forEach(function (k) { R[k] = def[k]; });
      save(); render();
    },
    lyAdd: function () { rule(ui.ruleEditId).localYaku.push({ id: C.uid('ly'), name: '新しい役', han: 1, open: 1, yakuman: 0, enabled: true }); save(); render(); },
    lyDel: function (d) { if (confirm('このローカル役を削除しますか？')) { rule(ui.ruleEditId).localYaku.splice(+d.i, 1); save(); render(); } },
    lyToggle: function (d) { var y = rule(ui.ruleEditId).localYaku[+d.i]; y.enabled = !y.enabled; save(); render(); },
    export: function () { var t = new Date(); download(new Blob([C.exportData(D)], { type: 'application/json' }), 'mahjong-seisan-' + today() + '-' + t.getHours() + t.getMinutes() + '.json'); },
    resetAll: function () { if (confirm('全データを消去します。元に戻せません。よろしいですか？') && confirm('本当に消去しますか？（書き出し済みか確認してください）')) { D = C.emptyData(); ui.histId = null; ui.ruleEditId = null; save(); render(); } }
  };

  var CH = {
    sessRule: function (el) { sess().ruleId = el.value; },
    livePt: function (el) { var L = sess().live; snap(L); L.points[+el.dataset.i] = Math.round(+el.value || 0); },
    liveChip: function (el) { sess().live.chips[+el.dataset.i] = Math.round(+el.value || 0); },
    cWinner: function (el) { var c = ui.calc; c.winner = +el.value; if (c.loser === c.winner) c.loser = (c.winner + 1) % calcCtx().L.seats.length; },
    cLoser: function (el) { ui.calc.loser = +el.value; },
    cRule: function (el) { ui.calcRuleId = el.value; ui.calc.yaku = {}; },
    rule: function (el) {
      var R = rule(ui.ruleEditId), k = el.dataset.k;
      R[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value || 0 : el.value;
    },
    uma: function (el) { rule(ui.ruleEditId).uma[+el.dataset.i] = +el.value || 0; },
    ly: function (el) {
      var y = rule(ui.ruleEditId).localYaku[+el.dataset.i], k = el.dataset.k;
      if (k === 'yakuman') y.yakuman = el.checked ? 1 : 0; else if (k === 'name') y.name = el.value; else y[k] = Math.max(0, Math.round(+el.value || 0));
    },
    memberName: function (el) { var m = D.members.filter(function (x) { return x.id === el.dataset.id; })[0]; if (m && el.value.trim()) m.name = el.value.trim(); }
  };

  document.getElementById('tabs').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { ui.tab = b.dataset.tab; render(); } });
  view.addEventListener('click', function (e) { var b = e.target.closest('[data-act]'); if (b && !b.disabled && A[b.dataset.act]) A[b.dataset.act](b.dataset, b); });
  view.addEventListener('change', function (e) {
    var el = e.target;
    if (el.id === 'imp' && el.files[0]) {
      var fr = new FileReader();
      fr.onload = function () {
        try { var nd = C.importData(fr.result); if (confirm('現在のデータを読み込んだデータで置き換えますか？')) { D = nd; save(); render(); } }
        catch (err) { alert('読み込めませんでした：' + err.message); }
      };
      fr.readAsText(el.files[0]); return;
    }
    if (el.dataset.ch && CH[el.dataset.ch]) { CH[el.dataset.ch](el); save(); if (['sessRule', 'cRule', 'cWinner', 'cLoser'].indexOf(el.dataset.ch) >= 0) render(); }
  });
  render();
})();
