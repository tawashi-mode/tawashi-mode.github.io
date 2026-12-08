# 麻雀精算アプリ 仕様書（データ構造・ロジック）

版：schemaVersion 1（2026-12-08 初版・制作部 くろ）
ネイティブ版を作り直すときは、本書と `core.js`（純粋関数のみ・UI非依存）をそのまま移植元にしてください。

## 1. 構成

| ファイル | 役割 |
|---|---|
| `core.js` | 中核ロジック（役一覧・翻集計・符計算・点数計算・半荘精算・割り勘・最終精算・成績集計・JSON入出力）。DOM／保存処理には依存しない。Node でも読み込める |
| `app.js` | 画面（UI）層。表示・入力・端末内保存（localStorage）・画像共有だけを担当し、計算はすべて `MJCore` を呼ぶ |
| `index.html` / `style.css` | 画面 |
| `manifest.webmanifest` / `sw.js` / `icon.svg` | PWA（ホーム画面追加・オフライン起動） |
| `tests/core.test.js` | 中核ロジックの検算（`node tests/core.test.js`） |

使っている技術は HTML / CSS / JavaScript（ES5〜ES2015 程度）、localStorage、Service Worker、Canvas、Web Share API（使えない環境ではダウンロードで代替）。外部ライブラリと通信はありません。

## 2. データ構造（保存キー `mahjong-seisan.v1`、JSON）

```jsonc
{
  "schemaVersion": 1,
  "members":  [ { "id": "m_xxx", "name": "Aさん" } ],
  "rules":    [ Rule ],
  "sessions": [ Session ],
  "activeSessionId": "s_xxx" | null      // 進行中の日
}
```

### Rule（ルールのプリセット）
| キー | 型 | 説明 |
|---|---|---|
| id, name | string | |
| mode | "basic" \| "custom" | basic＝標準役のみ選択可。custom＝標準役＋有効なローカル役 |
| players | 3 \| 4 | |
| startPoints / returnPoints | number | 配給原点／返し。オカ＝(返し−原点)×人数÷1000 pt をトップへ |
| uma | number[人数] | 順位点（1位から。単位 pt＝1000点） |
| rate | number | 1pt（1000点）あたりの金額。100・50 など自由 |
| chipValue | number | チップ1枚の金額 |
| rounding | "none" \| "round" | none＝pt を小数1桁、round＝2位以下を整数に四捨五入しトップで合計0に調整 |
| useFu | boolean | 符計算あり／なし |
| noFuFixed | number | 符計算なしの固定符（既定30） |
| kiriage / kazoe / akaDora | boolean | 切り上げ満貫／数え役満／赤ドラ |
| bonusTile | "none" \| "north" \| "flower" | ボーナス牌（抜きドラ）。north は三麻のみ有効 |
| localYaku | LocalYaku[] | custom で使用 |

LocalYaku：`{ id, name, han(門前翻), open(鳴き翻・0=門前限定), yakuman(0/1以上=役満倍数), openOk?(役満の鳴き可), enabled }`
標準役（`STANDARD_YAKU`）は同じ形で core.js に定数として定義（保存はしない）。

### Session（1日分）
```jsonc
{ "id", "date": "YYYY-MM-DD", "ruleId", "memberIds": [],
  "games": [ { "id", "at": ISO8601, "rule": Rule(開始時点のコピー), "seats": [memberId(起家から)], "points": [最終持ち点], "chips": [枚数増減] } ],
  "expenses": [ { "id", "category": "食事代|場代|飲み物|その他", "title", "amount": 円(整数), "payerId", "participantIds": [] } ],
  "live": null | { "rule", "seats", "points", "chips", "dealer": 席番号, "honba", "kyotaku", "history": [直前状態のJSON文字列] } }
```
半荘にはルールのコピーを持たせるため、後でルールを編集・削除しても過去の結果は変わりません。

### 書き出し形式
`{ "app": "mahjong-seisan", "exportedAt": ISO8601, "data": <上記全体> }`。読み込み時は `migrate()` で schemaVersion を検査（新しい版は拒否）。

## 3. ロジック

### 3.1 翻集計 `sumHan(rule, sel)`
- 選べる役＝`yakuList(rule)`（basic は標準役のみ、custom は標準役＋enabled のローカル役）。
- 門前なら han、鳴きなら open を加算。open=0 の役は鳴きでは無効（警告）。
- 役満を1つでも含めば役満倍数の合計で計算し、通常役とドラは無視。
- ドラ合計＝ドラ＋赤（akaDora時）＋裏＋ボーナス牌枚数（bonusTile が none 以外の時。北・花とも1枚1翻）。
- 役の翻が0なら「役がありません」警告（ドラのみ和了不可）。

### 3.2 符計算 `calcFu(hand)`（符計算ありの補助）
副底20／門前ロン+10／ツモ+2（平和形の門前ツモは20符のまま）／刻子 明2・暗4、槓子 明8・暗16、么九牌は2倍／嵌張・辺張・単騎+2／雀頭 役牌+2・連風+4。10符単位に切り上げ。鳴きで20符になる場合は30符。七対子は25符固定。
ロン牌で完成したシャンポン刻子は「明」として入力する（UI に注記）。

### 3.3 点数 `calcPoints(rule, a)`
基本点＝符×2^(翻+2)。満貫2000（5翻、または基本点2000以上。切り上げ満貫有効時は1920以上）／跳満3000（6–7翻）／倍満4000（8–10翻）／三倍満6000（11–12翻）／数え役満8000（13翻〜、kazoe時）／役満8000×倍数。
- ロン：子 基本点×4、親 ×6（100点単位切り上げ）＋300×本場
- ツモ：親 各自 基本点×2、子 親から×2・子から×1（各100点切り上げ）＋各100×本場
- 三麻のツモは「ツモ損」（いない北家分を誰も払わない）
- 供託×1000点は和了者へ
- 符計算なしは rule.noFuFixed を符として使う

### 3.4 対局の進行 `applyWin` / `applyDraw`
和了：支払いを反映し、親の和了なら連荘（本場+1）、子の和了なら親流れ・本場0・供託0。
流局：ノーテン罰符 合計3000点（聴牌者で等分受取・ノーテン者で等分支払い。全員聴牌／全員ノーテンは移動なし）。本場+1、親聴牌なら連荘。リーチは1000点を供託へ。終局記録時に残った供託はトップへ加算。

### 3.5 半荘の精算 `scoreGame(rule, points, chips)`
順位は持ち点降順（同点は起家に近い席が上位）。pt＝(持ち点−返し)÷1000＋ウマ[順位]＋(1位のみ)オカ。金額＝round(pt×rate)＋チップ枚数×chipValue。

### 3.6 割り勘 `splitExpense(e)`
1人分＝floor(金額÷人数)。割り切れない端数は participantIds の先頭から1円ずつ追加負担。立替者に金額全額を加算。

### 3.7 最終精算 `settleSession(session)`
メンバー別に 対局（ウマ・オカ・素点・レート換算）＋チップ＋立替・割り勘 を合算 → `minTransfers` で「誰が誰へいくら」を算出（最大の支払い側と最大の受け取り側を順に相殺する貪欲法。件数は最大 人数−1）。

### 3.8 成績 `memberStats(data)`
全セッションから メンバー別の 半荘数・平均順位・順位分布・トップ率・累計pt・累計収支（最終精算合計）を集計。

## 4. 移植時の注意
- 保存は端末内 localStorage（容量の目安は数MB）。ネイティブでは同じ JSON をファイル／DBへ保存すれば互換。
- 画像共有は Canvas で描画した PNG を Web Share API（files）で共有、非対応時はダウンロード。
