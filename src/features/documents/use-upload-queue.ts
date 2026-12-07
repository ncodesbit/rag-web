"use client";

import { useCallback, useLayoutEffect, useReducer, useRef } from "react";
import { ERROR_CODES, describeError, isAbortError, isApiError } from "@/lib/api/errors";
import { DuplicateDocumentDetailsSchema, type Job, type RagDocument } from "@/lib/api/schemas";
import { uploadDocument } from "./upload-request";
import { validateUploadFile } from "./upload-validation";

export const MAX_CONCURRENT_UPLOADS = 3;

export type UploadItemStatus =
  "rejected" | "queued" | "uploading" | "uploaded" | "duplicate" | "failed" | "cancelled";

export interface UploadItem {
  key: string;
  name: string;
  size: number;
  status: UploadItemStatus;
  /** 0..1 while uploading. */
  progress: number;
  message: string | null;
  /** Set for `uploaded` (the new document) and `duplicate` (the existing one). */
  documentId: string | null;
  job: Job | null;
}

type Action =
  | { type: "add"; items: UploadItem[] }
  | { type: "update"; key: string; patch: Partial<UploadItem> }
  | { type: "remove"; key: string }
  | { type: "clear-finished" };

const ACTIVE: ReadonlySet<UploadItemStatus> = new Set(["queued", "uploading"]);
export const isActiveUpload = (item: UploadItem) => ACTIVE.has(item.status);

function reducer(items: UploadItem[], action: Action): UploadItem[] {
  switch (action.type) {
    case "add":
      return [...action.items, ...items];
    case "update":
      return items.map((item) => (item.key === action.key ? { ...item, ...action.patch } : item));
    case "remove":
      return items.filter((item) => item.key !== action.key);
    case "clear-finished":
      return items.filter(isActiveUpload);
  }
}

interface Pending {
  key: string;
  file: File;
}

interface QueueOptions {
  collectionId: string;
  maxBytes: number;
  onUploaded: (document: RagDocument) => void;
}

/**
 * Framework-free scheduler: at most MAX_CONCURRENT_UPLOADS requests in flight, the rest
 * wait in FIFO order. Created once per component; reads the latest options lazily.
 */
function createUploadScheduler(dispatch: (action: Action) => void, getOptions: () => QueueOptions) {
  const waiting: Pending[] = [];
  const inFlight = new Map<string, AbortController>();

  function pump() {
    while (inFlight.size < MAX_CONCURRENT_UPLOADS && waiting.length > 0) {
      const next = waiting.shift();
      if (next) run(next);
    }
  }

  function run({ key, file }: Pending) {
    const controller = new AbortController();
    inFlight.set(key, controller);
    dispatch({ type: "update", key, patch: { status: "uploading", progress: 0 } });

    uploadDocument(getOptions().collectionId, file, {
      signal: controller.signal,
      onProgress: (progress) => dispatch({ type: "update", key, patch: { progress } }),
    })
      .then(({ document, job }) => {
        dispatch({
          type: "update",
          key,
          patch: { status: "uploaded", progress: 1, documentId: document.id, job },
        });
        getOptions().onUploaded(document);
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) {
          dispatch({ type: "update", key, patch: { status: "cancelled", message: null } });
        } else if (isApiError(error) && error.code === ERROR_CODES.duplicateDocument) {
          const details = DuplicateDocumentDetailsSchema.safeParse(error.details);
          dispatch({
            type: "update",
            key,
            patch: {
              status: "duplicate",
              message: "This file is already in the collection.",
              documentId: details.success ? details.data.document_id : null,
            },
          });
        } else {
          dispatch({
            type: "update",
            key,
            patch: { status: "failed", message: describeError(error).message },
          });
        }
      })
      .finally(() => {
        inFlight.delete(key);
        pump();
      });
  }

  return {
    addFiles(files: File[]) {
      const added: UploadItem[] = [];
      for (const file of files) {
        const key = crypto.randomUUID();
        const validation = validateUploadFile(file, getOptions().maxBytes);
        added.push({
          key,
          name: file.name,
          size: file.size,
          status: validation.ok ? "queued" : "rejected",
          progress: 0,
          message: validation.ok ? null : validation.message,
          documentId: null,
          job: null,
        });
        if (validation.ok) waiting.push({ key, file });
      }
      // Newest first, preserving the order the files were picked in.
      dispatch({ type: "add", items: added.reverse() });
      pump();
    },

    cancel(key: string) {
      const index = waiting.findIndex((pending) => pending.key === key);
      if (index !== -1) {
        waiting.splice(index, 1);
        dispatch({ type: "update", key, patch: { status: "cancelled" } });
        return;
      }
      inFlight.get(key)?.abort();
    },
  };
}

/**
 * Upload queue state for the Documents tab. Files failing the client-side checks are
 * listed as rejected and never sent. Scheduling runs in event handlers and promise
 * callbacks rather than effects, so nothing double-starts under StrictMode. Uploads keep
 * running if the user navigates away; they are only aborted on request.
 */
export function useUploadQueue(options: QueueOptions) {
  const [items, dispatch] = useReducer(reducer, []);

  const optionsRef = useRef(options);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });

  // Created on first use, from an event handler, never during render.
  const schedulerRef = useRef<ReturnType<typeof createUploadScheduler> | null>(null);
  const scheduler = useCallback(() => {
    schedulerRef.current ??= createUploadScheduler(dispatch, () => optionsRef.current);
    return schedulerRef.current;
  }, []);

  const addFiles = useCallback((files: File[]) => scheduler().addFiles(files), [scheduler]);
  const cancel = useCallback((key: string) => scheduler().cancel(key), [scheduler]);
  const dismiss = useCallback((key: string) => dispatch({ type: "remove", key }), []);
  const clearFinished = useCallback(() => dispatch({ type: "clear-finished" }), []);

  return { items, addFiles, cancel, dismiss, clearFinished };
}
