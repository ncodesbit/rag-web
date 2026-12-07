import { ragService } from "@/lib/server/rag-service";
import { handler, jsonResponse, noContentResponse, parseId } from "@/lib/server/route-helpers";

type Context = RouteContext<"/api/documents/[id]">;

export const GET = handler(async (request, context: Context, requestId) => {
  const documentId = parseId((await context.params).id, "Document");
  const result = await ragService.getDocument(documentId, { requestId, signal: request.signal });
  return jsonResponse(result.data, { requestId: result.requestId });
});

export const DELETE = handler(async (request, context: Context, requestId) => {
  const documentId = parseId((await context.params).id, "Document");
  const result = await ragService.deleteDocument(documentId, { requestId, signal: request.signal });
  return noContentResponse(result.requestId);
});
