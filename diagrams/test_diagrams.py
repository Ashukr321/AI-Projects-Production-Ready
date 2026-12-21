"""Checks for the generated diagrams. Run: python -m unittest discover -s diagrams"""
import math
import re
import unittest
from pathlib import Path

import build

ROOT = Path(__file__).resolve().parent.parent
SVG = ROOT / "diagrams" / "svg"
READMES = [ROOT / "README.md", *sorted(ROOT.glob("[0-9][0-9]-*/README.md"))]


class DiagramTests(unittest.TestCase):
    def test_every_diagram_used_in_docs_has_light_and_dark_svg(self):
        used = set()
        for readme in READMES:
            doc = readme.read_text(encoding="utf-8")
            for ref in re.findall(r'(?:src|srcset)="([^"]*diagrams/svg/[^"]+\.svg)"', doc):
                used.add(re.sub(r"-(light|dark)\.svg$", "", Path(ref).name))
                self.assertTrue((readme.parent / ref).resolve().exists(), f"{readme.parent.name}: missing {ref}")
        self.assertTrue(used, "no diagrams embedded")
        for name in used:
            for theme in ("light", "dark"):
                self.assertTrue((SVG / f"{name}-{theme}.svg").exists(), f"{name}-{theme}.svg missing")

    def test_every_source_is_built_and_embedded_on_its_page(self):
        for src in [*ROOT.glob("diagrams/flows/*.flow"), *ROOT.glob("diagrams/cycles/*.cycle")]:
            d = build.parse_source(src)
            page = (ROOT / d["page"] / "README.md").read_text(encoding="utf-8")
            self.assertIn(f"<!-- archify:{d['name']} -->", page, f"{d['name']} not embedded in {d['page']}")
            self.assertIn("<summary>Text version</summary>", page)

    def test_every_project_is_in_the_mind_map(self):
        projects = build.projects()
        self.assertEqual(len(projects), len(list(ROOT.glob("[0-9][0-9]-*/README.md"))))
        root = (ROOT / "README.md").read_text(encoding="utf-8")
        for theme in ("light", "dark"):
            svg = (SVG / f"mindmap-{theme}.svg").read_text(encoding="utf-8")
            for n, _, folder in projects:
                self.assertIn(f'href="../../{folder}/README.md"', svg, f"{folder} missing from mindmap-{theme}")
        mindmap = re.search(r"<!-- archify:mindmap -->.*?<!-- /archify:mindmap -->", root, re.S)[0]
        for _, _, folder in projects:
            self.assertIn(f"]({folder}/README.md)", mindmap, f"{folder} missing from the README map links")

    def test_every_circle_closes(self):
        for src in ROOT.glob("diagrams/cycles/*.cycle"):
            n = len(build.parse_source(src)["steps"])
            for theme in ("light", "dark"):
                svg = (SVG / f"{src.stem}-{theme}.svg").read_text(encoding="utf-8")
                pairs = {(int(a), int(b)) for a, b in re.findall(r'data-from="(\d+)" data-to="(\d+)"', svg)}
                self.assertEqual(pairs, {(i, (i + 1) % n) for i in range(n)}, f"{src.stem}: arrows don't form one cycle")
                # the last arrow must end next to the first step's card
                end = re.search(rf'data-from="{n - 1}" data-to="0" d="[^"]* ([\d.]+),([\d.]+)"', svg)
                card = re.search(r'<g data-step="0"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"', svg)
                x, y = float(end[1]), float(end[2])
                cx, cy, w, h = (float(v) for v in card.groups())
                gap = max(cx - x, 0, x - (cx + w)) + max(cy - y, 0, y - (cy + h))
                self.assertLess(gap, 30, f"{src.stem}: last arrow stops {gap:.0f}px from step 1")

    def test_svgs_are_pruned_and_licensed(self):
        for p in SVG.glob("*.svg"):
            svg = p.read_text(encoding="utf-8")
            self.assertLessEqual(svg.count("@font-face"), 1, f"{p.name}: unused fonts left in")
            # the embedded font license text may mention Excalifont; no CSS may still use it
            self.assertNotRegex(svg, r"font-family:\s*'Excalifont'", p.name)
        for f in ("LICENSE", "NOTICE"):
            self.assertTrue((SVG / f).exists(), f"Archify {f} must ship next to the SVGs")

    def test_cycle_geometry_closes_for_3_to_8_steps(self):
        for n in range(3, 9):
            g = build.cycle_geometry([(f"Step {i}", "detail") for i in range(n)])
            self.assertEqual([(a, b) for a, b, *_ in g["arrows"]], [(i, (i + 1) % n) for i in range(n)])
            for _, _, t0, t1 in g["arrows"]:
                self.assertGreater((t1 - t0) % (2 * math.pi), 0, "arrow has no length")


if __name__ == "__main__":
    unittest.main()
