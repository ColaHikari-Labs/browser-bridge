import { Schema } from "effect"
import { promisify, num, decode, type Handler, type Params } from "./_shared.ts"

export const namespace = "history"

export const routes = [
  { http: "GET", path: "/history", method: "search" },
  { http: "GET", path: "/history/visits", method: "getVisits" },
  { http: "POST", path: "/history", method: "addUrl" },
  { http: "POST", path: "/history/delete-url", method: "deleteUrl" },
  { http: "POST", path: "/history/delete-range", method: "deleteRange" },
  { http: "POST", path: "/history/delete-all", method: "deleteAll" }
] as const

// --- schemas ---------------------------------------------------------------
// Schema validates & coerces; the q/query -> text rename happens in the handler.

const Search = Schema.Struct({
  q: Schema.optional(Schema.String),
  query: Schema.optional(Schema.String),
  startTime: Schema.optional(num),
  endTime: Schema.optional(num),
  maxResults: Schema.optional(num)
})

const Url = Schema.Struct({ url: Schema.String.check(Schema.isNonEmpty()) })

const Range = Schema.Struct({ startTime: num, endTime: num })

const dSearch = decode(Search)
const dUrl = decode(Url)
const dRange = decode(Range)

// --- handlers --------------------------------------------------------------

export const handlers: Record<string, Handler> = {
  search: (p) => {
    const { q, query, ...rest } = dSearch(p)
    // Edge deviates from Chromium: without startTime it only searches the
    // last ~48h. Default to 0 (all time) so results match edge://history.
    return promisify(chrome.history.search, { ...rest, startTime: rest.startTime ?? 0, text: q ?? query ?? "" })
  },
  getVisits: (p) => promisify(chrome.history.getVisits, dUrl(p)),
  addUrl: (p) => promisify(chrome.history.addUrl, dUrl(p)),
  deleteUrl: (p) => promisify(chrome.history.deleteUrl, dUrl(p)),
  deleteRange: (p) => promisify(chrome.history.deleteRange, dRange(p)),
  deleteAll: (_p: Params) => promisify(chrome.history.deleteAll)
}
