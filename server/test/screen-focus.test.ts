import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { WebSocketServer } from 'ws';

process.env.SESSION_SECRET ??= 'test-secret';
process.env.DATA_DIR ??= fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), 'focus-data-'));
const { EDITABLE_JS, editableFocused } = await import('../src/screen-focus.js');

// A stand-in for the browser's DevTools door: /json/list names pages, and each page's socket answers Runtime.evaluate.
async function browser(pages: Record<string, boolean | 'hang'>) {
  const server = http.createServer();
  const wss = new WebSocketServer({ server });
  const asked: string[] = [];
  wss.on('connection', (ws, req) => {
    const name = String(req.url).slice(1);
    ws.on('message', (data) => {
      const m = JSON.parse(String(data));
      asked.push(m.params.expression);
      if (pages[name] === 'hang') return;
      ws.send(JSON.stringify({ id: m.id, result: { result: { type: 'boolean', value: pages[name] === true } } }));
    });
  });
  server.on('request', (req, res) => {
    const port = (server.address() as { port: number }).port;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify([...Object.keys(pages).map((n) => ({ type: 'page', webSocketDebuggerUrl: `ws://127.0.0.1:${port}/${n}` })), { type: 'service_worker' }]));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { base, asked, close: () => { wss.close(); server.close(); } };
}

test('a focused text field on any page of her browser says yes', async () => {
  const b = await browser({ a: false, b: true });
  try {
    assert.equal(await editableFocused('screen-100', { base: b.base }), true);
    assert.ok(b.asked.every((x) => x === EDITABLE_JS));
  } finally { b.close(); }
});

test('no field focused, a page that never answers, and no browser at all say no', async () => {
  const none = await browser({ a: false });
  const hang = await browser({ a: 'hang' });
  try {
    assert.equal(await editableFocused('screen-100', { base: none.base }), false);
    assert.equal(await editableFocused('screen-100', { base: hang.base, timeoutMs: 200 }), false);
    assert.equal(await editableFocused('screen-100', { base: 'http://127.0.0.1:9' }), false);
  } finally { none.close(); hang.close(); }
});

test('the question asked of the page counts only a field a keyboard can fill', () => {
  const ask = (html: string, focused: string) => {
    // the same expression, run against a tiny stand-in document
    const el = (tag: string, type?: string, extra: object = {}) => ({ tagName: tag, type, isContentEditable: false, readOnly: false, disabled: false, ...extra });
    const docs: Record<string, any> = {
      input: el('INPUT', 'search'), password: el('INPUT', 'password'), checkbox: el('INPUT', 'checkbox'), button: el('INPUT', 'submit'),
      readonly: el('INPUT', 'text', { readOnly: true }), textarea: el('TEXTAREA'), editable: el('DIV', undefined, { isContentEditable: true }), link: el('A'), none: null,
    };
    return new Function('document', `return ${EDITABLE_JS}`)({ activeElement: docs[focused], hasFocus: () => true });
  };
  for (const yes of ['input', 'password', 'textarea', 'editable']) assert.equal(ask('', yes), true, yes);
  for (const no of ['checkbox', 'button', 'readonly', 'link', 'none']) assert.equal(ask('', no), false, no);
});
