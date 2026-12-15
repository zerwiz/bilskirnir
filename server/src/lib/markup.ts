// A model's control markup is never shown or spoken. DeepSeek writes its tool calls in a markup of its own (DSML):
// `<｜DSML｜function_calls> <｜DSML｜invoke name=…> … </｜DSML｜invoke> </｜DSML｜function_calls>`. When it arrives as plain
// content, the text reaches the transcript: on 2026-12-15 Nanna wrote "</DSML invoke> </DSML calls>" on a live call.
// Same rules as Ymir's bin/voice/control_markup.py (which guards the speech engine). A call block (open tag to close
// tag) is dropped whole; with `partial`, an unfinished tag at the end is hidden until it can be judged.
const MAX_TAG = 120;
const CONTROL = /dsml|[|｜]|tool[_▁ ]?(?:calls?|sep|outputs?)|function_calls?|^\/?\s*(?:invoke|parameter)\b/i;
const BLOCK = /function_calls|tool[_▁ ]?calls?(?:[_▁ ]?begin)?/i;
const isControl = (inner: string) => CONTROL.test(inner.trim());
const isBlockOpen = (inner: string) => { const s = inner.trim(); return !s.startsWith('/') && isControl(s) && BLOCK.test(s) && !/end/i.test(s); };
const isBlockClose = (inner: string) => { const s = inner.trim(); return isControl(s) && BLOCK.test(s) && (s.startsWith('/') || /end/i.test(s)); };

export function stripControlMarkup(text: string, partial = false): string {
  if (!text.includes('<')) return text;
  let out = ''; let i = 0; let inBlock = false;
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt < 0) { if (!inBlock) out += text.slice(i); break; }
    if (!inBlock) out += text.slice(i, lt);
    const gt = text.indexOf('>', lt);
    if (gt < 0 && text.length - lt <= MAX_TAG) { if (!partial && !inBlock && !isControl(text.slice(lt + 1))) out += text.slice(lt); break; }
    const inner = gt < 0 ? '' : text.slice(lt + 1, gt);
    if (gt < 0 || gt - lt > MAX_TAG || inner.includes('<') || inner.includes('\n')) { if (!inBlock) out += '<'; i = lt + 1; continue; }
    if (inBlock) { if (isBlockClose(inner)) inBlock = false; i = gt + 1; continue; }
    if (isBlockOpen(inner)) inBlock = true;
    else if (!isControl(inner)) out += text.slice(lt, gt + 1);
    i = gt + 1;
  }
  return out.replace(/[ \t]{2,}/g, ' ').trim() === '' ? '' : out.replace(/[ \t]{2,}/g, ' ');
}
