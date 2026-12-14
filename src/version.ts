// Version comes from package.json, the only place it is written down.
// The extension manifest is stamped from the same value at build time.
import pkg from "../package.json" with { type: "json" }

export const VERSION: string = pkg.version
