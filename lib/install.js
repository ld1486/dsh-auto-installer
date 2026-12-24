import { randomUUID } from 'node:crypto';
import { service, prop, bool, valueOf, log } from './util.js';
import { COOLDOWN_MS } from './config.js';
import { loadCatalog } from './catalog.js';
import { toolTokens, scoreEntry, allowed, installSpecOf } from './match.js';
import { choose } from './llm.js';
import { injectText } from './notify.js';
import { hotReload } from './reload.js';
import { ensurePluginDependencies } from './deps.js';

// 只在整个调用没有携带 signal 时使用的兜底超时（例如无 UI 的旧执行上下文）
const APPROVAL_TIMEOUT_MS = 10 * 60_000;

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
  // 同分时下载量/星标高的排前面，避免并列时退化成目录原始顺序。
  scored.sort((a, b) => b.score - a.score
    || (Number(b.entry.downloads) || 0) - (Number(a.entry.downloads) || 0)
    || (Number(b.entry.stars) || 0) - (Number(a.entry.stars) || 0));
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

/** 按精确插件名 / npm 名在目录里查找条目（不安装）；找不到返回 null。 */
export async function lookupByName(ctx, config, pluginName) {
  const entries = await loadCatalog(ctx, config);
  const key = String(pluginName).trim().toLowerCase();
  if (!key) return null;
  return entries.find((e) => (e.npm || '').toLowerCase() === key || (e.name || '').toLowerCase() === key) || null;
}

export async function installByName(ctx, config, pluginName, need, exec) {
  const entry = await lookupByName(ctx, config, pluginName);
  if (!entry) {
    return { status: 'not-in-catalog', plugin: pluginName, message: `"${pluginName}" 不在社区目录中，已拒绝安装。` };
  }
  const r = await installEntry(ctx, config, entry, need, exec);
  return { ...r, plugin: entry.name, spec: installSpecOf(entry) };
}

// ---------- 安装 ----------
export async function installEntry(ctx, config, entry, need, exec) {
  const manager = service(ctx, 'pluginManager');
  if (!manager || typeof manager.installBundle !== 'function') {
    injectText(exec, 'pluginManager 服务不可用，无法安装插件。');
    return { status: 'no-manager' };
  }
  if (await alreadyInstalled(manager, entry)) {
    const { dependencies, reload } = await ensureInstalledDependencies(ctx, config, entry);
    if (dependencies.status === 'nothing-needed' || dependencies.status === 'skipped') {
      injectText(exec, `插件 "${entry.name}" 已安装，无需重复安装。`);
      return { status: 'already-installed' };
    }
    const reloaded = reload?.status === 'done';
    injectText(exec, `插件 "${entry.name}" 已安装，无需重复安装。${dependencyNote(dependencies)}${reload ? (reloaded ? '已热重载，可直接使用。' : `热重载未完成（${reload.message ?? reload.status}），可能需要重启 DSH。`) : ''}`);
    return { status: 'already-installed', dependencies, ...(reload ? { hotReload: reload } : {}) };
  }
  const approvalResult = await ensureInstallApproval(ctx, config, entry, need, exec);
  if (!approvalResult.ok) {
    injectText(exec, `找到插件 "${entry.name}"${need ? `（需求：${need}）` : ''}，但安装未获批准：${approvalResult.message}`);
    return { status: approvalResult.status, outcome: approvalResult.outcome, message: approvalResult.message };
  }
  const spec = installSpecOf(entry);
  if (!spec) {
    injectText(exec, `无法确定插件 "${entry.name}" 的安装目标。`);
    return { status: 'no-spec' };
  }
  const requestId = randomUUID();
  let res;
  try {
    const registry = registryForSpec(spec, config);
    res = await manager.installBundle(spec, { enabled: true, requestId, ...(registry ? { registry } : {}) });
  } catch (e) {
    const code = e?.code ?? '';
    if (code === 'already-installed' || /already-installed/i.test(e?.message ?? '')) {
      const { dependencies, reload } = await ensureInstalledDependencies(ctx, config, entry);
      const depNote = dependencyNote(dependencies);
      injectText(exec, `插件 "${entry.name}" 已安装。${depNote}${reload?.status === 'done' ? '已热重载，可直接使用。' : ''}`);
      return { status: 'already-installed', ...(depNote ? { dependencies } : {}), ...(reload ? { hotReload: reload } : {}) };
    }
    injectText(exec, `安装插件 "${entry.name}" 抛错：${e?.message ?? e}`);
    return { status: 'error', error: e?.message ?? String(e) };
  }
  const app = res?.application;
  if (app === 'applied' || app === 'restart-required' || app === 'overridden') {
    let finalApp = app;
    let reload;
    // 宿主在 hmr 缺位或替换被推迟时会返回 restart-required：这里用同一个 hmr 服务
    // （dsh-unlag 刷新按钮的底层）再主动热重载一次，避免让用户重启应用。
    if (app === 'restart-required' && bool(valueOf(config.hotReload), true)) {
      reload = await hotReload(ctx, {});
      if (reload.status === 'done') finalApp = 'applied';
      else if (reload.status === 'failed' || reload.status === 'unavailable') log(ctx, 'warn', `post-install hot reload: ${reload.message}`);
    }
    // 依赖补齐：npm 包依赖由宿主的 pnpm 安装步骤直接装好；这里补它声明/已知需要的
    // 系统工具二进制（如 ffmpeg / ffprobe）。失败不阻断插件安装，只在消息里提示。
    let dependencies;
    try {
      dependencies = await ensurePluginDependencies(ctx, config, entry);
    } catch (e) {
      dependencies = { status: 'failed', plugin: entry.npm || entry.name, tools: [], error: String(e?.message ?? e) };
      log(ctx, 'warn', `ensure dependencies failed for "${entry.name}": ${e?.message ?? e}`);
    }
    const depOk = dependencies.status === 'nothing-needed' || dependencies.status === 'skipped'
      || dependencies.status === 'ready';
    // 依赖二进制是刚下载的：此时进程 PATH 才更新，需要再热重载一次让插件按新环境重新初始化。
    if (dependencies?.tools?.some((t) => t && t.installed) && bool(valueOf(config.hotReload), true)) {
      const second = await hotReload(ctx, {});
      if (second.status === 'done') { finalApp = 'applied'; reload = second; }
      else log(ctx, 'warn', `post-dependency hot reload: ${second.message ?? second.status}`);
    }
    const depNote = dependencyNote(dependencies);
    const needRestart = finalApp === 'restart-required';
    injectText(exec, `已自动安装插件 "${entry.name}"（${spec}）${needPhrase(need)}。${needRestart
      ? `变更仍需重启 DSH 才生效${reload?.reason ? `（${reload.reason}）` : ''}；重启后即可使用该插件。`
      : '插件已热重载生效，可直接使用（也可调用 dsh_auto_reload 强制刷新）。'}${depNote ? ` ${depNote}` : ''}${depOk ? '' : ' 依赖未补齐前该插件可能仍无法运行。'}`);
    const out = { status: 'installed', application: finalApp, spec };
    const bundleName = typeof res?.target === 'string' ? res.target : (typeof res?.bundle === 'string' ? res.bundle : (typeof res?.name === 'string' ? res.name : ''));
    if (bundleName) out.bundle = bundleName;
    if (reload) out.hotReload = reload;
    if (!depOk || dependencies?.status === 'ready') out.dependencies = dependencies;
    return out;
  }
  injectText(exec, `安装插件 "${entry.name}" 失败：${res?.error ?? app ?? '未知错误'}`);
  return { status: 'failed', application: app, error: res?.error };
}

