// Single registration point for all capability modules.
// To add a new capability: create extension/api/<ns>.ts, import it here,
// and declare its permission in manifest.json. Nothing else changes.

import * as bookmarks from "./bookmarks.ts"
import * as history from "./history.ts"
import * as tabs from "./tabs.ts"
import * as tabGroups from "./tab-groups.ts"
import * as windows from "./windows.ts"
import * as topSites from "./top-sites.ts"
import * as downloads from "./downloads.ts"

export interface ApiModule {
  readonly namespace: string
  readonly routes: ReadonlyArray<{ readonly http: string; readonly path: string; readonly method: string }>
  readonly handlers: Record<string, (params: Record<string, unknown>) => Promise<unknown>>
}

const MODULES: ReadonlyArray<ApiModule> = [bookmarks, history, tabs, tabGroups, windows, topSites, downloads]

export function buildRoutes() {
  const routes: Array<{ http: string; path: string; namespace: string; method: string }> = []
  for (const m of MODULES) {
    for (const r of m.routes) {
      routes.push({ http: r.http, path: r.path, namespace: m.namespace, method: r.method })
    }
  }
  return routes
}

export function buildHandlers() {
  const handlers = new Map<string, (params: Record<string, unknown>) => Promise<unknown>>()
  for (const m of MODULES) {
    for (const [name, fn] of Object.entries(m.handlers)) {
      handlers.set(`${m.namespace}.${name}`, fn)
    }
  }
  return handlers
}
