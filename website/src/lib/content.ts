import fs from "node:fs";
import path from "node:path";

/**
 * Reads the repo's markdown notes at build time. Every page is prerendered, so these
 * files are never needed at runtime (hence the turbopackIgnore hints on content-root paths).
 *
 * This repo's layout: the root README (→ "Overview"), one folder per project named `NN-name`
 * holding a README, and a few support folders (`diagrams/`, `assets/`). Projects are grouped
 * into the tiers the root README uses; other folders with notes go under "Start here".
 */

export type Doc = {
  slug: string;
  href: string;
  title: string;
  number?: string;
  description: string;
  category: string;
  categoryTitle: string;
  group?: string;
  file?: string; // repo-relative .md path; absent for an image-only folder page
  dir: string; // repo-relative folder
  body: string; // markdown with links and image URLs rewritten for the site
  empty: boolean;
  images: string[]; // repo images auto-placed on this page (not linked in its body)
  visualizations: string[]; // repo .html files shown in a sandboxed iframe
};

export type Category = { slug: string; title: string; docs: Doc[] };

export type Content = {
  root: string;
  categories: Category[];
  docs: Doc[];
  assets: string[]; // servable repo files under /content/
};

const SKIP_DIRS = new Set(["website", "node_modules", ".git", ".claude", ".next"]);
const IMAGE_RE = /\.(svg|png|jpe?g|webp|gif)$/i;
const ASSET_RE = /\.(svg|png|jpe?g|webp|gif|html)$/i;
// Unrelated image files to leave off every page (ask before adding anything here).
export const IGNORED_IMAGES: string[] = [];

const START = { slug: "start-here", title: "Start here" };
const TIERS = [
  { slug: "foundation", title: "Foundation", from: 1, to: 16 },
  { slug: "senior-staff", title: "Senior / Staff", from: 17, to: 24 },
  { slug: "rag-patterns", title: "RAG patterns", from: 25, to: 34 },
];

const ACRONYMS: Record<string, string> = {
  ai: "AI", rag: "RAG", llm: "LLM", api: "API", sql: "SQL", svg: "SVG", ui: "UI", ux: "UX",
  pwa: "PWA", seo: "SEO", mlops: "MLOps", graphrag: "GraphRAG", ragops: "RAGOps", pii: "PII",
  sse: "SSE", stt: "STT", tts: "TTS", xss: "XSS", csrf: "CSRF", cors: "CORS", jwt: "JWT",
};

export function defaultRoot() {
  return process.env.CONTENT_DIR
    ? path.resolve(/*turbopackIgnore: true*/ process.env.CONTENT_DIR)
    : path.join(/*turbopackIgnore: true*/ process.cwd(), "..");
}

const stripNumber = (name: string) => name.replace(/^\d+[-_ ]+/, "");
export const slugify = (s: string) =>
  stripNumber(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const titleize = (name: string) =>
  stripNumber(name.replace(/\.md$/i, ""))
    .split(/[-_ ]+/)
    .filter(Boolean)
    .map((w) => ACRONYMS[w.toLowerCase()] ?? w[0].toUpperCase() + w.slice(1))
    .join(" ");
const words = (name: string) =>
  name.replace(/\.[^.]+$/, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

function walk(root: string, rel = ""): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ root, rel), { withFileTypes: true })) {
    if (e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue;
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(root, p));
    else out.push(p);
  }
  return out;
}

