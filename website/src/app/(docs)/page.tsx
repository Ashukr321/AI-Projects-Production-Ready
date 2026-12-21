import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getContent } from "@/lib/content";
import { site } from "@/lib/site";

export default function Home() {
  const { categories, docs } = getContent();
  return (
    <div className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
      <span className="inline-block rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-medium dark:bg-neutral-800">
        {docs.length} topics · {categories.length} categories
      </span>
      <h1 className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">{site.name}</h1>
      <p className="mt-4 max-w-3xl text-lg text-neutral-600 dark:text-neutral-400">{site.description}</p>
      <Link
        href={docs[0].href}
        className="mt-6 inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-white"
      >
        Start reading <ArrowRight className="size-4" />
      </Link>
      <hr className="my-10 border-neutral-200 dark:border-neutral-800" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {categories.map((c) => (
          <section key={c.slug} className="rounded-xl border border-neutral-200 bg-neutral-50 p-5 dark:border-neutral-800 dark:bg-neutral-900">
            <h2 className="font-semibold">{c.title}</h2>
            <ul className="mt-3 space-y-1.5 text-sm">
              {c.docs.map((d) => (
                <li key={d.href}>
                  <Link href={d.href} className="text-neutral-600 hover:text-accent dark:text-neutral-400 dark:hover:text-accent-soft">
                    {d.number && <span className="mr-1.5 font-mono text-xs text-neutral-400">{d.number}</span>}
                    {d.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
