"use client";

import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="grid min-h-[60vh] place-items-center px-6">
      <div className="text-center">
        <p className="font-mono text-sm text-red-600">Something went wrong</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">We couldn&apos;t load this page</h1>
        <p className="mt-2 text-sm text-slate-500">
          The error has been logged{error.digest ? <> (ref <code className="font-mono">{error.digest}</code>)</> : null}. Please try again.
        </p>
        <button onClick={reset} className="mt-6 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700">
          Try again
        </button>
      </div>
    </main>
  );
}
