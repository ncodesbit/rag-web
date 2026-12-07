"use client";

import { Callout } from "@/components/ui/callout";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { describeError } from "@/lib/api/errors";
import type { Collection } from "@/lib/api/schemas";
import { formatCount } from "@/lib/format";
import { useDeleteCollection } from "./queries";

export interface DeleteCollectionDialogProps {
  collection: Collection | null;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
}

export function DeleteCollectionDialog({
  collection,
  onOpenChange,
  onDeleted,
}: DeleteCollectionDialogProps) {
  const remove = useDeleteCollection();

  return (
    <ConfirmDialog
      open={collection !== null}
      onOpenChange={(open) => {
        if (!open) remove.reset();
        onOpenChange(open);
      }}
      title="Delete collection?"
      description={
        collection ? (
          <>
            <span className="font-medium text-fg">{collection.name}</span> will be permanently
            deleted with its {formatCount(collection.document_count, "document")} and{" "}
            {formatCount(collection.chunk_count, "chunk")}.
          </>
        ) : null
      }
      confirmLabel="Delete collection"
      pending={remove.isPending}
      onConfirm={() => {
        if (!collection) return;
        remove.mutate(collection, {
          onSuccess: () => {
            onOpenChange(false);
            onDeleted?.();
          },
        });
      }}
    >
      {remove.isError ? (
        <Callout tone="error" role="alert" title={describeError(remove.error).title}>
          {describeError(remove.error).message}
        </Callout>
      ) : null}
    </ConfirmDialog>
  );
}
