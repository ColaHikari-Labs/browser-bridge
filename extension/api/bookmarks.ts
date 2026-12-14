import { Schema, SchemaGetter } from "effect"
import { promisify, num, id, decode, type Handler, type Params } from "./_shared.ts"

export const namespace = "bookmarks"

// REST routes served by the bridge. Literal segments must be listed before
// `:param` routes of the same shape (e.g. /bookmarks/search before /bookmarks/:id).
export const routes = [
  { http: "GET", path: "/bookmarks/search", method: "search" },
  { http: "GET", path: "/bookmarks/:id/children", method: "getChildren" },
  { http: "GET", path: "/bookmarks/:id", method: "get" },
  { http: "GET", path: "/bookmarks", method: "getTree" },
  { http: "POST", path: "/bookmarks", method: "create" },
  { http: "PATCH", path: "/bookmarks/:id", method: "update" },
  { http: "DELETE", path: "/bookmarks/:id", method: "remove" },
  { http: "POST", path: "/bookmarks/:id/move", method: "move" },
  { http: "POST", path: "/bookmarks/:id/remove-tree", method: "removeTree" }
] as const

// --- schemas ---------------------------------------------------------------

const Search = Schema.Struct({
  q: Schema.optional(Schema.String),
  query: Schema.optional(Schema.String)
}).pipe(
  Schema.decodeTo(Schema.String, {
    decode: SchemaGetter.transform((p) => p.q ?? p.query ?? ""),
    encode: SchemaGetter.transform((s) => ({ q: s }))
  })
)

const Get = Schema.Struct({ id })

const Create = Schema.Struct({
  title: Schema.optional(Schema.String),
  url: Schema.optional(Schema.String),
  parentId: Schema.optional(id)
}).pipe(
  Schema.decodeTo(
    Schema.Struct({
      title: Schema.String,
      url: Schema.optional(Schema.String),
      parentId: Schema.optional(Schema.String)
    }),
    {
      decode: SchemaGetter.transform((p) => {
        const out: { title: string; url?: string; parentId?: string } = {
          title: p.title ?? p.url ?? ""
        }
        if (p.url !== undefined) out.url = p.url
        if (p.parentId !== undefined) out.parentId = p.parentId
        return out // no url => folder
      }),
      encode: SchemaGetter.transform((p) => p)
    }
  )
)

const Update = Schema.Struct({
  id,
  title: Schema.optional(Schema.String),
  url: Schema.optional(Schema.String)
})

const Move = Schema.Struct({ id, parentId: Schema.optional(id), index: Schema.optional(num) })

const dGet = decode(Get)
const dSearch = decode(Search)
const dCreate = decode(Create)
const dUpdate = decode(Update)
const dMove = decode(Move)

// --- handlers --------------------------------------------------------------

export const handlers: Record<string, Handler> = {
  getTree: (_p: Params) => promisify(chrome.bookmarks.getTree),

  get: async (p) => {
    const items = await promisify(chrome.bookmarks.get, [dGet(p).id])
    return items[0] ?? null
  },

  getChildren: (p) => promisify(chrome.bookmarks.getChildren, dGet(p).id),

  search: (p) => promisify(chrome.bookmarks.search, dSearch(p)),

  create: (p) => promisify(chrome.bookmarks.create, dCreate(p)),

  update: (p) => {
    const { id: bid, ...changes } = dUpdate(p)
    return promisify(chrome.bookmarks.update, bid, changes)
  },

  // Smart delete: a folder with children removes the whole subtree.
  remove: async (p) => {
    const bid = dGet(p).id
    const [node] = await promisify(chrome.bookmarks.get, [bid])
    if (node?.children?.length) return promisify(chrome.bookmarks.removeTree, bid)
    return promisify(chrome.bookmarks.remove, bid)
  },

  removeTree: (p) => promisify(chrome.bookmarks.removeTree, dGet(p).id),

  move: (p) => {
    const { id: bid, ...dest } = dMove(p)
    return promisify(chrome.bookmarks.move, bid, dest)
  }
}
