// Unified entrypoint for the `bb` binary.
//
//   bb <subcommand>      -> CLI (src/cli/main.ts)
//   bb --serve-bridge    -> long-running bridge server (src/bridge/main.ts)
//
// The CLI re-execs this same binary with --serve-bridge when no bridge is
// listening, so a compiled binary needs no separate bridge executable.
// Run from source (`node bb.mjs ...`) it still works: the CLI prefers
// src/bridge/main.ts whenever that file is on disk.

if (process.argv.includes("--serve-bridge")) {
  await import("./bridge/main.ts")
} else {
  await import("./cli/main.ts")
}
