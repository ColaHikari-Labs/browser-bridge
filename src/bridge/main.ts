// Bridge entrypoint: HTTP server (REST) + WebSocket server (extension) +
// ExtensionHub, composed as layers and launched as a long-running program.
//
// Env: BB_HTTP_PORT (8790), BB_WS_PORT (8789), BB_RPC_TIMEOUT (20000)

import { NodeHttpServer, NodeRuntime, NodeSocketServer } from "@effect/platform-node"
import { Config, Effect, Layer } from "effect"
import { HttpServer } from "effect/unstable/http"
import * as Http from "node:http"
import { ExtensionHub } from "./ExtensionHub.ts"
import { handleRequest } from "./http.ts"

const httpPort = Config.withDefault(Config.number("BB_HTTP_PORT"), 8790)
const wsPort = Config.withDefault(Config.number("BB_WS_PORT"), 8789)

const HttpLive = NodeHttpServer.layerConfig(() => Http.createServer(), {
  host: Config.succeed("127.0.0.1"),
  port: httpPort
})

const WebSocketLive = Layer.unwrap(
  Effect.map(wsPort, (port) => NodeSocketServer.layerWebSocket({ host: "127.0.0.1", port }))
)

const Main = HttpServer.serve(handleRequest).pipe(
  // The REST proxy consumes the hub; the accept loop runs inside it.
  Layer.provideMerge(ExtensionHub.layer),
  Layer.provideMerge(WebSocketLive),
  Layer.provideMerge(HttpLive)
)

Main.pipe(
  Layer.launch,
  Effect.annotateLogs({ service: "browser-bridge" }),
  NodeRuntime.runMain
)
