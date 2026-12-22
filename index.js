/**
 * dsh-auto-installer — 模型调用了不存在的工具（UNKNOWN_TOOL）时，自动去开源社区目录
 * （awesome-dsh-plugin / dsh-plugin-catalog）查找提供该工具的 DSH 插件并安装；装完由
 * pluginManager 的 HMR 自动重载（沿 dsh-hmr / dsh-unlag 使用的同一个 hmr 服务），对话不中断。
 * 另外暴露 `dsh_auto_reload` 工具，AI 可在改完插件后主动热重载，无需用户按刷新。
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
import { resolveCandidates, installByName, installEntry, onToolResult } from './lib/install.js';
import { installSpecOf, summarizeEntry } from './lib/match.js';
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

    // 2) 手动触发 / 强制安装工具 + 热重载工具（每个工具独立 try，互不影响）
    sctx.effect(() => {
      const disposers = [];
      try {
        disposers.push(sctx.tools.register(defineTool({
        name: 'dsh_auto_install',
        description:
          '搜索开源社区目录并安装提供指定工具的 DSH 插件。' +
          '当某个工具缺失（UNKNOWN_TOOL）时，用它按工具名自动查找并安装对应插件。' +
          '可传 plugin 精确指定要安装的插件名/npm 名；install=false 只搜索不安装。' +
          '安装后会自动补齐插件依赖（npm 依赖由 pnpm 安装；ffmpeg/ffprobe 等系统工具自动下载预编译二进制并加入 PATH，受 installDependencies 开关控制），' +
          '并自动热重载（受 hotReload 开关控制），无需重启 DSH。',
        parameters: {
          toolName: { type: 'string', required: true, description: '缺失的工具名（例如 web_search、unlag_refresh）' },
          plugin: { type: 'string', description: '可选：精确指定要安装的插件名或 npm 包名，跳过搜索直接安装' },
          install: { type: 'boolean', description: '是否执行安装（默认 true；false 只搜索不安装）' },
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
  if (typeof args.plugin === 'string' && args.plugin) {
    return await installByName(ctx, config, args.plugin, args.toolName, exec);
  }
  const found = await resolveCandidates(ctx, config, args.toolName);
  if (found.length === 0) {
    return { status: 'not-found', toolName: args.toolName, message: `目录里没有匹配 "${args.toolName}" 的插件。` };
  }
  if (!bool(args.install, true)) {
    return { status: 'found', toolName: args.toolName, candidates: found.map(summarizeEntry) };
  }
  const r = await installEntry(ctx, config, found[0], args.toolName, exec);
  return { ...r, plugin: found[0].name, spec: installSpecOf(found[0]) };
}
