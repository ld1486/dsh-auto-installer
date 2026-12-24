/**
 * dsh-auto-installer — 让 AI 能主动从开源社区目录（awesome-dsh-plugin / dsh-plugin-catalog）
 * 搜索并安装 DSH 插件：暴露 `dsh_auto_install` 工具，接受自然语言需求（query）、工具名
 * （toolName，兼容旧调用）或精确插件名（plugin）。装完由 pluginManager 的 HMR 自动重载
 * （沿 dsh-hmr / dsh-unlag 使用的同一个 hmr 服务），对话不中断。
 * 另外暴露 `dsh_auto_reload` 工具，AI 可在改完插件后主动热重载，无需用户按刷新。
 * 作为兜底，也保留对 `tools/result` 中 UNKNOWN_TOOL 的监听（enabled + autoInstall 时可自动装）。
 *
 * 安全模型：
 *   - `enabled` 默认 false（总开关，须用户在插件设置里打开）。
 *   - 安装走宿主 pluginManager.installBundle；为不绕过安全闸，安装前先调
 *     ctx.approval.request 走 DSH 原生审批（`requireApproval` 默认 true）。
 *   - 只安装「从 curated 目录匹配到的插件」，绝不安装模型任意 spec。
 *
 * 参考实现（已读源码）：
 *   - dshmarket/lib/index.js、find-plugin.js（目录搜索 + LLM 挑选 + config 读取）
 *   - dsh-unlag/index.js（服务安全读 + 热重载）
 *   - dsh-remote/lib/main.js（tools/result 观察 + inbox 注入）
 *   - @deepseek-ai/dsh-tools（tools/result 事件、UNKNOWN_TOOL 判定）
 *   - @deepseek-ai/dsh-plugin-manager（pluginManager.installBundle）
 */
import { defineTool } from '@deepseek-ai/dsh-tools';
import { bool, valueOf, log } from './lib/util.js';
import { Config } from './lib/config.js';
import { resolveCandidates, lookupByName, installByName, onToolResult } from './lib/install.js';
import { summarizeEntry } from './lib/match.js';
import { reloadByTool } from './lib/reload.js';
import { ensureDepsOnPath } from './lib/deps.js';

export const name = 'dsh-auto-installer';
export { Config };

