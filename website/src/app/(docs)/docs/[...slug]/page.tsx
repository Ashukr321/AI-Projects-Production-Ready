import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight, Maximize2 } from "lucide-react";
import Markdown from "@/components/Markdown";
import { getContent, getDoc, getNeighbours, toContentUrl } from "@/lib/content";
import { site } from "@/lib/site";

type Props = { params: Promise<{ slug: string[] }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return getContent().docs.map((d) => ({ slug: d.slug.split("/") }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const doc = getDoc((await params).slug);
  if (!doc) return {};
  const title = `${doc.title} — ${doc.categoryTitle}`;
  return {
    title,
    description: doc.description || site.description,
    alternates: { canonical: doc.href },
    openGraph: { type: "article", title, description: doc.description || site.description, url: doc.href },
  };
}

const caption = (p: string) => p.split("/").pop()!.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");

export default async function DocPage({ params }: Props) {
  const doc = getDoc((await params).slug);
  if (!doc) notFound();
  const { prev, next } = getNeighbours(doc);

  return (
    <article className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-sm text-neutral-500">
        <Link href="/" className="hover:text-neutral-900 dark:hover:text-neutral-100">{site.shortName}</Link>
        <ChevronRight className="size-3.5" />
        <span>{doc.categoryTitle}</span>
        {doc.group && (
          <>
            <ChevronRight className="size-3.5" />
            <span>{doc.group}</span>
          </>
        )}
        <ChevronRight className="size-3.5" />
        <span className="text-neutral-900 dark:text-neutral-100">{doc.title}</span>
      </nav>
      <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
        {doc.number && <span className="mr-3 font-mono text-accent">{doc.number}</span>}
        {doc.title}
      </h1>
      {doc.description && <p className="mt-2 text-neutral-500 dark:text-neutral-400">{doc.description}</p>}

      <div className="prose prose-neutral mt-6 max-w-none dark:prose-invert prose-a:text-accent prose-a:no-underline hover:prose-a:underline dark:prose-a:text-accent-soft prose-pre:overflow-x-auto prose-img:rounded-lg">
        {doc.empty ? <p className="italic">This topic is still being written.</p> : <Markdown>{doc.body}</Markdown>}

        {doc.images.map((img) => (
          <figure key={img} className="diagram">
            {/* eslint-disable-next-line @next/next/no-img-element -- repo diagrams, served as-is */}
            <img src={toContentUrl(img)} alt={caption(img)} loading="lazy" />
            <figcaption className="px-3 pb-2 text-center">{caption(img)}</figcaption>
          </figure>
        ))}

        {doc.visualizations.map((v) => (
          <figure key={v}>
            <iframe src={toContentUrl(v)} sandbox="allow-scripts" title={caption(v)} className="h-[480px] w-full rounded-lg border border-neutral-200 dark:border-neutral-800" />
            <figcaption>
              <a href={toContentUrl(v)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1">
                <Maximize2 className="size-3.5" /> Open full screen
              </a>
            </figcaption>
          </figure>
        ))}
      </div>

      <nav className="mt-12 grid gap-4 border-t border-neutral-200 pt-6 sm:grid-cols-2 dark:border-neutral-800">
        {prev ? (
          <Link href={prev.href} className="rounded-xl border border-neutral-200 p-4 hover:border-accent dark:border-neutral-800">
            <span className="flex items-center gap-1 text-xs text-neutral-500"><ChevronLeft className="size-3.5" /> Previous</span>
            <span className="mt-1 block font-medium">{prev.title}</span>
          </Link>
        ) : <span />}
        {next && (
          <Link href={next.href} className="rounded-xl border border-neutral-200 p-4 text-right hover:border-accent dark:border-neutral-800">
            <span className="flex items-center justify-end gap-1 text-xs text-neutral-500">Next <ChevronRight className="size-3.5" /></span>
            <span className="mt-1 block font-medium">{next.title}</span>
          </Link>
        )}
      </nav>
    </article>
  );
}
