# dsh-auto-installer

让 AI 能**主动**从开源社区目录搜索并安装 DSH 插件：调用 `dsh_auto_install`，用自然语言描述想要的能力（如「网页搜索」「读 PDF」「语音转文字」「定时任务」），或直接给工具名/插件名，先拿候选、选定后安装；装完直接调宿主的 HMR 服务（`hmr.reconcileProfile`，与 `dsh-unlag` 同一套机制）把新插件加载进来，**无需重启应用、对话不中断**。AI 也可以主动调用 `dsh_auto_reload` 触发热重载。作为兜底，模型调用了不存在的工具（`UNKNOWN_TOOL`）时仍会自动查找并安装。

## 它解决什么

DSH 生态里已有「市场」（`dshmarket`）、「安装器」（宿主内置 `plugin_manager` / `@deepseek-ai/dsh-plugin-manager`）、「热重载」（`dsh-unlag`）三块现成能力，但缺一层「**AI 发现能力缺口 → 自己搜索、挑选并触发安装**」的编排。本插件补上这最后一环：

```
AI 判断需要某个当前没有的能力（或用户说「装个能…的插件」）
  → 主动调用 dsh_auto_install({ query: "网页搜索" })
  → 在社区目录（awesome-dsh-plugin / dsh-plugin-catalog）里按 name / npm / 中英文描述 / 分类召回候选
  → AI 从候选里挑出最合适的，再调用 dsh_auto_install({ plugin: "候选的 name 或 npm" }) 安装
  → requireApproval=true 时按会话审批策略处理：ask 走 ctx.approval.request 原生审批（每个插件确认一次）；never（完全权限等）直接放行
  → pluginManager.installBundle 安装（自带版本兼容预检 + 构建脚本白名单）
  → hmr.reconcileProfile 热重载，工具立即可用，对话继续
```

兜底：如果 AI 没想到主动调用、直接调了一个不存在的工具，`tools/result` 事件里的 `UNKNOWN_TOOL` 仍会触发自动查找并安装（受 `autoInstall` 开关控制，多候选时用当前模型挑一个）。

## 安全模型（默认保守）

| 配置项 | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `false` | 总开关。必须显式打开，AI 才能调用 `dsh_auto_install` / `dsh_auto_reload`，也才会监听 UNKNOWN_TOOL 并自动安装。 |
| `autoInstall` | `true` | 兜底：抓到缺失工具后是否自动安装（关闭则只提示；不影响 AI 主动调用 `dsh_auto_install`）。 |
| `requireApproval` | `true` | 安装前按会话审批策略走 DSH 原生审批：`ask` 时弹窗、只有 `allowed-once` 才装；`never`（完全权限等）时不弹窗直接放行；其它结果（拒绝 / 取消 / 无审批通道）不安装并回报原因。关闭后任何策略下都直接安装。 |
| `hotReload` | `true` | 安装后（或安装结果为 `restart-required` 时）自动调宿主 `hmr` 服务热重载插件；关闭则只安装、等下次重启生效。`dsh_auto_reload` 工具同样受它约束。 |
| `installDependencies` | `true` | 安装（或再次请求安装已装插件）时自动补齐依赖：npm 依赖由宿主 pnpm 安装；`ffmpeg` / `ffprobe` 等系统工具缺失时自动下载官方预编译二进制到 `~/.dsh/dsh-auto-installer/deps/bin` 并加入进程 PATH，随后再热重载一次。关闭则不动依赖。 |
| `region` | `china` | 目录/镜像区域；china 走 npmmirror 镜像。 |
| `catalogUrl` | 空 | 自定义在线目录 JSON（`sourceType=default` 时优先于内置在线链）。 |
| `sourceType` | `default` | 插件目录来源：`default` 在线社区目录（现状）、`github` GitHub 仓库/文件夹、`local` 本地文件夹。 |
| `githubSource` | 空 | `sourceType=github` 时的来源，支持 `owner/repo`、`https://github.com/owner/repo`、`.../tree/<分支>/<子目录>`、`.../blob/<分支>/<文件>.json` 或直接 JSON URL。 |
| `localPath` | 空 | `sourceType=local` 时的本地文件夹（绝对路径，支持 `~`）。文件夹里放目录 JSON（`index.json` / `plugins.json` / `catalog.json`），或直接放 DSH 插件包（含 `package.json` 且声明 `dsh.bundle` / `dsh.client`）。 |
| `maxCandidates` | `5` | 召回候选上限。 |
| `allowlist` / `denylist` | 空 | 逗号/换行分隔的插件名或 npm 名白/黑名单。 |

