import { SearchRequestSchema } from "@/lib/api/schemas";
import { ragService } from "@/lib/server/rag-service";
import { handler, jsonResponse, parseId, parseJsonBody } from "@/lib/server/route-helpers";

export const POST = handler(
  async (request, context: RouteContext<"/api/collections/[id]/search">, requestId) => {
    const collectionId = parseId((await context.params).id, "Collection");
    const input = await parseJsonBody(request, SearchRequestSchema);
    const result = await ragService.search(collectionId, input, {
      requestId,
      signal: request.signal,
    });
    return jsonResponse(result.data, { requestId: result.requestId });
  },
);
