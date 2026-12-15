// Online save. A copy of the save is kept in a Firebase (Firestore) database so that clearing the browser's
// storage does not lose it. There is no login: each save is filed under a secret recovery code, and whoever
// holds the code can load the save. Plain web requests are used, so no Firebase library is needed.
//
// To switch this on, fill in the two values below from the Firebase console (Project settings > Your apps).
// They are public identifiers, not passwords: access is controlled by the database rules in README.md.
const CFG = { apiKey: 'AIzaSyAQKOSJ9hQCRTHWO8A63tRUyRmPdaNEKkc', projectId: 'skywars-cdfb1' };

// Local testing only: ?cloudtest on a development address switches the feature on with placeholder values.
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.search.includes('cloudtest')) Object.assign(CFG, { apiKey: 'test', projectId: 'test' });

const KEY = 'skywars-cloud';
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alikes (0/O, 1/I/L)
const GAP = 20000; // at most one upload every 20 seconds
const DOCS = () => 'https://firestore.googleapis.com/v1/projects/' + CFG.projectId + '/databases/(default)/documents/saves/';

let st = { code: '', rt: '', g: false }; // recovery code, the sign-in token that lets this browser talk to the database, and whether a Google account is linked
try { const k = JSON.parse(localStorage.getItem(KEY)); if (k && typeof k.code === 'string') st = { code: k.code, rt: String(k.rt || ''), g: !!k.g }; } catch (e) { /* none yet */ }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* storage blocked */ } };

let token = '', tokenUntil = 0, docId = '', docFor = '', pending = null, timer = 0, lastUp = 0, busy = false, status = '', onStatus = () => {};
const say = (s) => { status = s; onStatus(s); };

export const tidy = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const pretty = (c) => (c.match(/.{1,4}/g) || []).join('-');
const valid = (c) => c.length === 16 && [...c].every((ch) => ALPHA.includes(ch));
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => ALPHA[b % ALPHA.length]).join('');