/** Title from the first H1 (without "NN · " and a "— System Design" tail) if ≤60 chars, else the file name. */
function titleFrom(md: string, file: string, dir: string) {
  const h1 = md.match(/^# (.+)$/m);
  const fallback = /^(readme|concept)\.md$/i.test(path.posix.basename(file))
    ? titleize(path.posix.basename(dir) || "overview")
    : titleize(path.posix.basename(file));
  if (!h1) return { title: fallback };
  const num = h1[1].match(/^(\d\d) · /)?.[1];
  const clean = h1[1].replace(/^\d\d · /, "").replace(/\s+—\s+(Senior\s+)?System Design$/, "").trim();
  return { title: clean.length <= 60 ? clean : fallback, number: num, h1: h1[0] };
}

function describe(md: string) {
  const prose = md
    .replace(/```[\s\S]*?```/g, "")
    .replace(/^#.*$/gm, "")
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .find((b) => b && !/^(#|<|\||-|\*|>|\d+\.|---|!\[)/.test(b));
  if (!prose) return "";
  const text = prose
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length <= 160 ? text : text.slice(0, 159).replace(/\s+\S*$/, "") + "…";
}

type Ctx = { root: string; assets: Set<string>; docByFile: Map<string, Doc>; linked: Map<string, Set<string>> };

function resolveRel(dir: string, ref: string): string | null {
  let p: string;
  try {
    p = decodeURI(ref);
  } catch {
    p = ref;
  }
  const out = path.posix.normalize(path.posix.join(dir, p));
  return out.startsWith("..") ? null : out.replace(/\/$/, "");
}
const isExternal = (ref: string) => /^([a-z]+:|\/\/|#|\/)/i.test(ref);

/** Rewrite one markdown body: images → /content/, .md links → doc URLs (or plain text), <picture> → themed pair. */
function rewrite(doc: Doc, md: string, ctx: Ctx): string {
  const used = ctx.linked.get(doc.slug) ?? new Set<string>();
  ctx.linked.set(doc.slug, used);
  const asset = (ref: string) => {
    if (isExternal(ref)) return ref;
    const p = resolveRel(doc.dir, ref);
    if (!p || !ctx.assets.has(p)) return ref;
    used.add(p);
    return `/content/${p.split("/").map(encodeURIComponent).join("/")}`;
  };
  const link = (ref: string): string | null => {
    if (isExternal(ref)) return ref;
    const [target, hash] = ref.split("#");
    const p = resolveRel(doc.dir, target);
    if (p === null) return null;
    const d = ctx.docByFile.get(p) ?? ctx.docByFile.get(`${p}/README.md`.replace(/^\//, ""));
    if (d) return d.href + (hash ? `#${hash}` : "");
    if (ctx.assets.has(p)) return asset(target) + (hash ? `#${hash}` : "");
    return null; // a note or file that isn't on the site: plain text, not a 404
  };

  return md
    .split(/(```[\s\S]*?```)/g)
    .map((part, i) => {
      if (i % 2) return part; // fenced code stays as written
      return part
        .replace(/<picture>([\s\S]*?)<\/picture>/g, (_, inner: string) => {
          const dark = inner.match(/srcset="([^"]+)"/)?.[1];
          const light = inner.match(/<img[^>]*src="([^"]+)"/)?.[1];
          const alt = inner.match(/alt="([^"]*)"/)?.[1] ?? "";
          if (!dark || !light) return inner;
          // An SVG with links inside (the project map) needs <object> so its links stay clickable.
          const lp = resolveRel(doc.dir, light);
          const interactive = lp && ctx.assets.has(lp) && read(ctx.root, lp).includes("<a ") && /href="[^"]+\.md"/.test(read(ctx.root, lp));
          const el = (src: string, cls: string) =>
            interactive
              ? `<object data="${asset(src)}" type="image/svg+xml" aria-label="${alt}" class="${cls}"></object>`
              : `<img src="${asset(src)}" alt="${alt}" class="${cls}" loading="lazy">`;
          return `<div class="diagram${interactive ? " diagram-map" : ""}">${el(light, "theme-light")}${el(dark, "theme-dark")}</div>`;
        })
        .replace(/(<img\b[^>]*?\bsrc=")([^"]+)(")/g, (_, a, ref, b) => a + asset(ref) + b)
        .replace(/(!\[[^\]]*\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g, (_, a, ref, b) => a + asset(ref) + b)
        .replace(/(?<!!)\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text: string, ref: string) => {
          const to = link(ref);
          return to === null ? text : `[${text}](${to})`;
        });
    })
    .join("");
}

const fileCache = new Map<string, string>();
function read(root: string, rel: string) {
  const key = `${root}|${rel}`;
  if (!fileCache.has(key))
    fileCache.set(key, fs.readFileSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ root, rel), "utf8"));
  return fileCache.get(key)!;
}

export function loadContent(root = defaultRoot()): Content {
  const files = walk(root);
  const assets = files.filter((f) => ASSET_RE.test(f));
  const mdFiles = files.filter((f) => f.toLowerCase().endsWith(".md"));
  const categories: Category[] = [START, ...TIERS].map((c) => ({ slug: c.slug, title: c.title, docs: [] }));
  const cat = (slug: string) => categories.find((c) => c.slug === slug)!;

  const makeDoc = (file: string | undefined, dir: string, catSlug: string, slug: string, group?: string): Doc => {
    const md = file ? read(root, file) : "";
    const t = file ? titleFrom(md, file, dir) : { title: titleize(path.posix.basename(dir)) };
    const body = "h1" in t && t.h1 ? md.replace(t.h1, "") : md;
    const c = cat(catSlug);
    return {
      slug, href: `/docs/${slug}`, title: file === "README.md" ? "Overview" : t.title,
      number: "number" in t ? t.number : undefined, description: describe(body),
      category: c.slug, categoryTitle: c.title, group, file, dir, body,
      empty: file ? md.trim() === "" : false, images: [],
      visualizations: assets.filter((a) => a.endsWith(".html") && path.posix.dirname(a) === dir && file?.toLowerCase().endsWith("readme.md")),
    };
  };

  /** README first, then files, then sub-folders (each a sidebar group). */
  const addFolder = (dir: string, catSlug: string, base: string, group?: string) => {
    const inDir = mdFiles.filter((f) => path.posix.dirname(f) === dir).sort((a, b) =>
      /readme\.md$/i.test(a) ? -1 : /readme\.md$/i.test(b) ? 1 : a.localeCompare(b));
    for (const f of inDir) {
      const isReadme = /readme\.md$/i.test(f);
      cat(catSlug).docs.push(makeDoc(f, dir, catSlug, isReadme ? base : `${base}/${slugify(path.posix.basename(f, ".md"))}`, group));
    }
    const subs = [...new Set(mdFiles.filter((f) => f.startsWith(`${dir}/`) && f.slice(dir.length + 1).includes("/"))
      .map((f) => f.slice(dir.length + 1).split("/")[0]))].sort();
    for (const s of subs) addFolder(`${dir}/${s}`, catSlug, `${base}/${slugify(s)}`, group ?? titleize(s));
  };

  if (mdFiles.includes("README.md")) cat(START.slug).docs.push(makeDoc("README.md", "", START.slug, `${START.slug}/overview`));
  const topDirs = [...new Set(files.filter((f) => f.includes("/")).map((f) => f.split("/")[0]))].sort();
  for (const d of topDirs) {
    const n = Number(d.match(/^(\d+)[-_]/)?.[1]);
    const tier = TIERS.find((t) => n >= t.from && n <= t.to);
    if (mdFiles.some((f) => f.startsWith(`${d}/`))) addFolder(d, tier?.slug ?? START.slug, `${tier?.slug ?? START.slug}/${slugify(d)}`);
  }

  const docs = categories.flatMap((c) => c.docs);
  const ctx: Ctx = { root, assets: new Set(assets), docByFile: new Map(docs.filter((d) => d.file).map((d) => [d.file!, d])), linked: new Map() };
  for (const d of docs) d.body = rewrite(d, d.body, ctx);

  // Place every image: linked ones render in place; name matches and unlinked ones become figures.
  const linkedAnywhere = new Set([...ctx.linked.values()].flatMap((s) => [...s]));
  const images = assets.filter((a) => IMAGE_RE.test(a) && !IGNORED_IMAGES.includes(a));
  for (const img of images) {
    const dir = path.posix.dirname(img) === "." ? "" : path.posix.dirname(img);
    const w = words(path.posix.basename(img));
    const local = docs.filter((d) => d.file && d.dir === dir);
    let placed = linkedAnywhere.has(img);
    for (const d of local) {
      const name = words(/readme\.md$/i.test(d.file!) ? path.posix.basename(dir) || "readme" : path.posix.basename(d.file!));
      if (w.length && w.every((x) => name.includes(x)) && !ctx.linked.get(d.slug)?.has(img)) {
        d.images.push(img);
        placed = true;
      }
    }
    if (placed) continue;
    const home = local.find((d) => /readme\.md$/i.test(d.file!)) ?? local[0];
    if (home) {
      home.images.push(img);
      continue;
    }
    // A folder with images but no notes gets its own page.
    const slug = `${START.slug}/${slugify(dir.replace(/\//g, "-")) || "images"}`;
    let page = docs.find((d) => d.slug === slug);
    if (!page) {
      page = makeDoc(undefined, dir, START.slug, slug);
      page.description = `Images from ${dir || "the repo root"}.`;
      cat(START.slug).docs.push(page);
      docs.push(page);
    }
    page.images.push(img);
  }

  return { root, categories: categories.filter((c) => c.docs.length), docs: categories.flatMap((c) => c.docs), assets };
}

let cached: Content | undefined;
export const getContent = () => (cached ??= loadContent());
export const getDoc = (slug: string[] | string) =>
  getContent().docs.find((d) => d.slug === (Array.isArray(slug) ? slug.join("/") : slug));
export function getNeighbours(doc: Doc) {
  const all = getContent().docs;
  const i = all.indexOf(doc);
  return { prev: all[i - 1], next: all[i + 1] };
}
export const toContentUrl = (repoPath: string) => `/content/${repoPath.split("/").map(encodeURIComponent).join("/")}`;

/** Bytes for /content/<path>, or null when the path isn't a servable repo asset. */
export function readAsset(repoPath: string, content = getContent()): { body: string | Buffer; type: string } | null {
  if (!content.assets.includes(repoPath)) return null;
  const ext = path.posix.extname(repoPath).slice(1).toLowerCase();
  const type = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", html: "text/html; charset=utf-8" }[ext]!;
  if (ext !== "svg") return { body: fs.readFileSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ content.root, repoPath)), type };
  // Links inside an SVG (the project map) point at notes: send them to the doc page, in the top window.
  const dir = path.posix.dirname(repoPath);
  const byFile = new Map(content.docs.filter((d) => d.file).map((d) => [d.file!, d.href]));
  const svg = read(content.root, repoPath).replace(/href="([^"#]+\.md)"/g, (m, ref: string) => {
    const p = resolveRel(dir, ref);
    const to = p && byFile.get(p);
    return to ? `href="${to}" target="_top"` : m;
  });
  return { body: svg, type };
}
