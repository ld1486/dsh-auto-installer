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
import z from '@deepseek-ai/schemastery';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const name = 'dsh-auto-installer';

// dshmarket 的 editable：表单可编辑字段须标记 volatile，否则 0.1.7+ 的宿主
// 在第一次表单保存时会用 simplify(config) 写回并删掉未标记/未命名的字段。
const editable = (schema) => {
  try { return schema.extra('volatile', true); } catch { return schema; }
};

export const Config = z.object({
  enabled: editable(z.boolean().default(false)),
  autoInstall: editable(z.boolean().default(true)),
  requireApproval: editable(z.boolean().default(true)),
  region: editable(z.string().default('china')),
  catalogUrl: editable(z.string().default('')),
  maxCandidates: editable(z.number().default(5)),
  allowlist: editable(z.string().default('')),
  denylist: editable(z.string().default('')),
}).loose();

const CATALOG_URLS = [
  'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json',
  'https://awesome-dsh-plugin.com/plugins.json',
];

const COOLDOWN_MS = 60_000;
const FETCH_TIMEOUT_MS = 15_000;
const PICK_TIMEOUT_MS = 15_000;

// 同一进程内防重复处理（HMR 重载后重置，可接受）
const inFlight = new Set();

// ---------- 安全读服务 ----------
const prop = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };

function service(ctx, name) {
  try { return ctx?.get?.(name); } catch { return undefined; }
}

function log(ctx, level, msg) {
  try {
    const logger = prop(ctx, 'logger');
    if (logger && typeof logger[level] === 'function') { logger[level](`[dsh-auto-installer] ${msg}`); return; }
  } catch {}
  try { (console[level] ?? console.log)(`[dsh-auto-installer] ${msg}`); } catch {}
}

const bool = (v, dflt) => (v === undefined || v === null ? dflt : !!v);

// 新宿主可能把 config 字段作为 live reference 交回（带 .get()），须先取值（dshmarket #1144）。
const valueOf = (field) => (field && typeof field.get === 'function' ? field.get() : field);

// ---------- 入口 ----------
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

