"use client";

import { useState } from "react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { ChevronLeftIcon } from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { AskPanel } from "@/features/ask/ask-panel";
import { DocumentsPanel } from "@/features/documents/documents-panel";
import { SearchPlayground } from "@/features/search/search-playground";
import { ERROR_CODES, isApiError } from "@/lib/api/errors";
import type { Collection, RagDocument } from "@/lib/api/schemas";
import { formatNumber } from "@/lib/format";
import { useCollection } from "./queries";
import { parseTab, type WorkspaceTab } from "./tabs";

export interface CollectionWorkspaceProps {
  collectionId: string;
  initialCollection?: Collection;
  initialDocuments?: RagDocument[];
  initialTab: WorkspaceTab;
  maxUploadBytes: number;
}

export function CollectionWorkspace({
  collectionId,
  initialCollection,
  initialDocuments,
  initialTab,
  maxUploadBytes,
}: CollectionWorkspaceProps) {
  const collection = useCollection(collectionId, initialCollection);
  const [tab, setTab] = useState<WorkspaceTab>(initialTab);
  // Panels mount on first visit and then stay mounted, so an answer or a search
  // survives switching tabs.
  const [visited, setVisited] = useState<ReadonlySet<WorkspaceTab>>(() => new Set([initialTab]));

  const onTabChange = (value: string) => {
    const next = parseTab(value);
    setTab(next);
    setVisited((current) => (current.has(next) ? current : new Set([...current, next])));
    // Shallow URL update: keeps the tab shareable without a server round trip.
    const url = new URL(window.location.href);
    if (next === "documents") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  };

  if (collection.isError && !collection.data) {
    if (isApiError(collection.error) && collection.error.code === ERROR_CODES.notFound) {
      return <CollectionMissing />;
    }
    return (
      <div className="space-y-6">
        <Breadcrumb />
        <ErrorState
          error={collection.error}
          onRetry={() => void collection.refetch()}
          retrying={collection.isFetching}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {collection.data ? (
        <CollectionHeader collection={collection.data} />
      ) : (
        <CollectionHeaderSkeleton />
      )}

      <Tabs value={tab} onValueChange={onTabChange}>
        <TabsList aria-label="Collection views">
          <TabsTrigger value="documents">
            Documents
            {collection.data ? (
              <span className="rounded bg-surface-muted px-1.5 text-xs text-fg-muted tabular-nums">
                {formatNumber(collection.data.document_count)}
              </span>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="ask">Ask</TabsTrigger>
          <TabsTrigger value="search">Search</TabsTrigger>
        </TabsList>

        <TabsContent value="documents" forceMount>
          <DocumentsPanel
            collectionId={collectionId}
            initialDocuments={initialDocuments}
            maxUploadBytes={maxUploadBytes}
          />
        </TabsContent>
        <TabsContent value="ask" forceMount>
          {visited.has("ask") ? <AskPanel collectionId={collectionId} /> : null}
        </TabsContent>
        <TabsContent value="search" forceMount>
          {visited.has("search") ? <SearchPlayground collectionId={collectionId} /> : null}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Breadcrumb() {
  return (
    <nav aria-label="Breadcrumb">
      <Link
        href="/"
        className="-ml-1 inline-flex items-center gap-1 rounded px-1 text-xs font-medium text-fg-muted hover:text-fg"
      >
        <ChevronLeftIcon className="size-3.5" />
        Collections
      </Link>
    </nav>
  );
}

function CollectionHeader({ collection }: { collection: Collection }) {
  return (
    <PageHeader
      eyebrow={<Breadcrumb />}
      title={collection.name}
      description={
        <div className="space-y-2">
          {collection.description ? <p>{collection.description}</p> : null}
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-fg-subtle">
            <Stat label="Documents" value={formatNumber(collection.document_count)} />
            <Stat label="Chunks" value={formatNumber(collection.chunk_count)} />
            <Stat label="Created" value={<RelativeTime iso={collection.created_at} />} />
            <Stat label="Updated" value={<RelativeTime iso={collection.updated_at} />} />
          </dl>
        </div>
      }
    />
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex gap-1.5">
      <dt>{label}</dt>
      <dd className="font-medium text-fg-muted tabular-nums">{value}</dd>
    </div>
  );
}

function CollectionHeaderSkeleton() {
  return (
    <div className="space-y-2" aria-hidden="true">
      <Skeleton className="h-3 w-20" />
      <Skeleton className="h-6 w-64" />
      <Skeleton className="h-3 w-80 max-w-full" />
    </div>
  );
}

export function CollectionMissing() {
  return (
    <div className="space-y-6">
      <Breadcrumb />
      <EmptyState
        title="Collection not found"
        description="It may have been deleted, or the link is wrong."
        action={
          <Button asChild variant="secondary">
            <Link href="/">Back to collections</Link>
          </Button>
        }
      />
    </div>
  );
}
