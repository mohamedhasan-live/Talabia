/* ExpiryTrack 4.0 — مرفقات المستندات: تخزين هجين (DocumentService / SyncService للملفات)
   ─────────────────────────────────────────────────────────────────────────
   - السحابة (حاوية et-docs الخاصة) هي المصدر الأساسي؛ الروابط موقّعة وقصيرة العمر من دالة doc-files.
   - نسخة محلية مشفّرة (AES-GCM 256) في IndexedDB بمفتاح غير قابل للتصدير: تُفتح دون اتصال.
   - قائمة انتظار رفع: الملف يُحفظ محليًا مشفّرًا أولًا (local_only → upload_pending) ثم يُرفع مع
     إعادة المحاولة؛ لا تُعرض «متزامن» إلا بعد أن يؤكد الخادم وجود الملف (platform_file_finish).
   - SHA-256 لكل ملف: منع التكرار، والتحقق من سلامة الملف بعد التنزيل.
   - الصور الكبيرة تُضغط قبل الرفع (توفير مساحة الخطة المجانية).
   لا تُحذف النسخة المحلية بعد الرفع. */
(function (root) {
  "use strict";
  var DB_NAME = "expirytrack-docs", DB_VER = 1, MAX = 15 * 1024 * 1024;
  var MIMES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"];
  var ctx = null, dbp = null, keyp = null, running = false;

  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      var r = indexedDB.open(DB_NAME, DB_VER);
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains("keys")) d.createObjectStore("keys");
        if (!d.objectStoreNames.contains("files")) d.createObjectStore("files", { keyPath: "id" });     // id = file_id أو local:<n>
        if (!d.objectStoreNames.contains("queue")) d.createObjectStore("queue", { keyPath: "qid" });
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbp;
  }
  function req(r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
  function idbGet(store, key) { return db().then(function (d) { return req(d.transaction(store).objectStore(store).get(key)); }); }
  function idbPut(store, val, key) { return db().then(function (d) { var t = d.transaction(store, "readwrite"); var p = req(key === undefined ? t.objectStore(store).put(val) : t.objectStore(store).put(val, key)); return p; }); }
  function idbDel(store, key) { return db().then(function (d) { return req(d.transaction(store, "readwrite").objectStore(store).delete(key)); }); }
  function idbAll(store) { return db().then(function (d) { return req(d.transaction(store).objectStore(store).getAll()); }); }

  /** مفتاح التشفير المحلي: يُنشأ مرة واحدة، غير قابل للتصدير، ولا يغادر الجهاز. */
  function key() {
    if (keyp) return keyp;
    keyp = idbGet("keys", "aes").then(function (k) {
      if (k) return k;
      return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
        .then(function (nk) { return idbPut("keys", nk, "aes").then(function () { return nk; }); });
    });
    return keyp;
  }
  async function encrypt(buf) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var data = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, await key(), buf);
    return { iv: iv, data: data };
  }
  async function decrypt(rec) { return crypto.subtle.decrypt({ name: "AES-GCM", iv: rec.iv }, await key(), rec.data); }
  async function sha256(buf) {
    var h = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
    return Array.prototype.map.call(h, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
  }

  /** ضغط الصور الكبيرة (> 1.5MB) إلى JPEG بعرض أقصى 2000px. PDF يبقى كما هو. */
  function compressImage(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size <= 1.5 * 1024 * 1024) return Promise.resolve(file);
    return new Promise(function (res) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var s = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) {
          res(b && b.size < file.size ? new File([b], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file);
        }, "image/jpeg", 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); res(file); };
      img.src = url;
    });
  }

  /** يضيف ملفًا لمستند: يُشفَّر ويُحفظ محليًا فورًا، ثم يُرفع في الخلفية. */
  async function attach(documentId, file) {
    if (!file) throw new Error("اختر ملفًا");
    if (MIMES.indexOf(file.type) < 0) throw new Error("نوع الملف غير مسموح — PDF أو صورة فقط");
    file = await compressImage(file);
    if (file.size > MAX) throw new Error("حجم الملف أكبر من 15MB");
    var buf = await file.arrayBuffer();
    var sum = await sha256(buf);
    var enc = await encrypt(buf);
    var qid = "q-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    await idbPut("queue", { qid: qid, document_id: documentId, name: file.name, mime: file.type, size: file.size, sha256: sum,
      iv: enc.iv, data: enc.data, status: "upload_pending", tries: 0, error: "", at: Date.now() });
    processQueue();
    return { qid: qid, sha256: sum };
  }

  async function fnCall(body) {
    var j = await ctx.fn("doc-files", body);
    if (!j || j.ok !== true) throw new Error((j && (j.message || j.code)) || "رفض الخادم");
    return j;
  }

  /** يرفع ما في قائمة الانتظار واحدًا تلو الآخر، مع إعادة المحاولة بمهلة متزايدة. */
  async function processQueue() {
    if (running || !ctx || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
    running = true;
    try {
      var items = (await idbAll("queue")).filter(function (q) { return q.status !== "synced" && (!q.next || q.next <= Date.now()); });
      for (var i = 0; i < items.length; i++) {
        var q = items[i];
        try {
          var b = await ctx.rpc("platform_file_begin", { p_document: q.document_id, p_name: q.name, p_mime: q.mime, p_size: q.size, p_sha256: q.sha256 });
          var f = b.data;
          if (!b.duplicate) {
            var up = await fnCall({ action: "upload", file_id: f.id });
            var plain = await decrypt(q);
            var r = await fetch(up.url, { method: "PUT", body: new Blob([plain], { type: q.mime }), headers: { "content-type": q.mime, "x-upsert": "false" } });
            if (!r.ok) throw new Error("فشل رفع الملف (" + r.status + ")");
            var fin = await ctx.rpc("platform_file_finish", { p_file: f.id, p_ok: true });
            if (!fin.data || fin.data.status !== "synced") throw new Error("لم يؤكد الخادم وصول الملف");
          }
          // النسخة المحلية تبقى (مشفّرة) باسم الملف على الخادم لفتحها دون اتصال
          await idbPut("files", { id: f.id, document_id: q.document_id, name: q.name, mime: q.mime, sha256: q.sha256, iv: q.iv, data: q.data, at: Date.now() });
          await idbDel("queue", q.qid);
          if (ctx.onChange) ctx.onChange();
        } catch (err) {
          q.tries = (q.tries || 0) + 1;
          q.status = q.tries >= 6 ? "failed" : "upload_pending";
          q.error = String(err && err.message || err).slice(0, 160);
          q.next = Date.now() + Math.min(30 * 60000, 15000 * Math.pow(2, q.tries));
          await idbPut("queue", q);
          if (ctx.onChange) ctx.onChange();
        }
      }
    } finally { running = false; }
  }

  /** حالة الملفات المحلية لمستند: المنتظرة في القائمة + المخزّنة محليًا. */
  async function localStatus(documentId) {
    var q = (await idbAll("queue")).filter(function (x) { return x.document_id === documentId; });
    var f = (await idbAll("files")).filter(function (x) { return x.document_id === documentId; });
    return {
      pending: q.map(function (x) { return { qid: x.qid, name: x.name, status: x.status, error: x.error, tries: x.tries }; }),
      cached: f.map(function (x) { return x.id; })
    };
  }

  function save(name, mime, buf) {
    var url = URL.createObjectURL(new Blob([buf], { type: mime }));
    var a = document.createElement("a"); a.href = url; a.download = name || "document";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  /** فتح ملف: من النسخة المحلية المشفّرة إن وُجدت (يعمل دون اتصال)، وإلا تنزيل بالرابط الموقّع
      + التحقق من البصمة + حفظ نسخة محلية مشفّرة. */
  async function open(file) {
    var rec = await idbGet("files", file.id);
    if (rec) return save(rec.name, rec.mime, await decrypt(rec));
    var d = await fnCall({ action: "download", file_id: file.id });
    var r = await fetch(d.url);
    if (!r.ok) throw new Error("تعذّر تنزيل الملف (" + r.status + ")");
    var buf = await r.arrayBuffer();
    if ((await sha256(buf)) !== String(d.sha256 || file.sha256)) throw new Error("الملف تالف أو تغيّر — لم يُفتح");
    var enc = await encrypt(buf);
    await idbPut("files", { id: file.id, document_id: file.document_id, name: d.file_name, mime: d.mime, sha256: d.sha256, iv: enc.iv, data: enc.data, at: Date.now() });
    save(d.file_name, d.mime, buf);
  }

  async function retry(qid) {
    var q = await idbGet("queue", qid); if (!q) return;
    q.status = "upload_pending"; q.tries = 0; q.next = 0; await idbPut("queue", q);
    processQueue();
  }

  root.ETDocStore = {
    init: function (c) {
      ctx = c;
      if (typeof window !== "undefined") {
        window.addEventListener("online", processQueue);
        setInterval(processQueue, 60000);
        setTimeout(processQueue, 5000);
      }
    },
    attach: attach, open: open, retry: retry, localStatus: localStatus, processQueue: processQueue,
    _sha256: sha256, _encrypt: encrypt, _decrypt: decrypt   // للاختبار
  };
})(typeof window !== "undefined" ? window : globalThis);
