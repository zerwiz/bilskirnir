// The hall window's pure parts: what names a hall, which redirect becomes the sign-in page, what Google is told.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const { hallConfig, signInPage, signInHeaders, browserUserAgent, sameOrigin, awayPage } = createRequire(import.meta.url)('../electron/hall.js');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bilskirnir-hall-'));
const env = { HOME: home };
const who = { app: 'bilskirnir', key: 'hallUrl', title: 'Bilskirnir' };
assert.equal(hallConfig(env, who), null, 'no file names no hall: the local road stays');
fs.mkdirSync(path.join(home, '.config/bilskirnir'), { recursive: true });
const file = path.join(home, '.config/bilskirnir/desktop.properties');
fs.writeFileSync(file, '# private\nhallUrl=https://rodd.example.org/\nhallLoginUrl=https://auth.example.org/\n');
const hall = hallConfig(env, who);
assert.deepEqual(hall, { url: 'https://rodd.example.org/', login: 'https://auth.example.org/', title: 'Bilskirnir' });
assert.equal(hallConfig({ ...env, BILSKIRNIR_HALL_URL: 'https://other.example.org' }, who).url, 'https://other.example.org/');
fs.writeFileSync(file, 'hallUrl=http://rodd.example.org/\n');
assert.equal(hallConfig(env, who), null, 'a hall in the clear is no hall');

assert.equal(signInPage(hall, 'https://id.example.org/oidc/start?provider=google&rd=x'),
  'https://auth.example.org/login?rd=https%3A%2F%2Frodd.example.org%2F');
assert.equal(signInPage(hall, 'https://id.example.org/dex/auth?x=1'), '', 'only the gate\'s own start is taken over');
assert.equal(signInPage({ ...hall, login: '' }, 'https://id.example.org/oidc/start'), '');

assert.deepEqual(signInHeaders(hall, { Location: ['https://id.example.org/oidc/start?rd=x'], server: ['s'] }),
  { Location: ['https://auth.example.org/login?rd=https%3A%2F%2Frodd.example.org%2F'], server: ['s'] });
assert.equal(signInHeaders(hall, { location: ['https://rodd.example.org/elsewhere'] }), null);
assert.equal(signInHeaders(hall, { server: ['s'] }), null);

const ua = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ymir-rodd/0.1.0 Chrome/150.0.0.0 Electron/43.8.9 Safari/537.36';
assert.equal(browserUserAgent(ua),
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36');

assert.ok(sameOrigin('https://rodd.example.org/v1', hall.url));
assert.ok(!sameOrigin('https://rodd.example.org.evil.test/', hall.url));
assert.ok(!sameOrigin('', hall.url));
assert.ok(awayPage(hall.url, '<x>', hall.title).includes('&lt;x>'), 'the reason is text, never markup');
fs.rmSync(home, { recursive: true, force: true });
console.log('hall: ok');