export function apply(ctx, config) {
  config = config || {};
  // 之前安装过的系统工具依赖（如 ffmpeg / ffprobe）在进程重启后也要能被插件找到。
  try { ensureDepsOnPath(); } catch {}
  ctx.inject(['tools'], (sctx) => {
    // 1) 观察最终工具结果，抓 UNKNOWN_TOOL
    sctx.effect(() => sctx.on('tools/result', (exec, result) => {
      try { onToolResult(ctx, config, exec, result); } catch (e) { log(ctx, 'warn', `listener error: ${e?.message ?? e}`); }
    }), 'dsh-auto-installer: tools/result');

    // 2) AI 主动搜索/安装工具 + 热重载工具（每个工具独立 try，互不影响）
    sctx.effect(() => {
      const disposers = [];
      try {
        disposers.push(sctx.tools.register(defineTool({
        name: 'dsh_auto_install',
        description:
          '从开源社区插件目录（awesome-dsh-plugin）搜索并安装 DSH 插件。' +
          '当用户想安装/添加/找一个插件，或想获得某个当前没有的能力（例如网页搜索、读 PDF、语音转文字、截图、翻译、记忆、主题），或当前工具无法完成任务时，' +
          '主动调用本工具，不要等 UNKNOWN_TOOL。' +
          '用法：先只传 query（自然语言描述需求，也可以写工具名或插件名）搜索候选；从候选中选定后，把它的 name 或 npm 作为 plugin 传入即可安装。' +
          'query 只用于搜索，不会仅凭搜索词自动安装；安装必须用 plugin 明确指定目录里的插件。' +
          '安装前按会话审批策略请求用户确认；安装后自动补齐插件依赖（npm 依赖由 pnpm 安装；ffmpeg/ffprobe 等系统工具自动下载预编译二进制并加入 PATH，受 installDependencies 开关控制），' +
          '并自动热重载（受 hotReload 开关控制），无需重启 DSH。',
        parameters: {
          query: { type: 'string', description: '你需要的能力或想找的插件，用自然语言描述即可（如「网页搜索」「读 PDF」「语音转文字」「定时任务」），也可以直接写工具名（如 web_search）或插件名。默认只搜索并返回候选，不安装。' },
          plugin: { type: 'string', description: '可选：候选列表里的插件名（name）或 npm 包名；提供后会跳过搜索，直接安装该插件（默认安装；传 install=false 则只返回该插件的条目信息）。' },
          install: { type: 'boolean', description: '可选，仅配合 plugin 使用：传了 plugin 时默认 true（安装该插件）；传 false 只返回该插件的条目信息。只传 query/toolName 时本参数被忽略（只搜索并返回候选，不会安装）。' },
          toolName: { type: 'string', description: '兼容旧调用：缺失的工具名（例如 web_search、unlag_refresh），等价于 query。' },
        },
        output: {
          schema: { type: 'object', additionalProperties: true },
          render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
        },
        async execute(args, exec) {
          const value = await runTool(ctx, config, args, exec);
          // 宿主输出校验要求 lossless JSON：去掉 undefined 字段并做一次深拷贝
          return JSON.parse(JSON.stringify(value ?? null));
        },
        })));
      } catch (e) { log(ctx, 'warn', `register dsh_auto_install failed: ${e?.message ?? e}`); }
      try {
        disposers.push(sctx.tools.register(defineTool({
          name: 'dsh_auto_reload',
          description:
            '让 DSH 立即热重载插件配置变更（安装/升级/启用/禁用插件后生效），不重启应用、不重开页面、不打断当前对话。' +
            '底层调用宿主 hmr.reconcileProfile，与 dsh-unlag 的手动刷新同源；受本插件 enabled 与 hotReload 开关约束。',
          parameters: {},
          output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
          },
          async execute() {
            let value;
            try { value = await reloadByTool(ctx, config); }
            catch (e) { value = { status: 'failed', error: String(e?.message ?? e) }; }
            return JSON.parse(JSON.stringify(value ?? null));
          },
        })));
      } catch (e) { log(ctx, 'warn', `register dsh_auto_reload failed: ${e?.message ?? e}`); }
      return () => { for (const dispose of disposers) { try { dispose?.(); } catch {} } };
    }, 'dsh-auto-installer: dsh_auto_install + dsh_auto_reload tools');
  });
}

async function runTool(ctx, config, args, exec) {
  if (!bool(valueOf(config.enabled), false)) {
    return { status: 'disabled', message: 'dsh-auto-installer 未启用（enabled=false）。请在插件设置里打开。' };
  }
  const query = (typeof args.query === 'string' && args.query.trim())
    || (typeof args.toolName === 'string' && args.toolName.trim())
    || '';
  const plugin = typeof args.plugin === 'string' ? args.plugin.trim() : '';
  const installOpt = args.install === undefined || args.install === null ? undefined : bool(args.install, false);

  if (plugin) {
    if (installOpt === false) {
      const entry = await lookupByName(ctx, config, plugin);
      if (!entry) return { status: 'not-in-catalog', plugin, message: `"${plugin}" 不在社区目录中，已拒绝安装。` };
      return { status: 'found', ...(query ? { query } : {}), plugin: entry.name, candidates: [summarizeEntry(entry)] };
    }
    return await installByName(ctx, config, plugin, query, exec);
  }

  if (!query) {
    return { status: 'invalid-args', message: '请提供 query（描述需要的能力、工具名或插件名），或用 plugin 指定要安装的插件。' };
  }

  const found = await resolveCandidates(ctx, config, query);
  if (found.length === 0) {
    return {
      status: 'not-found',
      query,
      message: `目录里没有匹配 "${query}" 的插件。可以换更通用的关键词或换一种说法再搜；如果已经知道插件名，可直接用 plugin 指定。`,
    };
  }

  // 只给 query/toolName 时只搜索并返回候选：安装必须用 plugin 明确指定目录里的插件，
  // 避免 AI 凭一个搜索词就把排序第一的插件（可能不是它想要的那个）装进用户环境。
  return {
    status: 'found',
    query,
    candidates: found.map(summarizeEntry),
    hint: '从候选中选出最合适的插件，把它的 name 或 npm 作为 plugin 传入即可安装；仅凭搜索词不会自动安装。',
  };
}
