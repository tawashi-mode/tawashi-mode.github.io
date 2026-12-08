# 日記アプリ 仕様書（データ構造・ロジック）

- 版：1（スキーマ version 1）／作成：2026-12-08 くろ（制作部）
- 対象：PWA版（`diary-app/`）。ネイティブ版（iOS/iPadOS/macOS）へ作り直す際の正本として使う。
- 実装の対応：中核ロジック＝`core.js`（DOM・保存先に依存しない）、保存層＝`storage.js`、画面＝`app.js`。

## 1. 構成（層の分け方）

| 層 | ファイル | 役割 | ネイティブ版での置き換え |
|---|---|---|---|
| 中核ロジック | core.js | 日付処理・エントリ生成/更新・並べ替え・検索・書き出し・取り込み解析・マージ | Swift等で同じ関数を移植（本書2〜6章どおり） |
| 保存層 | storage.js | `getAll / put / putMany / remove / clear` の5操作だけを提供 | SQLite / Core Data / SwiftData 等で同じ5操作を実装 |
| 画面 | app.js, index.html, style.css | 表示と操作受付のみ。データ処理は中核ロジックを呼ぶ | SwiftUI 等で作り直し |

画面は「中核ロジックの関数を呼ぶ → 結果を保存層へ渡す → 再描画」の流れだけを持つ。

## 2. データ構造（スキーマ）

### 2.1 Entry（日記1件）

| 項目 | 型 | 必須 | 内容 |
|---|---|---|---|
| id | string | ○ | 一意ID。UUID v4（`crypto.randomUUID`）。取り込み元のIDは保持 |
| date | string | ○ | 日記の日付 `YYYY-MM-DD`（端末ローカルの暦日。時刻・タイムゾーンなし） |
| title | string | ○ | タイトル。空文字可 |
| body | string | ○ | 本文（プレーンテキスト、改行 `\n`）。空文字可 |
| tags | string[] | ○ | タグ。前後空白除去・重複除去済み。空配列可 |
| createdAt | string | ○ | 作成日時 ISO 8601（UTC, 例 `2026-12-08T03:15:00.000Z`） |
| updatedAt | string | ○ | 最終更新日時 ISO 8601（UTC） |
| source | string | ○ | 作成経路：`app` / `import-csv` / `import-text` / `import-json` / `import` |

- 1日に複数件を持てる（date は一意ではない）。
- title と body が両方空のエントリは保存しない。
- 保存先では id を主キー、date に索引を張る。

### 2.2 書き出しファイル（バックアップ・端末間移行の標準形式）

ファイル名：`diary-export-YYYY-MM-DD-HHMM.json`（UTF-8, JSON）

```json
{
  "format": "diary-app-export",
  "version": 1,
  "exportedAt": "2026-12-08T03:15:00.000Z",
  "entryCount": 2,
  "entries": [
    { "id": "…", "date": "2026-12-07", "title": "", "body": "…", "tags": [], "createdAt": "…", "updatedAt": "…", "source": "app" }
  ]
}
```

- `entries` は日付の古い順（同日は作成の古い順）。
- `version` がアプリの対応版より大きいファイルは読み込みを拒否する（エラー表示）。
- 形式を変えるときは `version` を上げ、古い版からの変換処理を追加する（読み込みは下位互換を保つ）。

### 2.3 CSV書き出し（他アプリ・表計算向け、補助）

UTF-8（BOM付き）、改行 CRLF、全項目を `"` で囲む。列順：`date,title,body,tags,createdAt,updatedAt,id`（tags は空白区切り）。
このCSVは本アプリで再取り込みできる（id は引き継がれない。重複は6章の規則で除外）。

## 3. 日付の規則

- 「今日」は端末ローカル時刻の暦日。
- 日付の加減算は暦日で行う（UTC基準の計算で、夏時間の影響を受けない）。
- 取り込み時に読める日付表記（先頭一致・全角数字可）：
  - `2026-12-08` `2026/12/8` `2026.12.08` `2026年12月8日` `20261208`
  - 後ろに続く曜日 `(火)` `（火）` `火曜日` `Tue`、時刻 `09:30` `T09:30:00Z` 等は無視
- 年が先頭でない表記（`12/08/2026` 等）は月日の順が判別できないため **未対応**。現行アプリの書き出し形式を確認してから対応を判断する。
- 存在しない日付（2月30日など）は不正として扱う。

## 4. 主な操作（中核ロジックの関数）

| 関数 | 入力 → 出力 | 規則 |
|---|---|---|
| createEntry(fields, now) | {date,title,body,tags,source} → Entry | 新しい id、createdAt=updatedAt=now。date 不正時は今日 |
| updateEntry(entry, changes, now) | → 新しい Entry | 元は変更しない。updatedAt=now。date 不正は例外 |
| normalizeEntry(raw, now) | 任意オブジェクト → Entry | 日付必須（読めなければ例外）。id 無ければ採番。日時不正は now |
| sortEntries(list) | → list | date 降順 → createdAt 降順 → id 降順 |
| entriesForDate(list, date) | → list | その日のエントリを作成の古い順 |
| searchEntries(list, q) | → list | q を空白で分割し、全語を含むもの（日付・タイトル・本文・タグ対象、大小文字無視） |
| groupByMonth(list) | → [{month:'YYYY-MM', entries}] | 新しい月が先 |
| buildExport / serializeExport | list → 2.2の形式 | |
| serializeCsv | list → 2.3の形式 | |
| parseImport(text, {fileName, fallbackDate}) | → {kind, entries, warnings} | 5章。保存はしない |
| mergeEntries(existing, incoming) | → {entries, added, updated, skipped, toSave} | 6章。保存はしない |

