"""Generate SVG banners (repo + one per project) and insert them at the top of each README.

Run from the repo root:  python scripts/make_banners.py
Project titles and subtitles are read from the tables in the root README.md,
so adding a project row there and re-running is all a new banner needs.
"""
import math
import random
import re
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "banners"
FONT = "Segoe UI, Inter, -apple-system, Helvetica, Arial, sans-serif"

TIERS = [  # (first, last, label, accent A, accent B, background tint)
    (1, 16, "FOUNDATION · SYSTEM DESIGN", "#22d3ee", "#6366f1", "#0d1b3a"),
    (17, 24, "SENIOR / STAFF · SYSTEM DESIGN", "#a78bfa", "#f472b6", "#1f0f3a"),
    (25, 34, "RAG PATTERNS · SYSTEM DESIGN", "#34d399", "#22d3ee", "#062a2a"),
]


def tier_for(n):
    return next(t for t in TIERS if t[0] <= n <= t[1])


def projects():
    rows = re.findall(r"^\| (\d\d) \| \[([^\]]+)\]\((\d\d-[^/]+)/README\.md\) \| ([^|]+)\|",
                      (ROOT / "README.md").read_text(encoding="utf-8"), re.M)
    return [(int(n), title.strip(), folder, re.sub(r"\*\*", "", sub).strip()) for n, title, folder, sub in rows]


def wrap(text, width):
    lines, line = [], ""
    for word in text.split():
        if len(line) + len(word) + 1 > width and line:
            lines.append(line)
            line = word
        else:
            line = f"{line} {word}".strip()
    lines.append(line)
    if len(lines) > 2:  # keep banners to two subtitle lines
        lines = [lines[0], lines[1].rstrip(",") + " …"]
    return lines