**只安装「从 curated 目录匹配到的插件」，绝不安装模型任意 spec。** 安装目标来自目录条目的 `npm` / `install` / `github:owner/repo` 字段，不是模型给什么就装什么。

### 审批策略兼容（任何会话策略都能装）

`requireApproval=true` 时，安装闸门会先读取 `ctx.approval.effectivePolicy(session)`（旧宿主回退 `overrideOf` / `config.policy`），再决定怎么走：

| 会话审批策略 | 行为 |
| --- | --- |
| `ask`（询问，宿主默认；多数预设 / 自定义） | 调 `approval.request` 弹原生审批卡片，`allowed-once` 放行；`rejected`（用户拒绝）、`cancelled`（取消 / 超时）、`unavailable`（没有可用审批通道，如界面未连接）均不安装并回报原因。 |
| `never`（从不询问，「完全权限」预设） | 宿主对任何 `approval.request` 都会确定性返回 `rejected`；插件识别到该策略后不再发起注定被拒的审批，直接安装（等同于该策略本身的一次性完全授权）。想每次都必须人工确认，请把会话切到「询问」策略。 |
| 无 `approval` 服务（老宿主） | 记录一条 `warn` 日志后放行（此时无法强制审批）。 |

审批发起异常（例如不在打开的 turn 内、缺少关联会话）会以 `{status:'approval-error'|'rejected', outcome, message}` 返回并注入说明，不会让安装流程抛错；调用未携带 `signal` 时用 10 分钟超时兜底。

## 依赖

- **宿主内置服务**（无需另装）：`pluginManager`（安装）、`approval`（审批）、`llm` + `agentDefaultModel`（多候选挑选，可选）。
- **热重载**：宿主内置 `hmr` 服务（`@deepseek-ai/dsh-hmr`，装了 `dsh-unlag` 时同源，两者共用 `hmr.reconcileProfile`）。`installBundle` 返回 `restart-required` 时本插件会自动调它并把结果改写为 `applied`；若当前宿主没有提供 `hmr` 服务，则保留 `restart-required` 并在通知里说明需重启。
- **被安装插件的依赖**（`installDependencies`，默认开）：
  - **npm 依赖**：registry / git 来源的插件由宿主 `pluginManager.installBundle` 走 `pnpm add`，插件 `package.json` 的 `dependencies` / `optionalDependencies` 会被一并装进 profile 的 `node_modules`。本地路径（`link:`）来源的插件，pnpm 只做链接、不会安装它自己的 `dependencies`——这类插件应把宿主提供的包声明为 `peerDependencies`，或在其目录自行执行 `npm install` / `pnpm install`。
  - **系统工具二进制**：`lib/deps.js` 在安装成功后检测插件需要的可执行文件（内置登记 `dsh-media-tools` → `ffmpeg` + `ffprobe`；插件也可在自身 `package.json` 里声明 `dsh.systemDependencies: ["ffmpeg", ...]`）。PATH 里已有就复用；缺失时从 npm registry（按 `region` 选 npmmirror / 官方源）下载官方预编译包（`@ffmpeg-installer/win32-x64`、`@ffprobe-installer/win32-x64` 等），**只解包其中的可执行文件**（不执行包内脚本，不做 npm install）到 `~/.dsh/dsh-auto-installer/deps/bin`，校验 `-version` 后加入当前进程 PATH，并再热重载一次让插件按新 PATH 重新初始化。插件每次启动时也会把该目录补回 PATH。
  - 补齐结果写在安装返回的 `dependencies` 字段（`{status:'ready'|'partial'|'failed', plugin, tools:[{command, ok, path?, installed?, existing?, error?}], binDir}`），并注入到通知文本；依赖补齐失败不会回滚已安装的插件。
  - 平台限制：自动下载仅覆盖已登记的 `win32-x64` / `linux-x64` 预编译包；其它平台或未知命令会在 `dependencies.tools[].error` 里明确说明，需手动安装并确保其在 PATH 中。

## 目录源

### 设置页「插件来源与安全」

本插件提供一个设置页（设置 → 插件来源与安全），里面包含三块：**插件来源**、**安全**、**热重载**，保存即写入本插件 Config（无需重启）：

