import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import type { UploadResponse } from "@/lib/api/schemas";
import { IDS, makeDocument, makeJob } from "../../../test/fixtures/contract";
import { UploadDropzone } from "./upload-dropzone";
import { UploadQueue } from "./upload-queue";
import { uploadDocument } from "./upload-request";
import { MAX_CONCURRENT_UPLOADS, useUploadQueue } from "./use-upload-queue";

vi.mock("./upload-request", () => ({ uploadDocument: vi.fn() }));
const uploadMock = vi.mocked(uploadDocument);

const MAX_BYTES = 1024;

function file(name: string, size = 10, type = "") {
  return new File([new Uint8Array(size)], name, { type });
}

/** A promise the test settles by hand, standing in for one in-flight upload. */
function deferred() {
  let resolve!: (value: UploadResponse) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<UploadResponse>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function UploadHarness({ onUploaded = vi.fn() }: { onUploaded?: () => void }) {
  const queue = useUploadQueue({ collectionId: IDS.collection, maxBytes: MAX_BYTES, onUploaded });
  return (
    <>
      <UploadDropzone onFiles={queue.addFiles} maxBytes={MAX_BYTES} />
      <UploadQueue
        items={queue.items}
        onCancel={queue.cancel}
        onDismiss={queue.dismiss}
        onClearFinished={queue.clearFinished}
        onShowDocument={vi.fn()}
      />
    </>
  );
}

function renderHarness(props: { onUploaded?: () => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <UploadHarness {...props} />
    </QueryClientProvider>,
  );
}

const row = (name: string) => screen.getByRole("listitem", { name: `Upload ${name}` });

/** Drops files the way a browser does: drag-and-drop bypasses the input's accept filter. */
function dropFiles(files: File[]) {
  const target = screen.getByText("Drag files here to upload").closest("div")?.parentElement;
  if (!target) throw new Error("dropzone not found");
  fireEvent.drop(target, { dataTransfer: { files, types: ["Files"] } });
}

describe("uploading documents", () => {
  beforeEach(() => {
    uploadMock.mockReset();
  });

  it("rejects unsupported and oversized files before sending anything", () => {
    uploadMock.mockReturnValue(new Promise(() => {}));
    renderHarness();

    dropFiles([
      file("setup.exe", 10, "application/x-msdownload"),
      file("huge.md", MAX_BYTES + 1),
      file("notes.md", 10, "text/markdown"),
    ]);

    expect(within(row("setup.exe")).getByText(/Unsupported file type/)).toBeInTheDocument();
    expect(
      within(row("huge.md")).getByText("File is larger than the 1 KiB limit."),
    ).toBeInTheDocument();
    expect(within(row("notes.md")).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");

    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(uploadMock.mock.calls[0]?.[1].name).toBe("notes.md");
  });

  it("uploads files picked with the button, reporting progress", async () => {
    const user = userEvent.setup();
    const upload = deferred();
    let reportProgress: ((fraction: number) => void) | undefined;
    uploadMock.mockImplementation((_collectionId, _file, options) => {
      reportProgress = options?.onProgress;
      return upload.promise;
    });
    const onUploaded = vi.fn();
    renderHarness({ onUploaded });

    await user.upload(
      screen.getByLabelText("Upload documents"),
      file("guide.pdf", 10, "application/pdf"),
    );
    act(() => reportProgress?.(0.4));
    expect(screen.getByRole("progressbar", { name: "Uploading guide.pdf" })).toHaveAttribute(
      "aria-valuenow",
      "40",
    );

    const document = makeDocument({ filename: "guide.pdf", status: "pending" });
    await act(async () => upload.resolve({ document, job: makeJob() }));
    expect(onUploaded).toHaveBeenCalledWith(document);
    expect(within(row("guide.pdf")).getByText(/queued for ingestion/)).toBeInTheDocument();
  });

  it(`runs at most ${MAX_CONCURRENT_UPLOADS} uploads at a time`, async () => {
    const uploads = Array.from({ length: 5 }, deferred);
    uploads.forEach((upload) => uploadMock.mockReturnValueOnce(upload.promise));
    renderHarness();

    dropFiles(["a.md", "b.md", "c.md", "d.md", "e.md"].map((name) => file(name)));
    expect(uploadMock).toHaveBeenCalledTimes(MAX_CONCURRENT_UPLOADS);
    expect(within(row("d.md")).getByText("Waiting to upload…")).toBeInTheDocument();

    await act(async () => uploads[0]?.resolve({ document: makeDocument(), job: makeJob() }));
    expect(uploadMock).toHaveBeenCalledTimes(4);
    expect(uploadMock.mock.calls[3]?.[1].name).toBe("d.md");
  });

  it("explains duplicates and links to the existing document", async () => {
    uploadMock.mockRejectedValue(
      new ApiError({
        status: 409,
        code: "duplicate_document",
        message: "Document already exists",
        details: { document_id: IDS.document },
      }),
    );
    renderHarness();

    await act(async () => dropFiles([file("install.md")]));
    const item = row("install.md");
    expect(within(item).getByText(/already in the collection/)).toBeInTheDocument();
    expect(within(item).getByRole("button", { name: "Show existing" })).toBeInTheDocument();
  });

  it("cancels queued and in-flight uploads", async () => {
    const user = userEvent.setup();
    const signals: AbortSignal[] = [];
    uploadMock.mockImplementation(
      (_collectionId, _file, options) =>
        new Promise((_resolve, reject) => {
          const signal = options?.signal;
          if (signal) signals.push(signal);
          signal?.addEventListener("abort", () =>
            reject(new DOMException("Upload aborted", "AbortError")),
          );
        }),
    );
    renderHarness();

    dropFiles(["a.md", "b.md", "c.md", "d.md"].map((name) => file(name)));
    await user.click(screen.getByRole("button", { name: "Cancel upload of d.md" }));
    expect(within(row("d.md")).getByText("Cancelled")).toBeInTheDocument();
    expect(uploadMock).toHaveBeenCalledTimes(3);

    await user.click(screen.getByRole("button", { name: "Cancel upload of a.md" }));
    expect(signals[0]?.aborted).toBe(true);
    expect(within(row("a.md")).getByText("Cancelled")).toBeInTheDocument();
    // The freed slot does not resurrect the cancelled queued file.
    expect(uploadMock).toHaveBeenCalledTimes(3);
  });
});
