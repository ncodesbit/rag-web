"use client";

import "./globals.css";

/** Replaces the root layout when it fails, so it renders its own document. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh items-center justify-center">
        <title>Error · rag-web</title>
        <div className="max-w-md px-6 text-center" role="alert">
          <h1 className="text-lg font-semibold">rag-web failed to load</h1>
          <p className="mt-2 text-sm text-fg-muted">
            An unexpected error occurred while rendering the app.
          </p>
          <button
            type="button"
            onClick={retry}
            className="mt-6 h-8 rounded-md bg-primary px-3 text-sm font-medium text-primary-fg"
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
