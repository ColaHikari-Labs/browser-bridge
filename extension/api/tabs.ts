import { Schema } from "effect"
import { promisify, booleanish, num, csvNum, decode, type Handler } from "./_shared.ts"

export const namespace = "tabs"

// --- schemas ---------------------------------------------------------------

const Query = Schema.Struct({
  active: Schema.optional(booleanish),
  pinned: Schema.optional(booleanish),
  audible: Schema.optional(booleanish),
  muted: Schema.optional(booleanish),
  highlighted: Schema.optional(booleanish),
  currentWindow: Schema.optional(booleanish),
  lastFocusedWindow: Schema.optional(booleanish),
  windowId: Schema.optional(num),
  index: Schema.optional(num),
  groupId: Schema.optional(num),
  title: Schema.optional(Schema.String),
  url: Schema.optional(Schema.String),
  status: Schema.optional(Schema.String),
  windowType: Schema.optional(Schema.String)
})

const TabId = Schema.Struct({ id: num })

const Create = Schema.Struct({
  url: Schema.optional(Schema.String),
  active: Schema.optional(booleanish),
  pinned: Schema.optional(booleanish),
  windowId: Schema.optional(num),
  index: Schema.optional(num)
})

const Update = Schema.Struct({
  id: num,
  url: Schema.optional(Schema.String),
  active: Schema.optional(booleanish),
  pinned: Schema.optional(booleanish),
  muted: Schema.optional(booleanish),
  autoDiscardable: Schema.optional(booleanish)
})

const Move = Schema.Struct({ id: num, windowId: Schema.optional(num), index: Schema.optional(num) })

const Reload = Schema.Struct({ id: num, bypassCache: Schema.optional(booleanish) })

const Group = Schema.Struct({
  tabIds: csvNum,
  groupId: Schema.optional(num),
  windowId: Schema.optional(num),
  title: Schema.optional(Schema.String),
  color: Schema.optional(Schema.String)
})

const Ungroup = Schema.Struct({ tabIds: csvNum })

const dQuery = decode(Query)
const dTabId = decode(TabId)
const dCreate = decode(Create)
const dUpdate = decode(Update)
const dMove = decode(Move)
const dReload = decode(Reload)
const dGroup = decode(Group)
const dUngroup = decode(Ungroup)

// --- routes ----------------------------------------------------------------

export const routes = [
  { http: "GET", path: "/tabs", method: "query" },
  { http: "GET", path: "/tabs/:id", method: "get" },
  { http: "POST", path: "/tabs", method: "create" },
  { http: "POST", path: "/tabs/group", method: "group" },
  { http: "POST", path: "/tabs/ungroup", method: "ungroup" },
  { http: "PATCH", path: "/tabs/:id", method: "update" },
  { http: "DELETE", path: "/tabs/:id", method: "remove" },
  { http: "POST", path: "/tabs/:id/activate", method: "activate" },
  { http: "POST", path: "/tabs/:id/move", method: "move" },
  { http: "POST", path: "/tabs/:id/reload", method: "reload" },
  { http: "POST", path: "/tabs/:id/discard", method: "discard" }
] as const

// --- handlers ---------------------------------------------------------------

export const handlers: Record<string, Handler> = {
  query: (p) => promisify(chrome.tabs.query, dQuery(p) as chrome.tabs.QueryInfo),
  get: (p) => promisify(chrome.tabs.get, dTabId(p).id),
  create: (p) => promisify(chrome.tabs.create, dCreate(p)),

  update: (p) => {
    const { id: tid, ...u } = dUpdate(p)
    return promisify(chrome.tabs.update, tid, u)
  },

  remove: (p) => promisify(chrome.tabs.remove, [dTabId(p).id]),
  activate: (p) => promisify(chrome.tabs.update, dTabId(p).id, { active: true }),

  move: (p) => {
    const { id: tid, ...m } = dMove(p)
    return promisify<[number, chrome.tabs.MoveProperties], chrome.tabs.Tab>(
      chrome.tabs.move,
      tid,
      m as chrome.tabs.MoveProperties
    )
  },

  reload: (p) => {
    const r = dReload(p)
    return promisify(chrome.tabs.reload, r.id, { bypassCache: r.bypassCache === true })
  },

  discard: (p) => promisify(chrome.tabs.discard, dTabId(p).id),

  // Groups tabs; optionally creates a new group with title/color.
  group: async (p) => {
    const { tabIds, groupId, windowId, title, color } = dGroup(p)
    const opts: chrome.tabs.GroupOptions = { tabIds: [...tabIds] as [number, ...number[]] }
    if (groupId !== undefined) opts.groupId = groupId
    if (windowId !== undefined && groupId === undefined) opts.createProperties = { windowId }
    const gid = await promisify(chrome.tabs.group, opts)
    if (groupId === undefined && (title !== undefined || color !== undefined)) {
      const u: Partial<chrome.tabGroups.UpdateProperties> = {}
      if (title !== undefined) u.title = title
      if (color !== undefined) u.color = color as chrome.tabGroups.UpdateProperties["color"]
      await promisify(chrome.tabGroups.update, gid, u)
    }
    return { groupId: gid }
  },

  ungroup: (p) => promisify(chrome.tabs.ungroup, [...dUngroup(p).tabIds] as [number, ...number[]])
}