- **默认（在线社区目录）**：保持原来的在线目录链（见下）。
- **GitHub**：填 GitHub 仓库 / 子目录 / 单个目录 JSON 的地址。
- **本地文件夹**：填本地文件夹路径（老宿主用文本框；宿主提供目录选择器时可点「浏览」）。
- **安全**：总开关 `enabled`、安装前审批 `requireApproval`（跟随会话审批策略：`ask` 弹窗确认 / `never` 直接放行）、自动安装 `autoInstall`、插件白名单 `allowlist` / 黑名单 `denylist`、镜像区域 `region`（china / global）、召回候选上限 `maxCandidates`。
- **热重载**：`hotReload` 开关（开启时安装完成自动热重载，AI 也可调用 `dsh_auto_reload` 主动热重载）；以及 `installDependencies` 开关（安装时自动补齐被安装插件的 npm 与系统工具依赖，见上）。

配置写入本插件自己的 Config（`sourceType` / `githubSource` / `localPath` / `enabled` / `requireApproval` / `autoInstall` / `allowlist` / `denylist` / `region` / `maxCandidates` / `hotReload` / `installDependencies`），与 profile 的 `cordis.patch.yml` 中配置等价。设置页由客户端入口 `client.js` 提供，宿主启动时加载 `dsh.client`；新增/首次启用后需重启一次应用才会出现该页。

### 默认来源（`sourceType=default`）

按序尝试，任一成功即停：

1. `config.catalogUrl`（若配置）
2. `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`
3. `https://awesome-dsh-plugin.com/plugins.json`
4. 本地缓存 `~/.dsh/dsh-market/catalog-served/v1/*.json`（dshmarket 已拉取的副本）

### GitHub 来源（`sourceType=github`）

依次尝试 jsDelivr（`cdn.jsdelivr.net/gh/<owner>/<repo>@<branch>/...`）与 `raw.githubusercontent.com`，分支默认 `main` 再 `master`；按 `index.json` → `plugins.json` → `catalog.json` → `package.json` 查找。仓库本身就是一个 DSH 插件包时，会生成一条 `github:owner/repo` 安装目标。

### 本地文件夹来源（`sourceType=local`）

1. 读取文件夹里的目录 JSON（`index.json` / `plugins.json` / `catalog.json` / `dsh-catalog.json` 或其它根目录 `*.json`）；条目里的相对 `localPath` / `path` 会解析成绝对路径，未写路径时若存在同名插件子目录则自动指向它。
2. 文件夹本身就是 DSH 插件包（`package.json` 里声明了 `dsh.bundle` / `dsh.client`）。
3. 递归两层扫描子文件夹里的 DSH 插件包。

本地条目安装时用绝对路径作为 spec（宿主 `installBundle` 接受本地路径）；目录 JSON 文件允许 UTF-8 BOM。

目录条目无「提供的工具名」字段，靠 name / npm / keywords / category / 中英文 description 做关键词召回打分，并带常见能力词的中英文概念扩展（见下节）。UNKNOWN_TOOL 兜底路径多候选时用当前模型挑选；AI 主动调用时由 AI 自己从候选中选。

## 工具：`dsh_auto_install`

AI 主动搜索 / 安装插件用的工具（`enabled=true` 时可用）：

- `query`（推荐）：想要的能力或想找的插件，自然语言即可，例如 `网页搜索`、`读 PDF`、`语音转文字`、`定时任务`；也可以直接写工具名（`web_search`）或插件名。**只传 query 时只会搜索、返回候选，不安装。**
- `plugin`（可选）：候选里的 `name` 或 `npm` 包名；提供后跳过搜索，直接安装该插件（默认安装；配合 `install=false` 只返回该插件的条目信息）。
- `install`（可选，仅配合 `plugin`）：传了 `plugin` 时默认 `true`（安装该插件）；`plugin` + `install=false` 只返回该插件的条目信息。只传 `query` 时该参数被忽略——**仅凭搜索词不会安装任何插件**，避免装错成排序第一但并非想要的那个。
- `toolName`（可选，兼容旧调用）：缺失的工具名，等价于 `query`。

返回的 `status`：`found`（带 `candidates` 候选列表和下一步提示 `hint`）、`not-found`、`invalid-args`、`disabled`、`not-in-catalog`、`installed`、`already-installed`、`rejected` 等。安装类结果带上 `plugin`、`spec`；安装完成后（结果 `applied` / `restart-required` / `overridden`）还会带上 `hotReload` 字段（`{status:'done'|'restart-required'|'unavailable'|'failed', message}`，`restart-required` 时自动尝试热重载），并按 `installDependencies` 补齐依赖、在返回里带上 `dependencies` 字段（见「依赖」）。

典型调用：

```js
// 1) 先搜：自然语言需求 → 候选
dsh_auto_install({ query: "网页搜索" })
// 2) 再装：把选中的候选 name（或 npm）作为 plugin 传入
dsh_auto_install({ plugin: "dsh-web-search" })
```

