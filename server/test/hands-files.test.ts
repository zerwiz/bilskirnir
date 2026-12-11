import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { ground, raise } from './hall-under-test.js';

// A path in a reply opens in the Files tab (plan 259 track D, item 6). The hall reads only the agent's shelf, the home
// through Skrymir, and the hands' own pictures. A stand-in Skrymir answers as Hlidskjalf's /api/file does.
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

test('the home through Skrymir, the hands\' pictures, and nothing else', async () => {
  const dir = ground();
  const home = path.join(dir, 'ymirhome');
  fs.mkdirSync(path.join(home, 'hodd/docs'), { recursive: true });
  fs.writeFileSync(path.join(home, 'hodd/docs/start.md'), '# Start\n');
  fs.symlinkSync('/etc/hostname', path.join(home, 'hodd/docs/leads-out.md'));
  const asked: string[] = [];
  const skrymir = http.createServer((req, res) => {
    const u = new URL(req.url!, 'http://x');
    asked.push(u.searchParams.get('path')!);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(u.pathname === '/api/file' ? { path: u.searchParams.get('path'), size: 8, body: '# Start\n' } : { error: 'no' }));
  });
  await new Promise<void>((r) => skrymir.listen(0, '127.0.0.1', () => r()));
  const port = (skrymir.address() as any).port;
  const hall = await raise({ BILSKIRNIR_SKRYMIR_URL: `http://127.0.0.1:${port}` }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const file = (p: string) => hall.call('GET', `/api/hands/file?bot=${bot.id}&path=${encodeURIComponent(p)}`);

    const doc = (await file(path.join(home, 'hodd/docs/start.md'))).body;
    assert.equal(doc.state, 'ok'); assert.equal(doc.where, 'home'); assert.equal(doc.kind, 'markdown'); assert.equal(doc.body, '# Start\n');
    assert.deepEqual(asked, ['hodd/docs/start.md'], 'the home was read by Skrymir, by its path in the home');

    const out = (await file(path.join(home, 'hodd/docs/leads-out.md'))).body;
    assert.equal(out.state, 'refused', 'a link that leads out of the home is not followed');
    assert.equal(asked.length, 1, 'Skrymir was not even asked');

    for (const p of ['/etc/passwd', `${home}/../x`, 'relative/path', `/root/grokbot/files/${bot.id}x/a.md`]) {
      assert.equal((await file(p)).body.state, 'refused', p);
    }

    const shots = path.join(dir, 'hands', bot.id);
    fs.mkdirSync(shots, { recursive: true });
    fs.writeFileSync(path.join(shots, 'page.png'), PNG);
    fs.writeFileSync(path.join(shots, 'steps.txt'), 'open\nclick\n');
    const pic = (await file(path.join(shots, 'page.png'))).body;
    assert.equal(pic.kind, 'image');
    const raw = await fetch(`${hall.url}${pic.src}`, { headers: { cookie: (await fetch(`${hall.url}/api/auth/me`)).headers.get('set-cookie')!.split(';')[0] } });
    assert.equal(raw.headers.get('content-type'), 'image/png');
    assert.match(raw.headers.get('content-security-policy') ?? '', /sandbox/);
    assert.deepEqual(Buffer.from(await raw.arrayBuffer()), PNG);
    const txt = (await file(path.join(shots, 'steps.txt'))).body;
    assert.equal(txt.kind, 'text'); assert.equal(txt.body, 'open\nclick\n');

    // the raw door never reads the home, and refuses an outside path
    assert.equal((await hall.call('GET', `/api/hands/file/raw?bot=${bot.id}&path=${encodeURIComponent(path.join(home, 'hodd/docs/start.md'))}`)).status, 404);
    assert.equal((await hall.call('GET', `/api/hands/file/raw?bot=${bot.id}&path=/etc/passwd`)).status, 404);
  } finally { await hall.stop(); skrymir.close(); }
});

test('a Skrymir that does not answer is said to be down, by its address', async () => {
  const dir = ground();
  fs.mkdirSync(path.join(dir, 'ymirhome/hodd'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'ymirhome/hodd/a.md'), 'a\n');
  const hall = await raise({ BILSKIRNIR_SKRYMIR_URL: 'http://127.0.0.1:9' }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const r = (await hall.call('GET', `/api/hands/file?bot=${bot.id}&path=${encodeURIComponent(path.join(dir, 'ymirhome/hodd/a.md'))}`)).body;
    assert.equal(r.state, 'down');
    assert.match(r.error, /Skrymir does not answer at http:\/\/127\.0\.0\.1:9/);
  } finally { await hall.stop(); }
});
