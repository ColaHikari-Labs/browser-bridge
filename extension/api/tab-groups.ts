import { Schema } from "effect"
import { promisify, booleanish, num, decode, type Handler } from "./_shared.ts"

export const namespace = "tabGroups"

export const routes = [
  { http: "GET", path: "/tab-groups", method: "query" },
  { http: "GET", path: "/tab-groups/:id", method: "get" },
  { http: "PATCH", path: "/tab-groups/:id", method: "update" },
  { http: "POST", path: "/tab-groups/:id/move", method: "move" }
] as const

// --- schemas ---------------------------------------------------------------

const Query = Schema.Struct({
  windowId: Schema.optional(num),
  title: Schema.optional(Schema.String),
  color: Schema.optional(Schema.String),
  collapsed: Schema.optional(booleanish)
})

const GroupId = Schema.Struct({ id: num })

const Update = Schema.Struct({
  id: num,
  title: Schema.optional(Schema.String),
  color: Schema.optional(Schema.String),
  collapsed: Schema.optional(booleanish)
})

const Move = Schema.Struct({ id: num, windowId: Schema.optional(num), index: Schema.optional(num) })

const dQuery = decode(Query)
const dGroupId = decode(GroupId)
const dUpdate = decode(Update)
const dMove = decode(Move)

// --- handlers ---------------------------------------------------------------

export const handlers: Record<string, Handler> = {
  query: (p) => promisify(chrome.tabGroups.query, dQuery(p) as chrome.tabGroups.QueryInfo),
  get: (p) => promisify(chrome.tabGroups.get, dGroupId(p).id),

  update: (p) => {
    const { id: gid, ...u } = dUpdate(p)
    return promisify(chrome.tabGroups.update, gid, u as chrome.tabGroups.UpdateProperties)
  },

  move: (p) => {
    const { id: gid, ...m } = dMove(p)
    return promisify(chrome.tabGroups.move, gid, m as chrome.tabGroups.MoveProperties)
  }
}
