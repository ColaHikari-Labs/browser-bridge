import { Schema } from "effect"
import { promisify, booleanish, num, csvStr, decode, type Handler } from "./_shared.ts"

export const namespace = "downloads"

export const routes = [
  { http: "GET", path: "/downloads", method: "search" },
  { http: "GET", path: "/downloads/:id", method: "get" },
  { http: "POST", path: "/downloads", method: "download" },
  { http: "POST", path: "/downloads/:id/pause", method: "pause" },
  { http: "POST", path: "/downloads/:id/resume", method: "resume" },
  { http: "POST", path: "/downloads/:id/cancel", method: "cancel" },
  { http: "POST", path: "/downloads/:id/show", method: "show" },
  { http: "POST", path: "/downloads/:id/open", method: "open" },
  { http: "POST", path: "/downloads/:id/remove-file", method: "removeFile" },
  { http: "DELETE", path: "/downloads/:id", method: "erase" }
] as const

// --- schemas ---------------------------------------------------------------
// Schema validates & coerces; the q->query / maxResults->limit fallbacks
// happen in the handler (lossy one-way mapping).

const Search = Schema.Struct({
  q: Schema.optional(Schema.String),
  query: Schema.optional(csvStr),
  state: Schema.optional(Schema.Literals(["in_progress", "interrupted", "complete"])),
  filenameRegex: Schema.optional(Schema.String),
  urlRegex: Schema.optional(Schema.String),
  limit: Schema.optional(num),
  maxResults: Schema.optional(num),
  orderBy: Schema.optional(csvStr),
  startedBefore: Schema.optional(Schema.String),
  endedBefore: Schema.optional(Schema.String),
  exists: Schema.optional(booleanish)
})

const DlId = Schema.Struct({ id: num })

const Download = Schema.Struct({
  url: Schema.String.check(Schema.isNonEmpty()),
  filename: Schema.optional(Schema.String),
  conflictAction: Schema.optional(Schema.Literals(["uniquify", "overwrite", "prompt"])),
  saveAs: Schema.optional(booleanish)
})

const dSearch = decode(Search)
const dDlId = decode(DlId)
const dDownload = decode(Download)

// --- handlers ---------------------------------------------------------------

export const handlers: Record<string, Handler> = {
  search: (p) => {
    const { q, query, maxResults, ...rest } = dSearch(p)
    const out: Record<string, unknown> = { ...rest }
    if (query !== undefined) out.query = query
    else if (q !== undefined) out.query = q.split(" ")
    if (out.limit === undefined && maxResults !== undefined) out.limit = maxResults
    return promisify(chrome.downloads.search, out as unknown as chrome.downloads.DownloadQuery)
  },

  get: async (p) => {
    const items = await promisify(chrome.downloads.search, { id: dDlId(p).id })
    return items[0] ?? null
  },

  download: (p) => promisify(chrome.downloads.download, dDownload(p)),

  pause: (p) => promisify(chrome.downloads.pause, dDlId(p).id),
  resume: (p) => promisify(chrome.downloads.resume, dDlId(p).id),
  cancel: (p) => promisify(chrome.downloads.cancel, dDlId(p).id),
  // show() is fire-and-forget (void, no callback); open() is promise-only.
  show: async (p) => {
    chrome.downloads.show(dDlId(p).id)
    return null
  },
  open: async (p) => {
    await chrome.downloads.open(dDlId(p).id)
    return null
  },

  // Deletes the downloaded file from disk (keeps the list entry).
  removeFile: (p) => promisify(chrome.downloads.removeFile, dDlId(p).id),

  // Removes the entry from the download list (keeps the file on disk).
  erase: async (p) => {
    const did = dDlId(p).id
    const erased = await promisify(chrome.downloads.erase, { id: did })
    return { erased: erased[0] ?? did }
  }
}
