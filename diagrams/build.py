"""Build every diagram in this repo and embed it in the READMEs.

    python diagrams/build.py [--archify PATH]

Sources (short text files, see diagrams/README.md):
  diagrams/flows/*.flow    → Archify "lifecycle" diagrams
  diagrams/cycles/*.cycle  → circle diagrams drawn by this script (Archify has no circular layout)
  root README.md tables    → Archify "architecture" mind map of every project

Output: diagrams/svg/<name>-light.svg and <name>-dark.svg, then each README gets a
<picture> (light/dark) with the original diagram kept in a collapsible "Text version".

Archify is not a dependency: pass --archify (or set ARCHIFY_DIR) to a clone of
https://github.com/tt-a1i/archify, otherwise a shallow clone is made in the system temp folder.
Only Node.js >= 18 is needed to run it.
"""
import argparse
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
DIAGRAMS = ROOT / "diagrams"
SVG_DIR = DIAGRAMS / "svg"
ARCHIFY_REPO = "https://github.com/tt-a1i/archify.git"
TIERS = [(1, 16, "foundation", "Foundation", "cloud"),
         (17, 24, "senior", "Senior / Staff", "security"),
         (25, 34, "rag", "RAG patterns", "database")]


# ---------- sources ----------

def parse_source(path: Path):
    """Parse a .flow / .cycle file: `key: value` headers, state lines, `a > b : label [variant]` lines."""
    d = {"name": path.stem, "states": [], "edges": [], "steps": []}
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if m := re.match(r"^(title|page|replaces|after|center|main):\s*(.+)$", line):
            d[m[1]] = m[2].strip()
        elif m := re.match(r"^step:\s*([^|]+?)\s*(?:\|\s*(.*))?$", line):
            d["steps"].append((m[1], (m[2] or "").strip()))
        elif m := re.match(r"^(\w+)\s*>\s*(\w+)\s*(?::\s*(.*?))?\s*(?:\[(\w+)\])?$", line):
            d["edges"].append({"from": m[1], "to": m[2], "label": (m[3] or "").strip(), "variant": m[4]})
        elif m := re.match(r"^(\w+)\s+(start|active|waiting|decision|success|failure|neutral|external)\s+([^|]+?)\s*(?:\|\s*(.*))?$", line):
            d["states"].append({"id": m[1], "type": m[2], "label": m[3], "sublabel": (m[4] or "").strip()})
        else:
            raise SystemExit(f"{path.name}: cannot parse line: {raw!r}")
    for key in ("title", "page"):
        if key not in d:
            raise SystemExit(f"{path.name}: missing '{key}:'")
    if ("replaces" in d) == ("after" in d):
        raise SystemExit(f"{path.name}: needs exactly one of 'replaces:' or 'after:'")
    return d


def lifecycle_ir(d):
    main = d["main"].split()
    ids = {s["id"] for s in d["states"]}
    for sid in main + [e["from"] for e in d["edges"]] + [e["to"] for e in d["edges"]]:
        if sid not in ids:
            raise SystemExit(f"{d['name']}: unknown state '{sid}'")
    states = []
    for s in d["states"]:
        st = {"id": s["id"], "type": s["type"], "label": s["label"]}
        if s["sublabel"]:
            st["sublabel"] = s["sublabel"]
        if s["id"] in main:
            st["step"] = f"{main.index(s['id']) + 1:02d}"
        states.append(st)
    explicit = {(e["from"], e["to"]): e for e in d["edges"]}
    transitions = []
    for a, b in zip(main, main[1:]):  # every main-path pair needs a transition
        e = explicit.pop((a, b), {"label": "", "variant": None})
        transitions.append(transition(a, b, e))
    for (a, b), e in explicit.items():
        transitions.append(transition(a, b, e))
    return {"schema_version": 3, "diagram_type": "lifecycle",
            "meta": {"title": d["title"], "output": f"{d['name']}.html", "feedback_links": False},
            "mainPath": main, "states": states, "transitions": transitions}


def transition(a, b, e):
    t = {"id": f"{a}-to-{b}", "from": a, "to": b}
    if e.get("label"):
        t["label"] = e["label"]
    if e.get("variant"):
        t["variant"] = e["variant"]
    return t


def projects():
    rows = re.findall(r"^\| (\d\d) \| \[([^\]]+)\]\((\d\d-[^/]+)/README\.md\)",
                      (ROOT / "README.md").read_text(encoding="utf-8"), re.M)
    return [(int(n), title, folder) for n, title, folder in rows]


