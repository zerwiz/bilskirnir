import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { isDirectLocal } from '../src/lib/local.js';
import { ground, raise } from './hall-under-test.js';

const asked = (h: Record<string, string>) => isDirectLocal((n) => h[n]);

test('only a request with no forwarding mark and a loopback name is the machine itself', () => {
  for (const host of ['127.0.0.1:8787', 'localhost:5173', '[::1]:8787', 'localhost']) assert.equal(asked({ host }), true, host);
  assert.equal(asked({ host: 'hall.example.test' }), false);
  assert.equal(asked({}), false);
  for (const mark of ['x-forwarded-for', 'x-forwarded-host', 'forwarded', 'tailscale-user-login', 'cf-connecting-ip']) assert.equal(asked({ host: 'localhost', [mark]: 'x' }), false, mark);
});

/** A request with headers of our choosing (fetch will not set Host). */
const get = (url: string, headers: Record<string, string>) => new Promise<{ body: any; cookie: string; status: number }>((resolve, reject) => {
  http.get(url, { headers }, (r) => {
    let s = '';
    r.on('data', (d) => (s += d));
    r.on('end', () => { let body: any = s; try { body = JSON.parse(s); } catch { /* text */ } resolve({ body, cookie: String(r.headers['set-cookie']?.[0] ?? ''), status: r.statusCode! }); });
  }).on('error', reject);
});

test('through a proxy nobody is seated, and a one-time link from the machine signs one device in', async () => {
  const dir = ground();
  const hall = await raise({ BILSKIRNIR_PUBLIC_URL: 'https://hall.example.test' }, dir);
  try {
    const proxied = { host: 'hall.example.test', 'x-forwarded-for': '203.0.113.7', 'x-forwarded-proto': 'https' };
    const stranger = await get(`${hall.url}/api/auth/me`, proxied);
    assert.equal(stranger.body.user, null);
    assert.equal(stranger.cookie, '');
    assert.equal((await get(`${hall.url}/api/bots`, proxied)).status, 401);

    const envFile = path.join(dir, 'env');
    fs.writeFileSync(envFile, `PORT=${new URL(hall.url).port}\nSESSION_SECRET=test-secret\nLOCAL_OPERATOR=operator@example.test\nBILSKIRNIR_PUBLIC_URL=https://hall.example.test\n`);
    const link = await new Promise<string>((resolve, reject) => execFile('bash', [path.resolve(import.meta.dirname, '../../scripts/phone-link.sh')], { env: { PATH: process.env.PATH!, ENV_FILE: envFile } },
      (e, out, err) => (e ? reject(new Error(err)) : resolve(out.trim()))));
    assert.match(link, /^https:\/\/hall\.example\.test\/api\/auth\/link\/[\w-]+$/);

    const used = await get(`${hall.url}${new URL(link).pathname}`, proxied);
    assert.equal(used.status, 302);
    assert.match(used.cookie, /Secure/);
    const me = await get(`${hall.url}/api/auth/me`, { ...proxied, cookie: used.cookie.split(';')[0] });
    assert.equal(me.body.user.email, 'operator@example.test');
    assert.equal((await get(`${hall.url}${new URL(link).pathname}`, proxied)).status, 410);
  } finally { await hall.stop(); }
});
