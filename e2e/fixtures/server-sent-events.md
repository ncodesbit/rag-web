# Server-sent events

Server-sent events (SSE) let a server push a stream of text events to a client over a single long-lived HTTP response. The response uses the `text/event-stream` content type and is encoded as UTF-8.

## Message format

An event stream is a sequence of lines. Each line is a field name, a colon, and a value, such as `event: delta` or `data: {"index": 0}`. A blank line ends the current message and dispatches it to the client.

A message can contain several `data:` lines. The client joins their values with a newline character before handing the message to the application, which allows multi-line payloads.

Lines that start with a colon are comments. Servers commonly send a comment such as `: ping` every few seconds so that idle connections are not closed by proxies or load balancers.

## Line endings

Lines may end with a carriage return and line feed pair, a single line feed, or a single carriage return. A parser has to handle all three, including a carriage return at the end of one network chunk followed by a line feed at the start of the next.

## Reconnection

The browser `EventSource` API reconnects automatically when the connection drops. The `retry:` field sets the reconnection delay in milliseconds, and the `id:` field sets the last event ID, which the browser sends back in the `Last-Event-ID` request header so the server can resume the stream.

`EventSource` only supports GET requests. Applications that need to send a request body, such as a question for a language model, usually read the stream with `fetch` and parse it incrementally instead.

## Buffering

Intermediaries can delay events by buffering the response. Compression middleware is a frequent cause, because it waits for enough bytes to compress. Sending `Cache-Control: no-transform` tells intermediaries not to modify the body, and nginx honours the `X-Accel-Buffering: no` response header to disable proxy buffering.
