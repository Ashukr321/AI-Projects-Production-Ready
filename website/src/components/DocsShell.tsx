"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Moon, PanelLeft, Search, Sun, Waypoints, X } from "lucide-react";
import Sidebar from "./Sidebar";
import SearchPalette from "./SearchPalette";
import { site } from "@/lib/site";

export type NavDoc = { title: string; href: string; number?: string; group?: string };
export type NavCategory = { slug: string; title: string; docs: NavDoc[] };

const isDesktop = () => window.matchMedia("(min-width: 1024px)").matches;
const noop = () => () => {};
const modKey = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl");

function typingIn(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  return !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
}

export default function DocsShell({ nav, children }: { nav: NavCategory[]; children: React.ReactNode }) {
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const mod = useSyncExternalStore(noop, modKey, () => "Ctrl");

  const toggleSidebar = useCallback(() => {
    if (isDesktop()) setDesktopOpen((o) => !o);
    else setMobileOpen((o) => !o);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.code === "KeyK") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (ctrl && e.code === "KeyB") {
        e.preventDefault();
        toggleSidebar();
      } else if (!ctrl && !e.altKey && e.code === "Slash" && !typingIn(e.target)) {
        e.preventDefault();
        if (e.shiftKey) toggleSidebar();
        else setSearchOpen(true);
      } else if (e.key === "Escape") {
        setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar]);

  const toggleTheme = () => {
    const dark = document.documentElement.classList.toggle("dark");
    try {
      localStorage.setItem("theme", dark ? "dark" : "light");
    } catch {}
  };

  const brand = (
    <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
      <Waypoints className="size-5 text-accent" aria-hidden />
      <span className="truncate">{site.shortName}</span>
    </Link>
  );

  return (
    <div className="flex min-h-dvh">
      {/* Desktop sidebar: animates width; the fixed-width inner wrapper stops content reflowing. */}
      <aside
        aria-label="Topics"
        className={`sticky top-0 hidden h-dvh shrink-0 overflow-hidden border-r border-neutral-200 transition-[width] duration-300 ease-in-out lg:block dark:border-neutral-800 ${desktopOpen ? "w-64" : "invisible w-0"}`}
      >
        <div className="flex h-full w-64 flex-col">
          <div className="flex h-14 items-center px-4">{brand}</div>
          <Sidebar nav={nav} />
        </div>
      </aside>

      {/* Mobile drawer */}
      <div className={`fixed inset-0 z-40 lg:hidden ${mobileOpen ? "" : "pointer-events-none"}`} aria-hidden={!mobileOpen}>
        <div
          className={`absolute inset-0 bg-black/60 transition-opacity duration-300 ${mobileOpen ? "opacity-100" : "opacity-0"}`}
          onClick={() => setMobileOpen(false)}
        />
        <aside
          id="mobile-nav"
          aria-label="Topics"
          inert={!mobileOpen}
          className={`absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl transition-transform duration-300 dark:bg-neutral-950 ${mobileOpen ? "translate-x-0" : "-translate-x-full"}`}
        >
          <div className="flex h-14 items-center justify-between px-4">
            {brand}
            <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close menu" className="rounded-md p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800">
              <X className="size-5" />
            </button>
          </div>
          <Sidebar nav={nav} onNavigate={() => setMobileOpen(false)} />
        </aside>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-neutral-200 bg-white/80 px-4 backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/80">
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label="Toggle sidebar"
            title="Toggle sidebar (Shift+/)"
            className="rounded-md p-1.5 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <PanelLeft className="size-5" />
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex w-full max-w-xs items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-sm text-neutral-500 hover:border-neutral-300 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-neutral-700"
          >
            <Search className="size-4" />
            <span className="flex-1 text-left">Search topics…</span>
            <kbd className="hidden rounded border border-neutral-300 px-1.5 font-mono text-[11px] sm:inline dark:border-neutral-700">
              {mod} K
            </kbd>
          </button>
          <div className="flex-1" />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="rounded-md p-1.5 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <Moon className="size-5 dark:hidden" />
            <Sun className="hidden size-5 dark:block" />
          </button>
        </header>
        <main className="min-w-0 flex-1">{children}</main>
      </div>

      <SearchPalette nav={nav} open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}
