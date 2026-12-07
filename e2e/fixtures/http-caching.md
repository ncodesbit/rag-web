# HTTP caching

HTTP caches store responses so that later requests can be served without contacting the origin server. Caching behaviour is controlled mainly by the `Cache-Control` response header.

## Cache-Control directives

`no-store` forbids any cache from storing the response. It is the right choice for personal or sensitive data.

`no-cache` allows a cache to store the response but requires it to revalidate with the origin before every reuse. Despite the name, it does not disable caching.

`max-age` sets how many seconds a response stays fresh. `private` restricts storage to the browser cache, while `public` also allows shared caches such as CDNs.

`no-transform` tells intermediaries not to modify the response body, for example by recompressing images or text.

## Validation

When a stored response becomes stale, the cache can revalidate it with a conditional request. An `ETag` header carries an opaque version identifier; the client sends it back in `If-None-Match`, and the server answers `304 Not Modified` when nothing changed.

`Last-Modified` and `If-Modified-Since` work the same way with timestamps, but they only have one-second precision.

## Request IDs

Request IDs are not a caching feature, but they are commonly attached to responses through a header such as `X-Request-ID`. Echoing the same identifier through every service that handles a request makes it possible to correlate logs across a gateway and its backends.
