"use client";

import { Command } from "cmdk";
import { useRouter } from "next/navigation";
import { FileText } from "lucide-react";
import type { NavCategory } from "./DocsShell";

/** Every typed word must appear (cmdk's fuzzy default lets "cors" match unrelated titles). */
export function allWordsFilter(value: string, search: string, keywords?: string[]) {
  const hay = `${value} ${(keywords ?? []).join(" ")}`.toLowerCase();
  return search.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w)) ? 1 : 0;
}

export default function SearchPalette({
  nav,
  open,
  onOpenChange,
}: {
  nav: NavCategory[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Search topics"
      filter={allWordsFilter}
      overlayClassName="fixed inset-0 z-50 bg-black/60"
      contentClassName="fixed top-[12vh] left-1/2 z-50 w-[min(640px,92vw)] -translate-x-1/2 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
    >
      <Command.Input
        placeholder="Search topics…"
        className="w-full border-b border-neutral-200 bg-transparent px-4 py-3 text-base outline-none dark:border-neutral-800"
      />
      <Command.List className="max-h-[60vh] overflow-y-auto p-2">
        <Command.Empty className="px-3 py-6 text-center text-sm text-neutral-500">No topics found.</Command.Empty>
        {nav.map((cat) => (
          <Command.Group
            key={cat.slug}
            heading={cat.title}
            className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-neutral-500"
          >
            {cat.docs.map((d) => (
              <Command.Item
                key={d.href}
                value={`${d.number ?? ""} ${d.title} ${d.href}`}
                keywords={[cat.title, d.group ?? ""]}
                onSelect={() => {
                  onOpenChange(false);
                  router.push(d.href);
                }}
                className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm data-[selected=true]:bg-accent/10 data-[selected=true]:text-accent dark:data-[selected=true]:text-accent-soft"
              >
                <FileText className="size-4 shrink-0 opacity-60" />
                <span className="flex-1">
                  {d.number && <span className="mr-2 font-mono text-xs text-neutral-400">{d.number}</span>}
                  {d.title}
                </span>
                <span className="text-xs text-neutral-500">{d.group ?? cat.title}</span>
              </Command.Item>
            ))}
          </Command.Group>
        ))}
      </Command.List>
    </Command.Dialog>
  );
}