// ---------- 缺工具自动处理 ----------
function onToolResult(ctx, config, exec, result) {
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
      const pick = await choose(ctx, config, toolName, found);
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

async function installByName(ctx, config, pluginName, toolName, exec) {
  const entries = await loadCatalog(ctx, config);
  const key = String(pluginName).toLowerCase();
  const entry = entries.find((e) => (e.npm || '').toLowerCase() === key || (e.name || '').toLowerCase() === key);
  if (!entry) {
    return { status: 'not-in-catalog', plugin: pluginName, message: `"${pluginName}" 不在社区目录中，已拒绝安装。` };
  }
  const r = await installEntry(ctx, config, entry, toolName, exec);
  return { ...r, plugin: entry.name, spec: installSpecOf(entry) };
}

// ---------- 搜索 ----------
async function resolveCandidates(ctx, config, toolName) {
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

async function choose(ctx, config, toolName, candidates) {
  if (candidates.length === 1) return candidates[0];
  const llm = service(ctx, 'llm');
  const selection = currentSelection(ctx);
  if (llm && selection) {
    try {
      const name = await pickWithLLM(llm, selection, toolName, candidates);
      if (name) {
        return candidates.find((c) => c.name === name) || candidates.find((c) => c.npm === name) || null;
      }
    } catch (e) {
      log(ctx, 'warn', `LLM pick failed: ${e?.message ?? e}`);
    }
  }
  return null; // 多候选且无法确定 → 不自动装
}

function currentSelection(ctx) {
  try {
    const s = service(ctx, 'agentDefaultModel')?.currentSelection?.();
    return s && s.provider && s.model ? s : null;
  } catch { return null; }
}

async function pickWithLLM(llm, selection, toolName, candidates) {
  const lines = candidates.map((c, i) => {
    return `[p${i + 1}] ${c.name}${c.npm ? ` (npm: ${c.npm})` : ''} — ${(c.description || '').slice(0, 200)}`;
  });
  const system = 'You choose which DSH plugin provides a missing tool. Reply with ONLY a JSON object: {"id":"pN","why":"..."} where N is the candidate number.';
  const user = `Missing tool: "${toolName}"\n\nCandidates:\n${lines.join('\n')}`;

  const stream = llm.stream({
    provider: selection.provider,
    model: selection.model,
    sessionId: 'dsh-auto-installer',
    system,
    messages: [{ id: randomUUID(), role: 'user', content: [{ type: 'text', text: user }], source: { kind: 'plugin:dsh-auto-installer' } }],
    maxTokens: 600,
  });

  const text = await Promise.race([
    collectStream(stream),
    new Promise((_, rej) => setTimeout(() => rej(new Error('LLM pick timeout')), PICK_TIMEOUT_MS)),
  ]);

  const m = text.match(/"id"\s*:\s*"(p\d+)"/i);
  if (!m) return null;
  const idx = parseInt(m[1].slice(1), 10) - 1;
  return candidates[idx]?.name ?? null;
}

async function collectStream(stream) {
  let text = '';
  for await (const chunk of stream) {
    if (chunk?.type === 'text-delta') text += chunk.text ?? '';
    else if (chunk?.type === 'finish' && chunk.reason?.kind === 'error') throw new Error('model stream errored');
    else if (chunk?.type === 'error') throw new Error('model stream errored');
  }
  return text;
}

// ---------- 安装 ----------
async function installEntry(ctx, config, entry, toolName, exec) {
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

// ---------- 目录加载 ----------
async function loadCatalog(ctx, config) {
  const urls = [];
  const custom = valueOf(config.catalogUrl);
  if (typeof custom === 'string' && custom) urls.push(custom);
  urls.push(...CATALOG_URLS);
  for (const url of urls) {
    try {
      const json = await fetchJson(url);
      const entries = parseCatalog(json);
      if (entries.length > 0) return entries;
    } catch (e) {
      log(ctx, 'warn', `catalog fetch failed: ${url} (${e?.message ?? e})`);
    }
  }
  const local = loadLocalCatalog();
  if (local.length > 0) return local;
  return [];
}

async function fetchJson(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': 'dsh-auto-installer' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

function loadLocalCatalog() {
  try {
    const home = process.env.DSH_HOME || join(homedir(), '.dsh');
    const dir = join(home, 'dsh-market', 'catalog-served', 'v1');
    const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
    if (files.length === 0) return [];
    const raw = readFileSync(join(dir, files[0]), 'utf8');
    return parseCatalog(JSON.parse(raw));
  } catch { return []; }
}

// ---------- 目录解析 ----------
function parseCatalog(json) {
  const out = [];
  const plugins = json?.plugins ?? json?.data?.plugins;
  if (!Array.isArray(plugins)) return out;
  for (const p of plugins) {
    const e = normalizeEntry(p);
    if (e) out.push(e);
  }
  return out;
}

function normalizeEntry(p) {
  if (!p || typeof p !== 'object') return null;
  const name = typeof p.name === 'string' ? p.name : '';
  if (!name) return null;
  const description = typeof p.description === 'string'
    ? p.description
    : (p.description?.zh ?? p.description?.en ?? '');
  const keywords = Array.isArray(p.keywords) ? p.keywords.map(String)
    : (Array.isArray(p.metadata?.keywords) ? p.metadata.keywords.map(String) : []);
  return {
    name,
    npm: typeof p.npm === 'string' ? p.npm : '',
    owner: typeof p.owner === 'string' ? p.owner : '',
    description: typeof description === 'string' ? description : '',
    install: typeof p.install === 'string' ? p.install : '',
    keywords,
    categories: normalizeCategories(p),
    downloads: num(p.downloads ?? p.metadata?.sortKeys?.downloads),
    stars: num(p.stars ?? p.metadata?.sortKeys?.stars),
  };
}

function normalizeCategories(p) {
  const raw = p.category ?? p.categories ?? p.metadata?.category;
  if (Array.isArray(raw)) return raw.map((c) => (typeof c === 'string' ? c : (c?.id ?? c?.en ?? c?.zh ?? ''))).filter(Boolean).map(String);
  if (typeof raw === 'string') return raw.split(/[,/]/).map((s) => s.trim()).filter(Boolean);
  return [];
}

function num(v) {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
}

// ---------- 匹配 ----------
function toolTokens(toolName) {
  const s = String(toolName).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ').trim();
  const words = s.split(/\s+/).filter((w) => w.length >= 2);
  if (s.length >= 2 && !words.includes(s)) words.unshift(s);
  return words;
}

function scoreEntry(e, tokens) {
  const nameText = ((e.name || '') + ' ' + (e.npm || '')).toLowerCase();
  const descText = (e.description || '').toLowerCase();
  const kwText = (e.keywords || []).join(' ').toLowerCase();
  const catText = (e.categories || []).join(' ').toLowerCase();
  let score = 0;
  for (const t of tokens) {
    if (!t) continue;
    if (nameText.includes(t)) score += 8;
    else if (kwText.includes(t)) score += 4;
    else if (catText.includes(t)) score += 3;
    else if (descText.includes(t)) score += 2;
  }
  return score;
}

function parseList(s) {
  return (s || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).map((x) => x.toLowerCase());
}

function allowed(entry, config) {
  const allow = parseList(valueOf(config.allowlist));
  const deny = parseList(valueOf(config.denylist));
  const name = (entry.name || '').toLowerCase();
  const npm = (entry.npm || '').toLowerCase();
  if (deny.length && (deny.includes(name) || (npm && deny.includes(npm)))) return false;
  if (allow.length && !(allow.includes(name) || (npm && allow.includes(npm)))) return false;
  return true;
}

// ---------- 安装目标 ----------
function installSpecOf(entry) {
  if (entry.npm) return entry.npm;
  if (entry.install) {
    const s = extractSpec(entry.install);
    if (s) return s;
  }
  if (entry.owner && entry.name) return `github:${entry.owner}/${entry.name}`;
  return entry.name;
}

function extractSpec(install) {
  if (!install) return null;
  const m = install.match(/add\s+(?:-w\s+)?["']?([^\s"']+)/);
  if (m) return m[1];
  const t = install.trim();
  if (/^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/i.test(t)) return t;
  if (/^(?:github|gitlab|bitbucket|gist):/i.test(t)) return t;
  return null;
}

function summarizeEntry(e) {
  return {
    name: e.name,
    npm: e.npm || undefined,
    description: typeof e.description === 'string' ? e.description.slice(0, 160) : undefined,
    downloads: e.downloads,
    stars: e.stars,
    install: installSpecOf(e),
  };
}

// ---------- 通知模型 ----------
function injectText(exec, text) {
  const agent = prop(exec, 'agent');
  if (!agent) return;
  // dsh-session 要求消息带非空 id，否则整条日志在重开时被拒（dsh-remote issue #75）。
  // 用 <system-reminder> 包裹，让模型把它识别为系统外带提示而非用户输入（dsh-remote 同款做法）。
  const msg = {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: `<system-reminder>${text}</system-reminder>` }],
    source: { kind: 'dsh-auto-installer' },
  };
  if (prop(agent, 'inbox') && typeof agent.inbox.prepend === 'function') {
    try { agent.inbox.prepend('next-step', msg); return; } catch {}
  }
  if (typeof agent.followup === 'function') { try { agent.followup(msg); return; } catch {} }
  if (typeof agent.inject === 'function') { try { agent.inject(msg); } catch {} }
}