def mindmap_ir(items):
    comps = [{"id": "hub", "type": "backend", "label": "AI Projects",
              "sublabel": f"{len(items)} system designs", "row": 0, "col": 2, "size": [250, 56]}]
    conns, bounds = [], []
    for i, (first, last, tid, label, ctype) in enumerate(TIERS):
        col0 = i * 2
        comps.append({"id": tid, "type": "messagebus", "label": label, "sublabel": f"{first:02d}–{last:02d}",
                      "row": 1, "col": col0, "size": [250, 56]})
        conns.append({"id": f"hub-{tid}", "from": "hub", "to": tid})
        tier = [p for p in items if first <= p[0] <= last]
        per = (len(tier) + 1) // 2
        for j, (n, title, _) in enumerate(tier):
            comps.append({"id": f"p{n:02d}", "type": ctype, "label": f"{n:02d} · {title}", "href": f"p{n:02d}.html",
                          "row": 2 + j % per, "col": col0 + j // per, "size": [250, 56]})
        bounds.append({"kind": "region", "label": label, "wraps": [f"p{n:02d}" for n, *_ in tier]})
    return {"schema_version": 1, "diagram_type": "architecture",
            "meta": {"title": "AI Projects map", "output": "mindmap.html", "feedback_links": False,
                     "legend": {"mode": "hidden"}},
            "layout": {"mode": "grid", "cols": 6, "cellW": 250, "cellH": 56, "gapX": 64, "gapY": 40},
            "components": comps, "boundaries": bounds, "connections": conns}


# ---------- Archify ----------

def archify_bin(arg):
    path = arg or os.environ.get("ARCHIFY_DIR")
    if not path:
        path = Path(tempfile.gettempdir()) / "archify-src"
        if not (path / "archify" / "bin" / "archify.mjs").exists():
            print(f"cloning Archify into {path} …")
            subprocess.run(["git", "clone", "--depth", "1", ARCHIFY_REPO, str(path)], check=True)
    path = Path(path)
    cli = path / "archify" / "bin" / "archify.mjs"
    if not cli.exists():
        raise SystemExit(f"Archify CLI not found at {cli}")
    return path, cli


def export(cli, kind, ir, name, work):
    src = work / f"{name}.json"
    src.write_text(json.dumps(ir, ensure_ascii=False, indent=1), encoding="utf-8")
    run = subprocess.run(["node", str(cli), "export-svg", kind, str(src), str(SVG_DIR / name), "--theme", "both"],
                         capture_output=True, text=True, encoding="utf-8")
    if run.returncode:
        raise SystemExit(f"Archify failed on {name}:\n{run.stdout}\n{run.stderr}")
    for theme in ("light", "dark"):
        p = SVG_DIR / f"{name}-{theme}.svg"
        p.write_text(prune(p.read_text(encoding="utf-8")), encoding="utf-8")


# ---------- SVG pruning: keep the Latin font face and only CSS rules that can match ----------

LATIN_RANGE = "U+0000-00FF"


def prune(svg):
    def fix_style(m):
        return m[1] + prune_css(m[2], svg) + m[3]
    return re.sub(r"(<style><!\[CDATA\[)(.*?)(\]\]></style>)", fix_style, svg, flags=re.S)


def prune_css(css, doc):
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    classes = set(" ".join(re.findall(r'class="([^"]*)"', doc)).split())
    attrs = set(re.findall(r'\s(data-[\w-]+)=', doc)) | set(re.findall(r'\s(data-[\w-]+)="([^"]*)"', doc))
    out, i = [], 0
    while i < len(css):
        j = css.find("{", i)
        if j < 0:
            break
        head = css[i:j].strip()
        depth, k = 1, j + 1
        while depth:
            depth += {"{": 1, "}": -1}.get(css[k], 0)
            k += 1
        body = css[j + 1:k - 1]
        i = k
        if head.startswith("@font-face"):
            if "JetBrains Mono" in body and LATIN_RANGE in body:
                out.append(f"{head}{{{body}}}")
        elif head.startswith(("@media", "@supports", "@container")):
            inner = prune_css(body, doc)
            if inner.strip():
                out.append(f"{head}{{{inner}}}")
        elif head.startswith("@"):
            out.append(f"{head}{{{body}}}")
        else:
            keep = [s for s in split_top(head) if selector_can_match(s, classes, attrs)]
            if keep:
                out.append(f"{','.join(keep)}{{{body}}}")
    return "\n".join(out)


def split_top(text, sep=","):
    """Split on commas that are not inside (...) or [...]."""
    parts, depth, cur = [], 0, ""
    for ch in text:
        depth += ch in "([" and 1 or ch in ")]" and -1 or 0
        if ch == sep and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += ch
    return parts + [cur]


def selector_can_match(sel, classes, attrs):
    """Conservative: False only when the selector needs a class, data-attribute or attribute value
    that appears nowhere in this SVG. :not(...) is ignored; :is/:where need one matching alternative."""
    while m := re.search(r":(not|is|where)\(", sel):
        depth, k = 1, m.end()
        while depth:
            depth += {"(": 1, ")": -1}.get(sel[k], 0)
            k += 1
        inner = sel[m.end():k - 1]
        if m[1] != "not" and not any(selector_can_match(alt, classes, attrs) for alt in split_top(inner)):
            return False
        sel = sel[:m.start()] + sel[k:]
    if any(c not in classes for c in re.findall(r"\.([A-Za-z_][\w-]*)", re.sub(r"\[[^\]]*\]", "", sel))):
        return False
    for name, value in re.findall(r'\[(data-[\w-]+)(?:="([^"]*)")?\]', sel):
        if name not in attrs or (value and (name, value) not in attrs):
            return False
    return True


# ---------- circle diagrams (drawn here: Archify's lifecycle is a left-to-right row) ----------

PALETTE = {  # copied from Archify's classic preset so circles match the lifecycle diagrams
    "light": dict(bg="#f4f5f7", dot="#e2e7ec", panel="#ffffff", text="#111827", muted="#5b6474",
                  arrow="#64748b", accent="#059669", fill="rgba(52, 211, 153, 0.18)"),
    "dark": dict(bg="#020617", dot="rgba(148, 163, 184, 0.16)", panel="#0f172a", text="#ffffff", muted="#94a3b8",
                 arrow="#94a3b8", accent="#34d399", fill="rgba(6, 78, 59, 0.4)"),
}
FONT = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"


def latin_font_face(reference_svg: Path):
    """Reuse the exact Latin JetBrains Mono @font-face Archify embedded, so circles use the same font."""
    css = reference_svg.read_text(encoding="utf-8")
    m = re.search(r"@font-face\{[^}]*JetBrains Mono[^}]*\}", css)
    return m[0] if m else ""


def cycle_geometry(steps, center=""):
    n = len(steps)
    if not 3 <= n <= 8:
        raise SystemExit("a cycle needs 3 to 8 steps")
    cw = max(max((len(l) + 3) * 9, len(s) * 7.2) for l, s in steps) + 40  # monospace: 0.6em per char
    ch = 66
    center_half = len(center) * 18 * 0.6 / 2
    # cards may not touch the centre label (side cards) or each other (neighbours on the ring)
    r = max(190, cw / 2 + center_half + 36, (cw + 40) / (2 * math.sin(math.pi / n)) if n > 4 else 0)
    W = int(2 * (r + cw / 2 + 40))
    H = int(2 * (r + ch / 2 + 40)) + 40
    cx, cy = W / 2, H / 2 + 20
    cards = []
    for i in range(n):
        a = -math.pi / 2 + 2 * math.pi * i / n  # clockwise from the top
        cards.append((cx + r * math.cos(a), cy + r * math.sin(a), a))
    arrows = []
    for i in range(n):
        a0, a1 = cards[i][2], cards[(i + 1) % n][2] + (2 * math.pi if i == n - 1 else 0)
        start = leave_card(cx, cy, r, a0, a1, cards[i], cw, ch)
        end = leave_card(cx, cy, r, a1, a0, cards[(i + 1) % n], cw, ch)
        arrows.append((i, (i + 1) % n, start, end))
    return dict(W=W, H=H, cx=cx, cy=cy, r=r, cw=cw, ch=ch, cards=cards, arrows=arrows)


def leave_card(cx, cy, r, a, toward, card, cw, ch, gap=10):
    """Walk along the circle from angle a toward the next card until outside this card (+gap)."""
    step = 0.002 * (1 if toward > a else -1)
    t = a
    while abs(t - a) < math.pi:
        x, y = cx + r * math.cos(t), cy + r * math.sin(t)
        if abs(x - card[0]) > cw / 2 + gap or abs(y - card[1]) > ch / 2 + gap:
            return t
        t += step
    return t


def cycle_svg(d, theme, font_face):
    c = PALETTE[theme]
    g = cycle_geometry(d["steps"], d["center"])
    W, H, cx, cy, r, cw, ch = (g[k] for k in ("W", "H", "cx", "cy", "r", "cw", "ch"))
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" '
             f'data-theme="{theme}" data-cycle-steps="{len(d["steps"])}" aria-label="{escape(d["title"])}: '
             f'{escape(" → ".join(s for s, _ in d["steps"]))} → back to {escape(d["steps"][0][0])}">',
             f"<style><![CDATA[{font_face}\ntext{{font-family:{FONT}}}]]></style>",
             f'<defs><pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="{c["dot"]}"/></pattern>'
             f'<marker id="head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">'
             f'<path d="M0,0 L10,5 L0,10 z" fill="{c["arrow"]}"/></marker></defs>',
             f'<rect width="{W}" height="{H}" fill="{c["bg"]}"/><rect width="{W}" height="{H}" fill="url(#dots)"/>',
             f'<text x="24" y="34" font-size="16" font-weight="700" fill="{c["text"]}">{escape(d["title"])}</text>',
             f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r:.1f}" fill="none" stroke="{c["arrow"]}" stroke-opacity=".12" stroke-width="18"/>']
    for i, j, t0, t1 in g["arrows"]:
        x0, y0 = cx + r * math.cos(t0), cy + r * math.sin(t0)
        x1, y1 = cx + r * math.cos(t1), cy + r * math.sin(t1)
        large = 1 if (t1 - t0) % (2 * math.pi) > math.pi else 0
        parts.append(f'<path data-from="{i}" data-to="{j}" d="M{x0:.1f},{y0:.1f} A{r:.1f},{r:.1f} 0 {large} 1 {x1:.1f},{y1:.1f}" '
                     f'fill="none" stroke="{c["arrow"]}" stroke-width="2" marker-end="url(#head)"/>')
    for i, ((label, sub), (x, y, _)) in enumerate(zip(d["steps"], g["cards"])):
        parts.append(f'<g data-step="{i}"><rect x="{x - cw / 2:.1f}" y="{y - ch / 2:.1f}" width="{cw:.1f}" height="{ch}" rx="12" '
                     f'fill="{c["panel"]}" stroke="{c["accent"]}" stroke-width="1.5"/>'
                     f'<rect x="{x - cw / 2:.1f}" y="{y - ch / 2:.1f}" width="{cw:.1f}" height="{ch}" rx="12" fill="{c["fill"]}"/>'
                     f'<text x="{x - cw / 2 + 14:.1f}" y="{y - 6:.1f}" font-size="15" font-weight="700" fill="{c["text"]}">'
                     f'<tspan fill="{c["accent"]}">{i + 1:02d}</tspan> {escape(label)}</text>'
                     + (f'<text x="{x - cw / 2 + 14:.1f}" y="{y + 16:.1f}" font-size="12" fill="{c["muted"]}">{escape(sub)}</text>' if sub else "")
                     + "</g>")
    parts.append(f'<text x="{cx:.1f}" y="{cy + 6:.1f}" text-anchor="middle" font-size="18" font-weight="700" fill="{c["accent"]}">{escape(d["center"])}</text>')
    parts.append("</svg>")
    return "\n".join(parts)


# ---------- README embedding ----------

def picture(rel, name, alt):
    return (f'<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="{rel}{name}-dark.svg">\n'
            f'  <img src="{rel}{name}-light.svg" alt="{escape(alt, {chr(34): "&quot;"})}">\n</picture>')


def embed(readme: Path, name, alt, text_version, replaces=None, after=None):
    """Put the diagram where `replaces` (a text inside the original fenced diagram) or after the line
    starting with `after`. The original diagram (or `text_version`) becomes the collapsible text version."""
    doc = readme.read_text(encoding="utf-8")
    start, end = f"<!-- archify:{name} -->", f"<!-- /archify:{name} -->"

    def block(text):
        return (f"{start}\n{picture('../diagrams/svg/', name, alt)}\n\n<details>\n<summary>Text version</summary>\n\n"
                f"{text.strip()}\n\n</details>\n{end}")

    if start in doc:  # re-run: rebuild the region; an original diagram stays as its text version
        region = re.search(re.escape(start) + r".*?" + re.escape(end), doc, re.S)
        kept = re.search(r"<summary>Text version</summary>\n\n(.*?)\n\n</details>", region[0], re.S)[1]
        doc = doc[:region.start()] + block(kept if replaces else text_version) + doc[region.end():]
    elif replaces:
        fence = next((m for m in re.finditer(r"```[^\n]*\n.*?```", doc, re.S) if replaces in m[0]), None)
        if not fence:
            raise SystemExit(f"{readme}: no diagram containing {replaces!r}")
        doc = doc[:fence.start()] + block(fence[0]) + doc[fence.end():]
    else:
        line = next((m for m in re.finditer(r"^.*$", doc, re.M) if m[0].startswith(after)), None)
        if not line:
            raise SystemExit(f"{readme}: no line starting with {after!r}")
        doc = doc[:line.end()] + "\n\n" + block(text_version) + doc[line.end():]
    readme.write_text(doc, encoding="utf-8")


def embed_mindmap(items):
    """Root README: GitHub can't keep links inside an <img>, so the map is an image plus a plain list of links."""
    readme = ROOT / "README.md"
    doc = readme.read_text(encoding="utf-8")
    start, end = "<!-- archify:mindmap -->", "<!-- /archify:mindmap -->"
    links = "\n".join(
        f"- **{label}:** " + " · ".join(f"[{n:02d} {t}]({f}/README.md)" for n, t, f in items if a <= n <= b)
        for a, b, _, label, _ in TIERS)
    block = (f"{start}\n## Project map\n\n{picture('diagrams/svg/', 'mindmap', 'Map of all projects by tier')}\n\n"
             f"{links}\n{end}")
    if start in doc:
        doc = re.sub(re.escape(start) + r".*?" + re.escape(end), lambda _: block, doc, flags=re.S)
    else:  # before the first project table
        at = doc.index("| # | Project |")
        doc = doc[:at] + block + "\n\n## Projects\n\n" + doc[at:]
    readme.write_text(doc, encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--archify", help="path to an Archify clone (or set ARCHIFY_DIR)")
    args = ap.parse_args()
    home, cli = archify_bin(args.archify)
    SVG_DIR.mkdir(parents=True, exist_ok=True)
    for f in ("LICENSE", "NOTICE"):  # Archify is Apache-2.0: keep its license and notice next to its output
        shutil.copyfile(home / "archify" / f, SVG_DIR / f)
    expected = set()
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        flows = [parse_source(p) for p in sorted((DIAGRAMS / "flows").glob("*.flow"))]
        for d in flows:
            export(cli, "lifecycle", lifecycle_ir(d), d["name"], work)
            main_path = [next(s["label"] for s in d["states"] if s["id"] == i) for i in d["main"].split()]
            embed(ROOT / d["page"] / "README.md", d["name"], f'{d["title"]}: {" → ".join(main_path)}', "",
                  replaces=d.get("replaces"))
            expected.add(d["name"])
        items = projects()
        export(cli, "architecture", mindmap_ir(items), "mindmap", work)
        # Archify only accepts same-folder .html links and its static SVG export drops them, keeping the <a>
        # and its aria-label. Put each project's real page back on its <a>.
        folders = {f"{n:02d}": folder for n, _, folder in items}
        for theme in ("light", "dark"):
            p = SVG_DIR / f"mindmap-{theme}.svg"
            svg, count = re.subn(r'(<a class="archify-drilldown-link" data-archify-drilldown="1") aria-label="(\d\d) ·',
                                 lambda m: f'{m[1]} href="../../{folders[m[2]]}/README.md" aria-label="{m[2]} ·', p.read_text(encoding="utf-8"))
            if count < len(items):
                raise SystemExit(f"mindmap-{theme}: linked {count} of {len(items)} projects")
            p.write_text(svg, encoding="utf-8")
        expected.add("mindmap")
        embed_mindmap(items)
    font_face = latin_font_face(SVG_DIR / f"{flows[0]['name']}-light.svg")
    for p in sorted((DIAGRAMS / "cycles").glob("*.cycle")):
        d = parse_source(p)
        for theme in ("light", "dark"):
            (SVG_DIR / f"{d['name']}-{theme}.svg").write_text(cycle_svg(d, theme, font_face), encoding="utf-8")
        steps = [s for s, _ in d["steps"]]
        text = "\n".join(f"{i + 1}. {s}" + (f" — {sub}" if sub else "") for i, (s, sub) in enumerate(d["steps"]))
        text += f"\n\nThen back to step 1 ({steps[0]})."
        embed(ROOT / d["page"] / "README.md", d["name"], f'{d["title"]} (cycle): {" → ".join(steps)} → {steps[0]}',
              text, replaces=d.get("replaces"), after=d.get("after"))
        expected.add(d["name"])
    stale = {p.name for p in SVG_DIR.glob("*.svg")} - {f"{n}-{t}.svg" for n in expected for t in ("light", "dark")}
    for name in stale:
        (SVG_DIR / name).unlink()
    print(f"built {len(expected)} diagrams ({len(expected) * 2} SVGs); removed {len(stale)} stale")


if __name__ == "__main__":
    sys.exit(main())
