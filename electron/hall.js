// hall.js — the hall window: an app's live page behind the hall's sign-in, in a window of its own.
//
// Shared, byte for byte, by every app that has a hall page (Rödd, Bilskirnir). Change it in all of them together.
// When the seat names a hall in ~/.config/<app>/desktop.properties (or <APP>_HALL_URL), the window opens that page
// and starts nothing here: the engine, the server and the sign-in are the hall's. Without it the app keeps its local
// road. The address is private and never enters a repository. The keys are the ones the app's Android shell reads.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function readProperties(file) {
  const out = {};
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return out; }
  for (const line of text.split('\n')) {
    const m = /^\s*([A-Za-z0-9_.]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

function httpsUrl(value) {
  try { const u = new URL(value); return u.protocol === 'https:' ? u : null; } catch { return null; }
}

// { url, login, title } or null. A hall that is not https is no hall: a sign-in never travels in the clear.
function hallConfig(env, { app, key, title }) {
  const base = env.XDG_CONFIG_HOME || path.join(env.HOME || '', '.config');
  const file = readProperties(path.join(base, app, 'desktop.properties'));
  const url = httpsUrl(env[`${app.toUpperCase()}_HALL_URL`] || file[key] || '');
  if (!url) return null;
  const login = httpsUrl(env[`${app.toUpperCase()}_HALL_LOGIN_URL`] || file.hallLoginUrl || '');
  return { url: url.href, login: login ? login.href : '', title };
}

// The hall's gate sends an unsigned visitor straight to Google. Our own sign-in page offers the password too.
function signInPage(hall, redirectUrl) {
  if (!hall.login) return '';
  let to;
  try { to = new URL(redirectUrl); } catch { return ''; }
  if (!to.pathname.endsWith('/oidc/start')) return '';
  const page = new URL('login', hall.login);
  page.searchParams.set('rd', hall.url);
  return page.href;
}

// The same answer with its Location swapped for the sign-in page; null when the answer is something else.
function signInHeaders(hall, headers) {
  const name = Object.keys(headers || {}).find((k) => k.toLowerCase() === 'location');
  const page = name ? signInPage(hall, headers[name][0]) : '';
  return page ? { ...headers, [name]: [page] } : null;
}

// Google refuses a browser that names itself Electron, so the window names itself the Chrome it is.
function browserUserAgent(ua) {
  return String(ua).replace(/ (?!Chrome\/|Safari\/|Mozilla\/|AppleWebKit\/)[A-Za-z0-9_@.-]+\/[\d.]+(?:-[\w.]+)?(?=(?: |$))/g, '');
}

// The microphone is the hall page's alone: not the sign-in page's, not a linked page's.
function sameOrigin(a, b) {
  try { return new URL(a).origin === new URL(b).origin; } catch { return false; }
}

function awayPage(url, why, title) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  return `<!doctype html><meta charset="utf-8"><title>${esc(title)} — the hall is out of reach</title>
<style>body{background:#0e0c09;color:#e8e0d0;font:16px/1.5 system-ui,sans-serif;padding:2.5rem;max-width:40rem}a{color:#cdbfa4} /* style-guard: allow — a data: page, no token sheet to read */</style><h1>The hall is out of reach.</h1><p>${esc(why)}</p>
<p><a href="${esc(url)}">Try again</a></p>`;
}

function openHallWindow(hall, { app, BrowserWindow, session, shell }, options) {
  const ses = session.defaultSession;           // on disk under userData, so the sign-in outlives a restart
  ses.setUserAgent(browserUserAgent(ses.getUserAgent()));
  const media = ['media', 'audioCapture', 'clipboard-sanitized-write'];
  ses.setPermissionCheckHandler((_wc, permission, origin) => media.includes(permission) && sameOrigin(origin, hall.url));
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(media.includes(permission) && sameOrigin(details.requestingUrl || wc.getURL(), hall.url));
  });
  const win = new BrowserWindow({
    width: 1180, height: 820, title: hall.title, backgroundColor: '#0e0c09', autoHideMenuBar: true,   // style-guard: allow — the window's ground, before any page
    ...options,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.setTitle(hall.title);
  win.on('page-title-updated', (e) => e.preventDefault());   // the window keeps the app's name
  const wc = win.webContents;
  // the gate's answer to an unsigned visit is rewritten in place: its Location becomes our sign-in page
  ses.webRequest.onHeadersReceived({ urls: [`${new URL(hall.url).origin}/*`] }, (details, callback) => {
    const headers = details.resourceType === 'mainFrame' && details.statusCode === 302 ? signInHeaders(hall, details.responseHeaders) : null;
    callback(headers ? { responseHeaders: headers } : {});
  });
  wc.setWindowOpenHandler(({ url }) => {
    if (sameOrigin(url, hall.url)) return { action: 'allow' };
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('did-navigate', () => { ses.cookies.flushStore().catch(() => {}); });
  wc.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;    // -3: a load we replaced ourselves
    wc.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(awayPage(hall.url, desc, hall.title))}`).catch(() => {});
  });
  app.on('before-quit', () => { ses.cookies.flushStore().catch(() => {}); });
  wc.loadURL(hall.url).catch(() => {});          // a redirect we take over rejects this; did-fail-load speaks
  return win;
}

module.exports = { hallConfig, signInPage, signInHeaders, browserUserAgent, sameOrigin, awayPage, openHallWindow, readProperties };
