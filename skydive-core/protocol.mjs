// protocol.mjs — the wire shapes of Skydive mode, shared by every platform (desktop today, a phone app next).
// Pure: no Node, no DOM, no platform calls. See PROTOCOL.md for the shapes in words.
//
// Coordinates are integers 0..GRID relative to the frame's width and height, so a frame may be downscaled for the
// model and an overlay of any size or density draws the same mark in the same place.
export const GRID = 1000;
export const MAX_MARKS = 12;
export const MAX_LABEL = 80;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(GRID, Math.max(0, v))) : null);
const text = (v, max = MAX_LABEL) => String(v ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);

/** One mark from untrusted model output → a clean mark, or null. */
export function cleanMark(m) {
  if (!m || typeof m !== 'object') return null;
  if (m.type === 'label') {
    const x = num(m.x), y = num(m.y), t = text(m.text ?? m.label);
    return x === null || y === null || !t ? null : { type: 'label', x, y, text: t };
  }
  if (m.type !== 'box' && m.type !== 'arrow') return null;
  let x1 = num(m.x1), y1 = num(m.y1), x2 = num(m.x2), y2 = num(m.y2);
  if ([x1, y1, x2, y2].includes(null)) return null;
  if (m.type === 'box') {
    [x1, x2] = [Math.min(x1, x2), Math.max(x1, x2)];
    [y1, y2] = [Math.min(y1, y2), Math.max(y1, y2)];
    if (x2 - x1 < 2 || y2 - y1 < 2) return null;
  }
  return { type: m.type, x1, y1, x2, y2, label: text(m.label) };
}

export function cleanMarks(list) {
  return (Array.isArray(list) ? list : []).map(cleanMark).filter(Boolean).slice(0, MAX_MARKS);
}

/** The first balanced {...} in a model's answer, or null (models wrap JSON in prose and fences). */
export function firstJson(raw) {
  const s = String(raw ?? '');
  for (let start = s.indexOf('{'); start >= 0; start = s.indexOf('{', start + 1)) {
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < s.length; i++) {
      const c = s[i];
      if (esc) { esc = false; continue; }
      if (inStr) { if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        try { return JSON.parse(s.slice(start, i + 1)); } catch { break; }
      }
    }
  }
  return null;
}

/** A model's reply → { answer, marks }. Prose with no JSON is an answer with nothing to draw. */
export function parseReply(raw) {
  const obj = firstJson(raw);
  if (!obj || typeof obj !== 'object') return { answer: text(raw, 1200), marks: [] };
  return { answer: text(obj.answer, 1200), marks: cleanMarks(obj.marks) };
}

/** Grid coordinates → pixels of a surface of `width` × `height` (logical or physical, the caller's choice). */
export function toPixels(mark, width, height) {
  const px = (v) => Math.round((v / GRID) * width);
  const py = (v) => Math.round((v / GRID) * height);
  if (mark.type === 'label') return { ...mark, x: px(mark.x), y: py(mark.y) };
  return { ...mark, x1: px(mark.x1), y1: py(mark.y1), x2: px(mark.x2), y2: py(mark.y2) };
}
