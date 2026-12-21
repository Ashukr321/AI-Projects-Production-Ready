import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { IGNORED_IMAGES, getContent, getDoc, loadContent, readAsset } from "@/lib/content";
import { allWordsFilter } from "@/components/SearchPalette";

const content = getContent();
const imageRe = /\.(svg|png|jpe?g|webp|gif)$/i;

describe("content loader (real notes)", () => {
  it("gives every doc a unique, URL-safe slug and a title", () => {
    const slugs = content.docs.map((d) => d.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const d of content.docs) {
      expect(d.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/);
      expect(d.title.trim()).not.toBe("");
    }
  });

  it("loads all 34 projects plus the overview", () => {
    expect(content.docs.filter((d) => d.number)).toHaveLength(34);
    expect(content.docs[0].title).toBe("Overview");
  });

  it("maps a README to its folder URL and returns undefined for a missing doc", () => {
    const d = content.docs.find((x) => x.file === "02-chat-with-docs-rag/README.md")!;
    expect(d.href).toBe("/docs/foundation/chat-with-docs-rag");
    expect(getDoc("foundation/chat-with-docs-rag")).toBe(d);
    expect(getDoc("foundation/does-not-exist")).toBeUndefined();
  });

  it("never titles a doc 'Concept'", () => {
    expect(content.docs.some((d) => d.title === "Concept")).toBe(false);
  });

  it("puts every repo image on at least one page", () => {
    const shown = new Set<string>();
    for (const d of content.docs) {
      for (const m of d.body.matchAll(/(?:src|data)="\/content\/([^"]+)"/g)) shown.add(decodeURIComponent(m[1]));
      d.images.forEach((i) => shown.add(i));
    }
    const missing = content.assets.filter((a) => imageRe.test(a) && !IGNORED_IMAGES.includes(a) && !shown.has(a));
    expect(missing).toEqual([]);
  });

  it("rewrites note links to doc URLs and the map's SVG links to doc pages", () => {
    const overview = content.docs[0].body;
    expect(overview).toContain("](/docs/foundation/ai-resume-job-matcher)");
    expect(overview).not.toMatch(/\]\([^)]*README\.md\)/);
    const svg = String(readAsset("diagrams/svg/mindmap-dark.svg")!.body);
    expect(svg).toContain('href="/docs/rag-patterns/rag-evaluation-optimization-platform" target="_top"');
  });

  it("serves nothing from website/, .git or .claude", () => {
    expect(content.assets.some((a) => /^(website|\.git|\.claude)\//.test(a))).toBe(false);
    expect(readAsset("website/package.json")).toBeNull();
    expect(readAsset("../README.md")).toBeNull();
    expect(readAsset("README.md")).toBeNull();
  });
});

describe("content loader (fixture)", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "notes-"));
  const write = (p: string, s: string) => {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    fs.writeFileSync(path.join(root, p), s);
  };
  write("README.md", "# Notes\n\nIntro [missing](nope.md) and [proj](01-alpha/README.md).");
  write("01-alpha/README.md", "");
  write("01-alpha/sub/deep-dive.md", "# Deep dive\n\nText.");
  write("01-alpha/sub/deep.svg", "<svg/>");
  write("gallery/only-image.png", "x");
  const c = loadContent(root);

  it("gives an image-only folder its own page", () => {
    const page = c.docs.find((d) => d.images.includes("gallery/only-image.png"));
    expect(page?.slug).toBe("start-here/gallery");
  });

  it("marks empty notes, groups sub-folders and drops links to missing notes", () => {
    const alpha = c.docs.find((d) => d.file === "01-alpha/README.md")!;
    expect(alpha.empty).toBe(true);
    const deep = c.docs.find((d) => d.file === "01-alpha/sub/deep-dive.md")!;
    expect(deep.group).toBe("Sub");
    expect(deep.images).toContain("01-alpha/sub/deep.svg"); // file-name words match
    expect(c.docs[0].body).toContain("Intro missing and [proj](/docs/foundation/alpha)");
  });
});

describe("search filter", () => {
  it("needs every typed word", () => {
    expect(allWordsFilter("Chat With Your Docs (RAG)", "chat rag")).toBe(1);
    expect(allWordsFilter("Chat With Your Docs (RAG)", "chat cors")).toBe(0);
    expect(allWordsFilter("Legal Research", "foundation", ["Foundation"])).toBe(1);
  });
});
