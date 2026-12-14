// Shared helpers for extension API modules.
//
// Validation & coercion is done with Effect Schema (v4 core); chrome.* APIs
// are callback-based, so `promisify` wraps them into promises.

import { Schema, SchemaGetter } from "effect"

// chrome.* APIs are callback-based; wrap them into promises.
export function promisify<A extends ReadonlyArray<unknown>, R>(
  fn: (...args: [...A, callback: (result: R) => void]) => void,
  ...args: A
): Promise<R> {
  return new Promise((resolve, reject) => {
    fn(...args, (result: R) => {
      const err = chrome.runtime.lastError
      if (err) reject(new Error(err.message ?? "unknown chrome error"))
      else resolve(result)
    })
  })
}

export type Params = Record<string, unknown>
export type Handler = (params: Params) => Promise<unknown>

// --- Schema building blocks -------------------------------------------------
// Query params arrive as strings, JSON bodies as native types.
// These coerce both into what the chrome.* APIs expect.

// "true"/"false"/"1"/"0" or real booleans -> boolean
const boolStr = Schema.Literals(["true", "false", "1", "0"]).pipe(
  Schema.decodeTo(Schema.Boolean, {
    decode: SchemaGetter.transform((s) => s === "true" || s === "1"),
    encode: SchemaGetter.transform((b) => (b ? "true" : "false"))
  })
)
export const booleanish = Schema.Union([Schema.Boolean, boolStr])

// "5" or 5 -> 5
export const num = Schema.Union([Schema.Number, Schema.NumberFromString])

// string ids (bookmarks) may arrive as numbers in JSON bodies -> string
export const id = Schema.Union([
  Schema.String,
  Schema.Number.pipe(
    Schema.decodeTo(Schema.String, {
      decode: SchemaGetter.transform(String),
      encode: SchemaGetter.transform(Number)
    })
  )
])

// "1,2,3" or [1,2,3] -> [1,2,3]
export const csvNum = Schema.Union([
  Schema.Array(num),
  Schema.String.pipe(
    Schema.decodeTo(Schema.Array(Schema.Number), {
      decode: SchemaGetter.transform((s) => s.split(",").map(Number)),
      encode: SchemaGetter.transform((ns) => ns.join(","))
    })
  )
])

// "a,b" or ["a","b"] -> ["a","b"]
export const csvStr = Schema.Union([
  Schema.Array(Schema.String),
  Schema.String.pipe(
    Schema.decodeTo(Schema.Array(Schema.String), {
      decode: SchemaGetter.transform((s) => s.split(",").filter(Boolean)),
      encode: SchemaGetter.transform((ss) => ss.join(","))
    })
  )
])

// Decode untrusted params (query + body + path) against a schema.
// Unknown keys are stripped (v4 default), invalid values throw SchemaError.
export const decode = <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  Schema.decodeUnknownSync(schema)
