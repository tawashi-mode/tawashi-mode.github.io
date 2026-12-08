/*
 * 日記アプリ 保存層（DiaryStorage）
 * - 端末内の IndexedDB に保存する。使えない環境では localStorage に切り替える。
 * - 画面側はこのインターフェース（getAll / put / putMany / remove / clear）だけを使う。
 *   ネイティブ版では同じインターフェースを SQLite 等で実装し直せばよい。
 */
(function (root) {
  'use strict';

  var DB_NAME = 'diary-app';
  var DB_VERSION = 1;
  var STORE = 'entries';
  var LS_KEY = 'diary-app.entries.v1';

  function reqToPromise(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function openDb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          var store = db.createObjectStore(STORE, { keyPath: 'id' });
          store.createIndex('date', 'date', { unique: false });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
      req.onblocked = function () { reject(new Error('データベースが他のタブで使用中です')); };
    });
  }

  function IndexedDbStorage(db) { this.db = db; this.kind = 'indexeddb'; }
  IndexedDbStorage.prototype._tx = function (mode, fn) {
    var db = this.db;
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE, mode);
      var store = tx.objectStore(STORE);
      var result;
      Promise.resolve(fn(store)).then(function (r) { result = r; }, reject);
      tx.oncomplete = function () { resolve(result); };
      tx.onerror = function () { reject(tx.error); };
      tx.onabort = function () { reject(tx.error || new Error('保存が中断されました')); };
    });
  };
  IndexedDbStorage.prototype.getAll = function () {
    return this._tx('readonly', function (s) { return reqToPromise(s.getAll()); });
  };
  IndexedDbStorage.prototype.put = function (entry) {
    return this._tx('readwrite', function (s) { s.put(entry); });
  };
  IndexedDbStorage.prototype.putMany = function (entries) {
    return this._tx('readwrite', function (s) { entries.forEach(function (e) { s.put(e); }); });
  };
  IndexedDbStorage.prototype.remove = function (id) {
    return this._tx('readwrite', function (s) { s.delete(id); });
  };
  IndexedDbStorage.prototype.clear = function () {
    return this._tx('readwrite', function (s) { s.clear(); });
  };

  function LocalStorageStorage() { this.kind = 'localstorage'; }
  LocalStorageStorage.prototype._read = function () {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch (e) { return {}; }
  };
  LocalStorageStorage.prototype._write = function (map) {
    localStorage.setItem(LS_KEY, JSON.stringify(map));
  };
  LocalStorageStorage.prototype.getAll = function () {
    var map = this._read();
    return Promise.resolve(Object.keys(map).map(function (k) { return map[k]; }));
  };
  LocalStorageStorage.prototype.put = function (entry) { return this.putMany([entry]); };
  LocalStorageStorage.prototype.putMany = function (entries) {
    var self = this;
    return new Promise(function (resolve) {
      var map = self._read();
      entries.forEach(function (e) { map[e.id] = e; });
      self._write(map);
      resolve();
    });
  };
  LocalStorageStorage.prototype.remove = function (id) {
    var map = this._read();
    delete map[id];
    this._write(map);
    return Promise.resolve();
  };
  LocalStorageStorage.prototype.clear = function () {
    localStorage.removeItem(LS_KEY);
    return Promise.resolve();
  };

  /** 保存先を開く。可能なら永続化（自動削除されにくくする）を依頼する。 */
  function open() {
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(function () {});
    }
    if (typeof indexedDB === 'undefined') return Promise.resolve(new LocalStorageStorage());
    return openDb().then(function (db) { return new IndexedDbStorage(db); }, function () {
      return new LocalStorageStorage();
    });
  }

  root.DiaryStorage = { open: open };
})(self);
