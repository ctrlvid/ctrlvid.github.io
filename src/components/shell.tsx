"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect } from "react";

import { ThemeToggle } from "@/components/theme-toggle";
import { refreshOldVideos } from "@/lib/library";
import { startQueue } from "@/lib/queue";
import { NAME } from "@/lib/site";

const sections = [
  { name: "Videos", href: "/videos/" },
  { name: "Collections", href: "/collections/" },
  { name: "Search", href: "/search/" },
  { name: "Ask", href: "/ask/" },
  { name: "Settings", href: "/settings/" },
];

/** Around every page of the app. Stays when going from one to another. */
export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();

  useEffect(() => {
    startQueue();
    refreshOldVideos().catch((error) => console.warn(error));
  }, []);

  return (
    <div className="mx-auto max-w-7xl px-5 pb-16">
      <header className="flex flex-wrap items-center justify-between gap-y-1 py-5">
        <div className="flex flex-wrap items-center gap-x-6">
          <Link
            href="/"
            className="rounded text-xl font-semibold tracking-tight"
          >
            {NAME}
          </Link>
          <nav aria-label="Main" className="flex flex-wrap gap-x-3 text-sm sm:gap-x-4 sm:text-base">
            {sections.map(({ name, href }) => (
              <Link
                key={name}
                href={href}
                aria-current={path === href ? "page" : undefined}
                className="py-1 text-muted hover:text-ink aria-[current=page]:text-ink aria-[current=page]:underline aria-[current=page]:decoration-accent aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-8"
              >
                {name}
              </Link>
            ))}
          </nav>
        </div>
        <div className="-mx-3">
          <ThemeToggle />
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}
