# dsh-auto-installer

模型调用了不存在的工具（`UNKNOWN_TOOL`）时，自动去开源社区目录查找提供该工具的 DSH 插件并安装；装完由宿主的 HMR 自动重载（配合已装的 `dsh-unlag` 启用的 hmr 服务），**对话不中断**。

## 它解决什么

DSH 生态里已有「市场」（`dshmarket`）、「安装器」（宿主内置 `plugin_manager` / `@deepseek-ai/dsh-plugin-manager`）、「热重载」（`dsh-unlag`）三块现成能力，但缺一层「**检测到能力缺口 → 自动触发安装**」的编排。本插件补上这最后一环：

```
模型调用不存在的工具
  → tools/result 事件抓到 result.error.info.code === 'UNKNOWN_TOOL'
  → 用工具名在社区目录（awesome-dsh-plugin / dsh-plugin-catalog）召回匹配插件
  → （多候选时）用当前模型挑一个
  → ctx.approval.request 走 DSH 原生审批（每个插件确认一次）
  → pluginManager.installBundle 安装（自带版本兼容预检 + 构建脚本白名单）
  → HMR 热重载，工具立即可用，对话继续
```

## 安全模型（默认保守）

| 配置项 | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `false` | 总开关。必须显式打开才会监听 UNKNOWN_TOOL。 |
| `autoInstall` | `true` | 是否抓到缺失工具后自动安装（关闭则只提示，用 `dsh_auto_install` 手动装）。 |
| `requireApproval` | `true` | 每次安装前走 DSH 原生审批（`ctx.approval.request`），只有 `allowed-once` 才装。 |
| `region` | `china` | 目录/镜像区域；china 走 npmmirror 镜像。 |
| `maxCandidates` | `5` | 召回候选上限。 |
| `allowlist` / `denylist` | 空 | 逗号/换行分隔的插件名或 npm 名白/黑名单。 |

**只安装「从 curated 目录匹配到的插件」，绝不安装模型任意 spec。** 安装目标来自目录条目的 `npm` / `install` / `github:owner/repo` 字段，不是模型给什么就装什么。

## 依赖

- **宿主内置服务**（无需另装）：`pluginManager`（安装）、`approval`（审批）、`llm` + `agentDefaultModel`（多候选挑选，可选）。
- **推荐**：`dsh-unlag`（已装则自带 hmr 服务，安装后热重载、不打断对话；否则 `installBundle` 返回 `restart-required` 需重启 profile）。

## 目录源

按序尝试，任一成功即停：

1. `config.catalogUrl`（若配置）
2. `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`
3. `https://awesome-dsh-plugin.com/plugins.json`
4. 本地缓存 `~/.dsh/dsh-market/catalog-served/v1/*.json`（dshmarket 已拉取的副本）

目录条目无「提供的工具名」字段，靠 name / npm / keywords / category / description 做关键词召回打分；多候选时用当前模型挑选。

## 工具：`dsh_auto_install`

手动触发 / 精确安装：

- `toolName`（必填）：缺失的工具名。
- `plugin`（可选）：精确指定插件名或 npm 名，跳过搜索直接安装。
- `install`（默认 true）：false 则只搜索不安装。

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

> 本会话无 `plugin_manager` / `cordis_inspect_*` 工具，且审批已禁用，无法在本会话内直接安装验证；以上为源码 + 安装说明，需在桌面端插件面板或 CLI 完成安装。

## 文件结构

```
dsh-auto-installer/
├── package.json         # bundle manifest（dsh.bundle.patch → cordis.patch.yml）
├── cordis.patch.yml     # insert 行（只声明插件条目；默认值在 Config schema 里）
├── index.js             # 插件入口：监听 tools/result + 注册 dsh_auto_install 工具
├── lib/
│   ├── util.js          # 安全读宿主对象/服务的辅助函数
│   ├── config.js        # Config schema + 常量
│   ├── catalog.js       # 目录加载与解析（jsDelivr / awesome-dsh-plugin / 本地缓存）
│   ├── match.js         # 工具名 → 插件召回打分 + 安装目标解析
│   ├── llm.js           # 多候选时用当前模型挑选
│   ├── install.js       # 缺工具自动处理 + 安装（审批 + pluginManager.installBundle）
│   └── notify.js        # 注入 <system-reminder> 通知模型
├── locale/en.json       # 显示元数据（英文）
├── locale/zh.json       # 显示元数据（中文）
└── icon.svg             # 图标
```

## 已知边界

- 目录无「工具名→插件」的显式映射，召回是启发式 + 模型挑选；工具名与插件描述差异大时可能找不到或选错。找不到时只提示、不装。
- `enabled` 默认关，是刻意的：自动装插件等于让宿主在会话外以宿主权限加载代码，必须由用户显式同意。
- 若未装 `dsh-unlag`（或其它提供 `hmr` 服务的插件），安装结果为 `restart-required`，需重启 profile 才生效。
