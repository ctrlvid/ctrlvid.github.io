"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect } from "react";

import { Agreement } from "@/components/agreement";
import { Credit } from "@/components/credit";
import { ThemeToggle } from "@/components/theme-toggle";
import { checkChannels } from "@/lib/channels";
import { refreshOldVideos } from "@/lib/library";
import { startQueue } from "@/lib/queue";
import { NAME } from "@/lib/site";

const sections = [
  { name: "Videos", href: "/videos/" },
  { name: "Collections", href: "/collections/" },
  { name: "Channels", href: "/channels/" },
  { name: "Search", href: "/search/" },
  { name: "Ask", href: "/ask/" },
];

/** Around every page of the app. Stays when going from one to another. */
export const Shell = ({ children }: { children: ReactNode }) => (
  <Agreement>
    <App>{children}</App>
  </Agreement>
);

function App({ children }: { children: ReactNode }) {
  const path = usePathname();

  useEffect(() => {
    startQueue();
    refreshOldVideos().catch((error) => console.warn(error));

    const check = () =>
      checkChannels().catch((error) => console.warn(error));
    void check();
    // Only looks in those that haven't been checked for hours.
    const timer = setInterval(check, 15 * 60 * 1000);
    return () => clearInterval(timer);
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
        <div className="-mx-3 flex items-center">
          <ThemeToggle />
          <Link
            href="/settings/"
            aria-current={path === "/settings/" ? "page" : undefined}
            className="rounded-md px-3 py-2 text-sm text-muted hover:text-ink aria-[current=page]:text-ink"
          >
            Settings
          </Link>
        </div>
      </header>
      <main>{children}</main>
      <Credit />
    </div>
  );
}
