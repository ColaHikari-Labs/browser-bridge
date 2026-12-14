import { promisify, type Handler, type Params } from "./_shared.ts"

export const namespace = "topSites"

export const routes = [
  { http: "GET", path: "/top-sites", method: "list" }
] as const

export const handlers: Record<string, Handler> = {
  list: (_p: Params) => promisify(chrome.topSites.get)
}
