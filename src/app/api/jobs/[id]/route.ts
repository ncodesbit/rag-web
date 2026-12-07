import { ragService } from "@/lib/server/rag-service";
import { handler, jsonResponse, parseId } from "@/lib/server/route-helpers";

export const GET = handler(async (request, context: RouteContext<"/api/jobs/[id]">, requestId) => {
  const jobId = parseId((await context.params).id, "Job");
  const result = await ragService.getJob(jobId, { requestId, signal: request.signal });
  return jsonResponse(result.data, { requestId: result.requestId });
});
