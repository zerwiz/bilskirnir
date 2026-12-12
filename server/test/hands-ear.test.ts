import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

// The hall's dictation goes through Rödd's ear (Ymir's bin/voice/ear.sh), never its own whisper (plan 259 track D).
// A stand-in ear writes down how it was called; HANDS_REAL_EAR=<path to ear.sh> also runs the real one.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hall-ear-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
process.env.DB_PATH = path.join(dir, 'hall.db');
process.env.SESSION_SECRET ??= 'test-secret';
process.env.HOST = '127.0.0.1';
process.env.BILSKIRNIR_WHISPER_GPU = 'off';
process.env.BILSKIRNIR_WHISPER_CLI = '/opt/whisper/whisper-cli';
process.env.BILSKIRNIR_WHISPER_MODEL = '/opt/whisper/ggml-small.bin';
const ear = path.join(dir, 'ear.sh');
process.env.BILSKIRNIR_EAR = ear;
// a stand-in ffmpeg (CI has none): it writes the recording it is given to the wav it is asked for
const ffmpeg = path.join(dir, 'ffmpeg');
fs.writeFileSync(ffmpeg, '#!/usr/bin/env bash\nout="${@: -1}"; cat > "$out"\n', { mode: 0o755 });
if (!process.env.HANDS_REAL_EAR) process.env.BILSKIRNIR_FFMPEG = ffmpeg;
const { whisperTranscribe } = await import('../src/voice-house.js');
const speech = fs.readFileSync(path.resolve(import.meta.dirname, '../../tests/ask-weather.wav'));

const stand = (body: string) => fs.writeFileSync(ear, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });

test('the hall hands the recording to the ear and reads its JSON', async () => {
  stand(`printf '%s\\n' "$@" > ${JSON.stringify(path.join(dir, 'args'))}; echo "bin=$SNOTRA_WHISPER_BIN" >> ${JSON.stringify(path.join(dir, 'args'))}
  head -c 4 "$1" | grep -q RIFF || { echo "not a wav" >&2; exit 2; }
  echo 'ear[3]{engine,model,text}: (a table line the hall skips)'
  echo '{"engine": "whisper-cli", "model": "small", "language": "sv", "text": " He said \\"yes\\", [BLANK_AUDIO] then left. "}'`);
  const text = await whisperTranscribe(speech, 'sv');
  assert.equal(text, 'He said "yes", then left.');
  const args = fs.readFileSync(path.join(dir, 'args'), 'utf8').split('\n');
  for (const want of ['--json', '--model', '/opt/whisper/ggml-small.bin', '--language', 'sv', '--cpu', 'bin=/opt/whisper/whisper-cli']) assert.ok(args.includes(want), `${want} in ${args.join(' ')}`);
});

test('silence measured by the ear is no words, not an error', async () => {
  stand('echo "NO AUDIO"; exit 3');
  assert.equal(await whisperTranscribe(speech), '');
});

test('an ear that fails, or one too old for --json, is named', async () => {
  stand('echo "no engine" >&2; exit 1');
  await assert.rejects(whisperTranscribe(speech), /Rödd's ear could not hear it: no engine/);
  stand('echo \'ear[3]{engine,model,text}:\'; echo \'  "whisper-cli","small","hello"\'');
  await assert.rejects(whisperTranscribe(speech), /older than --json/);
  fs.rmSync(ear);
  await assert.rejects(whisperTranscribe(speech), /Rödd's ear is not here/);
});

test('the real ear hears the recording', { skip: !process.env.HANDS_REAL_EAR && 'HANDS_REAL_EAR is not set' }, async () => {
  fs.copyFileSync(process.env.HANDS_REAL_EAR!, ear);
  process.env.BILSKIRNIR_WHISPER_CLI = path.join(os.homedir(), 'whisper.cpp.src/build/bin/whisper-cli');
  process.env.BILSKIRNIR_WHISPER_MODEL = path.join(os.homedir(), 'whisper.cpp/models/ggml-small.en.bin');
  const fresh = await import(`../src/voice-house.js?real=${Date.now()}`);
  const text = await fresh.whisperTranscribe(fs.readFileSync(process.env.HANDS_REAL_WEBM ?? path.resolve(import.meta.dirname, '../../tests/ask-weather.wav')), 'en');
  assert.match(text, /weather in Tokyo/i);
});
