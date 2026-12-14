// HTTP request handling: static endpoints (/health, /capabilities) plus the
// dynamic REST proxy that matches requests against the extension's route
// table and forwards them as RPCs.
//
// Param merge precedence: query < body < path (path is most specific).
// Repeated query keys collect into arrays.

import { Effect, Option } from "effect"
import { HttpServerRequest, HttpServerResponse } from "effect/unstable/http"
import { ExtensionHub } from "./ExtensionHub.ts"
import {
  ExtensionNotConnected,
  InvalidJsonBody,
  RpcFailed,
  RpcTimeout
} from "./protocol.ts"

const errorResponse = (status: number, body: Record<string, unknown>) =>
  HttpServerResponse.json(body).pipe(Effect.map(HttpServerResponse.setStatus(status)))

// Skip empty query values; keep repeated keys as arrays.
function cleanQuery(searchParams: Record<string, string | ReadonlyArray<string>>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(searchParams)) {
    if (typeof v === "string") {
      if (v !== "") out[k] = v
    } else {
      const kept = v.filter((s) => s !== "")
      if (kept.length === 1) out[k] = kept[0]
      else if (kept.length > 1) out[k] = kept
    }
  }
  return out
}

export const handleRequest = Effect.gen(function*() {
  const request = yield* HttpServerRequest.HttpServerRequest
  const hub = yield* ExtensionHub
  const url = new URL(request.url, "http://localhost")
  const path = url.pathname.replace(/\/+$/, "") || "/"

  if (request.method === "GET" && path === "/health") {
    return yield* HttpServerResponse.json(yield* hub.health)
  }
  if (request.method === "GET" && (path === "/capabilities" || path === "/routes")) {
    return yield* HttpServerResponse.json(yield* hub.capabilities)
  }

  const found = yield* hub.match(request.method, request.url)
  if (Option.isNone(found)) return yield* errorResponse(404, {
    error: `no route: ${request.method} ${path}`,
    hint: "GET /capabilities lists available routes"
  })

  const { handler: route, params, searchParams } = found.value

  const body: Record<string, unknown> =
    request.method === "GET" || request.method === "DELETE"
      ? {}
      : yield* request.text.pipe(
          Effect.flatMap((text) =>
            text === ""
              ? Effect.succeed<Record<string, unknown>>({})
              : Effect.try({
                  try: () => JSON.parse(text) as Record<string, unknown>,
                  catch: (cause) => new InvalidJsonBody({ cause })
                })
          )
        )

  // Precedence: query < body < path params (path is most specific).
  const merged: Record<string, unknown> = {
    ...cleanQuery(searchParams),
    ...body,
    ...params
  }

  const response = yield* hub.rpc(route.namespace, route.method, merged).pipe(
    Effect.flatMap((result) =>
      HttpServerResponse.json(result === undefined ? { ok: true } : result)
    ),
    Effect.catchTags({
      ExtensionNotConnected: (e: ExtensionNotConnected) =>
        errorResponse(e.statusCode, { error: e.message }),
      RpcTimeout: (e: RpcTimeout) =>
        errorResponse(e.statusCode, { error: `rpc timeout: ${e.method}` }),
      RpcFailed: (e: RpcFailed) => errorResponse(e.statusCode, { error: e.message })
    })
  )

  return response
}).pipe(
  Effect.catchTags({
    InvalidJsonBody: (e: InvalidJsonBody) => errorResponse(e.statusCode, { error: "invalid JSON body" })
  }),
  Effect.catch((e) => errorResponse(500, { error: e.message ?? "internal error" })),
  Effect.withSpan("handleRequest")
)
