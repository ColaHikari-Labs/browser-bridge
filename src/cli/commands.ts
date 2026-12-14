// bb command tree, built with effect/unstable/cli.
// Every leaf handler talks REST to the bridge via BridgeClient.

import { Console, Effect, Option } from "effect"
import { Argument, Command, Flag } from "effect/unstable/cli"
import { BridgeClient } from "./client.ts"

// --- output helpers -----------------------------------------------------------

const out = (v: unknown) => Console.log(JSON.stringify(v, null, 2))

const opt = <A>(o: Option.Option<A>): A | undefined => Option.getOrElse(o, () => undefined)

const qs = (params: Record<string, string | number | boolean | undefined>) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== false) p.set(k, v === true ? "true" : String(v))
  }
  const s = p.toString()
  return s ? `?${s}` : ""
}

interface BookmarkNode {
  readonly id?: string
  readonly title?: string
  readonly url?: string
  readonly children?: ReadonlyArray<BookmarkNode>
}

const printTree = (nodes: ReadonlyArray<BookmarkNode>, depth = 0): Effect.Effect<void> =>
  Effect.forEach(
    nodes,
    (n) => {
      const indent = "  ".repeat(depth)
      const kids = n.children
      if (kids !== undefined) {
        return Console.log(`${indent}${n.title || "(untitled)"}  [${n.id}]`).pipe(
          Effect.andThen(() => printTree(kids, depth + 1))
        )
      }
      return Console.log(`${indent}- ${n.title || n.url}  [${n.id}]  ${n.url || ""}`)
    },
    { discard: true }
  )

// --- shared flags -------------------------------------------------------------

const parent = Flag.string("parent").pipe(Flag.optional)
const index = Flag.integer("index").pipe(Flag.optional)
const window = Flag.integer("window").pipe(Flag.optional)
const title = Flag.string("title").pipe(Flag.optional)
const color = Flag.string("color").pipe(Flag.optional)

// --- global -------------------------------------------------------------------

const status = Command.make("status", {}, Effect.fn("status")(function*() {
  const client = yield* BridgeClient
  yield* out(yield* client.send("GET", "/health"))
})).pipe(Command.withDescription("bridge + extension health"))

const routes = Command.make("routes", {}, Effect.fn("routes")(function*() {
  const client = yield* BridgeClient
  yield* out(yield* client.send("GET", "/capabilities"))
})).pipe(Command.withDescription("list REST routes exposed by the extension"))

const call = Command.make(
  "call",
  {
    method: Argument.string("method").pipe(Argument.optional),
    path: Argument.string("path"),
    body: Argument.string("body").pipe(Argument.optional)
  },
  Effect.fn("call")(function*({ method, path, body }) {
    const client = yield* BridgeClient
    const json = yield* Option.match(body, {
      onNone: () => Effect.succeed(undefined),
      onSome: (text) =>
        Effect.try({
          try: () => JSON.parse(text) as unknown,
          catch: () => new Error(`invalid JSON body: ${text}`)
        })
    })
    yield* out(yield* client.send(opt(method)?.toUpperCase() ?? "GET", path, json))
  })
).pipe(Command.withDescription("raw REST call (escape hatch)"))

// --- bookmarks ------------------------------------------------------------------

const bookmarksTree = Command.make("tree", {}, Effect.fn("bookmarks.tree")(function*() {
  const client = yield* BridgeClient
  const t = yield* client.send<ReadonlyArray<BookmarkNode>>("GET", "/bookmarks")
  yield* printTree(t)
})).pipe(Command.withDescription("full tree (readable)"))

const bookmarksSearch = Command.make(
  "search",
  { q: Argument.string("q") },
  Effect.fn("bookmarks.search")(function*({ q }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("GET", `/bookmarks/search${qs({ q })}`))
  })
).pipe(Command.withDescription("search by title/url"))

const bookmarksGet = Command.make(
  "get",
  { id: Argument.string("id") },
  Effect.fn("bookmarks.get")(function*({ id }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("GET", `/bookmarks/${id}`))
  })
).pipe(Command.withDescription("one node"))

const bookmarksChildren = Command.make(
  "children",
  { id: Argument.string("id") },
  Effect.fn("bookmarks.children")(function*({ id }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("GET", `/bookmarks/${id}/children`))
  })
).pipe(Command.withDescription("children of a folder"))

