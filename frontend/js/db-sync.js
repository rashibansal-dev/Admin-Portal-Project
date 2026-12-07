/* PostgreSQL persistence for the complete single-file UI (index.html).
 *
 * index.html keeps all of its data in in-memory collections (POLICIES,
 * ENTITIES, ENDS, CLAIMS, ...). This script, loaded after it:
 *   - signs in against the real API (users table) instead of the demo list,
 *   - loads every collection from PostgreSQL after sign-in (on the first
 *     run it seeds the database with the UI's built-in demo data),
 *   - watches the collections and saves any change back to PostgreSQL.
 * The screens and their logic in index.html are unchanged.
 */
(function () {
  'use strict';

  const API_BASE = localStorage.getItem('apiBase') || 'http://localhost:8001';
  const TOKEN_KEY = 'ui_token';
  const USER_KEY = 'ui_user';

  // name -> [getter, setter]. Arrays declared with const are refilled in place.
  const refill = (arr, v) => { arr.length = 0; arr.push(...v); };
  const COLLECTIONS = {
    POLICIES:      [() => POLICIES,      (v) => refill(POLICIES, v)],
    PRISKS:        [() => PRISKS,        (v) => { PRISKS = v; }],
    PMEMBERS:      [() => PMEMBERS,      (v) => { PMEMBERS = v; }],
    PINSTALL:      [() => PINSTALL,      (v) => { PINSTALL = v; }],
    ENTITIES:      [() => ENTITIES,      (v) => { ENTITIES = v; }],
    POLDOCS:       [() => POLDOCS,       (v) => { POLDOCS = v; }],
    POLFOLDERS:    [() => POLFOLDERS,    (v) => { POLFOLDERS = v; }],
    POLCOMPLAINTS: [() => POLCOMPLAINTS, (v) => { POLCOMPLAINTS = v; }],
    POLINVOICES:   [() => POLINVOICES,   (v) => { POLINVOICES = v; }],
    ENDS:          [() => ENDS,          (v) => { ENDS = v; }],
    DOCS:          [() => DOCS,          (v) => { DOCS = v; }],
    ENDFOLDERS:    [() => ENDFOLDERS,    (v) => { ENDFOLDERS = v; }],
    CLAIMS:        [() => CLAIMS,        (v) => { CLAIMS = v; }],
    CLAIMDOCS:     [() => CLAIMDOCS,     (v) => { CLAIMDOCS = v; }],
    CLAIMFOLDERS:  [() => CLAIMFOLDERS,  (v) => { CLAIMFOLDERS = v; }],
    ENTITYDOCS:    [() => ENTITYDOCS,    (v) => { ENTITYDOCS = v; }],
    ENTITYFOLDERS: [() => ENTITYFOLDERS, (v) => { ENTITYFOLDERS = v; }],
    ALERTS:        [() => ALERTS,        (v) => { ALERTS = v; }],
  };

  // ID counters: [getter, setter, collection whose max id it must stay above]
  const COUNTERS = {
    seq:            [() => seq,            (v) => { seq = v; },            'ENDS'],
    entSeq:         [() => entSeq,         (v) => { entSeq = v; },         'ENTITIES'],
    pmemSeq:        [() => pmemSeq,        (v) => { pmemSeq = v; },        'PMEMBERS'],
    polDocSeq:      [() => polDocSeq,      (v) => { polDocSeq = v; },      'POLDOCS'],
    polFolderSeq:   [() => polFolderSeq,   (v) => { polFolderSeq = v; },   'POLFOLDERS'],
    polCompSeq:     [() => polCompSeq,     (v) => { polCompSeq = v; },     'POLCOMPLAINTS'],
    polInvSeq:      [() => polInvSeq,      (v) => { polInvSeq = v; },      'POLINVOICES'],
    docSeq:         [() => docSeq,         (v) => { docSeq = v; },         'DOCS'],
    folderSeq:      [() => folderSeq,      (v) => { folderSeq = v; },      'ENDFOLDERS'],
    claimSeq:       [() => claimSeq,       (v) => { claimSeq = v; },       'CLAIMS'],
    claimDocSeq:    [() => claimDocSeq,    (v) => { claimDocSeq = v; },    'CLAIMDOCS'],
    claimFolderSeq: [() => claimFolderSeq, (v) => { claimFolderSeq = v; }, 'CLAIMFOLDERS'],
    entDocSeq:      [() => entDocSeq,      (v) => { entDocSeq = v; },      'ENTITYDOCS'],
    entFolderSeq:   [() => entFolderSeq,   (v) => { entFolderSeq = v; },   'ENTITYFOLDERS'],
  };
  const COUNTERS_KEY = '_counters';

  // ------------------------------------------------------------------ //
  // API client
  // ------------------------------------------------------------------ //
  const getToken = () => localStorage.getItem(TOKEN_KEY);

  async function api(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    const token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    let res;
    try {
      res = await fetch(API_BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch (e) {
      throw new Error('Cannot reach the API at ' + API_BASE + ' — is the Node API running?');
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* no body */ }
    if (!res.ok) {
      const err = new Error((data && data.detail) || ('HTTP ' + res.status));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // ------------------------------------------------------------------ //
  // Status pill (bottom-right)
  // ------------------------------------------------------------------ //
  let pill = null;
  function setStatus(state, text) {
    if (!pill) {
      pill = document.createElement('div');
      pill.style.cssText = 'position:fixed;right:14px;bottom:12px;z-index:99999;padding:5px 11px;border-radius:999px;' +
        'font:12px/1.4 system-ui,sans-serif;box-shadow:0 1px 4px rgba(0,0,0,.15);pointer-events:none;transition:opacity .3s';
      document.body.appendChild(pill);
    }
    const colors = { saved: ['#e7f6ec', '#1e7a3c'], saving: ['#eef2f8', '#3b5578'], error: ['#fdecec', '#b42318'] };
    const [bg, fg] = colors[state] || colors.saving;
    pill.style.background = bg; pill.style.color = fg;
    pill.textContent = text;
    pill.style.opacity = state === 'hidden' ? '0' : '1';
  }

  // Start-up alert: shown once after sign-in / page load, closes itself
  function showConnectedAlert() {
    const old = document.getElementById('db-alert'); if (old) old.remove();
    const el = document.createElement('div'); el.id = 'db-alert'; el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;top:18px;left:50%;transform:translate(-50%,-12px);opacity:0;z-index:99999;display:flex;align-items:center;gap:10px;' +
      'background:#fff;border:1px solid #bfe5cf;border-left:4px solid #1a9e5f;border-radius:10px;padding:11px 14px 11px 12px;box-shadow:0 10px 30px rgba(16,30,55,.18);' +
      'font:13px/1.4 system-ui,sans-serif;color:#1f2d3d;transition:opacity .25s,transform .25s;max-width:92vw';
    el.innerHTML = '<span style="display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#e3f6ec;color:#1a7f4b;flex-shrink:0">' +
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></span>' +
      '<span><strong style="color:#0f2a5a">Connected to PostgreSQL</strong><br><span style="color:#5c6b7e;font-size:12px">All data is loaded from and saved to the database.</span></span>' +
      '<button type="button" aria-label="Close" style="margin-left:8px;border:0;background:transparent;color:#6b7a90;cursor:pointer;font-size:18px;line-height:1;padding:2px 4px">&times;</button>';
    const close = () => { el.style.opacity = '0'; el.style.transform = 'translate(-50%,-12px)'; setTimeout(() => el.remove(), 260); };
    el.querySelector('button').onclick = close;
    document.body.appendChild(el);
    requestAnimationFrame(() => { el.style.opacity = '1'; el.style.transform = 'translate(-50%,0)'; });
    setTimeout(close, 5000);
  }

  // ------------------------------------------------------------------ //
  // Snapshot / load / save
  // ------------------------------------------------------------------ //
  let ready = false;        // state loaded from DB and in sync
  let lastSent = {};        // name -> JSON string last saved
  let saving = false, again = false, timer = null;

  function readCounters() {
    const o = {};
    Object.keys(COUNTERS).forEach((k) => { o[k] = COUNTERS[k][0](); });
    return o;
  }

  function snapshot() {
    const snap = {};
    Object.keys(COLLECTIONS).forEach((n) => { snap[n] = JSON.stringify(COLLECTIONS[n][0]()); });
    snap[COUNTERS_KEY] = JSON.stringify(readCounters());
    return snap;
  }

  function maxId(list) {
    let m = 0;
    (list || []).forEach((r) => { const n = Number(r && r.id); if (Number.isFinite(n) && n > m) m = n; });
    return m;
  }

  async function loadState() {
    const st = await api('GET', '/api/ui-state');
    if (!st.initialized) {
      // First run: store the UI's built-in demo data in PostgreSQL.
      const snap = snapshot();
      const cols = {};
      Object.keys(snap).forEach((k) => { cols[k] = JSON.parse(snap[k]); });
      await api('PUT', '/api/ui-state', { collections: cols });
      lastSent = snap;
    } else {
      Object.keys(COLLECTIONS).forEach((n) => {
        if (Array.isArray(st.collections[n])) COLLECTIONS[n][1](st.collections[n]);
      });
      const stored = st.collections[COUNTERS_KEY] || {};
      Object.keys(COUNTERS).forEach((k) => {
        const [get, set, coll] = COUNTERS[k];
        set(Math.max(Number(stored[k]) || 0, get(), maxId(COLLECTIONS[coll][0]())));
      });
      lastSent = snapshot();
      // Save anything that was not stored yet (e.g. a collection added later).
      Object.keys(lastSent).forEach((k) => { if (!(k in st.collections)) delete lastSent[k]; });
    }
    ready = true;
    flush();
  }

  async function flush() {
    if (!ready || !getToken()) return;
    if (saving) { again = true; return; }
    const snap = snapshot();
    const changed = Object.keys(snap).filter((k) => snap[k] !== lastSent[k]);
    if (!changed.length) return;
    const cols = {};
    changed.forEach((k) => { cols[k] = JSON.parse(snap[k]); });
    saving = true;
    setStatus('saving', 'Saving…');
    try {
      await api('PUT', '/api/ui-state', { collections: cols });
      changed.forEach((k) => { lastSent[k] = snap[k]; });
      setStatus('saved', 'Saved to database');
      clearTimeout(setStatus._hide);
      setStatus._hide = setTimeout(() => setStatus('hidden', ''), 2500);
    } catch (e) {
      if (e.status === 401) { signOut(); alert('Your session expired. Please sign in again.'); return; }
      setStatus('error', 'Not saved — ' + e.message);
    } finally {
      saving = false;
      if (again) { again = false; schedule(); }
    }
  }

  function schedule() { clearTimeout(timer); timer = setTimeout(flush, 300); }

  // Any interaction may change data; also check periodically (covers timers).
  ['click', 'change', 'submit', 'keyup'].forEach((ev) => document.addEventListener(ev, schedule, true));
  setInterval(flush, 2000);
  window.addEventListener('beforeunload', () => {
    if (!ready || !getToken()) return;
    const snap = snapshot();
    const cols = {};
    Object.keys(snap).forEach((k) => { if (snap[k] !== lastSent[k]) cols[k] = JSON.parse(snap[k]); });
    if (!Object.keys(cols).length) return;
    try {
      fetch(API_BASE + '/api/ui-state', {
        method: 'PUT', keepalive: true,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getToken() },
        body: JSON.stringify({ collections: cols }),
      });
    } catch (e) { /* best effort */ }
  });

  // ------------------------------------------------------------------ //
  // Session: real sign-in, kept across page reloads
  // ------------------------------------------------------------------ //
  function buildSession(apiUser) {
    const profile = Object.assign({}, USERS[apiUser.username] || {});
    delete profile.password;
    return Object.assign({
      user_id: 'US-' + String(apiUser.id).padStart(4, '0'),
      designation: apiUser.role, email: '', phone: '', office: '', team: '', team_role: '', status: 'Active',
    }, profile, { id: apiUser.id, username: apiUser.username, full_name: apiUser.full_name, role: apiUser.role });
  }

  function signOut() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    ready = false;
    SESSION = null;
    render();
  }

  const originalLogin = login;
  login = function () {
    originalLogin();
    const form = document.getElementById('lf');
    if (!form) return;
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const errEl = document.getElementById('e');
      const btn = form.querySelector('button[type=submit]');
      const showErr = (m) => { errEl.textContent = m; errEl.classList.remove('hidden'); };
      errEl.classList.add('hidden');
      btn.disabled = true; btn.textContent = 'Signing in…';
      try {
        const r = await api('POST', '/api/auth/login', {
          username: document.getElementById('u').value.trim(),
          password: document.getElementById('p').value,
        });
        localStorage.setItem(TOKEN_KEY, r.token);
        localStorage.setItem(USER_KEY, JSON.stringify(r.user));
        await loadState();
        SESSION = buildSession(r.user);
        nav = 'dashboard';
        render();
        showConnectedAlert();
      } catch (e) {
        localStorage.removeItem(TOKEN_KEY);
        showErr(e.status === 401 ? 'Invalid credentials' : e.message);
        btn.disabled = false; btn.textContent = 'Sign in';
      }
    };
  };

  const originalLogout = logout;
  logout = function () {
    flush();
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    ready = false;
    originalLogout();
  };

  // ------------------------------------------------------------------ //
  // Boot
  // ------------------------------------------------------------------ //
  async function boot() {
    let user = null;
    try { user = JSON.parse(localStorage.getItem(USER_KEY)); } catch (e) { /* ignore */ }
    if (getToken() && user) {
      try {
        await loadState();
        SESSION = buildSession(user);
        setTimeout(showConnectedAlert, 0);
      } catch (e) {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        if (e.status !== 401) setStatus('error', e.message);
      }
    }
    render();
  }

  boot();
})();
