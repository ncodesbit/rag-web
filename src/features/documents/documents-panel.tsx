"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { FileIcon } from "@/components/ui/icons";
import { describeError } from "@/lib/api/errors";
import type { RagDocument } from "@/lib/api/schemas";
import { DocumentsTable, DocumentsTableSkeleton } from "./documents-table";
import { isIngesting, useDeleteDocument, useDocumentUploaded, useDocuments } from "./queries";
import { UploadDropzone } from "./upload-dropzone";
import { UploadQueue } from "./upload-queue";
import { useUploadQueue } from "./use-upload-queue";

export interface DocumentsPanelProps {
  collectionId: string;
  initialDocuments?: RagDocument[];
  maxUploadBytes: number;
}

export function DocumentsPanel({
  collectionId,
  initialDocuments,
  maxUploadBytes,
}: DocumentsPanelProps) {
  const documents = useDocuments(collectionId, initialDocuments);
  const onUploaded = useDocumentUploaded(collectionId);
  const queue = useUploadQueue({ collectionId, maxBytes: maxUploadBytes, onUploaded });
  const deleteDocument = useDeleteDocument(collectionId);

  const [pendingDelete, setPendingDelete] = useState<RagDocument | null>(null);
  const [highlight, setHighlight] = useState<{ id: string; nonce: number } | null>(null);

  const showDocument = (documentId: string) => {
    setHighlight({ id: documentId, nonce: Date.now() });
    document
      .getElementById(`document-${documentId}`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const ingestingCount = documents.data?.filter(isIngesting).length ?? 0;

  return (
    <div className="space-y-4">
      <UploadDropzone onFiles={queue.addFiles} maxBytes={maxUploadBytes} />

      <UploadQueue
        items={queue.items}
        onCancel={queue.cancel}
        onDismiss={queue.dismiss}
        onClearFinished={queue.clearFinished}
        onShowDocument={showDocument}
      />

      {deleteDocument.isError ? (
        <Callout
          tone="error"
          role="alert"
          title={`Could not delete ${deleteDocument.variables?.filename ?? "the document"}`}
          action={
            <Button size="sm" variant="ghost" onClick={() => deleteDocument.reset()}>
              Dismiss
            </Button>
          }
        >
          {describeError(deleteDocument.error).message}
        </Callout>
      ) : null}

      <section aria-labelledby="documents-heading" className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 id="documents-heading" className="text-[13px] font-medium">
            Documents
          </h2>
          <p className="text-xs text-fg-subtle" role="status">
            {ingestingCount > 0 ? `Ingesting ${ingestingCount}… updating live` : null}
          </p>
        </div>

        {documents.isPending ? (
          <DocumentsTableSkeleton />
        ) : documents.isError && !documents.data ? (
          <ErrorState
            error={documents.error}
            onRetry={() => void documents.refetch()}
            retrying={documents.isFetching}
          />
        ) : documents.data.length === 0 ? (
          <EmptyState
            icon={<FileIcon className="size-5" />}
            title="No documents yet"
            description="Upload text, Markdown, PDF or HTML files. They are chunked and indexed for search and answers."
          />
        ) : (
          <DocumentsTable
            documents={documents.data}
            onDelete={setPendingDelete}
            highlight={highlight}
          />
        )}
      </section>

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title="Delete document?"
        description={
          <>
            <span className="font-medium text-fg">{pendingDelete?.filename}</span> and its chunks
            will be removed from this collection. This cannot be undone.
          </>
        }
        confirmLabel="Delete document"
        onConfirm={() => {
          if (pendingDelete) deleteDocument.mutate(pendingDelete);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
