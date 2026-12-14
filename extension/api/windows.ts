import { Schema } from "effect"
import { promisify, booleanish, num, decode, type Handler } from "./_shared.ts"

export const namespace = "windows"

export const routes = [
  { http: "GET", path: "/windows", method: "getAll" },
  { http: "GET", path: "/windows/:id", method: "get" },
  { http: "POST", path: "/windows", method: "create" },
  { http: "PATCH", path: "/windows/:id", method: "update" },
  { http: "DELETE", path: "/windows/:id", method: "remove" }
] as const

// --- schemas ---------------------------------------------------------------

const geo = {
  left: Schema.optional(num),
  top: Schema.optional(num),
  width: Schema.optional(num),
  height: Schema.optional(num)
}

const GetAll = Schema.Struct({ populate: Schema.optional(booleanish) })

const Get = Schema.Struct({ id: num, populate: Schema.optional(booleanish) })

const Create = Schema.Struct({
  url: Schema.optional(Schema.String),
  focused: Schema.optional(booleanish),
  type: Schema.optional(Schema.String),
  state: Schema.optional(Schema.String),
  ...geo
})

const Update = Schema.Struct({
  id: num,
  focused: Schema.optional(booleanish),
  drawAttention: Schema.optional(booleanish),
  state: Schema.optional(Schema.String),
  ...geo
})

const dGetAll = decode(GetAll)
const dGet = decode(Get)
const dCreate = decode(Create)
const dUpdate = decode(Update)

// --- handlers ---------------------------------------------------------------

export const handlers: Record<string, Handler> = {
  getAll: (p) => promisify(chrome.windows.getAll, { populate: dGetAll(p).populate === true }),

  get: (p) => {
    const { id: wid, populate } = dGet(p)
    return promisify(chrome.windows.get, wid, { populate: populate === true })
  },

  create: (p) => promisify(chrome.windows.create, dCreate(p) as chrome.windows.CreateData),

  update: (p) => {
    const { id: wid, ...u } = dUpdate(p)
    return promisify(chrome.windows.update, wid, u as chrome.windows.UpdateInfo)
  },

  remove: (p) => promisify(chrome.windows.remove, dGet(p).id)
}
