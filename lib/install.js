import { randomUUID } from 'node:crypto';
import { service, prop, bool, valueOf, log } from './util.js';
import { COOLDOWN_MS } from './config.js';
import { loadCatalog } from './catalog.js';
import { toolTokens, scoreEntry, allowed, installSpecOf } from './match.js';
import { choose } from './llm.js';
import { injectText } from './notify.js';

// ---------- 搜索 ----------
export async function resolveCandidates(ctx, config, toolName) {
  const entries = await loadCatalog(ctx, config);
  const tokens = toolTokens(toolName);
  const max = Number(valueOf(config.maxCandidates)) || 5;
  const scored = [];
  for (const e of entries) {
    if (!allowed(e, config)) continue;
    const score = scoreEntry(e, tokens);
    if (score > 0) scored.push({ entry: e, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, max).map((s) => s.entry);
}

// ---------- 缺工具自动处理 ----------
export function onToolResult(ctx, config, exec, result) {
  if (!bool(valueOf(config.enabled), false)) return;
  if (!result || !result.isError) return;
  if (result?.error?.info?.code !== 'UNKNOWN_TOOL') return;
  const toolName = prop(exec, 'name');
  if (typeof toolName !== 'string' || !toolName) return;

  if (inFlight.has(toolName)) return;
  inFlight.add(toolName);
  setTimeout(() => inFlight.delete(toolName), COOLDOWN_MS);

  void (async () => {
    try {
      const found = await resolveCandidates(ctx, config, toolName);
      if (found.length === 0) {
        injectText(exec, `未能在社区目录找到提供工具 "${toolName}" 的插件。`);
        return;
      }
      if (!bool(valueOf(config.autoInstall), true)) {
        injectText(exec, `找到可能提供工具 "${toolName}" 的插件：${found.slice(0, 3).map((e) => e.name).join('、')}。autoInstall 已关闭，未自动安装（可用 dsh_auto_install 手动安装）。`);
        return;
      }
      const pick = await choose(ctx, toolName, found);
      if (!pick) {
        injectText(exec, `找到多个可能提供工具 "${toolName}" 的插件：${found.slice(0, 3).map((e) => e.name).join('、')}。候选较多无法确定，请用 dsh_auto_install 指定 plugin 安装。`);
        return;
      }
      await installEntry(ctx, config, pick, toolName, exec);
    } catch (e) {
      log(ctx, 'warn', `auto install failed: ${e?.message ?? e}`);
    }
  })();
}

export async function installByName(ctx, config, pluginName, toolName, exec) {
  const entries = await loadCatalog(ctx, config);
  const key = String(pluginName).toLowerCase();
  const entry = entries.find((e) => (e.npm || '').toLowerCase() === key || (e.name || '').toLowerCase() === key);
  if (!entry) {
    return { status: 'not-in-catalog', plugin: pluginName, message: `"${pluginName}" 不在社区目录中，已拒绝安装。` };
  }
  const r = await installEntry(ctx, config, entry, toolName, exec);
  return { ...r, plugin: entry.name, spec: installSpecOf(entry) };
}

// ---------- 安装 ----------
export async function installEntry(ctx, config, entry, toolName, exec) {
  const manager = service(ctx, 'pluginManager');
  if (!manager || typeof manager.installBundle !== 'function') {
    injectText(exec, 'pluginManager 服务不可用，无法安装插件。');
    return { status: 'no-manager' };
  }
  if (await alreadyInstalled(manager, entry)) {
    injectText(exec, `插件 "${entry.name}" 已安装，无需重复安装。`);
    return { status: 'already-installed' };
  }
  if (bool(valueOf(config.requireApproval), true)) {
    const approval = service(ctx, 'approval');
    if (approval && typeof approval.request === 'function') {
      const outcome = await approval.request({
        agent: prop(exec, 'agent'),
        toolName: 'dsh_auto_install',
        callId: prop(exec, 'callId'),
        reason: `自动安装插件 "${entry.name}" 以提供缺失的工具 "${toolName}"`,
        signal: prop(exec, 'signal'),
      });
      if (outcome !== 'allowed-once') {
        injectText(exec, `找到插件 "${entry.name}" 可提供工具 "${toolName}"，但安装未获批准（${outcome ?? 'unavailable'}）。`);
        return { status: 'rejected', outcome };
      }
    }
  }
  const spec = installSpecOf(entry);
  if (!spec) {
    injectText(exec, `无法确定插件 "${entry.name}" 的安装目标。`);
    return { status: 'no-spec' };
  }
  const requestId = randomUUID();
  let res;
  try {
    res = await manager.installBundle(spec, { enabled: true, requestId, ...(registryFor(config) ? { registry: registryFor(config) } : {}) });
  } catch (e) {
    const code = e?.code ?? '';
    if (code === 'already-installed' || /already-installed/i.test(e?.message ?? '')) {
      injectText(exec, `插件 "${entry.name}" 已安装。`);
      return { status: 'already-installed' };
    }
    injectText(exec, `安装插件 "${entry.name}" 抛错：${e?.message ?? e}`);
    return { status: 'error', error: e?.message ?? String(e) };
  }
  const app = res?.application;
  if (app === 'applied' || app === 'restart-required' || app === 'overridden') {
    const needRestart = app === 'restart-required';
    injectText(exec, `已自动安装插件 "${entry.name}"（${spec}）以提供工具 "${toolName}"。${needRestart ? '变更需重启 profile 才生效。' : '插件已热重载生效，可重试该工具。'}`);
    return { status: 'installed', application: app, spec };
  }
  injectText(exec, `安装插件 "${entry.name}" 失败：${res?.error ?? app ?? '未知错误'}`);
  return { status: 'failed', application: app, error: res?.error };
}

async function alreadyInstalled(manager, entry) {
  try {
    if (typeof manager.listBundles === 'function') {
      const bundles = await manager.listBundles();
      const rows = bundles?.entries ?? bundles ?? [];
      const names = new Set();
      for (const b of rows) {
        for (const k of ['name', 'bundle', 'npm']) {
          if (typeof b?.[k] === 'string') names.add(b[k].toLowerCase());
        }
      }
      const key = (entry.npm || entry.name || '').toLowerCase();
      if (key && names.has(key)) return true;
    }
  } catch {}
  return false;
}

function registryFor(config) {
  const region = (valueOf(config.region) || 'china').toLowerCase();
  if (region === 'china') return 'https://registry.npmmirror.com/';
  return undefined;
}

// 同一进程内防重复处理（HMR 重载后重置，可接受）
const inFlight = new Set();
