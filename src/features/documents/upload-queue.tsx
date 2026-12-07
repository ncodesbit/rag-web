"use client";

import { Button } from "@/components/ui/button";
import { CloseIcon, FileIcon } from "@/components/ui/icons";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/cn";
import { formatBytes } from "@/lib/format";
import { useJob } from "./queries";
import { isActiveUpload, type UploadItem } from "./use-upload-queue";

export interface UploadQueueProps {
  items: UploadItem[];
  onCancel: (key: string) => void;
  onDismiss: (key: string) => void;
  onClearFinished: () => void;
  onShowDocument: (documentId: string) => void;
}

export function UploadQueue({
  items,
  onCancel,
  onDismiss,
  onClearFinished,
  onShowDocument,
}: UploadQueueProps) {
  if (items.length === 0) return null;
  const hasFinished = items.some((item) => !isActiveUpload(item));

  return (
    <section
      aria-labelledby="upload-queue-heading"
      className="rounded-lg border border-border bg-surface"
    >
      <div className="flex h-10 items-center justify-between border-b border-border px-3">
        <h2 id="upload-queue-heading" className="text-[13px] font-medium">
          Uploads
        </h2>
        {hasFinished ? (
          <Button variant="ghost" size="sm" onClick={onClearFinished}>
            Clear finished
          </Button>
        ) : null}
      </div>
      <ul className="divide-y divide-border">
        {items.map((item) => (
          <UploadRow
            key={item.key}
            item={item}
            onCancel={() => onCancel(item.key)}
            onDismiss={() => onDismiss(item.key)}
            onShowDocument={onShowDocument}
          />
        ))}
      </ul>
    </section>
  );
}

function UploadRow({
  item,
  onCancel,
  onDismiss,
  onShowDocument,
}: {
  item: UploadItem;
  onCancel: () => void;
  onDismiss: () => void;
  onShowDocument: (documentId: string) => void;
}) {
  const active = isActiveUpload(item);
  return (
    <li className="flex items-center gap-3 px-3 py-2.5" aria-label={`Upload ${item.name}`}>
      <FileIcon className="shrink-0 text-fg-subtle" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate font-medium">{item.name}</span>
          <span className="shrink-0 text-xs text-fg-subtle tabular-nums">
            {formatBytes(item.size)}
          </span>
        </div>
        <UploadStatus item={item} onShowDocument={onShowDocument} />
      </div>
      <Button
        variant="ghost"
        size="icon"
        onClick={active ? onCancel : onDismiss}
        aria-label={active ? `Cancel upload of ${item.name}` : `Dismiss ${item.name}`}
      >
        <CloseIcon className="size-3.5" />
      </Button>
    </li>
  );
}

function UploadStatus({
  item,
  onShowDocument,
}: {
  item: UploadItem;
  onShowDocument: (documentId: string) => void;
}) {
  switch (item.status) {
    case "queued":
      return <StatusLine>Waiting to upload…</StatusLine>;
    case "uploading": {
      const percent = Math.round(item.progress * 100);
      return (
        <div className="mt-1.5 flex items-center gap-2">
          <div
            role="progressbar"
            aria-label={`Uploading ${item.name}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted"
          >
            <div className="h-full bg-focus transition-[width]" style={{ width: `${percent}%` }} />
          </div>
          <span className="w-9 text-right text-xs text-fg-muted tabular-nums">{percent}%</span>
        </div>
      );
    }
    case "uploaded":
      return <IngestionStatus item={item} />;
    case "duplicate":
      return (
        <StatusLine tone="warning">
          {item.message}{" "}
          {item.documentId ? (
            <button
              type="button"
              className="font-medium text-link underline underline-offset-2"
              onClick={() => item.documentId && onShowDocument(item.documentId)}
            >
              Show existing
            </button>
          ) : null}
        </StatusLine>
      );
    case "rejected":
    case "failed":
      return <StatusLine tone="error">{item.message}</StatusLine>;
    case "cancelled":
      return <StatusLine>Cancelled</StatusLine>;
  }
}

/** After the upload is accepted, follow the ingestion job until it settles. */
function IngestionStatus({ item }: { item: UploadItem }) {
  const { data: job } = useJob(item.job?.id ?? null, item.job ?? undefined);
  if (!job) return <StatusLine>Uploaded</StatusLine>;

  switch (job.status) {
    case "queued":
      return <StatusLine busy>Uploaded · queued for ingestion</StatusLine>;
    case "running":
      return (
        <StatusLine busy>
          Ingesting · attempt {Math.max(job.attempts, 1)} of {job.max_attempts}
        </StatusLine>
      );
    case "succeeded":
      return <StatusLine tone="success">Ingested</StatusLine>;
    case "failed":
      return (
        <StatusLine tone="error">
          Ingestion failed after {job.attempts} attempt{job.attempts === 1 ? "" : "s"}
          {job.last_error ? `: ${job.last_error}` : ""}
        </StatusLine>
      );
  }
}

function StatusLine({
  children,
  tone = "muted",
  busy = false,
}: {
  children: React.ReactNode;
  tone?: "muted" | "success" | "warning" | "error";
  busy?: boolean;
}) {
  return (
    <p
      className={cn(
        "mt-0.5 flex items-center gap-1.5 text-xs",
        tone === "muted" && "text-fg-muted",
        tone === "success" && "text-success-fg",
        tone === "warning" && "text-warning-fg",
        tone === "error" && "text-danger-text",
      )}
    >
      {busy ? <Spinner className="size-3" /> : null}
      <span>{children}</span>
    </p>
  );
}