const bookmarksAdd = Command.make(
  "add",
  {
    url: Argument.string("url"),
    title: Argument.string("title").pipe(Argument.optional),
    parent
  },
  Effect.fn("bookmarks.add")(function*({ url, title, parent }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", "/bookmarks", { url, title: opt(title), parentId: opt(parent) }))
  })
).pipe(Command.withDescription("add a bookmark"))

const bookmarksMkdir = Command.make(
  "mkdir",
  { title: Argument.string("title"), parent },
  Effect.fn("bookmarks.mkdir")(function*({ title, parent }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", "/bookmarks", { title, parentId: opt(parent) }))
  })
).pipe(Command.withDescription("create a folder"))

const bookmarksRename = Command.make(
  "rename",
  {
    id: Argument.string("id"),
    title: Argument.string("title").pipe(Argument.variadic({ min: 1 }))
  },
  Effect.fn("bookmarks.rename")(function*({ id, title }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("PATCH", `/bookmarks/${id}`, { title: title.join(" ") }))
  })
).pipe(Command.withDescription("rename a node"))

const bookmarksMove = Command.make(
  "move",
  {
    id: Argument.string("id"),
    parentId: Argument.string("parentId"),
    index
  },
  Effect.fn("bookmarks.move")(function*({ id, parentId, index }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", `/bookmarks/${id}/move`, { parentId, index: opt(index) }))
  })
).pipe(Command.withDescription("move a node (folder w/ children removes the whole tree)"))

const bookmarksRm = Command.make(
  "rm",
  { id: Argument.string("id") },
  Effect.fn("bookmarks.rm")(function*({ id }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("DELETE", `/bookmarks/${id}`))
  })
).pipe(Command.withDescription("remove a node (folder w/ children removes the whole tree)"))

const bookmarks = Command.make("bookmarks").pipe(
  Command.withDescription("bookmark management"),
  Command.withSubcommands([
    bookmarksTree,
    bookmarksSearch,
    bookmarksGet,
    bookmarksChildren,
    bookmarksAdd,
    bookmarksMkdir,
    bookmarksRename,
    bookmarksMove,
    bookmarksRm
  ])
)

// --- history ---------------------------------------------------------------------

const historyLs = Command.make(
  "ls",
  {
    q: Argument.string("q").pipe(Argument.optional),
    max: Flag.integer("max").pipe(Flag.optional),
    start: Flag.string("start").pipe(Flag.optional),
    end: Flag.string("end").pipe(Flag.optional)
  },
  Effect.fn("history.ls")(function*({ q, max, start, end }) {
    const client = yield* BridgeClient
    yield* out(
      yield* client.send(
        "GET",
        `/history${qs({ q: opt(q), maxResults: opt(max), startTime: opt(start), endTime: opt(end) })}`
      )
    )
  })
).pipe(Command.withDescription("search history"))

const historyVisits = Command.make(
  "visits",
  { url: Argument.string("url") },
  Effect.fn("history.visits")(function*({ url }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("GET", `/history/visits${qs({ url })}`))
  })
).pipe(Command.withDescription("visits for a url"))

const historyAdd = Command.make(
  "add",
  { url: Argument.string("url") },
  Effect.fn("history.add")(function*({ url }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", "/history", { url }))
  })
).pipe(Command.withDescription("add a history entry"))

const historyRmUrl = Command.make(
  "rm-url",
  { url: Argument.string("url") },
  Effect.fn("history.rm-url")(function*({ url }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", "/history/delete-url", { url }))
  })
).pipe(Command.withDescription("delete one history entry"))

const historyRmRange = Command.make(
  "rm-range",
  { startTs: Argument.string("startTs"), endTs: Argument.string("endTs") },
  Effect.fn("history.rm-range")(function*({ startTs, endTs }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", "/history/delete-range", { startTime: startTs, endTime: endTs }))
  })
).pipe(Command.withDescription("delete a time range"))

const historyRmAll = Command.make("rm-all", {}, Effect.fn("history.rm-all")(function*() {
  const client = yield* BridgeClient
  yield* out(yield* client.send("POST", "/history/delete-all", {}))
})).pipe(Command.withDescription("DESTRUCTIVE: clears all history"))

const history = Command.make("history").pipe(
  Command.withDescription("history management"),
  Command.withSubcommands([historyLs, historyVisits, historyAdd, historyRmUrl, historyRmRange, historyRmAll])
)

// --- tabs --------------------------------------------------------------------------

