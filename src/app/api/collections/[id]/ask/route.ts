import { AskInputSchema } from "@/lib/api/schemas";
import { ragService } from "@/lib/server/rag-service";
import { handler, parseId, parseJsonBody } from "@/lib/server/route-helpers";

/**
 * Streamed answer. The upstream `text/event-stream` body is returned as-is: no parsing,
 * no buffering, so each event reaches the browser as soon as rag-service flushes it.
 *
 * Cancellation is forwarded both ways. If the browser aborts, `request.signal` aborts
 * the upstream fetch; when the runtime cancels our response body, cancelling the
 * upstream body closes the connection to rag-service, which stops generation.
 */
export const POST = handler(
  async (request, context: RouteContext<"/api/collections/[id]/ask">, requestId) => {
    const collectionId = parseId((await context.params).id, "Collection");
    const input = await parseJsonBody(request, AskInputSchema);

    const upstream = await ragService.askStream(collectionId, input, {
      requestId,
      signal: request.signal,
    });

    return new Response(upstream.data, {
      status: 200,
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        // `no-transform` also stops compression middleware from buffering the stream.
        "cache-control": "no-cache, no-transform",
        // Disables response buffering in nginx-style reverse proxies.
        "x-accel-buffering": "no",
        "x-request-id": upstream.requestId,
      },
    });
  },
);
