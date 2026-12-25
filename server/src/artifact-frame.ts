/**
 * The artifact frame (plan 452 step 3): what an HTML, SVG, Mermaid or React artifact is drawn in.
 *
 * The page is served with a Content-Security-Policy that carries `sandbox allow-scripts` and no `allow-same-origin`, so
 * the document is an opaque origin even when it is opened by address: it cannot read the hall's cookies or storage, and
 * `connect-src 'none'` closes fetch, XHR, WebSocket and beacons (the only roads out are the two doors the bridge below
 * offers: the artifact's own storage, and a question to the house's model, both made by the page that holds the frame
 * and answered with that person's own session). Scripts may load only from the hall's own `/api/docs-runtime` (React,
 * Mermaid) or inline. Nothing here reads a key.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { transform } from 'esbuild';
import type { DocKind } from './docs.js';

const require = createRequire(import.meta.url);

/** Extra hosts the operator allows an artifact to reach (BILSKIRNIR_ARTIFACT_CONNECT, space separated). Default: none. */
export function connectAllow(env: NodeJS.ProcessEnv = process.env): string[] {
  return String(env.BILSKIRNIR_ARTIFACT_CONNECT ?? '').split(/\s+/).filter((h) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(h));
}

export function cspFor(env: NodeJS.ProcessEnv = process.env): string {
  const allow = connectAllow(env);
  return [
    "default-src 'none'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'font-src data:',
    'media-src data: blob:',
    `connect-src ${allow.length ? allow.join(' ') : "'none'"}`,
    "form-action 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
    "frame-ancestors 'self'",
    'sandbox allow-scripts',
  ].join('; ');
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The bridge: window.storage and window.claude.complete, both answered by the page that holds this frame. */
export const BRIDGE = `
(function(){
  var seq = 0, wait = {};
  function ask(op, data){
    return new Promise(function(res, rej){
      var id = ++seq; wait[id] = { res: res, rej: rej };
      parent.postMessage(Object.assign({ bilskirnir: 'artifact', op: op, id: id }, data), '*');
      setTimeout(function(){ if (wait[id]) { delete wait[id]; rej(new Error('The page did not answer.')); } }, 120000);
    });
  }
  addEventListener('message', function(e){
    var m = e.data;
    if (!m || m.bilskirnir !== 'answer' || !wait[m.id]) return;
    var w = wait[m.id]; delete wait[m.id];
    if (m.error) w.rej(new Error(m.error)); else w.res(m.value);
  });
  function store(shared){
    return {
      get: function(k){ return ask('get', { key: k, shared: shared }).then(function(v){ return v === null ? null : { key: k, value: v, shared: shared }; }); },
      set: function(k, v){ return ask('set', { key: k, value: String(v), shared: shared }).then(function(){ return { key: k, value: String(v), shared: shared }; }); },
      delete: function(k){ return ask('delete', { key: k, shared: shared }).then(function(){ return { key: k, deleted: true, shared: shared }; }); },
      list: function(p){ return ask('list', { prefix: p || '', shared: shared }).then(function(keys){ return { keys: keys, shared: shared }; }); }
    };
  }
  var personal = store(false);
  window.storage = { get: function(k, sh){ return (sh ? store(true) : personal).get(k); }, set: function(k, v, sh){ return (sh ? store(true) : personal).set(k, v); },
    delete: function(k, sh){ return (sh ? store(true) : personal).delete(k); }, list: function(p, sh){ return (sh ? store(true) : personal).list(p); } };
  window.claude = { complete: function(prompt){ return ask('complete', { prompt: String(prompt) }); } };
  function size(){ parent.postMessage({ bilskirnir: 'artifact', op: 'size', height: Math.ceil(document.documentElement.scrollHeight) }, '*'); }
  addEventListener('load', function(){ size(); if (window.ResizeObserver) new ResizeObserver(size).observe(document.documentElement); });
})();`;

const BASE_STYLE = 'html{color-scheme:light dark}body{margin:0;padding:12px;font:14px/1.5 system-ui,sans-serif}';

function shell(inner: string, head = ''): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${BASE_STYLE}</style><script>${BRIDGE}</script>${head}</head><body>${inner}</body></html>`;
}

/** `import … from 'react'` lines become reads from the runtime's globals, so an artifact written as a module still runs. */
export function unimport(src: string): string {
  return src
    .replace(/^\s*import\s+React\s*,\s*\{([^}]*)\}\s*from\s*['"]react['"];?\s*$/gm, (_m, names) => `const React = window.React; const {${names}} = window.React;`)
    .replace(/^\s*import\s+React\s+from\s*['"]react['"];?\s*$/gm, 'const React = window.React;')
    .replace(/^\s*import\s*\{([^}]*)\}\s*from\s*['"]react['"];?\s*$/gm, (_m, names) => `const {${names}} = window.React;`)
    .replace(/^\s*import\s+\*\s+as\s+(\w+)\s+from\s*['"]react['"];?\s*$/gm, (_m, n) => `const ${n} = window.React;`)
    .replace(/^\s*import\s+(?:\w+|\{[^}]*\})\s+from\s*['"]react-dom(?:\/client)?['"];?\s*$/gm, '');
}

export async function compileReact(src: string): Promise<{ js: string } | { error: string }> {
  try {
    const out = await transform(unimport(src), { loader: 'jsx', format: 'iife', globalName: '__art', jsx: 'transform', target: 'es2020' });
    return { js: out.code };
  } catch (e: any) {
    const first = Array.isArray(e?.errors) && e.errors[0] ? `${e.errors[0].text} (line ${e.errors[0].location?.line ?? '?'})` : String(e?.message ?? e);
    return { error: first };
  }
}

const failure = (title: string, text: string) => shell(`<main style="padding:16px"><h3 style="margin:0 0 8px">${esc(title)}</h3><pre style="white-space:pre-wrap">${esc(text)}</pre></main>`);

export async function frameHtml(kind: DocKind, body: string, lang: string | null): Promise<string> {
  switch (kind) {
    case 'html': {
      // a full page keeps its own head; the bridge goes in front of everything else it carries
      const tag = `<script>${BRIDGE}</script>`;
      if (/<head[\s>]/i.test(body)) return body.replace(/<head([^>]*)>/i, (m) => `${m}${tag}`);
      if (/<html[\s>]/i.test(body)) return body.replace(/<html([^>]*)>/i, (m) => `${m}<head>${tag}</head>`);
      return shell(body);
    }
    case 'svg':
      return shell(`<div style="display:flex;justify-content:center;padding:12px">${body}</div>`);
    case 'mermaid':
      return shell(`<pre class="mermaid" style="margin:0;padding:12px;background:none">${esc(body)}</pre>`,
        '<script src="/api/docs-runtime/mermaid.js"></script><script>addEventListener("DOMContentLoaded",function(){mermaid.initialize({startOnLoad:false,securityLevel:"strict"});mermaid.run({querySelector:".mermaid"}).catch(function(e){document.body.innerHTML="<pre style=\\"padding:12px;white-space:pre-wrap\\">"+String(e&&e.message||e).replace(/</g,"&lt;")+"</pre>"})})</script>');
    case 'react': {
      const c = await compileReact(body);
      if ('error' in c) return failure('This component does not compile', c.error);
      // the component is the default export, or a function called App; the compiled code runs at the top level of its own
      // script (so `__art` is a global), and a second script mounts it when the page is ready
      const guard = 'addEventListener("error",function(e){var r=document.getElementById("root");if(r)r.textContent=String(e.message||e)});';
      const mount = 'addEventListener("DOMContentLoaded",function(){var C=(window.__art&&(window.__art.default||window.__art.App))||window.App;var r=document.getElementById("root");if(!C){r.textContent="Export a component as default (export default function App() {...}).";return}try{ReactDOM.createRoot(r).render(React.createElement(C))}catch(e){r.textContent=String(e&&e.message||e)}});';
      const safe = (t: string) => t.replace(/<\/script/gi, '<\\/script');
      return shell('<div id="root"></div>', `<script src="/api/docs-runtime/react.js"></script><script>${guard}</script><script>${safe(c.js)}</script><script>${mount}</script>`);
    }
    default:
      return shell(`<pre style="margin:0;padding:12px;white-space:pre-wrap;word-break:break-word" data-lang="${esc(lang ?? '')}">${esc(body)}</pre>`);
  }
}

// ---------- the runtime files (public: they are open-source libraries, no secret, and a sandboxed frame sends no cookie) ----------

const cache = new Map<string, string>();
function readOnce(key: string, load: () => string): string {
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const v = load();
  cache.set(key, v);
  return v;
}

export function runtimeFile(name: string): string | null {
  try {
    if (name === 'react.js') {
      // the packages do not export their UMD builds, so the files are read from beside each package.json
      const umd = (pkg: string, file: string) => fs.readFileSync(path.join(path.dirname(require.resolve(`${pkg}/package.json`)), 'umd', file), 'utf8');
      return readOnce(name, () => [umd('react', 'react.production.min.js'), umd('react-dom', 'react-dom.production.min.js')].join('\n;\n'));
    }
    if (name === 'mermaid.js') return readOnce(name, () => fs.readFileSync(require.resolve('mermaid/dist/mermaid.min.js'), 'utf8'));
  } catch { return null; }
  return null;
}
