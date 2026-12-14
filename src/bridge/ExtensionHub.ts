// ExtensionHub: holds the WebSocket connection to the browser extension.
//
// - Each accepted connection replaces the previous one (single browser).
// - The extension reports its REST route table on connect; routes are
//   registered into a FindMyWay router for dynamic matching.
// - RPCs are correlated by id via Deferred promises, with a Config-driven
//   timeout; a disconnect fails all pending calls immediately.

import {
  Config,
  Context,
  Deferred,
  Effect,
  HashMap,
  Layer,
  Option,
  Ref,
  Schema
} from "effect"
import { Socket, SocketServer } from "effect/unstable/socket"
import { FindMyWay } from "effect/unstable/http"
import {
  ExtensionMessage,
  ExtensionNotConnected,
  ManifestRoute,
  type RpcRequest,
  RpcFailed,
  RpcTimeout
} from "./protocol.ts"

export interface Health {
  readonly ok: boolean
  readonly extension: boolean
  readonly routes: number
}

export interface Capabilities {
  readonly routes: ReadonlyArray<ManifestRoute>
  readonly namespaces: ReadonlyArray<string>
}

interface Reply {
  readonly ok: boolean
  readonly result?: unknown
  readonly error?: string
}

type Writer = (chunk: string | Uint8Array | Socket.CloseEvent) => Effect.Effect<void, Socket.SocketError>

