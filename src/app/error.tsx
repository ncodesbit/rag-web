"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

/**
 * Last-resort boundary for unexpected render errors. Expected failures (rag-service
 * down, 4xx/5xx responses) are handled inline by the components that fetch data.
 */
export default function ErrorBoundary({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : null;

  return (
    <div className="mx-auto max-w-md py-16 text-center" role="alert">
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="mt-2 text-sm text-fg-muted">
        This page failed to render. Retrying usually helps; if it keeps happening, check the server
        logs.
      </p>
      {digest ? (
        <p className="mt-2 font-mono text-xs text-fg-subtle">Error digest: {digest}</p>
      ) : null}
      <div className="mt-6 flex justify-center gap-2">
        <Button variant="primary" onClick={retry}>
          Try again
        </Button>
        <Button asChild variant="secondary">
          <Link href="/">Go to collections</Link>
        </Button>
      </div>
    </div>
  );
}