const tabsLs = Command.make(
  "ls",
  {
    window,
    active: Flag.boolean("active"),
    title,
    url: Flag.string("url").pipe(Flag.optional)
  },
  Effect.fn("tabs.ls")(function*({ window, active, title, url }) {
    const client = yield* BridgeClient
    yield* out(
      yield* client.send(
        "GET",
        `/tabs${qs({ windowId: opt(window), active, title: opt(title), url: opt(url) })}`
      )
    )
  })
).pipe(Command.withDescription("list tabs"))

const tabsOpen = Command.make(
  "open",
  { url: Argument.string("url") },
  Effect.fn("tabs.open")(function*({ url }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", "/tabs", { url, active: true }))
  })
).pipe(Command.withDescription("open a tab"))

const tabsClose = Command.make(
  "close",
  { ids: Argument.string("id").pipe(Argument.variadic({ min: 1 })) },
  Effect.fn("tabs.close")(function*({ ids }) {
    const client = yield* BridgeClient
    const results = yield* Effect.forEach(ids, (id) => client.send("DELETE", `/tabs/${id}`))
    yield* out(results)
  })
).pipe(Command.withDescription("close tabs"))

const tabsActivate = Command.make(
  "activate",
  { id: Argument.string("id") },
  Effect.fn("tabs.activate")(function*({ id }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", `/tabs/${id}/activate`, {}))
  })
).pipe(Command.withDescription("activate a tab"))

const tabsMove = Command.make(
  "move",
  { id: Argument.string("id"), window, index },
  Effect.fn("tabs.move")(function*({ id, window, index }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", `/tabs/${id}/move`, { windowId: opt(window), index: opt(index) }))
  })
).pipe(Command.withDescription("move a tab"))

const tabsReload = Command.make(
  "reload",
  { id: Argument.string("id") },
  Effect.fn("tabs.reload")(function*({ id }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", `/tabs/${id}/reload`, {}))
  })
).pipe(Command.withDescription("reload a tab"))

const tabsGroup = Command.make(
  "group",
  { ids: Argument.string("id").pipe(Argument.variadic({ min: 1 })), title, color },
  Effect.fn("tabs.group")(function*({ ids, title, color }) {
    const client = yield* BridgeClient
    yield* out(
      yield* client.send("POST", "/tabs/group", {
        tabIds: ids.join(","),
        title: opt(title),
        color: opt(color)
      })
    )
  })
).pipe(Command.withDescription("group tabs (creates a new group)"))

const tabsUngroup = Command.make(
  "ungroup",
  { ids: Argument.string("id").pipe(Argument.variadic({ min: 1 })) },
  Effect.fn("tabs.ungroup")(function*({ ids }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", "/tabs/ungroup", { tabIds: ids.join(",") }))
  })
).pipe(Command.withDescription("ungroup tabs"))

const tabs = Command.make("tabs").pipe(
  Command.withDescription("tab management"),
  Command.withSubcommands([tabsLs, tabsOpen, tabsClose, tabsActivate, tabsMove, tabsReload, tabsGroup, tabsUngroup])
)

// --- tab-groups ---------------------------------------------------------------------

const tabGroupsLs = Command.make("ls", {}, Effect.fn("tab-groups.ls")(function*() {
  const client = yield* BridgeClient
  yield* out(yield* client.send("GET", "/tab-groups"))
})).pipe(Command.withDescription("list tab groups"))

const tabGroupsRename = Command.make(
  "rename",
  {
    id: Argument.string("id"),
    title: Argument.string("title").pipe(Argument.variadic({ min: 1 }))
  },
  Effect.fn("tab-groups.rename")(function*({ id, title }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("PATCH", `/tab-groups/${id}`, { title: title.join(" ") }))
  })
).pipe(Command.withDescription("rename a tab group"))

const tabGroupsMove = Command.make(
  "move",
  { id: Argument.string("id"), window, index },
  Effect.fn("tab-groups.move")(function*({ id, window, index }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", `/tab-groups/${id}/move`, { windowId: opt(window), index: opt(index) }))
  })
).pipe(Command.withDescription("move a tab group"))

const tabGroups = Command.make("tab-groups").pipe(
  Command.withDescription("tab group management"),
  Command.withSubcommands([tabGroupsLs, tabGroupsRename, tabGroupsMove])
)

// --- windows --------------------------------------------------------------------------

const windowsLs = Command.make(
  "ls",
  { tabs: Flag.boolean("tabs") },
  Effect.fn("windows.ls")(function*({ tabs }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("GET", `/windows${qs({ populate: tabs })}`))
  })
).pipe(Command.withDescription("list windows (--tabs includes tab lists)"))

