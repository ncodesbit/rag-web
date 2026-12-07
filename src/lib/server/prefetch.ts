import "server-only";
import { connection } from "next/server";
import { isApiError } from "@/lib/api/errors";
import type { CallOptions, Upstream } from "./rag-service";

export type Prefetched<T> =
  { status: "ok"; data: T } | { status: "not_found" } | { status: "failed" };

/**
 * Server-side fetch for the first paint of a page.
 *
 * Runs at request time (`connection()`), never during the build. Failures other than 404
 * are not thrown: Next.js redacts Server Component error messages in production, so the
 * page renders without initial data and the client query refetches through the BFF and
 * shows the real error (with its request ID) and a retry button.
 */
export async function prefetch<T>(
  load: (options: CallOptions) => Promise<Upstream<T>>,
): Promise<Prefetched<T>> {
  await connection();
  try {
    const result = await load({ requestId: crypto.randomUUID() });
    return { status: "ok", data: result.data };
  } catch (error) {
    if (isApiError(error) && error.status === 404) return { status: "not_found" };
    console.warn(
      "[rag-web] server prefetch failed; the client will retry",
      isApiError(error) ? `${error.code} (request ${error.requestId})` : error,
    );
    return { status: "failed" };
  }
}

export function dataOf<T>(result: Prefetched<T>): T | undefined {
  return result.status === "ok" ? result.data : undefined;
}
