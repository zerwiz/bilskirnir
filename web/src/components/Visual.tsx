// Inline visuals in a reply (plan 259 §15.9 track D, item 3): a chart, a small HTML or SVG view, or a Markdown view,
// written by the agent as a fenced block and drawn in the thread on the house cloth.
//
//   ```chart     a JSON spec: {"type":"bar"|"line","title","unit","labels":[…],"series":[{"name","values":[…]}]}
//   ```html      a small page; ```svg an SVG drawing
//   ```view      Markdown, set as a framed view (the same safe renderer as the chat: no raw HTML)
//
// HTML, SVG and charts are drawn in a sandboxed frame: `sandbox="allow-scripts"` without `allow-same-origin`, so the
// frame is an opaque origin that cannot read this window, its cookies or the hall's API; a Content-Security-Policy
// inside it allows no network at all (no fetch, no image or font from anywhere but the page itself), no forms, no
// popups and no navigation of this window. The frame only tells us its height.
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import cloth from '@design/tokens.css?raw';

export const VISUAL_LANGS = new Set(['chart', 'html', 'svg', 'view']);

const MAX_SOURCE = 200_000;
const MAX_HEIGHT = 720;

/** The frame's own policy: nothing leaves, nothing loads from outside the page. */
const CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'";

/** The cloth inside the frame: the tokens, then a quiet page that reads them. No colour and no size is written here;
 *  chart series follow the cloth's order (docs/design.md §5.3): bronze, steel, bone. Blood marks only what is really bad. */
const FRAME_STYLE = `
html{color-scheme:dark;background:var(--ymir-bg-1)}
html,body{margin:0;background:var(--ymir-bg-1);color:var(--ymir-text-0);font:var(--ymir-s-body) var(--ymir-font-body)}
body{padding:var(--ymir-space-3)}
h1,h2,h3{font-family:var(--ymir-font-head);font-weight:600;color:var(--ymir-text-0);margin:0 0 var(--ymir-space-2)}
a{color:var(--ymir-chisel)}
code,pre,table{font:var(--ymir-s-caption) var(--ymir-font-mono)}
table{border-collapse:collapse}th,td{border-bottom:1px solid var(--ymir-steel-1);padding:var(--ymir-space-1) var(--ymir-space-2);text-align:start}
th{color:var(--ymir-text-2);font-weight:500}
.chart{display:block;max-width:100%;height:auto;overflow:visible}
.chart text{font:var(--ymir-s-mono-s) var(--ymir-font-mono);fill:var(--ymir-text-2)}
.chart .label{fill:var(--ymir-text-0)}
.chart .grid{stroke:var(--ymir-steel-1);stroke-width:1}
.chart .axis{stroke:var(--ymir-steel-2);stroke-width:1}
.chart .s0{fill:var(--ymir-cyan-1);stroke:var(--ymir-cyan-1)}
.chart .s1{fill:var(--ymir-violet-1);stroke:var(--ymir-violet-1)}
.chart .s2{fill:var(--ymir-text-2);stroke:var(--ymir-text-2)}
.chart path.line{fill:none;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.chart .l1{stroke-dasharray:6 4}.chart .l2{stroke-dasharray:2 4}
.chart .hit{fill:transparent;stroke:none;cursor:default}
.chart .hit:hover+.tip,.chart .hit:focus+.tip{display:block}
.chart .tip{display:none}
.chart .tip rect{fill:var(--ymir-bg-3);stroke:var(--ymir-steel-2)}
.chart .tip text{fill:var(--ymir-text-0)}
.legend{display:flex;flex-wrap:wrap;gap:var(--ymir-space-3);margin:var(--ymir-space-2) 0 0;font:var(--ymir-s-caption) var(--ymir-font-mono);color:var(--ymir-text-2)}
.legend i{display:inline-block;width:14px;height:0;border-top:3px solid;vertical-align:middle;margin-inline-end:var(--ymir-space-1)}
.legend .k0{border-color:var(--ymir-cyan-1)}.legend .k1{border-color:var(--ymir-violet-1);border-top-style:dashed}.legend .k2{border-color:var(--ymir-text-2);border-top-style:dotted}
`;

/** Tells the hall how tall the page is, so the frame grows to fit (capped) and never scrolls the thread sideways. */
const SIZER = (id: string) => `<script>(function(){var id=${JSON.stringify(id)};function h(){var d=document.documentElement,b=document.body;
parent.postMessage({ymirVisual:id,height:Math.ceil(Math.max(d.scrollHeight,b?b.scrollHeight:0,b?b.getBoundingClientRect().height:0))},'*')}
var ro=new ResizeObserver(h);ro.observe(document.documentElement);if(document.body)ro.observe(document.body);
addEventListener('load',function(){h();requestAnimationFrame(h);setTimeout(h,250)});h()})()</script>`;

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface ChartSpec {
  type?: 'bar' | 'line';
  title?: string;
  unit?: string;
  labels: string[];
  series: { name: string; values: (number | null)[] }[];
}

