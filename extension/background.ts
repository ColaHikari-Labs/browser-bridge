// Service worker: executes RPCs relayed from the offscreen document.
// chrome.tabs/bookmarks/history/... are only available in this context.

import { buildHandlers } from "./api/index.ts"

const OFFSCREEN = "offscreen.html"
const handlers = buildHandlers()

async function ensureOffscreen() {
  try {
    if (await chrome.offscreen.hasDocument()) return
    await chrome.offscreen.createDocument({
      url: OFFSCREEN,
      reasons: ["DOM_SCRAPING"],
      justification: "Holds a persistent WebSocket connection to the local browser-bridge service"
    })
  } catch (e) {
    console.error("[browser-bridge] offscreen error:", e)
  }
}

chrome.runtime.onMessage.addListener((msg: unknown, _sender, sendResponse) => {
  if (typeof msg !== "object" || msg === null || (msg as { type?: string }).type !== "bb-rpc") return
  const { namespace, method, params } = msg as { namespace: string; method: string; params?: Record<string, unknown> }
  ;(async () => {
    try {
      const fn = handlers.get(`${namespace}.${method}`)
      if (!fn) throw new Error(`unknown method: ${namespace}.${method}`)
      const result = await fn(params ?? {})
      sendResponse({ ok: true, result: result === undefined ? null : result })
    } catch (e) {
      sendResponse({ ok: false, error: String((e as Error)?.message ?? e) })
    }
  })()
  return true // async sendResponse
})

ensureOffscreen()
chrome.runtime.onInstalled.addListener(ensureOffscreen)
chrome.runtime.onStartup.addListener(ensureOffscreen)
chrome.action.onClicked.addListener(ensureOffscreen)
chrome.alarms.create("bb-keepalive", { periodInMinutes: 1 })
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "bb-keepalive") ensureOffscreen()
})