const windowsFocus = Command.make(
  "focus",
  { id: Argument.string("id") },
  Effect.fn("windows.focus")(function*({ id }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("PATCH", `/windows/${id}`, { focused: true }))
  })
).pipe(Command.withDescription("focus a window"))

const windowsOpen = Command.make(
  "open",
  { url: Argument.string("url").pipe(Argument.optional) },
  Effect.fn("windows.open")(function*({ url }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", "/windows", { url: opt(url) }))
  })
).pipe(Command.withDescription("open a window"))

const windowsClose = Command.make(
  "close",
  { id: Argument.string("id") },
  Effect.fn("windows.close")(function*({ id }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("DELETE", `/windows/${id}`))
  })
).pipe(Command.withDescription("close a window"))

const windows = Command.make("windows").pipe(
  Command.withDescription("window management"),
  Command.withSubcommands([windowsLs, windowsFocus, windowsOpen, windowsClose])
)

// --- top-sites -------------------------------------------------------------------------

const topSites = Command.make("top-sites", {}, Effect.fn("top-sites")(function*() {
  const client = yield* BridgeClient
  yield* out(yield* client.send("GET", "/top-sites"))
})).pipe(Command.withDescription("most visited sites"))

// --- downloads ---------------------------------------------------------------------------

const downloadsLs = Command.make(
  "ls",
  {
    q: Argument.string("q").pipe(Argument.optional),
    state: Flag.choice("state", ["complete", "in_progress", "interrupted"]).pipe(Flag.optional),
    limit: Flag.integer("limit").pipe(Flag.optional)
  },
  Effect.fn("downloads.ls")(function*({ q, state, limit }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("GET", `/downloads${qs({ q: opt(q), state: opt(state), limit: opt(limit) })}`))
  })
).pipe(Command.withDescription("search downloads"))

const downloadsGet = Command.make(
  "get",
  { id: Argument.string("id") },
  Effect.fn("downloads.get")(function*({ id }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("GET", `/downloads/${id}`))
  })
).pipe(Command.withDescription("one download"))

const downloadsStart = Command.make(
  "start",
  { url: Argument.string("url"), filename: Flag.string("filename").pipe(Flag.optional) },
  Effect.fn("downloads.start")(function*({ url, filename }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", "/downloads", { url, filename: opt(filename) }))
  })
).pipe(Command.withDescription("start a download"))

const dlAction = (name: string) =>
  Command.make(
    name,
    { id: Argument.string("id") },
    Effect.fn(`downloads.${name}`)(function*({ id }) {
      const client = yield* BridgeClient
      yield* out(yield* client.send("POST", `/downloads/${id}/${name}`, {}))
    })
  )

const downloadsPause = dlAction("pause").pipe(Command.withDescription("pause a download"))
const downloadsResume = dlAction("resume").pipe(Command.withDescription("resume a download"))
const downloadsCancel = dlAction("cancel").pipe(Command.withDescription("cancel a download"))
const downloadsShow = dlAction("show").pipe(Command.withDescription("show a download in folder"))
const downloadsOpen = dlAction("open").pipe(Command.withDescription("open a downloaded file"))

const downloadsRm = Command.make(
  "rm",
  { id: Argument.string("id") },
  Effect.fn("downloads.rm")(function*({ id }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("DELETE", `/downloads/${id}`))
  })
).pipe(Command.withDescription("erase list entry (file kept)"))

const downloadsRmFile = Command.make(
  "rm-file",
  { id: Argument.string("id") },
  Effect.fn("downloads.rm-file")(function*({ id }) {
    const client = yield* BridgeClient
    yield* out(yield* client.send("POST", `/downloads/${id}/remove-file`, {}))
  })
).pipe(Command.withDescription("DESTRUCTIVE: deletes file on disk"))

const downloads = Command.make("downloads").pipe(
  Command.withDescription("download management"),
  Command.withSubcommands([
    downloadsLs,
    downloadsGet,
    downloadsStart,
    downloadsPause,
    downloadsResume,
    downloadsCancel,
    downloadsShow,
    downloadsOpen,
    downloadsRm,
    downloadsRmFile
  ])
)

// --- root -----------------------------------------------------------------------------

export const root = Command.make("bb").pipe(
  Command.withDescription("govern the running Chromium browser via the local bridge"),
  Command.withSubcommands([status, routes, call, bookmarks, history, tabs, tabGroups, windows, topSites, downloads])
)