// The database files a save under a scrambled form of the code, so the code itself is never stored there.
async function idFor(code) {
  if (docFor === code) return docId;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('skywars-save:' + code));
  docId = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  docFor = code;
  return docId;
}
// An anonymous sign-in: it identifies nobody, it only shows the database that the request comes from the game.
async function getToken() {
  if (token && Date.now() < tokenUntil) return token;
  if (st.rt) {
    try {
      const r = await fetch('https://securetoken.googleapis.com/v1/token?key=' + CFG.apiKey, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(st.rt) });
      if (r.ok) { const j = await r.json(); token = j.id_token; st.rt = j.refresh_token || st.rt; tokenUntil = Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60000; keep(); return token; }
    } catch (e) { /* fall through to a fresh sign-in */ }
  }
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + CFG.apiKey, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }) });
  if (!r.ok) throw new Error('sign-in ' + r.status);
  const j = await r.json();
  token = j.idToken; st.rt = j.refreshToken || ''; tokenUntil = Date.now() + (Number(j.expiresIn) || 3600) * 1000 - 60000;
  keep();
  return token;
}
async function call(method, code, body, keepalive) {
  const [id, tk] = [await idFor(code), await getToken()];
  return fetch(DOCS() + id, { method, keepalive: !!keepalive, headers: { Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
}
// Returns { data, ts } for a code, or null when nothing is filed under it.
async function fetchSave(code) {
  const r = await call('GET', code);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('read ' + r.status);
  const f = (await r.json()).fields || {};
  if (!f.data || typeof f.data.stringValue !== 'string') return null;
  return { data: f.data.stringValue, ts: Number(f.updated && f.updated.integerValue) || 0 };
}
async function upload(keepalive) {
  if (!pending || busy) return;
  const job = pending;
  pending = null; busy = true;
  try {
    const r = await call('PATCH', st.code, { fields: { data: { stringValue: job.json }, updated: { integerValue: String(job.ts) } } }, keepalive);
    if (!r.ok) throw new Error('write ' + r.status);
    lastUp = Date.now();
    say('Saved online at ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.');
  } catch (e) {
    if (!pending) pending = job; // keep it for the next try
    say('Could not reach the online save. Your progress is safe on this device and will be sent later.');
  }
  busy = false;
  if (pending) plan();
}
function plan() {
  clearTimeout(timer);
  timer = setTimeout(() => upload(false), Math.max(1500, GAP - (Date.now() - lastUp)));
}

// ---- Google sign-in (optional). A Google account can be linked to a recovery code, so signing in finds the save
// without typing the code. Only the account's internal id is used, as the name of a small record holding the code;
// no name, email or picture is read or stored. Google's own sign-in library is loaded from Google only when asked for.
const SDK = 'https://www.gstatic.com/firebasejs/12.6.0/';
const LINKS = () => 'https://firestore.googleapis.com/v1/projects/' + CFG.projectId + '/databases/(default)/documents/links/';
let sdk = null;
const loadSdk = () => sdk || (sdk = Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js')]).catch((e) => { sdk = null; throw e; }));
// Sign-in is set up ahead of the tap (see warm): iPhone and iPad only allow the Google window to open in the
// same instant as the tap, so nothing may be awaited between the two.
let gready = null, gprep = null;
const prep = () => gprep || (gprep = loadSdk().then(([A, U]) => {
  const app = A.initializeApp({ apiKey: CFG.apiKey, authDomain: CFG.projectId + '.firebaseapp.com', projectId: CFG.projectId }, 'skywars-link');
  const auth = U.initializeAuth(app, { persistence: U.inMemoryPersistence, popupRedirectResolver: U.browserPopupRedirectResolver }); // nothing about the Google account is kept on the device
  return (gready = { U, auth });
}).catch((e) => { gprep = null; throw e; }));
async function googleUser() {
  try {
    const open = (r) => r.U.signInWithPopup(r.auth, new r.U.GoogleAuthProvider());
    const p = gready ? open(gready) : prep().then(open); // ready: the window opens with the tap itself
    const cred = await p;
    const tk = await cred.user.getIdToken(), uid = cred.user.uid;
    await gready.U.signOut(gready.auth);
    return { uid, tk };
  } catch (e) {
    const c = (e && e.code) || '';
    throw new Error(c.includes('popup-closed') || c.includes('cancelled') ? 'cancel' : c.includes('popup-blocked') ? 'blocked' : c.includes('unauthorized-domain') ? 'domain' : c.includes('operation-not-allowed') ? 'off' : 'google');
  }
}
const linkCall = (method, g, body) => fetch(LINKS() + g.uid, { method, headers: { Authorization: 'Bearer ' + g.tk, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });

export const cloud = {
  get linked() { return !!st.g; },
  // Fetch Google's library ahead of the tap, so the sign-in window opens straight away.
  warm() { if (this.enabled) prep().catch(() => {}); },
  // Tie this save's recovery code to a Google account, or return the save that account already has. Throws 'nocode', 'cancel', 'blocked', 'domain', 'off', 'google' or 'net'.
  async linkGoogle() {
    if (!valid(st.code)) throw new Error('nocode');
    const g = await googleUser();
    let r;
    // The account may already hold a save from another device: that one wins, and is handed back to be loaded here.
    try { r = await linkCall('GET', g); } catch (e) { throw new Error('net'); }
    if (r.ok) {
      const f = (await r.json()).fields || {}, code = tidy(f.code && f.code.stringValue);
      if (valid(code) && code !== st.code) {
        let got;
        try { got = await fetchSave(code); } catch (e) { throw new Error('net'); }
        if (got) {
          clearTimeout(timer); pending = null;
          st.code = code; st.g = true; keep();
          return got;
        }
      }
    } else if (r.status !== 404) throw new Error('net');
    try { r = await linkCall('PATCH', g, { fields: { code: { stringValue: st.code } } }); } catch (e) { throw new Error('net'); }
    if (!r.ok) throw new Error('net');
    st.g = true; keep();
    return null;
  },
  // Sign in with Google and load the save linked to that account. Throws as above, or 'nolink' / 'none'.
  async restoreGoogle() {
    const g = await googleUser();
    let r;
    try { r = await linkCall('GET', g); } catch (e) { throw new Error('net'); }
    if (r.status === 404) throw new Error('nolink');
    if (!r.ok) throw new Error('net');
    const f = (await r.json()).fields || {}, code = tidy(f.code && f.code.stringValue);
    if (!valid(code)) throw new Error('nolink');
    let got;
    try { got = await fetchSave(code); } catch (e) { throw new Error('net'); }
    if (!got) throw new Error('none');
    clearTimeout(timer); pending = null;
    st.code = code; st.g = true; keep();
    return got;
  },
  enabled: !!(CFG.apiKey && CFG.projectId && window.crypto && crypto.subtle && window.fetch),
  get code() { return st.code; },
  get status() { return status; },
  set onStatus(fn) { onStatus = fn; },
  // Queue the latest save for upload. The first call makes this player's recovery code. Returns true when it did.
  queue(json, ts) {
    if (!this.enabled || json.length > 60000) return false;
    let fresh = false;
    if (!valid(st.code)) { st.code = newCode(); keep(); fresh = true; }
    pending = { json, ts };
    plan();
    return fresh;
  },
  // The page is being hidden or closed: send what is waiting now.
  flush() { if (this.enabled && pending && !busy) { clearTimeout(timer); upload(true); } },
  // At start-up: the online copy for this browser's own code, if there is one.
  async latest() {
    if (!this.enabled || !valid(st.code)) return null;
    try { return await fetchSave(st.code); } catch (e) { say('Could not reach the online save just now.'); return null; }
  },
  // Load the save filed under a code someone typed in. Throws 'bad', 'none' or a network error.
  async restore(typed) {
    const code = tidy(typed);
    if (!valid(code)) throw new Error('bad');
    const got = await fetchSave(code);
    if (!got) throw new Error('none');
    clearTimeout(timer); pending = null;
    st.code = code; keep();
    return got;
  },
  // Deliberately delete the online copy and forget the code.
  async erase() {
    clearTimeout(timer); pending = null;
    const code = st.code;
    st.code = ''; st.g = false; keep();
    if (!this.enabled || !valid(code)) return;
    try { await Promise.race([call('DELETE', code), new Promise((r) => setTimeout(r, 4000))]); } catch (e) { /* offline: the local save is still erased */ }
  },
};
