"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { NavCategory } from "./DocsShell";

export default function Sidebar({ nav, onNavigate }: { nav: NavCategory[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  return (
    <nav className="flex-1 overflow-y-auto pb-6 text-sm">
      {nav.map((cat) => {
        const isActive = cat.docs.some((d) => d.href === pathname);
        const open = toggled[cat.slug] ?? isActive;
        return (
          <div key={cat.slug} className="border-b border-neutral-200 dark:border-neutral-800">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setToggled((t) => ({ ...t, [cat.slug]: !open }))}
              className="flex w-full items-center justify-between px-4 py-2.5 text-left font-semibold hover:bg-neutral-50 dark:hover:bg-neutral-900"
            >
              {cat.title}
              <ChevronRight className={`size-4 text-neutral-500 transition-transform duration-300 ${open ? "rotate-90" : ""}`} />
            </button>
            <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
              <ul className="overflow-hidden" inert={!open}>
                {cat.docs.map((d, i) => {
                  const heading = d.group && d.group !== cat.docs[i - 1]?.group ? d.group : null;
                  const active = d.href === pathname;
                  return (
                    <li key={d.href}>
                      {heading && (
                        <p className="px-4 pt-3 pb-1 text-[11px] font-semibold tracking-wider text-neutral-500 uppercase">{heading}</p>
                      )}
                      <Link
                        href={d.href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        className={`flex gap-2 py-1.5 pr-3 pl-6 leading-snug ${
                          active
                            ? "bg-accent/10 font-medium text-accent dark:text-accent-soft"
                            : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
                        }`}
                      >
                        {d.number && <span className="font-mono text-xs leading-5 text-neutral-400">{d.number}</span>}
                        <span>{d.title}</span>
                      </Link>
                    </li>
                  );
                })}
                <li className="h-2" aria-hidden />
              </ul>
            </div>
          </div>
        );
      })}
    </nav>
  );
}
