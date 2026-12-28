"use client";

import Link from "next/link";
import { type ReactNode, useState, useSyncExternalStore } from "react";

import { Out } from "@/components/credit";
import { agree, hasAgreed, onAgreed } from "@/lib/agreement";
import { NAME } from "@/lib/site";

/** Asks once before the app is used, as YouTube and Google want. */
export function Agreement({ children }: { children: ReactNode }) {
  const agreed = useSyncExternalStore<boolean | null>(
    onAgreed,
    hasAgreed,
    // Not known until it runs in the browser.
    () => null,
  );
  if (agreed === null) return null;
  return agreed ? children : <Ask />;
}

function Ask() {
  const [ticked, setTicked] = useState(false);

  return (
    <main className="mx-auto max-w-xl px-5 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">
        Before you start
      </h1>
      <ul className="mt-6 list-disc space-y-3 pl-5 marker:text-muted">
        <li>
          Your library and keys stay in this browser. {NAME} has no server that
          gets them.
        </li>
        <li>
          YouTube is asked about the videos you save. If you add a key for
          Google Gemini or Groq, that service gets what it needs to write
          transcripts and answers. With a free Gemini key, Google may use it to
          improve its products, and people may read it.
        </li>
        <li>You can delete everything at any time, in Settings.</li>
      </ul>
      <form
        className="mt-8"
        onSubmit={(event) => {
          event.preventDefault();
          agree();
        }}
      >
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            required
            checked={ticked}
            onChange={(event) => setTicked(event.target.checked)}
            className="mt-1.5 size-4 shrink-0 accent-accent"
          />
          <span>
            I’m 18 or older, and I agree to {NAME}’s{" "}
            <Link href="/privacy/" className="underline">
              privacy and terms
            </Link>{" "}
            and to{" "}
            <Out href="https://www.youtube.com/t/terms">
              YouTube’s Terms of Service
            </Out>
            .
          </span>
        </label>
        <button className="mt-6 rounded-md bg-accent px-6 py-3 font-medium text-on-accent">
          Start
        </button>
      </form>
    </main>
  );
}
