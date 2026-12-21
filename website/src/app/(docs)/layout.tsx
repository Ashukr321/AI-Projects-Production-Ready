import DocsShell, { type NavCategory } from "@/components/DocsShell";
import { getContent } from "@/lib/content";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const nav: NavCategory[] = getContent().categories.map((c) => ({
    slug: c.slug,
    title: c.title,
    docs: c.docs.map((d) => ({ title: d.title, href: d.href, number: d.number, group: d.group })),
  }));
  return <DocsShell nav={nav}>{children}</DocsShell>;
}
