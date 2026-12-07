"use client";

import { Button } from "@/components/ui/button";
import { TrashIcon } from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { LoadingRegion } from "@/components/ui/loading-region";
import { Skeleton } from "@/components/ui/skeleton";
import type { RagDocument } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import { formatBytes, formatNumber } from "@/lib/format";
import { StatusBadge } from "./status-badge";

export interface DocumentsTableProps {
  documents: RagDocument[];
  onDelete: (document: RagDocument) => void;
  /** Row to draw attention to (e.g. the existing copy of a duplicate upload). */
  highlight: { id: string; nonce: number } | null;
}

const th = "text-fg-muted h-9 px-3 text-left text-xs font-medium whitespace-nowrap";
const td = "px-3 py-2.5 align-middle";

export function DocumentsTable({ documents, onDelete, highlight }: DocumentsTableProps) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">Documents in this collection</caption>
        <thead className="border-b border-border bg-surface-muted">
          <tr>
            <th scope="col" className={th}>
              Name
            </th>
            <th scope="col" className={th}>
              Status
            </th>
            <th scope="col" className={cn(th, "text-right")}>
              Chunks
            </th>
            <th scope="col" className={cn(th, "hidden text-right md:table-cell")}>
              Size
            </th>
            <th scope="col" className={cn(th, "hidden sm:table-cell")}>
              Added
            </th>
            <th scope="col" className={cn(th, "w-10")}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {documents.map((document) => (
            <tr
              key={
                highlight?.id === document.id ? `${document.id}-${highlight.nonce}` : document.id
              }
              id={`document-${document.id}`}
              className={cn(
                "hover:bg-surface-hover/60",
                highlight?.id === document.id && "animate-flash",
              )}
            >
              <td className={cn(td, "w-full max-w-0")}>
                <div className="truncate font-medium" title={document.filename}>
                  {document.filename}
                </div>
                <div className="truncate font-mono text-xs text-fg-subtle">
                  {document.content_type}
                </div>
              </td>
              <td className={td}>
                <StatusBadge status={document.status} error={document.error} />
              </td>
              <td className={cn(td, "text-right tabular-nums")}>
                {document.status === "ready" ? formatNumber(document.chunk_count) : "—"}
              </td>
              <td
                className={cn(
                  td,
                  "hidden text-right whitespace-nowrap text-fg-muted tabular-nums md:table-cell",
                )}
              >
                {formatBytes(document.size_bytes)}
              </td>
              <td className={cn(td, "hidden whitespace-nowrap text-fg-muted sm:table-cell")}>
                <RelativeTime iso={document.created_at} />
              </td>
              <td className={cn(td, "pr-2")}>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${document.filename}`}
                  onClick={() => onDelete(document)}
                >
                  <TrashIcon className="size-3.5" />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DocumentsTableSkeleton() {
  return (
    <LoadingRegion
      label="Loading documents"
      className="block rounded-lg border border-border bg-surface"
    >
      <div className="h-9 border-b border-border bg-surface-muted" />
      {Array.from({ length: 3 }, (_, index) => (
        <div
          key={index}
          className="flex items-center gap-4 border-b border-border px-3 py-3 last:border-0"
        >
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-48" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
          <Skeleton className="h-3.5 w-8" />
        </div>
      ))}
    </LoadingRegion>
  );
}
