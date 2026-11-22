'use strict';
/*
 * Takes a COPY of the expiry tracker's page into this project (src/expiry/) and joins it to Talabia: the host bridge,
 * Talabia's sign-in in place of its own. Run by hand when the page should be refreshed; the build uses the copy.
 * The expiry tracker's own folder is only read, never written.
 *   node tools/import-expiry-page.js ["D:\My Project\Expirytrack System"]
 */
const fs = require('fs'), path = require('path');
const FROM = path.join(process.argv[2] || 'D:\\My Project\\Expirytrack System', 'app');
const TO = path.join(__dirname, '..', 'src', 'expiry');
const HOST = fs.readFileSync(path.join(TO, 'talabia-host.js'), 'utf8');   // kept across a refresh

const skip = new Set(['index.html.bak', 'sw.js', 'manifest.json', 'talabia-host.js']);
fs.readdirSync(TO).forEach((f) => { if (f !== 'talabia-host.js') fs.rmSync(path.join(TO, f), { recursive: true, force: true }); });
(function copy(a, b) {
  fs.mkdirSync(b, { recursive: true });
  for (const e of fs.readdirSync(a, { withFileTypes: true })) {
    if (a === FROM && skip.has(e.name)) continue;
    if (e.isDirectory()) copy(path.join(a, e.name), path.join(b, e.name)); else fs.copyFileSync(path.join(a, e.name), path.join(b, e.name));
  }
})(FROM, TO);
fs.writeFileSync(path.join(TO, 'talabia-host.js'), HOST);

let s = fs.readFileSync(path.join(FROM, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const patch = (a, b, name) => { const n = s.split(a).length - 1; if (n !== 1) { console.error('the page changed, cannot place: ' + name + ' (' + n + ' places)'); process.exit(1); } s = s.replace(a, () => b); };

// the bridge, on top of the web bridge (Excel export and file handling stay as they are)
patch('<script src="web-host.js"></script>', '<script src="web-host.js"></script>\n<script src="talabia-host.js"></script>', 'bridge');
// Talabia's account decides who this is
patch('function resumeSession() {', `function resumeSession() {
    var TI = window.TALABIA_IDENTITY;
    if (TI) {
      if (TI.owner) { currentUser = { id: "owner", name: TI.name || OWNER_NAME, owner: true }; protectedUnlocked = true; return; }
      var tu = liveUsers().find(function (x) { return String(x.email || "").toLowerCase() === TI.email; });
      currentUser = tu ? { id: tu.id, name: tu.name, owner: false } : null; return;
    }`, 'resumeSession');
patch('function gateRequired() {', 'function gateRequired() {\n    if (window.TALABIA_IDENTITY) return false;', 'gateRequired');
patch('function checkSession() {\n    if (!S) return;', 'function checkSession() {\n    if (!S || window.TALABIA_IDENTITY) return;', 'checkSession');
// inside Talabia the header, sign-in and cloud belong to Talabia; the settings that belong to it are hidden
patch('<script src="talabia-host.js"></script>', `<script src="talabia-host.js"></script>
<style id="talabiaEmbed">
#intro,#userChip,#refreshBtn,#themeBtn,#langBtn,#syncChip,#updateBanner,#welcomeLanding,.titles,.mark,.chip-date,#branchSel{display:none!important}
@media (min-width:761px){ div:has(> #refreshBtn){display:none!important} }
</style>`, 'embed style');
// the sections that are Talabia's own now: branches, accounts, storage and sign-in protection, about (document types: in the HR screen's settings)
patch('let setSec = "general";', `if (window.morsadHost && window.morsadHost.kind === "talabia") { const hrMode = /[?&]hr=1/.test(location.search); for (let i = SET_SECS.length - 1; i >= 0; i--) if (hrMode ? SET_SECS[i].k !== "doctypes" : ["org", "admin", "doctypes", "storage", "security", "about"].includes(SET_SECS[i].k)) SET_SECS.splice(i, 1); }
  let setSec = "general";`, 'settings sections');
// staff and documents (the HR screen): their server functions on Talabia's cloud, through the Talabia page
patch('function pfRpc(fn, args) {', `function pfRpc(fn, args) {
    if (window.morsadHost && window.morsadHost.kind === "talabia") {
      return window.morsadHost.rpc(fn, Object.assign({ p_token: null }, args || {})).then(function (j) {
        if (j && j.ok === false) throw sbErr(j.message || PF_ERR[j.code] || ("رفض الخادم الطلب (" + (j.code || "?") + ")"), { code: j.code });
        return j;
      });
    }`, 'pfRpc');
patch('function pfFn(name, body) {', `function pfFn(name, body) {
    if (window.morsadHost && window.morsadHost.kind === "talabia") {
      return window.morsadHost.fn(name, body || {}).then(function (j) {
        if (!j || j.ok === false) throw sbErr((j && (j.message || PF_ERR[j.code])) || "تعذّر الوصول إلى الملف", { code: j && j.code });
        return j;
      });
    }`, 'pfFn');
const talabiaCloud = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cloud.json'), 'utf8')).url.replace(/\/+$/, '');
s = s.replace(/connect-src 'self' https:\/\/[a-z0-9]+\.supabase\.co/, "connect-src 'self' " + talabiaCloud);   // no cloud of its own here: only Talabia's, for the documents' files
fs.writeFileSync(path.join(TO, 'index.html'), s, 'utf8');
console.log('expiry page copied to src/expiry (' + Math.round(s.length / 1024) + ' KB)');