/**
 * 已安装插件再次被请求安装时：仍然检查并补齐它的依赖；如果本次确实下载了新的
 * 二进制并开启了 hotReload，则热重载一次，让插件进程按更新后的 PATH 重新初始化。
 */
async function ensureInstalledDependencies(ctx, config, entry) {
  let dependencies;
  try {
    dependencies = await ensurePluginDependencies(ctx, config, entry);
  } catch (e) {
    dependencies = { status: 'failed', plugin: entry.npm || entry.name, tools: [], error: String(e?.message ?? e) };
    log(ctx, 'warn', `ensure dependencies failed for "${entry.name}": ${e?.message ?? e}`);
  }
  let reload;
  if (dependencies?.tools?.some((t) => t && t.installed) && bool(valueOf(config.hotReload), true)) {
    try { reload = await hotReload(ctx, {}); }
    catch (e) { reload = { status: 'failed', message: String(e?.message ?? e) }; }
    if (reload.status === 'failed' || reload.status === 'unavailable') log(ctx, 'warn', `post-dependency hot reload: ${reload.message ?? reload.status}`);
  }
  return { dependencies, reload };
}

/** 把依赖补齐结果转成一句中文提示（没有需要说明的内容时返回空串）。 */
export function dependencyNote(deps) {
  if (!deps || deps.status === 'nothing-needed' || deps.status === 'skipped') return '';
  const tools = Array.isArray(deps.tools) ? deps.tools : [];
  const ok = tools.filter((t) => t && t.ok);
  const bad = tools.filter((t) => t && !t.ok);
  const parts = [];
  if (ok.length) {
    const fresh = ok.filter((t) => t.installed).map((t) => t.command);
    const existed = ok.filter((t) => !t.installed).map((t) => t.command);
    if (fresh.length) {
      parts.push(`依赖已自动下载并就绪：${fresh.join('、')}${existed.length ? `（已有：${existed.join('、')}）` : ''}`);
    } else {
      parts.push(`依赖已就绪：${existed.join('、')}`);
    }
  }
  if (bad.length) {
    parts.push(`以下依赖未能自动补齐：${bad.map((t) => `${t.command}（${t.error || '未知原因'}）`).join('；')}，请手动安装并确保其在 PATH 中`);
  }
  if (!parts.length && deps.error) parts.push(`依赖补齐失败：${deps.error}`);
  return parts.length ? `${parts.join('；')}。` : '';
}

