import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { ExternalIcon, LogoMark } from "@/components/ui/icons";
import { BackendStatus } from "@/features/health/backend-status";
import { getServerEnv } from "@/lib/server/env";

/** Reads env at request time so one build can point at different docs URLs. */
async function DocsLink() {
  await connection();
  const href = getServerEnv().RAG_API_PUBLIC_DOCS_URL;
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-1 rounded px-1.5 py-1 text-xs font-medium text-fg-muted hover:text-fg"
    >
      API docs
      <ExternalIcon className="size-3" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

export function TopBar() {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/80 backdrop-blur">
      <div className="mx-auto flex h-12 max-w-6xl items-center gap-6 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 rounded font-semibold tracking-tight">
          <LogoMark className="size-5 text-fg" />
          rag-web
        </Link>
        <nav aria-label="Primary" className="text-sm">
          <Link href="/" className="rounded px-1 py-1 text-fg-muted hover:text-fg">
            Collections
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <BackendStatus />
          <Suspense fallback={null}>
            <DocsLink />
          </Suspense>
        </div>
      </div>
    </header>
  );
}
