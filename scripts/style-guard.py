#!/usr/bin/env python3
"""style-guard.py — no colour, font family or pixel font size is written outside the house cloth's tokens.

The cloth (Ymir's design system, vendored with cloth-sync.sh) is the one source of colour and type: a screen reads
`var(--ymir-*)` and never writes `#c9973f`, `font-family: "Cormorant"` or `font-size: 13px` itself (plan 259 §15.15,
Ymir docs/design.md §0 and §7).

  style-guard.py [--baseline FILE] [--write-baseline] [--skip PATH]... PATH...

Each PATH (a file or a folder, searched for .css .html .js .jsx .ts .tsx .vue .py) is read line by line for:

  hex        a hex colour            #c9973f  #fff  #1C1C1C14
  colour-fn  a colour function       rgb(…)  rgba(…)  hsl(…)  — unless its arguments are only var(…)
  font       a font family by name   font-family: "Newsreader", …   font: 400 20px/1 "Cormorant", serif
  px-font    a pixel font size       font-size: 13px   font: 600 14px …

Skipped: the vendored cloth (any folder holding cloth-sync.sh), node_modules and build output, tests (a `tests/` or
`test/` folder, `test_*.py`, `*.test.ts`), symlinked files (read once, where they live), and any line carrying
`style-guard: allow` with a reason after it. --skip names a folder to leave out (the cloth before its sync script lands).

The baseline is the debt the repository already carried when the guard came: `kind<TAB>file<TAB>count`. The guard
fails when a file gains a finding the baseline does not allow, so the debt can only shrink. When a file's count
falls, the guard says so, and --write-baseline records the lower number.

Exit: 0 nothing new · 1 a new hard-coded style (each printed with file and line) · 2 usage.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
from collections import Counter

EXTS = {".css", ".html", ".js", ".jsx", ".mjs", ".ts", ".tsx", ".vue", ".py"}
SKIP_DIRS = {"node_modules", ".git", "dist", "build", "out", "__pycache__", "vendor", "tests", "test", "__tests__"}
TEST_FILE = re.compile(r"(^test_.*\.py$|\.(test|spec)\.[cm]?[jt]sx?$)")
FAMILIES = r"Cormorant|Newsreader|IBM Plex Mono|Plex Mono|Noto Sans Runic|Georgia|Inter|Roboto|Arial|Helvetica|" \
           r"Segoe UI|SF Pro|SF Mono|Menlo|Monaco|Consolas|Cascadia|JetBrains Mono|Fira|Courier|Times|ui-monospace|" \
           r"ui-sans-serif|ui-serif|system-ui|-apple-system|BlinkMacSystemFont|sans-serif|serif|monospace|cursive"
RULES = [
    ("hex", re.compile(r"(?<![\w&/?=.-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])")),
    ("colour-fn", re.compile(r"\b(?:rgba?|hsla?)\(\s*(?!var\()[^)]*\d")),
    ("font", re.compile(r"font(?:-family)?\s*:\s*[^;{}]*?(?<![\w-])[\"']?(?:" + FAMILIES + r")\b", re.I)),
    ("font", re.compile(r"fontFamily\s*:\s*[\"'`][^\"'`]*(?:" + FAMILIES + r")", re.I)),
    ("px-font", re.compile(r"font-size\s*:\s*\d+(?:\.\d+)?px|font\s*:\s*(?:[a-z0-9-]+\s+)*\d+(?:\.\d+)?px", re.I)),
    ("px-font", re.compile(r"fontSize\s*:\s*(?:[\"'`]\d+(?:\.\d+)?px|\d+(?:\.\d+)?\s*[,}])")),
]
ALLOW = "style-guard: allow"


def files_under(paths: list[str], skip: tuple = ()):
    skip = tuple(os.path.normpath(s) for s in skip)
    for p in paths:
        if os.path.isfile(p):
            yield p
            continue
        for root, dirs, names in os.walk(p):
            if os.path.normpath(root).startswith(skip) if skip else False:
                dirs[:] = []
                continue
            if "cloth-sync.sh" in names:          # the vendored cloth is the source, not a call site
                dirs[:] = []
                continue
            dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
            for n in sorted(names):
                full = os.path.join(root, n)
                if os.path.splitext(n)[1] in EXTS and not TEST_FILE.match(n) and not os.path.islink(full):
                    yield full


def scan(paths: list[str], skip: tuple = ()):
    """-> (findings: list[(kind, file, line_no, text)], counts: Counter[(kind, file)])"""
    findings, counts = [], Counter()
    for f in files_under(paths, skip):
        rel = os.path.relpath(f).replace(os.sep, "/")
        try:
            lines = open(f, encoding="utf-8", errors="replace").read().splitlines()
        except OSError:
            continue
        for i, line in enumerate(lines, 1):
            if ALLOW in line:
                continue
            for kind, rx in RULES:
                hits = rx.findall(line)
                if kind == "hex":                  # "#1043" is a pull request, not a colour
                    hits = [h for h in hits if not (h[1:].isdigit() and len(h) == 5)]
                n = len(hits)
                if n:
                    counts[(kind, rel)] += n
                    findings.append((kind, rel, i, line.strip()[:140]))
    return findings, counts


def read_baseline(path: str) -> Counter:
    base = Counter()
    if path and os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            if line.strip() and not line.startswith("#"):
                kind, f, n = line.rstrip("\n").split("\t")
                base[(kind, f)] = int(n)
    return base


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--baseline", default="")
    ap.add_argument("--write-baseline", action="store_true")
    ap.add_argument("--skip", action="append", default=[], help="a folder not to read (repeatable)")
    ap.add_argument("paths", nargs="+")
    a = ap.parse_args()
    findings, counts = scan(a.paths, tuple(a.skip))
    if a.write_baseline:
        if not a.baseline:
            print("error: --write-baseline needs --baseline FILE", file=sys.stderr)
            return 2
        with open(a.baseline, "w", encoding="utf-8") as fh:
            fh.write("# style-guard baseline: hard-coded styles this repository carried before the guard (kind, file,"
                     " count).\n# It may only shrink. Regenerate after a cleanup: style-guard.py --baseline <this>"
                     " --write-baseline <paths>\n")
            for (kind, f), n in sorted(counts.items(), key=lambda kv: (kv[0][1], kv[0][0])):
                fh.write(f"{kind}\t{f}\t{n}\n")
        print(f"style-guard: baseline written, {sum(counts.values())} findings in {len({f for _, f in counts})} files")
        return 0
    base = read_baseline(a.baseline)
    over = {k for k, n in counts.items() if n > base.get(k, 0)}
    for kind, f, i, text in findings:
        if (kind, f) in over:
            print(f"{f}:{i}: {kind}: {text}")
    for (kind, f) in sorted(over, key=lambda k: (k[1], k[0])):
        print(f"NEW  {f}: {counts[(kind, f)]} {kind} (baseline allows {base.get((kind, f), 0)}) — read the token instead:"
              f" var(--ymir-*) for colour and type")
    lower = sorted(k for k, n in base.items() if counts.get(k, 0) < n)
    for kind, f in lower:
        print(f"note {f}: {kind} fell from {base[(kind, f)]} to {counts.get((kind, f), 0)} — lower the baseline"
              f" (--write-baseline)")
    total, debt = sum(counts.values()), sum(base.values())
    if over:
        print(f"style-guard: REFUSED — {len(over)} file/kind pair(s) gained a hard-coded style")
        return 1
    print(f"style-guard: clean — no new hard-coded style ({total} known, baseline {debt})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
