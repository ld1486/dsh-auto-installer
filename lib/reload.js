/**
 * 安装后热重载：直接使用宿主 `hmr` 服务（dsh-hmr 提供，也是 dsh-unlag 刷新按钮
 * 底层调用的同一个服务）。
 *
 * - `hmr.runExclusive(fn)` 与宿主其他模块/配置替换串行，避免并发换插件；
 * - `hmr.reconcileProfile(requiredIds)` 重新组合 profile，只替换/启动有变化的插件，
 *   不重启进程、不重开页面、不打断进行中的对话。
 */
import { service, log, bool, valueOf } from './util.js';

function errText(e) {
  return String((e && e.message) || e);
}

/**
 * @returns {Promise<{status:'done'|'restart-required'|'unavailable'|'failed', message:string, reason?:string, pending?:Array<{id?:string, reason?:string}>, error?:string, warnings?:string[]}>}
 */
export async function hotReload(ctx, options = {}) {
  const requiredIds = Array.isArray(options.requiredIds)
    ? options.requiredIds.filter((id) => typeof id === 'string' && id)
    : [];
  const hmr = service(ctx, 'hmr');
  if (!hmr || typeof hmr.reconcileProfile !== 'function') {
    return {
      status: 'unavailable',
      message: '宿主未提供 hmr 热重载服务（dsh-hmr 未启用）；变更需要重启 DSH 才能生效。',
    };
  }

  const run = async () => {
    let result;
    try {
      result = await hmr.reconcileProfile(requiredIds);
    } catch (e) {
      const msg = errText(e);
      log(ctx, 'warn', `hot reload failed: ${msg}`);
      return { status: 'failed', error: msg, message: `热重载失败：${msg}` };
    }
    const out = { status: 'done', message: '插件已热重载生效（无需重启应用）。' };
    if (result && typeof result === 'object') {
      if (Array.isArray(result.warnings) && result.warnings.length) {
        out.warnings = result.warnings.slice(0, 8).map((w) => String((w && w.message) || w));
      }
      const pending = Array.isArray(result.pending) ? result.pending : [];
      const restart = typeof result.restartReason === 'string' && result.restartReason ? result.restartReason : '';
      if (restart || pending.length) {
        out.status = 'restart-required';
        out.reason = restart || String((pending[0] && (pending[0].reason || pending[0].id)) || '插件尚未激活');
        if (pending.length) {
          out.pending = pending.slice(0, 8).map((p) => ({ id: p && p.id, reason: p && p.reason }));
        }
        out.message = `热重载完成，但仍有插件需要重启 DSH 才生效：${out.reason}`;
      }
    }
    return out;
  };

  try {
    if (typeof hmr.runExclusive === 'function') return await hmr.runExclusive(run);
    return await run();
  } catch (e) {
    const msg = errText(e);
    log(ctx, 'warn', `hot reload failed: ${msg}`);
    return { status: 'failed', error: msg, message: `热重载失败：${msg}` };
  }
}

/** 工具 dsh_auto_reload 的入口：受 enabled / hotReload 两个开关约束。 */
export async function reloadByTool(ctx, config) {
  if (!bool(valueOf(config.enabled), false)) {
    return { status: 'disabled', message: 'dsh-auto-installer 未启用（enabled=false）。请先在插件设置里打开总开关。' };
  }
  if (!bool(valueOf(config.hotReload), true)) {
    return { status: 'disabled', message: '热重载已关闭（hotReload=false）。请在插件设置的「热重载」里打开。' };
  }
  return hotReload(ctx, {});
}
