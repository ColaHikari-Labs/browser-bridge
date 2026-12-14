// Offscreen document: keeps a persistent WebSocket to the local bridge.
//
// Offscreen documents only have access to a small subset of chrome.* APIs
// (chrome.runtime, ...) — NOT chrome.tabs/bookmarks/history/... So this page
// only holds the connection and relays RPCs to the service worker, which
// executes them and returns the result.
//
// The connection lifecycle is an Effect program: each attempt acquires a
// browser-backed Socket (@effect/platform-browser), sends the route manifest
// on open, and serves RPCs until the socket dies; the loop retries forever.

import { BrowserRuntime, BrowserSocket } from "@effect/platform-browser"
import { Effect, Schedule, Schema } from "effect"
import { Socket } from "effect/unstable/socket"
import { buildRoutes } from "./api/index.ts"

const WS_URL = "ws://127.0.0.1:8789"
const routes = buildRoutes()

const RpcMessage = Schema.Struct({
  type: Schema.Literals(["rpc"]),
  id: Schema.Number,
  namespace: Schema.String,
  method: Schema.String,
  params: Schema.optional(Schema.Unknown)
})
const decodeRpc = Schema.decodeUnknownSync(RpcMessage)

const attempt = Effect.gen(function*() {
  const socket = yield* Socket.Socket
  const write = yield* socket.writer
  const send = (msg: unknown) => write(JSON.stringify(msg))

  yield* socket.runString((data) =>
    Effect.gen(function*() {
      let msg: unknown
      try {
        msg = JSON.parse(data)
      } catch {
        return
      }
      const rpc = decodeRpc(msg)
      const reply = yield* Effect.tryPromise({
        try: () =>
          chrome.runtime.sendMessage({
            type: "bb-rpc",
            namespace: rpc.namespace,
            method: rpc.method,
            params: rpc.params ?? {}
          }),
        catch: (e) => new Error(String((e as Error)?.message ?? e))
      })
      if (typeof reply !== "object" || reply === null) {
        throw new Error("service worker did not respond")
      }
      yield* send({ type: "rpc-reply", id: rpc.id, ...(reply as Record<string, unknown>) })
    }).pipe(
      Effect.catchCause((cause) => Effect.logWarning("[browser-bridge] rpc relay failed", cause))
    ), {
    onOpen: Effect.logInfo("[browser-bridge] connected to bridge").pipe(
      Effect.andThen(() => send({ type: "manifest", routes }).pipe(Effect.ignore))
    )
  })
}).pipe(Effect.scoped)

// Reconnect forever: each attempt acquires a fresh browser socket, serves
// until the connection dies, pauses a second, then repeats.
BrowserRuntime.runMain(
  attempt.pipe(
    Effect.provide(BrowserSocket.layerWebSocket(WS_URL)),
    Effect.catchCause(() => Effect.sleep("1 second")),
    Effect.repeat(Schedule.forever)
  )
)
