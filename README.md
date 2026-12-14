# browser-bridge

把正在运行的 Chromium 浏览器（Edge / Brave / Chrome）暴露成本地 REST 服务，
供 CLI / agent 治理：书签、历史、标签页、标签组、窗口、常用站点、下载。

**全面基于 [Effect v4 beta](https://effect.website/docs/v4/) 构建**，贴近生态、不自造轮子：

```
agent ──HTTP──▶ bridge (业务无关透传) ──WebSocket──▶ 扩展 ──▶ chrome.* API
        127.0.0.1:8790                        127.0.0.1:8789
```

| 组件 | Effect 生态用法 |
|---|---|
| **bridge** | `HttpServer.serve`（REST）· `NodeSocketServer.layerWebSocket`（扩展 WS）· `FindMyWay`（运行时动态路由匹配）· `Config`（环境变量）· `Schema`（协议校验）· `Deferred` + `Effect.timeout`（RPC 关联/超时）· `Layer` 组合 + `Layer.launch` |
| **扩展** | `Schema`（参数校验/类型转换，替代 Zod）· `@effect/platform-browser` `BrowserSocket` + `Effect.repeat(Schedule.forever)`（WS 连接生命周期与重连）· `BrowserRuntime.runMain` |
| **bb CLI** | `effect/unstable/cli`（Command/Flag/Argument 声明式命令树）· `HttpClient`（REST 调用）· `CliError.UserError`（错误渲染 + 退出码） |

- **bridge 对业务零感知**：扩展在连接时上报自己的 REST 路由表（manifest），
  bridge 只做匹配、参数合并（query < body < path）、转发。加能力不需要改 bridge。
- **扩展端声明式**：每个能力一个模块（`extension/api/<ns>.ts`），路由 + Effect Schema +
  一行 handler。参数类型转换 / 校验 / 未知参数剔除全部由 schema 完成。
- **只监听 127.0.0.1**，无鉴权（本机进程本来就有同等权限）；不碰 cookies / 密码。
- **单文件二进制**：`bb` 用 Bun 编译，运行时不需要 Node；首次调用自动拉起内置 bridge。

## 安装

1. 从 [Releases](https://github.com/ColaHikari-Labs/browser-bridge/releases/latest) 下载对应平台的
   `bb-<os>-<arch>`，改名为 `bb`（Windows 为 `bb.exe`），放进 `PATH`。
2. 下载 `browser-bridge-extension.zip` 并解压。
3. 浏览器加载扩展（一次性）：打开 `edge://extensions`（或 `brave://extensions` /
   `chrome://extensions`）→ 开启「开发人员模式」→「加载解压缩的扩展」→ 选择解压出的目录。

之后 `bb` 首次调用会自动拉起 bridge，无需手动启动。

```bash
bb --version
bb status      # {"ok":true,"extension":true,"routes":46,...}
```

## 使用

```bash
bb status
bb --help                                 # 完整帮助由 CLI 框架自动生成
bb bookmarks tree
bb bookmarks search github
bb bookmarks add https://nodejs.org "Node.js" --parent 5
bb bookmarks mkdir "开发" --parent 1
bb bookmarks move 123 5
bb bookmarks rm 123
bb history ls --max 50
bb tabs ls --active
bb tabs group 3 4 5 --title "调研"
bb downloads ls --state complete --limit 10
```

`bb call` 是逃生口，可直接打任意 REST：

```bash
bb call GET /capabilities
bb call POST /bookmarks/123/move '{"parentId":"5"}'
bb call GET "/history?q=github&maxResults=100"
```

也可以绕过 CLI 直接 curl（bridge 自动拉起后常驻）：

```bash
curl http://127.0.0.1:8790/bookmarks
curl -X POST http://127.0.0.1:8790/bookmarks -d '{"title":"Node","url":"https://nodejs.org"}'
curl -X POST http://127.0.0.1:8790/bookmarks/123/move -d '{"parentId":"5","index":0}'
curl -X DELETE http://127.0.0.1:8790/tabs/42
curl "http://127.0.0.1:8790/history?q=github&maxResults=100"
```

## REST API（46 条路由）

约定：RESTful 优先；非 CRUD 操作用 action 后缀（`/orders/{id}/cancel` 风格）。
`GET /capabilities` 列出扩展当前暴露的全部路由。

| 域 | 路由 |
|---|---|
| **bookmarks** | `GET /bookmarks` · `GET /bookmarks/search?q=` · `GET /bookmarks/{id}` · `GET /bookmarks/{id}/children` · `POST /bookmarks`（无 url=建文件夹） · `PATCH /bookmarks/{id}` · `DELETE /bookmarks/{id}`（文件夹含子项=删整树） · `POST /bookmarks/{id}/move` · `POST /bookmarks/{id}/remove-tree` |
| **history** | `GET /history?q=&startTime=&endTime=&maxResults=` · `GET /history/visits?url=` · `POST /history` · `POST /history/delete-url` · `POST /history/delete-range` · `POST /history/delete-all` |
| **tabs** | `GET /tabs?active=&windowId=&title=&url=` · `GET /tabs/{id}` · `POST /tabs` · `POST /tabs/group` · `POST /tabs/ungroup` · `PATCH /tabs/{id}` · `DELETE /tabs/{id}` · `POST /tabs/{id}/activate` · `/move` · `/reload` · `/discard` |
| **tab-groups** | `GET /tab-groups` · `GET /tab-groups/{id}` · `PATCH /tab-groups/{id}` · `POST /tab-groups/{id}/move` |
| **windows** | `GET /windows?populate=` · `GET /windows/{id}` · `POST /windows` · `PATCH /windows/{id}` · `DELETE /windows/{id}` |
| **topSites** | `GET /top-sites` |
| **downloads** | `GET /downloads?q=&state=&limit=&orderBy=` · `GET /downloads/{id}` · `POST /downloads` · `POST /downloads/{id}/pause` · `/resume` · `/cancel` · `/show` · `/open` · `/remove-file` · `DELETE /downloads/{id}`（仅清列表） |

ID 类型：bookmarks 是字符串（`"5"`），tabs / windows / tabGroups / downloads 是数字。

## 项目结构

```
src/main.ts            统一入口：CLI / --serve-bridge（编译后 CLI 自举 bridge 用）
src/version.ts         版本号读取入口（值来自 package.json，扩展 manifest 构建时盖上同一版本）
src/bridge/            bridge（Effect）
  protocol.ts            线协议 Schema + 类型化错误（TaggedError → HTTP 状态码）
  ExtensionHub.ts        扩展连接管理、RPC 关联（Deferred + timeout）、FindMyWay 动态路由
  http.ts                请求处理：静态端点 + 动态代理 + 错误→状态码映射
  main.ts                Layer 组装 + Layer.launch
src/cli/               bb CLI（effect/unstable/cli）
  client.ts              BridgeClient 服务（自动拉起 bridge、HttpClient、UserError 通道）
  commands.ts            声明式命令树（40+ 子命令）
  main.ts                root 命令 + runMain
extension/             浏览器扩展（TypeScript，esbuild 打包到 dist/）
  api/<ns>.ts            能力模块：routes + Effect Schema + handlers
  api/index.ts           唯一注册点（MODULES）
  background.ts          service worker：RPC 执行器（chrome.* 只在此上下文可用）
  offscreen.ts           Effect 管理的 WS 连接（BrowserSocket + repeat 重连）
```

## 添加新能力（高扩展性）

1. 新建 `extension/api/<ns>.ts`：导出 `namespace`、`routes`（REST 声明）、`handlers`（Effect Schema + 一行调用）
2. `extension/manifest.json` 加对应权限
3. `extension/api/index.ts` 的 `MODULES` 里 import 一次

bridge、CLI 骨架均不需要改动。参考：`extension/api/top-sites.ts`（最小示例）、`extension/api/bookmarks.ts`（完整示例）。

Schema 风格约定：**校验/强制转换交给 Schema**（string→number、剔未知键、枚举）；
**有损的字段重塑放 handler**（`q/query → text` 这类不可逆映射不套 `decodeTo` 双向转换）。

## 配置

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `BB_HTTP_PORT` | 8790 | REST 端口（Effect `Config` 读取） |
| `BB_WS_PORT` | 8789 | 扩展 WebSocket 端口（改了要同步改 `extension/offscreen.ts` 里的 `WS_URL`） |
| `BB_RPC_TIMEOUT` | 20000 | RPC 超时 ms |

## 开发

需要 Node.js **≥ 23.6**（原生跑 TypeScript，推荐 24+）和 [Bun](https://bun.sh)（编二进制）。

```bash
npm install
npm run typecheck     # tsc --noEmit（bridge + CLI + 扩展全量类型检查）
npm run build         # esbuild 打包扩展到 dist/（或 npm run watch 开发模式）
npm run build:binary  # bun build --compile → dist-bin/bb
node bb.mjs status    # 源码模式直跑，无需先编译
```

## 发布

推 `v*` tag 触发 `.github/workflows/release.yml`：矩阵编译
darwin-arm64 / darwin-x64 / linux-x64 / linux-arm64 / windows-x64 五个平台的 `bb`，
打包扩展 zip（版本号在构建时从 `package.json` 盖进 manifest），校验 tag 与 `package.json` 一致，
再对全部资产（含扩展 zip）生成 `SHA256SUMS.txt` 后发 Release。

```bash
npm version 0.3.1 --no-git-tag-version   # 唯一需要改版本号的地方
git commit -am "chore: bump version to 0.3.1"
git tag v0.3.1 && git push origin main v0.3.1
```

## 排障

- `extension: false` → 浏览器没开，或扩展没加载（重新加载解压出来的扩展目录）
- 改了扩展代码 → `npm run build` 后在扩展页点「重新加载」
- bridge 端口占用 → `BB_HTTP_PORT=8791 bb status`
- `404 no route` → `bb routes` 看扩展实际暴露了什么，可能是路径打错
