// Who holds a screen: the person (Take control) or the agent. The relay (vnc.ts) says when a person takes a
// screen and when they let it go, and the computer-use hands (skydive-desk.ts) stand still while it is held.
const held = new Map<string, number>();

export function holdControl(botId: string): () => void {
  held.set(botId, (held.get(botId) ?? 0) + 1);
  let freed = false;
  return () => {
    if (freed) return;
    freed = true;
    const n = (held.get(botId) ?? 1) - 1;
    if (n <= 0) held.delete(botId); else held.set(botId, n);
  };
}

export const controlHeld = (botId: string) => (held.get(botId) ?? 0) > 0;
