import { isApiError } from "@/lib/api/errors";
import type { BackendHealth } from "@/lib/api/schemas";
import { ragService } from "@/lib/server/rag-service";
import { handler, jsonResponse } from "@/lib/server/route-helpers";

const HEALTH_TIMEOUT_MS = 5_000;

/**
 * Backend readiness for the status indicator in the top bar. Always answers 200 so the
 * browser can tell "rag-service is down" apart from "rag-web is down".
 */
export const GET = handler(async (request, _context: RouteContext<"/api/health">, requestId) => {
  try {
    const result = await ragService.readiness({
      requestId,
      signal: request.signal,
      timeoutMs: HEALTH_TIMEOUT_MS,
    });
    const body: BackendHealth = {
      status: result.ok ? "ready" : "degraded",
      checks: result.data.checks,
    };
    return jsonResponse(body, { requestId: result.requestId });
  } catch (error) {
    if (!isApiError(error)) throw error;
    const body: BackendHealth = { status: "unreachable", checks: null };
    return jsonResponse(body, { requestId: error.requestId ?? requestId });
  }
});