def network(seed, x0, y0, w, h, a, b, count=14):
    """Deterministic 'neural graph' decoration: nodes, edges and a few pulsing nodes."""
    rnd = random.Random(seed)
    pts = [(x0 + rnd.random() * w, y0 + rnd.random() * h) for _ in range(count)]
    out = []
    for i, (x1, y1) in enumerate(pts):
        near = sorted(pts, key=lambda p: math.dist(p, (x1, y1)))[1:3]
        for x2, y2 in near:
            out.append(f'<line x1="{x1:.0f}" y1="{y1:.0f}" x2="{x2:.0f}" y2="{y2:.0f}" stroke="url(#acc)" stroke-opacity=".35" stroke-width="1.5"/>')
    for i, (x, y) in enumerate(pts):
        r = 3 + rnd.random() * 5
        col = a if i % 2 else b
        pulse = (f'<animate attributeName="opacity" values=".35;1;.35" dur="{2.5 + rnd.random() * 2:.1f}s" repeatCount="indefinite"/>'
                 if i % 3 == 0 else "")
        out.append(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{r:.1f}" fill="{col}" filter="url(#glow)" opacity=".8">{pulse}</circle>')
    return "\n  ".join(out)


def defs(a, b, bg):
    return f"""<defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#070b16"/><stop offset="1" stop-color="{bg}"/>
    </linearGradient>
    <linearGradient id="acc" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="{a}"/><stop offset="1" stop-color="{b}"/>
    </linearGradient>
    <radialGradient id="halo" cx=".85" cy=".2" r=".6">
      <stop offset="0" stop-color="{b}" stop-opacity=".35"/><stop offset="1" stop-color="{b}" stop-opacity="0"/>
    </radialGradient>
    <pattern id="dots" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1.2" fill="#ffffff" opacity=".08"/>
    </pattern>
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <clipPath id="card"><rect width="100%" height="100%" rx="24"/></clipPath>
  </defs>"""


def project_svg(n, title, subtitle):
    _, _, label, a, b, bg = tier_for(n)
    W, H = 1280, 320
    size = min(54, int(840 / (len(title) * 0.56)))  # leave room for wider fallback fonts
    sub = "".join(f'<text x="300" y="{214 + i * 32}" font-size="22" fill="#a9b4c8">{escape(l)}</text>'
                  for i, l in enumerate(wrap(subtitle, 72)))
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="{FONT}" role="img" aria-label="{escape(f'{n:02d} · {title}')}">
  {defs(a, b, bg)}
  <g clip-path="url(#card)">
  <rect width="{W}" height="{H}" rx="24" fill="url(#bg)"/>
  <rect width="{W}" height="{H}" rx="24" fill="url(#dots)"/>
  <rect width="{W}" height="{H}" rx="24" fill="url(#halo)"/>
  <g opacity=".55">
  {network(n, 860, 30, 390, 260, a, b)}
  </g>
  <text x="64" y="200" font-size="150" font-weight="800" fill="url(#acc)" opacity=".95">{n:02d}</text>
  <rect x="268" y="70" width="3" height="190" rx="1.5" fill="url(#acc)" opacity=".6"/>
  <rect x="300" y="72" width="{len(label) * 10.2 + 28:.0f}" height="30" rx="15" fill="#ffffff" fill-opacity=".06" stroke="url(#acc)" stroke-opacity=".6"/>
  <text x="314" y="93" font-size="14" font-weight="700" letter-spacing="2" fill="{a}">{escape(label)}</text>
  <text x="300" y="{150 + size // 3}" font-size="{size}" font-weight="800" fill="#f8fafc">{escape(title)}</text>
  {sub}
  <rect x="0" y="{H - 6}" width="{W}" height="6" fill="url(#acc)" opacity=".9"/>
  </g>
</svg>
"""


def main_svg(count):
    a, b, bg = "#22d3ee", "#a78bfa", "#160f3a"
    W, H = 1280, 420
    pills, x = [], 64
    for first, last, label, pa, pb, _ in TIERS:
        text = f"{first:02d}–{last:02d}  {label.split(' ·')[0]}"
        w = len(text) * 9.6 + 36
        pills.append(f'<rect x="{x}" y="300" width="{w:.0f}" height="40" rx="20" fill="{pa}" fill-opacity=".12" stroke="{pa}" stroke-opacity=".7"/>'
                     f'<text x="{x + 18}" y="326" font-size="16" font-weight="700" fill="{pa}">{escape(text)}</text>')
        x += w + 16
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="{FONT}" role="img" aria-label="AI Projects – Production Ready">
  {defs(a, b, bg)}
  <g clip-path="url(#card)">
  <rect width="{W}" height="{H}" rx="28" fill="url(#bg)"/>
  <rect width="{W}" height="{H}" rx="28" fill="url(#dots)"/>
  <rect width="{W}" height="{H}" rx="28" fill="url(#halo)"/>
  <g opacity=".7">
  {network(7, 780, 40, 470, 340, a, b, count=22)}
  </g>
  <text x="64" y="92" font-size="18" font-weight="700" letter-spacing="4" fill="{a}">{count} AI SYSTEM DESIGNS · FOR MERN DEVELOPERS</text>
  <text x="64" y="172" font-size="76" font-weight="800" fill="#f8fafc">AI Projects</text>
  <text x="64" y="248" font-size="64" font-weight="800" fill="url(#acc)">Production Ready</text>
  <text x="64" y="282" font-size="20" fill="#a9b4c8">RAG · Agents · LLM infra · real-time AI — architecture, scale, failure modes &amp; trade-offs</text>
  {''.join(pills)}
  <text x="64" y="386" font-size="16" fill="#64748b">Anthropic Claude + OpenAI · MongoDB · Express · React · Node.js</text>
  <rect x="0" y="{H - 6}" width="{W}" height="6" fill="url(#acc)"/>
  </g>
</svg>
"""


def insert(readme: Path, img: str, alt: str):
    text = readme.read_text(encoding="utf-8")
    tag = f'<p align="center"><img src="{img}" alt="{escape(alt)}" width="100%"></p>\n\n'
    text = re.sub(r'^<p align="center"><img src="[^"]*assets/banners/[^"]*"[^>]*></p>\n\n', "", text)
    readme.write_text(tag + text, encoding="utf-8")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    items = projects()
    assert len(items) == len({n for n, *_ in items}), "duplicate project numbers in README tables"
    (OUT / "main.svg").write_text(main_svg(len(items)), encoding="utf-8")
    insert(ROOT / "README.md", "assets/banners/main.svg", "AI Projects – Production Ready")
    for n, title, folder, sub in items:
        (OUT / f"{n:02d}.svg").write_text(project_svg(n, title, sub), encoding="utf-8")
        insert(ROOT / folder / "README.md", f"../assets/banners/{n:02d}.svg", f"{n:02d} · {title}")
    print(f"wrote main.svg + {len(items)} project banners")


if __name__ == "__main__":
    main()