/** Read a chart spec, or say plainly why it cannot be drawn. At most three series (the cloth has three marks). */
export function parseChart(source: string): { spec?: ChartSpec; error?: string } {
  let raw: any;
  try { raw = JSON.parse(source); } catch { return { error: 'The chart is not valid JSON.' }; }
  const labels = Array.isArray(raw?.labels) ? raw.labels.map(String).slice(0, 60) : null;
  const series = Array.isArray(raw?.series) ? raw.series : null;
  if (!labels?.length || !series?.length) return { error: 'A chart needs "labels" and at least one entry in "series".' };
  if (series.length > 3) return { error: `A chart draws at most three series; this one has ${series.length}. Split it into small charts.` };
  const clean = series.map((s: any, i: number) => ({
    name: String(s?.name ?? `Series ${i + 1}`).slice(0, 40),
    values: labels.map((_: string, j: number) => { const v = Array.isArray(s?.values) ? s.values[j] : null; return typeof v === 'number' && Number.isFinite(v) ? v : null; }),
  }));
  const type = raw.type === 'line' ? 'line' : 'bar';
  return { spec: { type, title: raw.title ? String(raw.title).slice(0, 120) : undefined, unit: raw.unit ? String(raw.unit).slice(0, 12) : undefined, labels, series: clean } };
}

const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : String(Math.round(v * 100) / 100));