为什么不做「query + install=true 直接装第一名」：实测搜 `dshmarket` 时，排第一的是另一个名字相近的第三方插件管理器，而不是 `dshmarket` 本身；让 AI 先看候选再按 `plugin` 安装，才不会装错。

召回说明：目录条目没有结构化的「提供哪些工具」字段，本工具对 name / npm / 中英文描述 / 分类做关键词打分，并带常见能力词的中英文概念扩展（如「语音转文字」→ whisper / transcri / speech / stt，「主题」→ theme / skin / appearance，「下载视频」→ video / download）。所以 `query` 尽量写清**能力关键词**；候选不理想时换更通用的词再搜，或直接给插件名。

## 工具：`dsh_auto_reload`

让 AI 主动触发热重载，参数为空；底层调用宿主 `hmr.reconcileProfile()`（和设置页里 dsh-unlag 的「刷新」同源），不会重开页面、不打断对话。

返回 `status`：

- `done`：已热重载，无需重启。
- `restart-required`：热重载完成，但仍有插件（`pending` / `reason`）必须重启应用才生效。
- `disabled`：本插件 `enabled=false` 或 `hotReload=false`。
- `unavailable`：宿主未提供 `hmr` 服务。
- `failed`：热重载抛错（`error` 为原因）。

典型用法：手动从市场安装了插件、或改了某个插件配置后，对 AI 说「热重载一下插件」即可。

## 安装本插件

### 方式 A：应用内（推荐，桌面端）

1. 应用内「插件 → 添加插件」。
2. 输入本目录的绝对路径：
   `C:\Users\39348\Documents\111\dsh-auto-installer`
   （宿主 `plugin_manager` 的 `install_bundle` 接受绝对本地目录，会走 `link:` 安装）
3. 装完在插件设置里把 `enabled` 打开（默认关，这是安全设计）。

### 方式 B：CLI

```bash
dsh plugin --profile desktop add "C:\Users\39348\Documents\111\dsh-auto-installer"
```

或先发布到 npm，再 `dsh plugin --profile desktop add dsh-auto-installer`。

## 文件结构

```
dsh-auto-installer/
├── package.json         # bundle manifest（dsh.bundle.patch → cordis.patch.yml）
├── cordis.patch.yml     # insert 行（只声明插件条目；默认值在 Config schema 里）
├── index.js             # 插件入口：注册 dsh_auto_install / dsh_auto_reload 工具 + 监听 tools/result（UNKNOWN_TOOL 兜底）
├── client.js            # 客户端入口：设置页「插件来源与安全」（来源 / 安全 / 热重载三块）
├── lib/
│   ├── util.js          # 安全读宿主对象/服务的辅助函数
│   ├── config.js        # Config schema + 常量
│   ├── catalog.js       # 目录加载与解析（默认在线链 / GitHub / 本地文件夹）
│   ├── match.js         # 工具名/自然语言 → 插件召回打分（中文 bigram + 概念扩展）+ 安装目标解析
│   ├── llm.js           # UNKNOWN_TOOL 兜底路径多候选时用当前模型挑选
│   ├── install.js       # 安装流程（审批 + pluginManager.installBundle + 自动热重载）+ UNKNOWN_TOOL 兜底处理
│   ├── reload.js        # 热重载：调宿主 hmr.reconcileProfile / runExclusive（dsh_auto_reload 的实现）
│   ├── deps.js          # 安装后依赖补齐：检测系统工具、下载预编译二进制、维护 PATH
│   └── notify.js        # 注入 <system-reminder> 通知模型
├── locale/en.json       # 显示元数据（英文）
├── locale/zh.json       # 显示元数据（中文）
└── icon.svg             # 图标
```

## 已知边界

- 目录无「工具名→插件」的显式映射，召回是关键词启发式（含中英文概念扩展）；自然语言需求与插件描述用词差异大时可能找不到或排序不理想。这时换更通用的关键词再搜，或直接给插件名（`plugin`）。找不到时只提示、不装。
- `enabled` 默认关，是刻意的：自动装插件等于让宿主在会话外以宿主权限加载代码，必须由用户显式同意。
- 热重载依赖宿主 `hmr` 服务（`@deepseek-ai/dsh-hmr` / `dsh-unlag` 提供）。若该服务不存在，安装结果保持 `restart-required`，`dsh_auto_reload` 返回 `unavailable`，需重启应用才生效。
- `hotReload=false` 时不会自动重载，`dsh_auto_reload` 也返回 `disabled`；可用设置页或 profile 配置重新打开。
