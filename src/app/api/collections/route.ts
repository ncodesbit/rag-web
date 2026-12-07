import { CreateCollectionInputSchema } from "@/lib/api/schemas";
import { ragService } from "@/lib/server/rag-service";
import { handler, jsonResponse, parseJsonBody } from "@/lib/server/route-helpers";

export const GET = handler(
  async (request, _context: RouteContext<"/api/collections">, requestId) => {
    const result = await ragService.listCollections({ requestId, signal: request.signal });
    return jsonResponse(result.data, { requestId: result.requestId });
  },
);

export const POST = handler(
  async (request, _context: RouteContext<"/api/collections">, requestId) => {
    const input = await parseJsonBody(request, CreateCollectionInputSchema);
    const result = await ragService.createCollection(input, { requestId, signal: request.signal });
    return jsonResponse(result.data, { status: 201, requestId: result.requestId });
  },
);