/** One axis, a recessive grid, thin marks, every series named at its end, a hover note per mark, and the numbers as a table. */
export function chartHtml(spec: ChartSpec, width = 640): string {
  const W = Math.round(Math.min(860, Math.max(260, width))), H = W < 480 ? 220 : 260, L = 48, R = spec.series.length > 1 ? 96 : 16, T = 12, B = 32;
  const pw = W - L - R, ph = H - T - B;
  const all = spec.series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const max = Math.max(0, ...all), min = Math.min(0, ...all);
  const span = max - min || 1;
  const step = Math.pow(10, Math.floor(Math.log10(span / 4)));
  const tick = [1, 2, 5, 10].map((m) => m * step).find((t) => span / t <= 5) ?? step * 10;
  const top = Math.ceil(max / tick) * tick, bottom = Math.floor(min / tick) * tick;
  const y = (v: number) => T + ph - ((v - bottom) / (top - bottom || 1)) * ph;
  const n = spec.labels.length;
  const band = pw / n;
  const x = (i: number) => L + band * i + band / 2;
  const unit = spec.unit ? ` ${esc(spec.unit)}` : '';
  const parts: string[] = [];
  for (let v = bottom; v <= top + 1e-9; v += tick) {
    parts.push(`<line class="${v === 0 ? 'axis' : 'grid'}" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`);
  }
  const every = Math.ceil(n / Math.max(3, Math.floor(pw / 56)));
  spec.labels.forEach((l, i) => { if (i % every === 0) parts.push(`<text x="${x(i)}" y="${H - 10}" text-anchor="middle">${esc(l.slice(0, 12))}</text>`); });
  const tip = (cx: number, cy: number, text: string) => {
    const w = Math.min(220, 12 + text.length * 7);
    const tx = Math.min(Math.max(cx - w / 2, 0), W - w);
    return `<g class="tip"><rect x="${tx}" y="${Math.max(cy - 34, 0)}" width="${w}" height="24" rx="4"/><text x="${tx + 6}" y="${Math.max(cy - 34, 0) + 16}">${esc(text)}</text></g>`;
  };
  if (spec.type === 'bar') {
    const k = spec.series.length, gap = 2, inner = Math.max(2, Math.min(28, (band * 0.7 - gap * (k - 1)) / k));
    spec.series.forEach((s, si) => s.values.forEach((v, i) => {
      if (v === null) return;
      const bx = x(i) - (inner * k + gap * (k - 1)) / 2 + si * (inner + gap);
      const y0 = y(Math.max(0, v)), h = Math.max(1, Math.abs(y(v) - y(0)));
      parts.push(`<rect class="s${si}" x="${bx}" y="${y0}" width="${inner}" height="${h}" rx="2"/>`);
      parts.push(`<rect class="hit" tabindex="0" x="${bx - 2}" y="${T}" width="${inner + 4}" height="${ph}"><title>${esc(`${s.name}, ${spec.labels[i]}: ${fmt(v)}${spec.unit ? ' ' + spec.unit : ''}`)}</title></rect>`);
      parts.push(tip(bx + inner / 2, y0, `${s.name} · ${spec.labels[i]}: ${fmt(v)}${spec.unit ? ' ' + spec.unit : ''}`));
    }));
  } else {
    spec.series.forEach((s, si) => {
      let d = '';
      s.values.forEach((v, i) => { if (v === null) return; d += `${d ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; });
      parts.push(`<path class="line s${si} l${si}" d="${d}"/>`);
      s.values.forEach((v, i) => {
        if (v === null) return;
        parts.push(`<circle class="hit" tabindex="0" cx="${x(i)}" cy="${y(v)}" r="10"><title>${esc(`${s.name}, ${spec.labels[i]}: ${fmt(v)}${spec.unit ? ' ' + spec.unit : ''}`)}</title></circle>`);
        parts.push(tip(x(i), y(v), `${s.name} · ${spec.labels[i]}: ${fmt(v)}${spec.unit ? ' ' + spec.unit : ''}`));
      });
    });
  }
  // every series named at its last value, so identity never rests on colour alone
  if (spec.series.length > 1) {
    const ends = spec.series.map((s, si) => { let i = s.values.length - 1; while (i >= 0 && s.values[i] === null) i--; return { si, name: s.name, yy: i >= 0 ? y(s.values[i] as number) : T }; })
      .sort((a, b) => a.yy - b.yy);
    for (let i = 1; i < ends.length; i++) if (ends[i].yy - ends[i - 1].yy < 14) ends[i].yy = ends[i - 1].yy + 14;
    for (const e of ends) parts.push(`<text class="label" x="${W - R + 6}" y="${e.yy + 4}">${esc(e.name.slice(0, 12))}</text>`);
  }
  const legend = spec.series.length > 1 ? `<div class="legend">${spec.series.map((s, i) => `<span><i class="k${i}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  const table = `<details><summary>The numbers</summary><table><thead><tr><th></th>${spec.series.map((s) => `<th>${esc(s.name)}${unit}</th>`).join('')}</tr></thead><tbody>${
    spec.labels.map((l, i) => `<tr><th>${esc(l)}</th>${spec.series.map((s) => `<td>${s.values[i] === null ? '—' : fmt(s.values[i] as number)}</td>`).join('')}</tr>`).join('')}</tbody></table></details>`;
  const label = esc(spec.title ?? `${spec.type === 'line' ? 'Line' : 'Bar'} chart of ${spec.series.map((s) => s.name).join(', ')}`);
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${parts.join('')}</svg>${legend}${table}`;
}

/** The whole document a frame is given. */
export function frameDocument(id: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">`
    + `<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><style>${cloth}${FRAME_STYLE}</style></head><body>${body}${SIZER(id)}</body></html>`;
}

function Frame({ title, body }: { title: string; body: string }) {
  const id = useId();
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(160);
  const doc = useMemo(() => frameDocument(id, body), [id, body]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow || e.data?.ymirVisual !== id) return;
      const h = Number(e.data.height);
      // a page measured before its first layout reports almost nothing: keep the last true height
      if (Number.isFinite(h) && h >= 24) setHeight(Math.min(MAX_HEIGHT, h));
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [id]);
  return <iframe ref={ref} className="visual__frame" title={title} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={doc} style={{ height }} />;
}

const KIND_LABEL: Record<string, string> = { chart: 'Chart', html: 'View', svg: 'Drawing', view: 'View' };

/** A fenced block of one of the visual kinds, drawn in place; a block it cannot draw says why and shows its source. */
export const Visual = memo(function Visual({ lang, source }: { lang: string; source: string }) {
  const [showSource, setShowSource] = useState(false);
  // a chart is drawn at the frame's real width, so its words stay at their size on a phone
  const box = useRef<HTMLElement>(null);
  const [width, setWidth] = useState<number | null>(lang === 'chart' ? null : 640);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || lang !== 'chart') return;
    const measure = () => setWidth((w) => { const next = Math.round(el.clientWidth) - 24; return w !== null && Math.abs(w - next) < 8 ? w : next; });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [lang]);
  const tooBig = source.length > MAX_SOURCE;
  let body: string | null = null;
  let error: string | null = tooBig ? `This ${KIND_LABEL[lang].toLowerCase()} is too large to draw (${Math.round(source.length / 1000)} KB; the most is ${MAX_SOURCE / 1000} KB).` : null;
  let title = KIND_LABEL[lang];
  if (!error && lang === 'chart') {
    const r = parseChart(source);
    if (r.error) error = r.error; else { body = width === null ? null : chartHtml(r.spec!, width); title = r.spec!.title ?? 'Chart'; }
  } else if (!error && (lang === 'html' || lang === 'svg')) {
    body = source;
  }
  return (
    <figure ref={box} className={`visual visual--${lang}`}>
      <figcaption className="visual__head">
        <span className="visual__kind">{title}</span>
        <button type="button" className="visual__toggle" aria-pressed={showSource} onClick={() => setShowSource((v) => !v)}>
          {showSource ? 'Show the drawing' : 'Show the source'}
        </button>
      </figcaption>
      {error && <p className="visual__error" role="note">{error}</p>}
      {showSource || error ? (
        <pre className="visual__source"><code>{source}</code></pre>
      ) : lang === 'view' ? (
        <div className="visual__view md"><ReactMarkdown remarkPlugins={[remarkGfm]}>{source}</ReactMarkdown></div>
      ) : body === null ? (
        <div className="visual__wait" aria-busy="true" />
      ) : (
        <Frame key={`${body.length}:${width}`} title={title} body={body} />
      )}
    </figure>
  );
});