async function alreadyInstalled(manager, entry) {
  try {
    if (typeof manager.listBundles === 'function') {
      const bundles = await manager.listBundles();
      const rows = Array.isArray(bundles) ? bundles : (Array.isArray(bundles?.entries) ? bundles.entries : []);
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

// ---------- 审批 ----------
/**
 * 读取会话当前生效的审批策略：
 *   - 'ask'：可弹窗询问用户（宿主默认）
 *   - 'never'：禁用审批弹窗（例如「完全权限」预设）
 *   - 'unknown'：老宿主/读取失败，沿用调用 approval.request 的保守做法
 */
export function approvalPolicyOf(approval, agent) {
  try {
    if (approval && typeof approval.effectivePolicy === 'function') {
      const p = approval.effectivePolicy(agent?.session);
      if (p === 'ask' || p === 'never') return p;
    }
  } catch {}
  try {
    const p = approval && typeof approval.overrideOf === 'function' ? approval.overrideOf(agent?.session) : undefined;
    if (p === 'ask' || p === 'never') return p;
  } catch {}
  try {
    const p = approval?.config?.policy;
    if (p === 'ask' || p === 'never') return p;
  } catch {}
  return 'unknown';
}

/**
 * 安装前的审批闸门（requireApproval=true 时生效），按会话审批策略分流：
 *   - 'never'（完全权限等）：宿主对任何 approval 请求都会确定性返回 rejected，
 *     且该策略本身就是用户「不逐项确认」的选择；直接放行，否则永远装不上。
 *   - 'ask'：走 DSH 原生审批；只有 allowed-once 放行，其余结果一律拒绝并给出原因。
 *   - 无 approval 服务（老宿主）：保持兼容，记录警告后放行。
 * 任何异常都收敛成返回值，不让安装流程抛错挂掉。
 */
export async function ensureInstallApproval(ctx, config, entry, need, exec) {
  if (!bool(valueOf(config.requireApproval), true)) return { ok: true, skipped: 'config' };
  const approval = service(ctx, 'approval');
  if (!approval || typeof approval.request !== 'function') {
    log(ctx, 'warn', `approval service unavailable; requireApproval cannot be enforced for "${entry.name}", installing anyway`);
    return { ok: true, skipped: 'no-service' };
  }
  const agent = prop(exec, 'agent');
  if (!agent || !agent.session) {
    return { ok: false, status: 'rejected', outcome: 'unavailable', message: '当前调用没有关联会话，无法发起安装审批。' };
  }
  const policy = approvalPolicyOf(approval, agent);
  if (policy === 'never') {
    log(ctx, 'info', `approval skipped for "${entry.name}": session approval policy is "never"`);
    return { ok: true, skipped: 'policy-never', outcome: 'policy-never' };
  }
  let signal = prop(exec, 'signal');
  let timer;
  if (!signal) {
    const controller = new AbortController();
    timer = setTimeout(() => controller.abort(new Error('approval timed out')), APPROVAL_TIMEOUT_MS);
    if (typeof timer.unref === 'function') timer.unref();
    signal = controller.signal;
  }
  let outcome;
  try {
    outcome = await approval.request({
      agent,
      toolName: 'dsh_auto_install',
      callId: prop(exec, 'callId'),
      reason: `自动安装插件 "${entry.name}"${needPhrase(need)}`,
      signal,
    });
  } catch (e) {
    return { ok: false, status: 'approval-error', outcome: 'error', message: `审批发起失败：${e?.message ?? e}` };
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (outcome === 'allowed-once') return { ok: true, outcome };
  if (outcome === 'rejected') return { ok: false, status: 'rejected', outcome, message: '用户在审批中拒绝了安装（rejected）。' };
  if (outcome === 'cancelled') return { ok: false, status: 'rejected', outcome, message: '审批被取消或超时（cancelled）。' };
  if (outcome === 'unavailable') {
    return { ok: false, status: 'rejected', outcome, message: '当前没有可用的审批通道（unavailable）；请在界面已连接的会话中重试，或关闭 requireApproval / 使用完全权限。' };
  }
  return { ok: false, status: 'rejected', outcome: outcome ?? 'unavailable', message: '审批未返回可识别的结果。' };
}

// registry 只对 npm 包名有意义：本地路径 / git / tarball 不传 registry。
function registryForSpec(spec, config) {
  if (typeof spec !== 'string') return undefined;
  const s = spec.trim();
  if (
    /^(?:github|gitlab|bitbucket|gist):/i.test(s) ||
    /^git(?:\+[a-z]+)?:\/\//i.test(s) ||
    /^git@[^:]+:/i.test(s) ||
    /^(?:file|link):/i.test(s) ||
    /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(s) ||
    /\.(?:tgz|tar\.gz)(?:#.*)?$/i.test(s)
  ) return undefined;
  return registryFor(config);
}

// 同一进程内防重复处理（HMR 重载后重置，可接受）
const inFlight = new Set();

/** 把「需求」拼成审批/通知里的一句话；没有需求时返回空串。 */
function needPhrase(need) {
  const s = typeof need === 'string' ? need.trim() : '';
  return s ? `以满足：${s}` : '';
}
