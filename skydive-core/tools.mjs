// tools.mjs — the tools the voice mind is given while the window can see a screen, and what each does.
export const TOOL_DEFS = [
  { type: 'function', name: 'skydive_mode', description: 'Switch Skydive mode (watching the screen) on or off. Call with on=true when asked to watch the screen, on=false when asked to stop watching.',
    parameters: { type: 'object', properties: { on: { type: 'boolean' } }, required: ['on'] } },
  { type: 'function', name: 'screen_look', description: 'Look at the screen now and answer a question about it ("what am I looking at"). Needs Skydive mode on.',
    parameters: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] } },
  { type: 'function', name: 'screen_point', description: 'Look at the screen and draw a box or arrow on the thing asked for ("show me where the dark mode switch is"). Needs Skydive mode on. Only points; it never clicks.',
    parameters: { type: 'object', properties: { target: { type: 'string', description: 'what to show, in the person\'s words' } }, required: ['target'] } },
  { type: 'function', name: 'screen_do', description: 'Do something on the screen (click, type, scroll), one visible step at a time. ONLY when the person asks you to do it ("do it", "turn it on"); to show where, use screen_point. Needs Skydive mode on.',
    parameters: { type: 'object', properties: { goal: { type: 'string', description: 'what to get done, in the person\'s words' } }, required: ['goal'] } },
  { type: 'function', name: 'screen_confirm', description: 'Continue a waiting risky step AFTER the person has said yes. It does nothing unless they really said it.',
    parameters: { type: 'object', properties: {} } },
  { type: 'function', name: 'screen_stop', description: 'Stop at once and take every drawing off the screen ("stop", "clear that").',
    parameters: { type: 'object', properties: {} } },
];

/** With other machines configured, the three screen tools take the machine to work on. */
export function toolDefs(machines = []) {
  if (!machines.length) return TOOL_DEFS;
  const machine = { type: 'string', enum: machines, description: 'another machine to work on; leave out for this one' };
  return TOOL_DEFS.map((t) => (/screen_(look|point|do)/.test(t.name)
    ? { ...t, parameters: { ...t.parameters, properties: { ...t.parameters.properties, machine } } } : t));
}

export const TOOL_NAMES = TOOL_DEFS.map((t) => t.name);

export async function runTool(skydive, name, args = {}) {
  if (name === 'skydive_mode') {
    const on = await skydive.setMode(args.on === true || args.on === 'true');
    return { output: on ? 'Skydive mode is on: the screen can be looked at when asked.' : 'Skydive mode is off.' };
  }
  if (name === 'screen_stop') { await skydive.stop(); return { output: 'Stopped; the screen is clear.' }; }
  if (name === 'screen_do') {
    const r = await skydive.act(String(args.goal || ''));
    return { output: r.answer, ask: r.ask };
  }
  if (name === 'screen_confirm') return { output: (await skydive.confirm()).answer };
  if (name === 'screen_look' || name === 'screen_point') {
    const point = name === 'screen_point';
    const question = String((point ? args.target && `Show me where: ${args.target}` : args.question) || 'What is on the screen?').slice(0, 500);
    const r = await skydive.look(question, { point });
    return { output: point && r.ok && !r.marks.length ? `${r.answer} (nothing was drawn)` : r.answer };
  }
  return { output: `unknown tool ${name}` };
}
