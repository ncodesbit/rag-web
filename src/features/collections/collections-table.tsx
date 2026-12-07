"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { TrashIcon } from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { LoadingRegion } from "@/components/ui/loading-region";
import { Skeleton } from "@/components/ui/skeleton";
import type { Collection } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import { formatNumber } from "@/lib/format";
import { CreateCollectionDialog } from "./create-collection-dialog";
import { DeleteCollectionDialog } from "./delete-collection-dialog";
import { useCollections } from "./queries";

const th = "text-fg-muted h-9 px-4 text-left text-xs font-medium whitespace-nowrap";
const td = "px-4 py-3 align-middle";

export function CollectionsTable({ initialData }: { initialData?: Collection[] }) {
  const collections = useCollections(initialData);
  const [pendingDelete, setPendingDelete] = useState<Collection | null>(null);

  if (collections.isPending) return <CollectionsTableSkeleton />;

  if (collections.isError && !collections.data) {
    return (
      <ErrorState
        error={collections.error}
        onRetry={() => void collections.refetch()}
        retrying={collections.isFetching}
      />
    );
  }

  if (collections.data.length === 0) {
    return (
      <EmptyState
        title="No collections yet"
        description="Create a collection, upload a few documents, then ask questions with cited answers."
        action={<CreateCollectionDialog triggerLabel="Create your first collection" />}
      />
    );
  }

  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Collections</caption>
          <thead className="border-b border-border bg-surface-muted">
            <tr>
              <th scope="col" className={th}>
                Name
              </th>
              <th scope="col" className={cn(th, "text-right")}>
                Documents
              </th>
              <th scope="col" className={cn(th, "hidden text-right sm:table-cell")}>
                Chunks
              </th>
              <th scope="col" className={cn(th, "hidden md:table-cell")}>
                Updated
              </th>
              <th scope="col" className={cn(th, "w-10")}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {collections.data.map((collection) => (
              <tr key={collection.id} className="group hover:bg-surface-hover/60">
                <td className={cn(td, "w-full max-w-0")}>
                  <Link
                    href={`/collections/${collection.id}`}
                    className="block truncate rounded font-medium hover:underline hover:underline-offset-2"
                  >
                    {collection.name}
                  </Link>
                  {collection.description ? (
                    <p className="truncate text-xs text-fg-muted">{collection.description}</p>
                  ) : null}
                </td>
                <td className={cn(td, "text-right tabular-nums")}>
                  {formatNumber(collection.document_count)}
                </td>
                <td
                  className={cn(td, "hidden text-right text-fg-muted tabular-nums sm:table-cell")}
                >
                  {formatNumber(collection.chunk_count)}
                </td>
                <td className={cn(td, "hidden whitespace-nowrap text-fg-muted md:table-cell")}>
                  <RelativeTime iso={collection.updated_at} />
                </td>
                <td className={cn(td, "pr-2")}>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete collection ${collection.name}`}
                    onClick={() => setPendingDelete(collection)}
                  >
                    <TrashIcon className="size-3.5" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <DeleteCollectionDialog
        collection={pendingDelete}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      />
    </>
  );
}

export function CollectionsTableSkeleton() {
  return (
    <LoadingRegion
      label="Loading collections"
      className="block rounded-lg border border-border bg-surface"
    >
      <div className="h-9 border-b border-border bg-surface-muted" />
      {Array.from({ length: 4 }, (_, index) => (
        <div
          key={index}
          className="flex items-center gap-6 border-b border-border px-4 py-3.5 last:border-0"
        >
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
          <Skeleton className="h-3.5 w-8" />
          <Skeleton className="hidden h-3.5 w-10 sm:block" />
        </div>
      ))}
    </LoadingRegion>
  );
}
