// wake.mjs — "Hey Vár": the three states and what moves between them. Pure; the desk and the phone use the same
// phrases, the same grammar for the on-device recogniser (Vosk) and the same rules.
//   awake   listening (and, in Skydive mode, able to see)
//   asleep  only the wake phrase is listened for
//   off     nothing is listened for, until the person turns it on by hand
// "Vár" is not in the small English model's words, so it is spelled as the words it is heard as.
export const NAMES = ['var', 'war', 'bar'];
// the decoys give the recogniser somewhere else to go: without them "hey there" is forced into "hey var"
const DECOYS = ['hey there', 'hey bob', 'hey what', 'hey where', 'hey man', 'hey', 'there', 'var', 'were', 'where', 'very', 'their', 'far', 'car'];
export const GRAMMAR = ['hey var', 'hey war', ...NAMES.flatMap((n) => [`${n} go to sleep`, `${n} stop listening`]), ...DECOYS, '[unk]'];
const NAME = `(${NAMES.join('|')})`;

/** What a finished utterance asks for → 'wake' | 'sleep' | 'off' | null. A wake is the phrase and nothing else. */
export function classify(text, confidence = 1) {
  const said = String(text || '').trim();
  if (confidence < 0.5) return null;
  if (new RegExp(`\\b${NAME} go to sleep\\b`).test(said)) return 'sleep';
  if (new RegExp(`\\b${NAME} stop listening\\b`).test(said)) return 'off';
  return new RegExp(`^hey ${NAME}$`).test(said) ? 'wake' : null;
}

/** The next state. Only the person's own hand brings her back from off; no phrase is heard there at all. */
export function next(state, event) {
  if (event === 'tap') return state === 'off' ? 'asleep' : state === 'asleep' ? 'awake' : 'asleep';
  if (state === 'off') return 'off';
  if (event === 'off') return 'off';
  if (event === 'sleep') return 'asleep';
  if (event === 'wake') return 'awake';
  return state;
}
