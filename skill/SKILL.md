---
name: browser-bridge
description: Manage the user's running Chromium browser (Edge/Brave/Chrome) from the `bb` CLI and its local REST bridge — bookmarks/favorites CRUD (tree/search/add/rename/move/delete/dedupe), history search & cleanup, tab & tab-group management, window control, top sites, and downloads. Use this whenever the user wants to organize, clean, query, deduplicate, or otherwise govern their browser's 书签/收藏夹/历史记录/标签页/标签组/窗口/下载项, tidy browser state, or asks anything about what's bookmarked/open/downloaded in the browser — even if they don't name the tool.
---

# Browser Bridge — 用 `bb` 治理正在运行的浏览器

`bb` 是单个可执行文件，已包含 bridge。每次命令执行：

1. 通过 HTTP 调 `127.0.0.1:8790` 上的本地 bridge；
2. bridge 不在就自动在后台拉起；
3. bridge 把请求转给浏览器扩展，扩展调 `chrome.*` API。

只要求两件事：`bb` 在 `PATH` 中；浏览器在运行且已加载扩展。

## 第一步：永远先跑健康检查

```bash
bb status
```

- `{"ok":true,"extension":true,"routes":46}` → 直接干活
- `extension:false` → 浏览器没开或扩展未加载：提示用户打开浏览器 / 重新加载扩展，不要反复重试
- `routes:0` → 扩展刚连上还没上报路由表，等 1 秒再查一次
- 命令失败时退出码为 1，`ERROR` 行就是原因（HTTP 状态码 + 扩展返回的错误文本）

## 命令参考

所有成功结果都是 JSON（`bookmarks tree` 是便于阅读的缩进文本）。

### 全局

```bash
bb status                        # bridge + 扩展健康状态
bb routes                        # 扩展当前暴露的 REST 路由表
bb call <METHOD> <path> [json]   # 逃生口：直接打任意路由
```

### 书签

```bash
bb bookmarks tree                              # 整棵树（缩进文本，含 id）
bb bookmarks search <q>                        # 按标题/URL 搜
bb bookmarks get <id>                          # 单个节点
bb bookmarks children <id>                     # 文件夹直接子项
bb bookmarks add <url> [title] [--parent <id>] # 加书签
bb bookmarks mkdir <title> [--parent <id>]     # 建文件夹
bb bookmarks rename <id> <title...>            # 改名（多个词自动拼空格）
bb bookmarks move <id> <parentId> [--index N]  # 移动；移到文件夹即改父级
bb bookmarks rm <id>                           # 删除（文件夹=整棵子树）
```

### 历史

```bash
bb history ls [q] [--max N] [--start ts] [--end ts]
bb history visits <url>                       # 某 URL 的访问记录
bb history add <url>
bb history rm-url <url>                       # 删单条
bb history rm-range <startTs> <endTs>         # 删时间段
bb history rm-all                             # 清空全部
```

### 标签页 / 标签组 / 窗口

```bash
bb tabs ls [--window N] [--active] [--title t] [--url u]
bb tabs open <url>
bb tabs close <id> [<id>...]
bb tabs activate <id>
bb tabs reload <id>
bb tabs move <id> [--window N] [--index N]
bb tabs group <id> [<id>...] [--title t] [--color c]   # 新建组并归入
bb tabs ungroup <id> [<id>...]

bb tab-groups ls
bb tab-groups rename <id> <title...>
bb tab-groups move <id> [--window N] [--index N]

bb windows ls [--tabs]
bb windows focus <id>
bb windows open [url]
bb windows close <id>
```

### 常用站点 / 下载

```bash
bb top-sites

bb downloads ls [q] [--state complete|in_progress|interrupted] [--limit N]
bb downloads get <id>
bb downloads start <url> [--filename name]
bb downloads pause|resume|cancel|show|open <id>   # show=打开所在文件夹，open=打开文件
bb downloads rm <id>        # 清列表条目，文件保留
bb downloads rm-file <id>   # 删磁盘文件
```

## 数据语义

- **ID 类型**：bookmarks 是字符串（`"5"`），tabs / windows / tabGroups / downloads 是数字。
  传错时扩展的 schema 会尝试转换，但引用时别混。
- **bookmark 节点**：`{id, title, url?, dateAdded, index, parentId, children?}`；有 `children` 即文件夹。
- **书签根**：`bb bookmarks tree` 的最外层是根，子项里 `bookmark_bar`(通常 id "1") /
  `other`("2") / `synced`("3")。找 `--parent` 目标时先看 `tree` 或 `children`。
- **`bookmarks rm <文件夹>` 递归删整棵子树**；`bookmarks move` 对文件夹同样整体搬走。
- **`tabs group` 不传 `groupId` 就新建组**，可带 `--title` / `--color` 一步到位。
- 删除类操作的结果是 `{}` 或 `null`，`ok` 以退出码为准。

## 逃生口：任何能力都能直接打 REST

```bash
bb routes                                   # 看全部 46 条路由的 method/path
bb call GET "/history?q=github&maxResults=50"
bb call POST /bookmarks/123/move '{"parentId":"5"}'
bb call POST /tabs/group '{"tabIds":"3,4","title":"调研"}'
```

约定：RESTful 优先，非 CRUD 用 action 后缀（`/downloads/{id}/remove-file`、
`/history/delete-all`）。参数合并优先级 path > body > query；重复 query key 会收集成数组。
CLI 没有封装的路由，用 `bb call` 或 `curl http://127.0.0.1:8790/...` 即可。

## 破坏性操作 — 执行前必须向用户确认

`history rm-all`（清空全部历史）· `history rm-range` · `bookmarks rm`（文件夹=整树）·
`downloads rm-file`（删磁盘文件）· `windows close`（连带其所有标签页）· `tabs close`（批量）。

整理类任务（去重、归类、清理失效链接）先把将删除/移动的条目列给用户过目，确认后再执行；
批量操作先跑一次 dry-run 式的 `ls`/`search` 统计数量。

## 错误 → 动作

| 现象 | 动作 |
|---|---|
| `extension: false` / `extension not connected` | 让用户打开浏览器并加载扩展；不要循环重试 |
| `[404] no route` | 路径写错或扩展版本旧：`bb routes` 对照实际路由 |
| `bridge failed to start` | 端口被别的程序占用：告诉用户，别反复拉起 |
| `[500] ...` | 扩展侧 chrome.* 报错，错误文本会原样返回（如无权限、id 不存在） |
| 命令卡住超过 20s | RPC 超时，浏览器/扩展可能挂了：先 `bb status` |

## 典型任务

```bash
# 书签去重：搜出候选 → 对比 url → 逐条 rm
bb bookmarks search github
bb bookmarks tree

# 清理一段时间的历史（先给用户看数量）
bb history ls --start 1750000000000 --end 1752600000000 --max 50

# 把调研标签页收进一个组
bb tabs ls --window 1
bb tabs group 3 4 5 --title "调研" --color blue
```
