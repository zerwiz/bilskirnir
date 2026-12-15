// A model's control markup is never shown, and a phone's recording can be transcribed (2026-12-15).
//   SESSION_SECRET=x DB_PATH=/tmp/cm.db npx tsx tests/call-markup.mts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripControlMarkup } from '../server/src/lib/markup.js';
import { findFfmpeg } from '../server/src/voice-house.js';

let failed = 0;
const ok = (name: string, cond: boolean, detail = '') => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`); if (!cond) failed++; };

const EXACT = '</DSML invoke> </DSML calls>';
const BLOCK = '<｜DSML｜function_calls><｜DSML｜invoke name="send_task"><｜DSML｜parameter name="request">do it</｜DSML｜parameter></｜DSML｜invoke></｜DSML｜function_calls>';
ok('the exact string from the call is stripped', stripControlMarkup(EXACT) === '', JSON.stringify(stripControlMarkup(EXACT)));
ok('a call block is dropped, the words around it stay', stripControlMarkup(`Sure. ${BLOCK} Done.`).split(/\s+/).join(' ') === 'Sure. Done.');
ok('plain comparison text is left alone', stripControlMarkup('if a < b and c > d then go') === 'if a < b and c > d then go');
ok('while it streams, an unfinished tag is hidden', stripControlMarkup('Hello </DSML inv', true) === 'Hello ');
let allCuts = true;
for (let i = 1; i < EXACT.length; i++) if (stripControlMarkup(EXACT.slice(0, i), true) !== '' ) allCuts = false;
ok('every prefix of the exact string shows nothing while it streams', allCuts);

// ffmpeg: found beside the user's other tools when it is not on PATH
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-'));
const bin = path.join(home, '.hermes/tools/ffmpeg-9.0/bin'); fs.mkdirSync(bin, { recursive: true });
fs.writeFileSync(path.join(bin, 'ffmpeg'), '#!/bin/sh\n', { mode: 0o755 });
process.env.PATH = '/nonexistent';
ok('ffmpeg is found where Hermes keeps one', findFfmpeg(home) === path.join(bin, 'ffmpeg'), findFfmpeg(home));
ok('with none anywhere, the bare name is returned', findFfmpeg(path.join(home, 'empty')) === 'ffmpeg');
fs.rmSync(home, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
