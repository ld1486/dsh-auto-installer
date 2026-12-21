/**
 * dsh-auto-installer — 模型调用了不存在的工具（UNKNOWN_TOOL）时，自动去开源社区目录
 * （awesome-dsh-plugin / dsh-plugin-catalog）查找提供该工具的 DSH 插件并安装；装完由
 * pluginManager 的 HMR 自动重载（配合 dsh-unlag 已启用的 hmr 服务），对话不中断。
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

export const name = 'dsh-auto-installer';
export { Config };

export function apply(ctx, config) {
  config = config || {};
  ctx.inject(['tools'], (sctx) => {
    // 1) 观察最终工具结果，抓 UNKNOWN_TOOL
    sctx.effect(() => sctx.on('tools/result', (exec, result) => {
      try { onToolResult(ctx, config, exec, result); } catch (e) { log(ctx, 'warn', `listener error: ${e?.message ?? e}`); }
    }), 'dsh-auto-installer: tools/result');

    // 2) 手动触发 / 强制安装工具
    sctx.effect(() => {
      const dispose = sctx.tools.register(defineTool({
        name: 'dsh_auto_install',
        description:
          '搜索开源社区目录并安装提供指定工具的 DSH 插件。' +
          '当某个工具缺失（UNKNOWN_TOOL）时，用它按工具名自动查找并安装对应插件。' +
          '可传 plugin 精确指定要安装的插件名/npm 名；install=false 只搜索不安装。',
        parameters: {
          type: 'object',
          properties: {
            toolName: { type: 'string', description: '缺失的工具名（例如 web_search、unlag_refresh）' },
            plugin: { type: 'string', description: '可选：精确指定要安装的插件名或 npm 包名，跳过搜索直接安装' },
            install: { type: 'boolean', description: '是否执行安装（默认 true；false 只搜索不安装）' },
          },
          required: ['toolName'],
          additionalProperties: false,
        },
        output: {
          schema: { type: 'object', additionalProperties: true },
          render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
        },
        async execute(args, exec) {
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
        },
      }));
      return () => { try { dispose?.(); } catch {} };
    }, 'dsh-auto-installer: dsh_auto_install tool');
  });
}
