import { z } from "zod";
import { AskEventSchemas, type AskEvent, type AskEventName } from "@/lib/api/schemas";
import type { SseEvent } from "@/lib/sse/parser";

/** The stream violated the contract (bad JSON or a payload that fails validation). */
export class StreamProtocolError extends Error {
  override readonly name = "StreamProtocolError";
}

function isAskEventName(name: string): name is AskEventName {
  return Object.hasOwn(AskEventSchemas, name);
}

function parsePayload<S extends z.ZodType>(name: AskEventName, schema: S, raw: string): z.infer<S> {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new StreamProtocolError(`Malformed JSON in "${name}" event`);
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new StreamProtocolError(
      `"${name}" event does not match the API contract: ${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}

/**
 * Validates one SSE message against the ask-stream contract.
 * Unknown event names return `null` so the client tolerates additive protocol changes.
 */
export function parseAskEvent(message: SseEvent): AskEvent | null {
  const name = message.event;
  if (!isAskEventName(name)) return null;

  switch (name) {
    case "sources":
      return { type: name, data: parsePayload(name, AskEventSchemas.sources, message.data) };
    case "block_start":
      return { type: name, data: parsePayload(name, AskEventSchemas.block_start, message.data) };
    case "delta":
      return { type: name, data: parsePayload(name, AskEventSchemas.delta, message.data) };
    case "citation":
      return { type: name, data: parsePayload(name, AskEventSchemas.citation, message.data) };
    case "done":
      return { type: name, data: parsePayload(name, AskEventSchemas.done, message.data) };
    case "error":
      return { type: name, data: parsePayload(name, AskEventSchemas.error, message.data) };
  }
}
