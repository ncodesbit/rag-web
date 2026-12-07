"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { Collection, CreateCollectionInput } from "@/lib/api/schemas";
import { queryKeys } from "@/lib/query-keys";

export function useCollections(initialData?: Collection[]) {
  return useQuery({
    queryKey: queryKeys.collections.list(),
    queryFn: ({ signal }) => api.listCollections(signal),
    initialData,
  });
}

export function useCollection(collectionId: string, initialData?: Collection) {
  return useQuery({
    queryKey: queryKeys.collections.detail(collectionId),
    queryFn: ({ signal }) => api.getCollection(collectionId, signal),
    initialData,
  });
}

/** Not optimistic: the server assigns the ID and enforces unique names. */
export function useCreateCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCollectionInput) => api.createCollection(input),
    onSuccess: (collection) => {
      queryClient.setQueryData(queryKeys.collections.detail(collection.id), collection);
      queryClient.setQueryData<Collection[]>(queryKeys.collections.list(), (current) =>
        current ? [collection, ...current.filter((item) => item.id !== collection.id)] : current,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.collections.list() });
    },
  });
}

/**
 * Not optimistic: deleting a collection cascades to every document and chunk, so the
 * confirmation dialog waits for the server and reports failures in place.
 */
export function useDeleteCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (collection: Collection) => api.deleteCollection(collection.id),
    onSuccess: (_result, collection) => {
      queryClient.setQueryData<Collection[]>(queryKeys.collections.list(), (current) =>
        current?.filter((item) => item.id !== collection.id),
      );
      queryClient.removeQueries({ queryKey: queryKeys.collections.detail(collection.id) });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.collections.list() }),
  });
}
