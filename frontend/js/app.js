/* Shared frontend helpers: API client, auth guard, layout chrome. */

// Point this at whichever backend is running (Python :8000 or Node :8001).
const API_BASE = localStorage.getItem('apiBase') || 'http://localhost:8001';

function getToken() { return localStorage.getItem('token'); }
function getUser()  { try { return JSON.parse(localStorage.getItem('user')); } catch { return null; } }

function setSession(token, user) {
  localStorage.setItem('token', token);
  localStorage.setItem('user', JSON.stringify(user));
}
function clearSession() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
}

async function api(path, options = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
  const token = getToken();
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const res = await fetch(API_BASE + path, Object.assign({}, options, { headers }));
  if (res.status === 401) { clearSession(); location.href = 'login.html'; return; }
  let data = null;
  try { data = await res.json(); } catch { /* no body */ }
  if (!res.ok) {
    const msg = (data && data.detail) ? data.detail : ('HTTP ' + res.status);
    throw new Error(msg);
  }
  return data;
}

/* Require a logged-in user; redirect to login if absent. */
function requireAuth() {
  if (!getToken() || !getUser()) { location.href = 'login.html'; return null; }
  return getUser();
}

/* Render sidebar + topbar into the page shell. `active` = nav key. */
function renderChrome(active, pageTitle) {
  const user = getUser() || { full_name: 'User', role: '' };
  const initials = user.full_name.split(' ').map(s => s[0]).slice(0, 2).join('').toUpperCase();
  const a = (key, label, href) => `<a href="${href}" class="${key === active ? 'active' : ''}">${label}</a>`;
  const sub = (key, label, href) => `<a href="${href}" class="nav-sub ${key === active ? 'active' : ''}">${label}</a>`;
  const links = `
    ${a('dashboard', 'Dashboard', 'dashboard.html')}
    ${a('entities', 'Entities List', 'entities.html')}
    ${a('portfolio', 'Policies Portfolio', 'portfolio.html')}
    <div class="nav-group">Endorsements</div>
    ${sub('end-people_solutions', 'People Solutions', 'endorsements.html?lob=people_solutions')}
    ${sub('end-corporate_risk', 'Corporate Risks', 'endorsements.html?lob=corporate_risk')}
    ${sub('end-motor', 'Motor', 'endorsements.html?lob=motor')}
    <div class="nav-group">Claim Requests</div>
    ${sub('claim-people_solutions', 'People Solutions', 'claims.html?lob=people_solutions')}
    ${sub('claim-corporate_risk', 'Corporate Risks', 'claims.html?lob=corporate_risk')}
    ${sub('claim-motor', 'Motor', 'claims.html?lob=motor')}`;

  document.getElementById('app-shell').innerHTML = `
    <div class="app">
      <aside class="sidebar">
        <nav class="nav">${links}</nav>
        <div class="foot">Signed in as<br><strong>${user.full_name}</strong><br>
          <span class="muted">${user.role}</span></div>
      </aside>
      <div class="main">
        <div class="topbar">
          <div class="brandbar">
            <span class="logo-dot">EP</span>
            <div class="product"><div class="pname">Endorsements v3.0</div><div class="ptag">Digital Platform</div></div>
          </div>
          <div class="page-title">${pageTitle}</div>
          <div class="spacer"></div>
          <div class="user">
            <span class="bell">🔔</span>
            <div class="userchip">
              <div class="avatar">${initials}</div>
              <div><div class="u-name">${user.full_name}</div><div class="u-role">${user.role === 'approver' ? 'Approver Team' : user.role === 'admin' ? 'Admin Team' : 'Data Operator Team'}</div></div>
            </div>
            <a href="#" id="logout-link" style="margin-left:8px">Logout</a>
          </div>
        </div>
        <div class="content" id="page-content"></div>
      </div>
    </div>`;
  document.getElementById('logout-link').addEventListener('click', (e) => {
    e.preventDefault(); clearSession(); location.href = 'login.html';
  });
}

function badge(status) { return `<span class="badge ${status}">${status}</span>`; }
function money(n, ccy) {
  const v = Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (ccy ? ccy + ' ' : '') + v;
}
function fmtDate(d) { return d ? String(d).slice(0, 10) : ''; }
function qs(name) { return new URLSearchParams(location.search).get(name); }

/* Human labels + coloured badge for every workflow status (policies, endorsements, claims). */
const STATUS_LABEL = {
  draft: 'Draft', open: 'Open', request: 'Request', pending: 'Pending',
  pending_client: 'Pending Client', pending_insurer: 'Pending Insurer', pending_broker: 'Pending Broker',
  in_billing: 'In Billing', placed: 'Placed', cancelled: 'Cancelled',
  active: 'Active', lapsed: 'Lapsed', under_review: 'Under review',
  approved: 'Approved', settled: 'Settled', rejected: 'Rejected',
};
const STATUS_ICON = {
  pending: '🕐', placed: '✔', in_billing: '$', draft: '✎', cancelled: '✕',
  request: '✉', open: '🕐', approved: '✔', rejected: '✕', settled: '✔', under_review: '🕐',
};
function statusBadge(s) { const ic = STATUS_ICON[s]; return `<span class="badge ${s}">${ic ? ic + ' ' : ''}${STATUS_LABEL[s] || s}</span>`; }