編集画面は入力後0.7秒で自動保存し、画面切り替え・アプリが裏に回ったときにも保存する。

## 5. 取り込み（parseImport）

### 5.1 形式の判定（上から順に）

1. 先頭の BOM を除去。空なら0件。
2. 拡張子 `.json`、または中身が `{` `[` で始まる → JSON
3. 拡張子 `.tsv` → タブ区切り、`.csv` → 区切り文字を自動判定（1行目で `タブ` `,` `;` の最多）
4. 拡張子で決まらず、1行目が区切りデータで「日付」列の見出しを含む → CSV
5. それ以外 → テキスト

### 5.2 JSON

- `format: "diary-app-export"` → 本アプリのバックアップ。各要素を normalizeEntry（id・日時・source を保持）。
- 配列、または `entries` 配列を持つオブジェクト → 他形式。各要素のキーを5.3の見出し別名で対応付けて normalizeEntry。
- 読めない要素は警告に記録してスキップ。

### 5.3 CSV / TSV

- RFC 4180 準拠（`"` 囲み、`""` エスケープ、囲み内の改行可）。空行は無視。
- 見出し行の列名を次の別名で対応付ける（小文字化・空白/`_`/`-`/`.` 除去・全角→半角の後に一致判定）：

| 項目 | 別名 |
|---|---|
| date | date, 日付, 日時, day, created, createdat, creationdate, entrydate, 作成日, 作成日時, 年月日, 記録日, datetime, timestamp |
| title | title, タイトル, 件名, 見出し, subject, heading |
| body | body, 本文, content, contents, text, entry, 内容, note, notes, メモ, 日記, diary, description, markdown |
| tags | tags, tag, タグ, labels, label, ラベル |

- 見出しに date が無い場合：1行目で日付として読める最初の列を日付とし、1行目からデータとして扱う（警告を出す）。
- body 列が無い場合：日付・タイトル・タグ以外の空でない列を改行でつないで本文にする（見出しがあれば `列名：値`）。
- 日付が読めない行、タイトル・本文とも空の行はスキップし、行番号付きで警告。
- タグは `, 、 ; ； # ＃ 空白` で分割。

### 5.4 テキスト / Markdown

- 行頭（`#`〜`######`、`■□●○◆◇▼▽【[` は無視）が日付の行を「日付行」とし、次の日付行までをその日の本文とする。
- 日付行の残り（曜日・時刻・区切り記号を除く）が60文字以内ならタイトル、61文字以上なら本文の一部として扱う（本文中の日付で誤って区切らないため）。
- 本文の先頭・末尾の空行と区切り線（`---` `===` `***` 等の3文字以上）は除去。
- 最初の日付行より前の文章は取り込まない（警告）。日付行が1つも無い場合は全体を1件とし、日付は fallbackDate（未指定なら今日）。

## 6. マージ（mergeEntries）

取り込み候補を1件ずつ判定する：

1. 既存に同じ id がある：取り込み側の updatedAt が新しければ置き換え（updated）、そうでなければ除外（skipped）。
2. id が違っても「日付＋タイトル（前後空白除去）＋本文（連続空白を1つに）」が既存または先に取り込んだ候補と一致：重複として除外（skipped）。
3. それ以外：追加（added）。

- 削除は伝わらない（片方の端末で消した日記は、もう片方の書き出しを取り込むと復活する）。
- 画面では解析結果（件数・先頭5件・警告）を見せ、利用者が「取り込む」を押したときだけ `toSave` を保存する。

## 7. 端末間の移行・同期の考え方

- PWA版はデータを端末内（IndexedDB）にのみ保存する。サーバー・クラウドへの送信は一切しない。
- 端末間で揃えるには「書き出し（JSON）→ ファイルを移す（AirDrop・ファイルApp等）→ 取り込み」。6章の規則で何度取り込んでも重複しない。
- ネイティブ版で自動同期（iCloud等）を入れる場合も、Entry の id と updatedAt による「新しい方を採用」の規則をそのまま使える。削除の同期が必要なら、削除済み印（`deletedAt`）を追加して version を 2 に上げる。

## 8. 保存層インターフェース

| 操作 | 内容 |
|---|---|
| getAll() | 全 Entry を返す（順不同） |
| put(entry) | id をキーに追加または上書き |
| putMany(entries) | まとめて追加/上書き（1トランザクション） |
| remove(id) | 1件削除 |
| clear() | 全件削除 |

PWA版：IndexedDB（DB名 `diary-app`、ストア `entries`、keyPath `id`、索引 `date`）。使えない環境では localStorage（キー `diary-app.entries.v1`、`{id: Entry}` の JSON）へ切り替える。起動時に `navigator.storage.persist()` で永続化を依頼する。
