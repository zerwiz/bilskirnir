// The words that work the Docs panel by voice (plan 452 step 6).
//   npx tsx tests/doc-voice.mts
import { matchDocCommand } from '../web/src/docs/voice-commands.ts';

let failed = 0;
const is = (said: string, want: string | null) => {
  const got = matchDocCommand(said);
  const pass = got === want;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${JSON.stringify(said)} -> ${got}`);
  if (!pass) failed++;
};

for (const s of ['undo that', 'Undo that.', 'okay, undo it', 'please undo the last change', 'Revert that!', 'take back that', 'undo']) is(s, 'undo');
for (const s of ['save', 'Save it.', 'ok save the document', 'save my changes please', 'so save that']) is(s, 'save');
for (const s of ['stop', 'Stop!', 'wait', 'hold on', 'stop editing', 'pause please']) is(s, 'stop');
for (const s of ['show me', 'show me the document', 'open the docs panel', 'let me see it', 'bring up the editor']) is(s, 'show');
// speech that only contains a command word is the agent's, not the panel's
for (const s of ['I would not save it until we are sure', 'can you undo the part about signing and add a new heading instead', 'stop the build on nidavellir', 'open', 'show me the fleet board and the calls', '', 'save the world', 'what does undo do']) is(s, null);
process.exit(failed ? 1 : 0);