export class ExtensionHub extends Context.Service<ExtensionHub, {
  readonly rpc: (
    namespace: string,
    method: string,
    params: Record<string, unknown>
  ) => Effect.Effect<unknown, ExtensionNotConnected | RpcTimeout | RpcFailed>
  readonly health: Effect.Effect<Health>
  readonly capabilities: Effect.Effect<Capabilities>
  readonly match: (
    method: string,
    url: string
  ) => Effect.Effect<Option.Option<FindMyWay.FindResult<ManifestRoute>>>
}>()("browser-bridge/bridge/ExtensionHub") {
  static readonly layer: Layer.Layer<ExtensionHub, Config.ConfigError, SocketServer.SocketServer> = Layer.unwrap(
    Effect.gen(function*() {
      const rpcTimeout = yield* Config.withDefault(Config.number("BB_RPC_TIMEOUT"), 20000)

      const router = yield* Ref.make(FindMyWay.make<ManifestRoute>())
      const routes = yield* Ref.make<ReadonlyArray<ManifestRoute>>([])
      const writer = yield* Ref.make<Option.Option<Writer>>(Option.none())
      const pending = yield* Ref.make(
        HashMap.empty<number, Deferred.Deferred<Reply, ExtensionNotConnected>>()
      )
      const nextId = yield* Ref.make(0)

      const registerRoutes = Effect.fn("ExtensionHub.registerRoutes")(
        function*(manifest: ReadonlyArray<ManifestRoute>) {
          const next = FindMyWay.make<ManifestRoute>()
          for (const route of manifest) {
            next.on(route.http, route.path as FindMyWay.PathInput, route)
          }
          yield* Ref.set(router, next)
          yield* Ref.set(routes, manifest)
          yield* Effect.logInfo(`extension connected: ${manifest.length} routes`)
        }
      )

      const completePending = Effect.fn("ExtensionHub.completePending")(function*(id: number, reply: Reply) {
        const deferred = yield* Ref.modify(pending, (map) => [HashMap.get(map, id), HashMap.remove(map, id)])
        if (Option.isSome(deferred)) yield* Deferred.succeed(deferred.value, reply)
      })

      const failAllPending = Effect.fn("ExtensionHub.failAllPending")(function*() {
        const deferreds = yield* Ref.modify(pending, (map) => [
          Array.from(HashMap.values(map)),
          HashMap.empty<number, Deferred.Deferred<Reply, ExtensionNotConnected>>()
        ])
        for (const d of deferreds) yield* Deferred.fail(d, new ExtensionNotConnected())
      })

      const handleConnection = Effect.fn("ExtensionHub.handleConnection")(function*(socket: Socket.Socket) {
        const write: Writer = yield* socket.writer

        // Replace any previous connection; its socket gets closed.
        const previous = yield* Ref.getAndSet(writer, Option.some(write))
        if (Option.isSome(previous)) {
          yield* previous.value(new Socket.CloseEvent()).pipe(Effect.ignore)
        }
        // A fresh connection starts with an empty route table until the
        // manifest arrives.
        yield* Ref.set(router, FindMyWay.make<ManifestRoute>())
        yield* Ref.set(routes, [])

        yield* socket.runString((data) =>
          Effect.gen(function*() {
            let msg: unknown
            try {
              msg = JSON.parse(data)
            } catch {
              return
            }
            const decoded = Schema.decodeUnknownSync(ExtensionMessage)(msg)
            if (decoded.type === "manifest") {
              yield* registerRoutes(decoded.routes)
            } else {
              yield* completePending(decoded.id, {
                ok: decoded.ok,
                result: decoded.result,
                error: decoded.error
              })
            }
          }).pipe(Effect.catchCause((cause) => Effect.logWarning("bad extension message", cause))), {
          onOpen: Effect.void
        }).pipe(
          // If this connection is still the current one, clear it and fail
          // all pending RPCs.
          Effect.ensuring(Effect.gen(function*() {
            const current = yield* Ref.get(writer)
            if (Option.isSome(current) && current.value === write) {
              yield* Ref.set(writer, Option.none())
              yield* Ref.set(routes, [])
              yield* failAllPending()
            }
          })),
          // A closed socket is the normal end of a connection, not an error.
          Effect.catchCause(() => Effect.void)
        )
      })

      const rpc = Effect.fn("ExtensionHub.rpc")(function*(
        namespace: string,
        method: string,
        params: Record<string, unknown>
      ) {
        const current = yield* Ref.get(writer)
        if (Option.isNone(current)) return yield* new ExtensionNotConnected()

        const id = yield* Ref.updateAndGet(nextId, (n) => n + 1)
        const deferred = yield* Deferred.make<Reply, ExtensionNotConnected>()
        yield* Ref.update(pending, HashMap.set(id, deferred))

        const request: RpcRequest = { type: "rpc", id, namespace, method, params }
        yield* current.value(JSON.stringify(request)).pipe(
          // A failed write means the connection is dead.
          Effect.catch(() => new ExtensionNotConnected())
        )

        const reply = yield* Deferred.await(deferred).pipe(
          Effect.timeout(rpcTimeout),
          Effect.catchTag("TimeoutError", () => new RpcTimeout({ method: `${namespace}.${method}` })),
          Effect.ensuring(Ref.update(pending, HashMap.remove(id)))
        )
        if (reply.ok) return reply.result ?? null
        return yield* new RpcFailed({ message: reply.error ?? "unknown extension error" })
      })

      const health: Effect.Effect<Health> = Effect.gen(function*() {
        const connected = Option.isSome(yield* Ref.get(writer))
        const count = (yield* Ref.get(routes)).length
        return { ok: true, extension: connected, routes: count }
      })

      const capabilities: Effect.Effect<Capabilities> = Effect.gen(function*() {
        const all = yield* Ref.get(routes)
        return {
          routes: all,
          namespaces: [...new Set(all.map((r) => r.namespace))]
        }
      })

      const match = (method: string, url: string) =>
        Effect.map(Ref.get(router), (r) => Option.fromNullishOr(r.find(method, url)))

      const hubLayer = Layer.succeed(ExtensionHub, ExtensionHub.of({ rpc, health, capabilities, match }))
      // The accept loop runs for the lifetime of the layer.
      const runLoop = Layer.effectDiscard(Effect.gen(function*() {
        const server = yield* SocketServer.SocketServer
        yield* server.run(handleConnection).pipe(Effect.forkScoped)
      }))
      return Layer.provideMerge(runLoop, hubLayer)
    })
  )
}
