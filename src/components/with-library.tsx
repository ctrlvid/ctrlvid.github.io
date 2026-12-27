"use client";

import type { ReactNode } from "react";

import { type Library, useLibrary } from "@/lib/store";

/** Shows something once the library has been opened. */
export function WithLibrary({
  children,
}: {
  children: (library: Library) => ReactNode;
}) {
  const { library, problem } = useLibrary();

  if (problem) {
    return (
      <p role="alert" className="py-10 text-danger">
        {problem}
      </p>
    );
  }
  return library ? (
    children(library)
  ) : (
    <p className="py-10 text-muted">Opening your library…</p>
  );
}
