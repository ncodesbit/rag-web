import { ragService } from "@/lib/server/rag-service";
import { handler, jsonResponse, noContentResponse, parseId } from "@/lib/server/route-helpers";

type Context = RouteContext<"/api/collections/[id]">;

export const GET = handler(async (request, context: Context, requestId) => {
  const collectionId = parseId((await context.params).id, "Collection");
  const result = await ragService.getCollection(collectionId, {
    requestId,
    signal: request.signal,
  });
  return jsonResponse(result.data, { requestId: result.requestId });
});

export const DELETE = handler(async (request, context: Context, requestId) => {
  const collectionId = parseId((await context.params).id, "Collection");
  const result = await ragService.deleteCollection(collectionId, {
    requestId,
    signal: request.signal,
  });
  return noContentResponse(result.requestId);
});
