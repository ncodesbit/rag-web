import { Suspense, cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LoadingRegion } from "@/components/ui/loading-region";
import { Skeleton } from "@/components/ui/skeleton";
import { CollectionWorkspace } from "@/features/collections/collection-workspace";
import { parseTab } from "@/features/collections/tabs";
import { IdSchema } from "@/lib/api/schemas";
import { getServerEnv } from "@/lib/server/env";
import { dataOf, prefetch } from "@/lib/server/prefetch";
import { ragService } from "@/lib/server/rag-service";

/** Deduplicated per request: shared by `generateMetadata` and the page. */
const loadCollection = cache((collectionId: string) =>
  prefetch((options) => ragService.getCollection(collectionId, options)),
);

export async function generateMetadata({
  params,
}: PageProps<"/collections/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!IdSchema.safeParse(id).success) return { title: "Collection not found" };
  const collection = await loadCollection(id);
  return { title: collection.status === "ok" ? collection.data.name : "Collection" };
}

export default function CollectionPage(props: PageProps<"/collections/[id]">) {
  return (
    <Suspense fallback={<CollectionPageSkeleton />}>
      <CollectionPageContent {...props} />
    </Suspense>
  );
}

async function CollectionPageContent({ params, searchParams }: PageProps<"/collections/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!IdSchema.safeParse(id).success) notFound();

  const [collection, documents] = await Promise.all([
    loadCollection(id),
    prefetch((options) => ragService.listDocuments(id, options)),
  ]);
  if (collection.status === "not_found") notFound();

  return (
    <CollectionWorkspace
      collectionId={id}
      initialCollection={dataOf(collection)}
      initialDocuments={dataOf(documents)?.items}
      initialTab={parseTab(query.tab)}
      maxUploadBytes={getServerEnv().RAG_MAX_UPLOAD_BYTES}
    />
  );
}

function CollectionPageSkeleton() {
  return (
    <LoadingRegion label="Loading collection" className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-6 w-64" />
        <Skeleton className="h-3 w-80 max-w-full" />
      </div>
      <div className="flex gap-4 border-b border-border pb-2.5">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-4 w-14" />
      </div>
      <Skeleton className="h-24 w-full rounded-lg" />
      <Skeleton className="h-40 w-full rounded-lg" />
    </LoadingRegion>
  );
}
