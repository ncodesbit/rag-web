import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import {
  CollectionsTable,
  CollectionsTableSkeleton,
} from "@/features/collections/collections-table";
import { CreateCollectionDialog } from "@/features/collections/create-collection-dialog";
import { dataOf, prefetch } from "@/lib/server/prefetch";
import { ragService } from "@/lib/server/rag-service";

export const metadata: Metadata = { title: "Collections" };

/**
 * The header is part of the prerendered static shell; the list is fetched from
 * rag-service at request time and streams in behind the skeleton.
 */
export default function CollectionsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Collections"
        description="Each collection is an isolated set of documents with its own chunks and search index."
        actions={<CreateCollectionDialog />}
      />
      <Suspense fallback={<CollectionsTableSkeleton />}>
        <CollectionsList />
      </Suspense>
    </div>
  );
}

async function CollectionsList() {
  const initial = dataOf(await prefetch((options) => ragService.listCollections(options)));
  return <CollectionsTable initialData={initial?.items} />;
}
