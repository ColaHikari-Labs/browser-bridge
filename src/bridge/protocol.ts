// Wire protocol between the bridge and the browser extension.
//
// The extension reports its REST route table (manifest) on connect; the
// bridge forwards RPCs and receives replies. All messages are validated
// with Effect Schema.

import { Schema } from "effect"

// --- messages ----------------------------------------------------------------

export class ManifestRoute extends Schema.Class<ManifestRoute>("ManifestRoute")({
  http: Schema.String,
  path: Schema.String,
  namespace: Schema.String,
  method: Schema.String
}) {}

export const ManifestMessage = Schema.Struct({
  type: Schema.Literals(["manifest"]),
  routes: Schema.Array(ManifestRoute)
})

export const RpcReplyMessage = Schema.Struct({
  type: Schema.Literals(["rpc-reply"]),
  id: Schema.Number,
  ok: Schema.Boolean,
  result: Schema.optional(Schema.Unknown),
  error: Schema.optional(Schema.String)
})

export const ExtensionMessage = Schema.Union([ManifestMessage, RpcReplyMessage])

export interface RpcRequest {
  readonly type: "rpc"
  readonly id: number
  readonly namespace: string
  readonly method: string
  readonly params: Record<string, unknown>
}

// --- errors ------------------------------------------------------------------

export class ExtensionNotConnected extends Schema.TaggedError<ExtensionNotConnected>()(
  "ExtensionNotConnected",
  {}
) {
  get statusCode() {
    return 503
  }
}

export class RpcTimeout extends Schema.TaggedError<RpcTimeout>()("RpcTimeout", {
  method: Schema.String
}) {
  get statusCode() {
    return 504
  }
}

export class RpcFailed extends Schema.TaggedError<RpcFailed>()("RpcFailed", {
  message: Schema.String
}) {
  get statusCode() {
    return 500
  }
}

export class NoRoute extends Schema.TaggedError<NoRoute>()("NoRoute", {
  method: Schema.String,
  path: Schema.String
}) {
  get statusCode() {
    return 404
  }
}

export class InvalidJsonBody extends Schema.TaggedError<InvalidJsonBody>()("InvalidJsonBody", {
  cause: Schema.Defect()
}) {
  get statusCode() {
    return 400
  }
}

export type BridgeError =
  | ExtensionNotConnected
  | RpcTimeout
  | RpcFailed
  | NoRoute
  | InvalidJsonBody
