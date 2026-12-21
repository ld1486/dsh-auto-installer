import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { valueOf, log } from './util.js';
import { CATALOG_URLS, FETCH_TIMEOUT_MS } from './config.js';

// ---------- 目录加载 ----------
export async function loadCatalog(ctx, config) {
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
export function parseCatalog(json) {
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
