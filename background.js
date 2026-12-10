// Fedbk extension (formerly BM1 Issue; message types and storage keys keep the old names): toolbar
// button / Alt+Shift+F starts the feedback mode (collector.js) on the current tab. Holds the token, makes all
// API calls (Bearer) and the screenshots (captureVisibleTab) for the collector.
const api = globalThis.browser ?? globalThis.chrome;
// Chrome: service worker, config.js is loaded here. Firefox: event page, config.js comes first via manifest.
if (typeof importScripts === 'function' && !globalThis.ISSUE_BASE) { try { importScripts('config.js'); } catch { /* fallback below */ } }
const BASE = String(globalThis.ISSUE_BASE || 'http://localhost:4200').replace(/\/+$/, '');
const BASE_ORIGIN = new URL(BASE).origin;
const session = api.storage.session ?? api.storage.local;
const bare = (origin) => origin.replace(/^(https?:\/\/)www\./, '$1');
const originOf = (url) => { try { return new URL(url).origin; } catch { return ''; } };

// ---- Project sites (same rules as parseSite/siteScore in src/db/projects.ts) ----
// `https://bm1.de`, `https://*.bm1.de` (every subdomain), `https://bm1.de/folder` (that folder and below).
function parseSite(s) {
  const m = /^(https?):\/\/(\*\.)?([^/?#\s]+)(\/[^?#\s]*)?/i.exec(String(s ?? '').trim());
  if (!m) return null;
  try {
    const u = new URL(`${m[1].toLowerCase()}://${m[3]}${m[4] ?? ''}`);
    return { scheme: u.protocol, host: u.host, wild: !!m[2], path: u.pathname.replace(/\/+$/, '') };
  } catch { return null; }
}
const bareHost = (h) => h.replace(/^www\./, '');
/** -1: the site does not cover the page; otherwise higher = more specific (exact host, longer path). */
function siteScore(site, page) {
  const x = parseSite(site);
  if (!x || page.protocol !== x.scheme) return -1;
  if (x.wild ? !page.host.endsWith(`.${x.host}`) : bareHost(page.host) !== bareHost(x.host)) return -1;
  if (x.path && page.pathname !== x.path && !page.pathname.startsWith(`${x.path}/`)) return -1;
  return (x.wild ? 0 : 1000) + x.path.length;
}
/** The account's projects for a page, the most specific first. Older servers only send `sites` (origins). */
function projectsForPage(list, url) {
  let page;
  try { page = new URL(url); } catch { return []; }
  return list
    .map(p => ({ p, score: Math.max(-1, ...(p.match ?? p.sites ?? []).map(s => siteScore(s, page))) }))
    .filter(x => x.score >= 0)
    .sort((a, b) => b.score - a.score)
    .map(x => ({ key: x.p.key, name: x.p.name }));
}
/** Where the last choice is remembered: the website plus the projects to choose from. */
const choiceKey = (origin, projects) => `${bare(origin)}|${projects.map(p => p.key).sort().join(',')}`;

// ---- Texts (German and French formal) ----
// Language: the account's choice from /api/v1/me (`lang`, remembered in storage), else the browser's UI
// language, else English. The manifest texts come from _locales/.

const TEXTS = {
  de: {
    close: 'Schließen',
    unreachable: 'Fedbk ist nicht erreichbar.',
    unreachableLater: 'Fedbk ist gerade nicht erreichbar. Bitte versuch es später noch einmal.',
    noProject: (host) => `Diese Website gehört zu keinem Projekt in Fedbk, auf das du Zugriff hast (${host}).`,
    badRequest: 'Ungültige Anfrage.',
  },
  en: {
    close: 'Close',
    unreachable: 'Fedbk cannot be reached.',
    unreachableLater: 'Fedbk cannot be reached right now. Please try again later.',
    noProject: (host) => `This website does not belong to any Fedbk project you have access to (${host}).`,
    badRequest: 'Invalid request.',
  },
  fr: {
    close: 'Fermer',
    unreachable: 'Fedbk est injoignable.',
    unreachableLater: 'Fedbk est momentanément injoignable. Veuillez réessayer plus tard.',
    noProject: (host) => `Ce site n’appartient à aucun projet Fedbk auquel vous avez accès (${host}).`,
    badRequest: 'Requête invalide.',
  },
};
const langOf = (l) => { const s = String(l ?? '').trim().toLowerCase().slice(0, 2); return Object.prototype.hasOwnProperty.call(TEXTS, s) ? s : null; };
const uiLang = () => { try { return langOf(api.i18n?.getUILanguage?.()); } catch { return null; } };
async function currentLang() {
  const { lang } = await api.storage.local.get('lang');
  return langOf(lang) ?? uiLang() ?? 'en';
}
async function tr(key, ...args) {
  const v = TEXTS[await currentLang()][key] ?? TEXTS.en[key];
  return typeof v === 'function' ? v(...args) : v;
}

// ---- Token and API ----

async function request(method, path, body) {
  const { token } = await api.storage.local.get('token');
  if (!token) return { ok: false, status: 401, data: {} };
  const headers = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(BASE + path, { method, headers, cache: 'no-store', credentials: 'omit', body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    return { ok: false, status: 0, data: { error: await tr('unreachable') } };
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) await api.storage.local.remove(['token', 'name']);
  return { ok: res.ok, status: res.status, data };
}

/** Sign-in tab; after approval bridge.js sends the token and feedback starts on the original tab. */
async function openConnect(tabId) {
  if (tabId) await session.set({ pendingTab: tabId });
  const tab = tabId ? await api.tabs.get(tabId).catch(() => null) : null;
  await api.tabs.create({ url: `${BASE}/connect?what=extension`, openerTabId: tab?.id, index: tab ? tab.index + 1 : undefined });
}

// ---- Starting the collector ----

/** Small notice on the page (no project, server not reachable). Runs in the page, so self-contained. */
function showNotice(text, closeLabel, lang) {
  document.querySelector('bm1-issue-notice')?.remove();
  const host = document.createElement('bm1-issue-notice');
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  // Style "Studio", like the collector: white card on warm lines, ink button, rounded headline.
  style.textContent = `:host{all:initial}.n{position:fixed;z-index:2147483647;right:16px;bottom:16px;width:min(380px,calc(100vw - 32px));
    background:#fff;color:#1d1a16;border:1px solid #e7dfd2;border-radius:20px;padding:1rem 1.15rem;
    box-shadow:0 12px 30px -10px rgba(29,26,22,.35),0 2px 6px rgba(29,26,22,.06);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
    p{margin:0 0 .75rem}b{display:flex;align-items:center;gap:.5rem;margin-bottom:.35rem;font-family:ui-rounded,"SF Pro Rounded",system-ui,-apple-system,"Segoe UI",sans-serif;font-size:1.05rem}
    i{flex:none;display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;background:#ff5a36;color:#fff;font:800 13px/1 system-ui,sans-serif}
    button{font:inherit;font-weight:600;min-height:40px;padding:.5rem 1.15rem;border-radius:999px;border:1px solid #1d1a16;background:#1d1a16;color:#fff;cursor:pointer}
    button:hover{background:#3a342c}
    button:focus-visible{outline:3px solid #1d1a16;outline-offset:3px;box-shadow:0 0 0 3px #fff,inset 0 0 0 2px #fff}
    @media (forced-colors:active){.n{border-color:CanvasText}i{forced-color-adjust:none}}`;
  const box = document.createElement('div');
  box.className = 'n';
  box.setAttribute('role', 'alert');
  box.lang = lang;
  const title = document.createElement('b');
  const mark = document.createElement('i');
  mark.setAttribute('aria-hidden', 'true');
  mark.textContent = '✓';
  title.append(mark, 'Fedbk');
  const p = document.createElement('p');
  p.textContent = text;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = closeLabel;
  const opener = document.activeElement;
  const close = () => { host.remove(); if (opener && opener.isConnected && opener.focus) opener.focus({ preventScroll: true }); };
  btn.addEventListener('click', close);
  box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
  box.append(title, p, btn);
  root.append(style, box);
  document.documentElement.append(host);
  btn.focus({ preventScroll: true });
}

async function notice(tabId, text) {
  const args = [text, await tr('close'), await currentLang()];
  await api.scripting.executeScript({ target: { tabId }, func: showNotice, args }).catch(() => {});
}

/** Collector on the tab: marking mode (toolbar button) or only the markers (view: link with #bm1-issue=…). */
async function start(tab, view = false) {
  if (!tab?.id) return;
  const origin = originOf(tab.url ?? '');
  if (!/^https?:/.test(origin)) return; // browser pages, PDF viewer, store: no scripts possible
  const { token } = await api.storage.local.get('token');
  if (!token) { if (!view) await openConnect(tab.id); return; }
  const me = await request('GET', '/api/v1/me');
  if (me.status === 401) { if (!view) await openConnect(tab.id); return; }
  if (!me.ok) { if (!view) await notice(tab.id, await tr('unreachableLater')); return; }
  // The account's language (older servers send none): for the notices here and handed to the collector.
  const lang = langOf(me.data.lang);
  if (lang) await api.storage.local.set({ lang });
  const projects = projectsForPage(me.data.projects ?? [], tab.url);
  if (!projects.length) {
    if (!view) await notice(tab.id, await tr('noProject', new URL(origin).host));
    return;
  }
  const { choices = {} } = await api.storage.local.get('choices');
  const project = projects.find(p => p.key === choices[choiceKey(origin, projects)]) ?? projects[0];
  const cfg = { mode: 'extension', base: BASE, project, projects, view, lang };
  try {
    // Collector already on the page: activate it again; otherwise hand over the settings and inject it.
    const [res] = await api.scripting.executeScript({
      target: { tabId: tab.id },
      func: (c) => {
        const app = window.__bm1Issue && window.__bm1Issue.app;
        if (app && typeof app.activate === 'function') { app.activate(c); return true; }
        window.__bm1Issue = c;
        return false;
      },
      args: [cfg],
    });
    if (!res?.result) await api.scripting.executeScript({ target: { tabId: tab.id }, files: ['collector.js'] });
  } catch { /* page does not allow scripts */ }
}

api.action.onClicked.addListener((tab) => { start(tab); });

// Links from the board (#bm1-issue=<id>) show the task's marker on its page.
api.tabs.onUpdated.addListener((tabId, info, tab) => {
  const url = info.url ?? (info.status === 'complete' ? tab.url : '');
  if (!url || !url.includes('#bm1-issue=') || originOf(url) === BASE_ORIGIN) return;
  if (info.status !== 'complete' && tab.status !== 'complete') return;
  start(tab, true);
});

/** Firefox asks at installation whether technical data (browser, system, window size) may be sent; other browsers
 *  have no such choice. Without it the collector's browser details are left out of new feedback. */
const TECH_FIELDS = ['browser', 'os', 'userAgent', 'viewport', 'screen', 'devicePixelRatio'];
async function withoutTechData(body) {
  if (!body || typeof body.meta !== 'object' || !body.meta) return body;
  const granted = await api.permissions?.getAll?.().catch(() => null);
  if (!granted || !Array.isArray(granted.data_collection) || granted.data_collection.includes('technicalAndInteraction')) return body;
  const meta = { ...body.meta };
  for (const k of TECH_FIELDS) delete meta[k];
  return { ...body, meta };
}

// ---- Messages from bridge.js and collector.js ----

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== api.runtime.id) return;
  switch (msg?.type) {
    case 'bm1-issue:token': {
      if (originOf(sender.url ?? '') !== BASE_ORIGIN || typeof msg.token !== 'string' || !msg.token) return;
      (async () => {
        await api.storage.local.set({ token: msg.token, name: typeof msg.name === 'string' ? msg.name : '' });
        const { pendingTab } = await session.get('pendingTab');
        await session.remove('pendingTab');
        setTimeout(() => { if (sender.tab?.id) api.tabs.remove(sender.tab.id).catch(() => {}); }, 600);
        const tab = pendingTab ? await api.tabs.get(pendingTab).catch(() => null) : null;
        if (tab) {
          await api.tabs.update(tab.id, { active: true }).catch(() => {});
          await api.windows?.update(tab.windowId, { focused: true }).catch(() => {});
          start(tab);
        }
      })();
      return;
    }
    case 'bm1-issue:screenshot':
      if (!sender.tab) return;
      api.tabs.captureVisibleTab(sender.tab.windowId, { format: 'jpeg', quality: 70 }).then(sendResponse, () => sendResponse(null));
      return true;
    case 'bm1-issue:api': {
      const method = msg.method === 'POST' ? 'POST' : 'GET';
      if (typeof msg.path !== 'string' || !/^\/api\/v1\/[\w\-./?=&%~!*'()]*$/.test(msg.path)) { tr('badRequest').then(error => sendResponse({ ok: false, status: 400, data: { error } })); return true; }
      (async () => {
        const body = method === 'POST' ? await withoutTechData(msg.body ?? {}) : undefined;
        const r = await request(method, msg.path, body);
        if (r.status === 401) await openConnect(sender.tab?.id);
        sendResponse(r);
      })();
      return true;
    }
    case 'bm1-issue:project':
      // Page with several projects: remember the last choice for this website and this set of projects.
      if (typeof msg.key !== 'string' || !originOf(msg.origin ?? '') || !Array.isArray(msg.keys)) return;
      api.storage.local.get('choices').then(({ choices = {} }) =>
        api.storage.local.set({ choices: { ...choices, [choiceKey(originOf(msg.origin), msg.keys.map(key => ({ key: String(key) })))]: msg.key } }));
      return;
  }
});
