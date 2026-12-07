"use client";

import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { Job, JobStatus, RagDocument, DocumentStatus } from "@/lib/api/schemas";
import { queryKeys } from "@/lib/query-keys";

export const INGEST_POLL_INTERVAL_MS = 1500;

const ACTIVE_DOCUMENT_STATUSES: ReadonlySet<DocumentStatus> = new Set(["pending", "processing"]);
const ACTIVE_JOB_STATUSES: ReadonlySet<JobStatus> = new Set(["queued", "running"]);

export const isIngesting = (document: Pick<RagDocument, "status">) =>
  ACTIVE_DOCUMENT_STATUSES.has(document.status);

/**
 * Documents of a collection. Polls only while at least one document is pending or
 * processing, then stops. When a document finishes, the collection's counters are stale,
 * so the collection detail and list are refreshed.
 */
export function useDocuments(collectionId: string, initialData?: RagDocument[]) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.collections.documents(collectionId),
    queryFn: ({ signal }) => api.listDocuments(collectionId, signal),
    initialData,
    refetchInterval: (current) =>
      current.state.data?.some(isIngesting) ? INGEST_POLL_INTERVAL_MS : false,
  });

  const ingestingRef = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!query.data) return;
    const ingesting = new Set(query.data.filter(isIngesting).map((document) => document.id));
    const finished = [...ingestingRef.current].some((id) => !ingesting.has(id));
    ingestingRef.current = ingesting;
    if (finished) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.collections.detail(collectionId),
        exact: true,
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.collections.list() });
    }
  }, [query.data, collectionId, queryClient]);

  return query;
}

/** Adds a freshly uploaded document to the cached list, then revalidates. */
export function useDocumentUploaded(collectionId: string) {
  const queryClient = useQueryClient();
  return (document: RagDocument) => {
    queryClient.setQueryData<RagDocument[]>(
      queryKeys.collections.documents(collectionId),
      (current) => [document, ...(current ?? []).filter((item) => item.id !== document.id)],
    );
    void queryClient.invalidateQueries({
      queryKey: queryKeys.collections.documents(collectionId),
    });
    void queryClient.invalidateQueries({
      queryKey: queryKeys.collections.detail(collectionId),
      exact: true,
    });
  };
}

/**
 * Optimistic: the row disappears immediately and comes back if the server refuses.
 * Safe because the rollback is exact (the previous list is restored as it was).
 */
export function useDeleteDocument(collectionId: string) {
  const queryClient = useQueryClient();
  const documentsKey = queryKeys.collections.documents(collectionId);

  return useMutation({
    mutationFn: (document: RagDocument) => api.deleteDocument(document.id),
    onMutate: async (document) => {
      await queryClient.cancelQueries({ queryKey: documentsKey });
      const previous = queryClient.getQueryData<RagDocument[]>(documentsKey);
      queryClient.setQueryData<RagDocument[]>(documentsKey, (current) =>
        current?.filter((item) => item.id !== document.id),
      );
      return { previous };
    },
    onError: (_error, _document, snapshot) => {
      if (snapshot?.previous) queryClient.setQueryData(documentsKey, snapshot.previous);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: documentsKey });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.collections.detail(collectionId),
        exact: true,
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.collections.list() });
    },
  });
}

/** Ingestion job of a just-uploaded document; polls until it succeeds or fails. */
export function useJob(jobId: string | null, initialData?: Job) {
  return useQuery({
    queryKey: queryKeys.jobs.detail(jobId ?? "none"),
    queryFn: ({ signal }) => api.getJob(jobId ?? "", signal),
    enabled: jobId !== null,
    initialData,
    refetchInterval: (current) =>
      current.state.data && ACTIVE_JOB_STATUSES.has(current.state.data.status)
        ? INGEST_POLL_INTERVAL_MS
        : false,
  });
}
