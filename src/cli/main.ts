// bb - browser-bridge CLI entrypoint (built on effect/unstable/cli).
//
//   bb status / bb routes / bb call <METHOD> <path> [json]
//   bb bookmarks|history|tabs|tab-groups|windows|top-sites|downloads <sub> ...

import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Effect, Layer } from "effect"
import { Command } from "effect/unstable/cli"
import { VERSION } from "../version.ts"
import { BridgeClient } from "./client.ts"
import { root } from "./commands.ts"

root.pipe(
  Command.run({ version: VERSION }),
  Effect.provide(Layer.mergeAll(BridgeClient.layer, NodeServices.layer)),
  // Bridge failures already surface as CliError.UserError from BridgeClient:
  // the CLI runner renders them and runMain turns the failure into exit code 1.
  NodeRuntime.runMain
)
