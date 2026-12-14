// BridgeClient: talks REST to the local bridge, auto-starting it if needed.
//
// Bridge failures are raised as CliError.UserError so the CLI runner renders
// them nicely (userMessage) and runMain turns the failure into exit code 1.
// The original domain errors are preserved as the UserError's cause.

import { Context, Effect, Layer, Schema } from "effect"
import { CliError } from "effect/unstable/cli"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/unstable/http"
import type { HttpMethod } from "effect/unstable/http/HttpMethod"
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export class BridgeHttpError extends Schema.TaggedError<BridgeHttpError>()("BridgeHttpError", {
  status: Schema.Number,
  message: Schema.String
}) {}

export class BridgeStartError extends Schema.TaggedError<BridgeStartError>()("BridgeStartError", {
  message: Schema.String
}) {}

export type BridgeClientError = CliError.UserError

export class BridgeClient extends Context.Service<BridgeClient, {
  readonly send: <A = unknown>(
    method: string,
    path: string,
    body?: unknown
  ) => Effect.Effect<A, BridgeClientError>
}>()("browser-bridge/cli/BridgeClient") {
  static readonly layer = Layer.effect(BridgeClient, Effect.gen(function*() {
    const port = process.env.BB_HTTP_PORT ?? "8790"
    const base = `http://127.0.0.1:${port}`

    const client = (yield* HttpClient.HttpClient).pipe(
      HttpClient.mapRequest(HttpClientRequest.prependUrl(base))
    )

    const checkHealth = Effect.gen(function*() {
      const response = yield* client.get("/health").pipe(Effect.timeout(800))
      return response.status === 200
    }).pipe(Effect.catchCause(() => Effect.succeed(false)))

    // checkHealth never fails (it reports false), so retry on the value.
    const waitForHealth = (attempts: number): Effect.Effect<boolean> =>
      checkHealth.pipe(
        Effect.flatMap((ok) =>
          ok || attempts <= 0
            ? Effect.succeed(ok)
            : Effect.sleep("200 millis").pipe(Effect.andThen(() => waitForHealth(attempts - 1)))
        )
      )

    // Dev: run src/bridge/main.ts with the current runtime (node/bun + TS).
    // Compiled binary: no .ts on disk, re-exec ourselves in bridge mode.
    const bridgeSource = join(dirname(fileURLToPath(import.meta.url)), "../bridge/main.ts")
    const entryScript = process.argv[1] !== undefined && !process.argv[1].startsWith("-") &&
        existsSync(process.argv[1])
      ? process.argv[1]
      : undefined
    const bridgeArgs = existsSync(bridgeSource)
      ? [bridgeSource]
      : [...(entryScript === undefined ? [] : [entryScript]), "--serve-bridge"]

    const ensureBridge = Effect.gen(function*() {
      if (yield* checkHealth) return

      yield* Effect.sync(() => {
        spawn(process.execPath, bridgeArgs, { detached: true, stdio: "ignore" }).unref()
      })

      const ok = yield* waitForHealth(75)
      if (!ok) {
        return yield* new CliError.UserError({
          cause: new BridgeStartError({ message: `bridge failed to start (port ${port} busy?)` }),
          userMessage: `bridge failed to start (port ${port} busy?)`
        })
      }
    })

    const send = Effect.fn("BridgeClient.send")(<A>(method: string, path: string, body?: unknown) =>
      Effect.gen(function*() {
        yield* ensureBridge

        const request = HttpClientRequest.make(method as HttpMethod)(path)
        const withBody = body === undefined ? request : request.pipe(HttpClientRequest.bodyJsonUnsafe(body))
        const response = yield* client.execute(withBody).pipe(
          Effect.catch((e) =>
            new CliError.UserError({ cause: new BridgeHttpError({ status: 0, message: e.message }), userMessage: e.message })
          )
        )

        const data = yield* response.json.pipe(Effect.catch(() => Effect.succeed(null)))
        if (response.status >= 400) {
          const message = String((data as { error?: string } | null)?.error ?? `HTTP ${response.status}`)
          return yield* new CliError.UserError({
            cause: new BridgeHttpError({ status: response.status, message }),
            userMessage: `[${response.status}] ${message}`
          })
        }
        return data as A
      })
    )

    return BridgeClient.of({ send })
  })).pipe(Layer.provide(FetchHttpClient.layer))
}
