"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { UploadIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { useHydrated } from "@/lib/use-hydrated";
import { formatBytes } from "@/lib/format";
import { ACCEPT_ATTRIBUTE, ACCEPTED_TYPES_LABEL } from "./upload-validation";

export interface UploadDropzoneProps {
  onFiles: (files: File[]) => void;
  maxBytes: number;
}

function hasFiles(event: DragEvent) {
  return Array.from(event.dataTransfer.types).includes("Files");
}

/** Drag-and-drop target with a regular file picker button as the keyboard path. */
export function UploadDropzone({ onFiles, maxBytes }: UploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const hintId = useId();
  const hydrated = useHydrated();

  return (
    <div
      onDragEnter={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        const files = Array.from(event.dataTransfer.files);
        if (files.length > 0) onFiles(files);
      }}
      className={cn(
        "flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-7 text-center transition-colors sm:flex-row sm:text-left",
        dragging ? "border-focus bg-info-bg" : "border-border-strong bg-surface",
      )}
    >
      <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-surface-muted text-fg-muted">
        <UploadIcon />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-medium">{dragging ? "Drop to upload" : "Drag files here to upload"}</p>
        <p id={hintId} className="text-xs text-fg-subtle">
          {ACCEPTED_TYPES_LABEL} · up to {formatBytes(maxBytes)} each · multiple files allowed
        </p>
      </div>
      <Button
        variant="secondary"
        onClick={() => inputRef.current?.click()}
        aria-describedby={hintId}
        disabled={!hydrated}
      >
        Choose files
      </Button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTRIBUTE}
        className="sr-only"
        tabIndex={-1}
        disabled={!hydrated}
        aria-label="Upload documents"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
    </div>
  );
}
