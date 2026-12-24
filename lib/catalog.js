import { readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { valueOf, log } from './util.js';
import { CATALOG_URLS, FETCH_TIMEOUT_MS } from './config.js';

// ---------- 目录加载 ----------
export async function loadCatalog(ctx, config) {
  const type = String(valueOf(config.sourceType) || 'default').trim().toLowerCase();
  if (type === 'github') return await loadGithubCatalog(ctx, config);
  if (type === 'local') return loadLocalFolderCatalog(ctx, config);
  return await loadDefaultCatalog(ctx, config);
}

async function loadDefaultCatalog(ctx, config) {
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

// ---------- 本地文件夹来源 ----------
function loadLocalFolderCatalog(ctx, config) {
  const raw = String(valueOf(config.localPath) || '').trim();
  if (!raw) {
    log(ctx, 'warn', 'local source selected but localPath is empty');
    return [];
  }
  const root = expandHome(raw);
  let info;
  try { info = statSync(root); } catch (e) {
    log(ctx, 'warn', `local folder not found: ${root} (${e?.message ?? e})`);
    return [];
  }
  if (!info.isDirectory()) {
    log(ctx, 'warn', `local source is not a folder: ${root}`);
    return [];
  }

  // 1) 文件夹里的目录 JSON（index.json / plugins.json / catalog.json / 其它根目录 *.json）
  const entries = [];
  for (const name of catalogFileCandidates(root)) {
    const parsed = readCatalogFile(join(root, name));
    if (parsed.length > 0) {
      for (const e of parsed) {
        // 目录 JSON 里的相对路径按该文件夹解析成绝对路径
        if (e.localPath && !isAbsolutePath(e.localPath)) e.localPath = resolve(root, e.localPath);
        if (!e.localPath && e.path) e.localPath = isAbsolutePath(e.path) ? e.path : resolve(root, e.path);
        // 没写路径时，若文件夹里正好有同名子目录插件包，直接指向它
        if (!e.localPath && !e.npm && e.name) {
          const guess = join(root, e.name);
          const pkg = readPackageJson(guess);
          if (pkg && isPluginPackage(pkg)) e.localPath = guess;
        }
        entries.push(e);
      }
      if (entries.length > 0) break;
    }
  }
  if (entries.length > 0) return entries;

  // 2) 文件夹本身就是一个 DSH 插件包
  const rootPkg = readPackageJson(root);
  if (rootPkg && isPluginPackage(rootPkg)) {
    return [entryFromPackage(rootPkg, { localPath: root })];
  }

  // 3) 扫描子文件夹（浅层）里的 DSH 插件包
  const found = [];
  scanPluginDirs(root, 2, found);
  return found;
}

const CATALOG_FILE_NAMES = ['index.json', 'plugins.json', 'catalog.json', 'dsh-catalog.json'];

function catalogFileCandidates(root) {
  const names = [];
  for (const n of CATALOG_FILE_NAMES) names.push(n);
  try {
    for (const f of readdirSync(root)) {
      if (!f.toLowerCase().endsWith('.json')) continue;
      if (names.includes(f)) continue;
      if (/^(package|package-lock|pnpm-lock|tsconfig|jsconfig|.*lock)\.json$/i.test(f)) continue;
      names.push(f);
    }
  } catch {}
  return names;
}

function readCatalogFile(file) {
  try {
    const size = statSync(file).size;
    if (size > 80 * 1024 * 1024) return [];
    const json = JSON.parse(stripBom(readFileSync(file, 'utf8')));
    // 单个插件 package.json 不是目录，交给后面处理
    if (json && !Array.isArray(json) && !Array.isArray(json.plugins) && !Array.isArray(json?.data?.plugins)) return [];
    return parseCatalog(json);
  } catch { return []; }
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'lib', 'src', 'test', 'tests', 'coverage', '.github', 'docs', 'locale', 'types', '.vscode', '.idea', 'scripts', 'examples', 'example']);

function scanPluginDirs(root, depth, out) {
  if (depth < 0) return;
  let items;
  try { items = readdirSync(root, { withFileTypes: true }); } catch { return; }
  for (const d of items) {
    if (!d.isDirectory()) continue;
    if (d.name.startsWith('.') || SKIP_DIRS.has(d.name)) continue;
    const dir = join(root, d.name);
    const pkg = readPackageJson(dir);
    if (pkg && isPluginPackage(pkg)) {
      out.push(entryFromPackage(pkg, { localPath: dir }));
      continue;
    }
    if (depth > 0) scanPluginDirs(dir, depth - 1, out);
  }
}

function readPackageJson(dir) {
  try {
    const file = join(dir, 'package.json');
    const size = statSync(file).size;
    if (size > 4 * 1024 * 1024) return null;
    return JSON.parse(stripBom(readFileSync(file, 'utf8')));
  } catch { return null; }
}

// Windows 编辑器/脚本常写入 UTF-8 BOM，JSON.parse 不接受，读取前统一去掉
function stripBom(text) {
  return typeof text === 'string' ? text.replace(/^\uFEFF/, '') : text;
}

function isPluginPackage(pkg) {
  return !!(pkg && typeof pkg === 'object' && pkg.dsh && typeof pkg.dsh === 'object' && (pkg.dsh.bundle || pkg.dsh.client));
}

function entryFromPackage(pkg, { localPath, owner, repo }) {
  const name = typeof pkg?.name === 'string' ? pkg.name : '';
  if (!name) return null;
  const description = typeof pkg.description === 'string' ? pkg.description : '';
  const keywords = Array.isArray(pkg.keywords) ? pkg.keywords.map(String) : [];
  const entry = {
    name,
    npm: '',
    owner: owner || '',
    description,
    install: '',
    keywords,
    categories: [],
  };
  if (localPath) entry.localPath = localPath;
  else if (owner && repo) entry.git = `github:${owner}/${repo}`;
  else if (typeof pkg.repository === 'string' || pkg.repository?.url) {
    const url = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository.url;
    const m = String(url).match(/github\.com[/:]([^/]+)\/([^/#?]+?)(?:\.git)?(?:[#/?]|$)/i);
    if (m) entry.git = `github:${m[1]}/${m[2]}`;
  }
  return entry;
}

// ---------- GitHub 来源 ----------
async function loadGithubCatalog(ctx, config) {
  const raw = String(valueOf(config.githubSource) || '').trim();
  if (!raw) {
    log(ctx, 'warn', 'github source selected but githubSource is empty');
    return [];
  }
  const target = parseGithubSource(raw);
  if (!target) {
    log(ctx, 'warn', `unrecognized github source: ${raw}`);
    return [];
  }
  if (target.jsonUrl) {
    try {
      const json = await fetchJson(target.jsonUrl);
      const entries = parseCatalog(json);
      if (entries.length > 0) return entries;
      const pkgEntry = json && json.dsh ? entryFromPackage(json, {}) : null;
      if (pkgEntry) return [pkgEntry];
    } catch (e) {
      log(ctx, 'warn', `github catalog fetch failed: ${target.jsonUrl} (${e?.message ?? e})`);
    }
    return [];
  }

  const { owner, repo, branch, subpath } = target;
  const branches = branch ? [branch] : ['main', 'master'];
  const sub = (subpath || '').replace(/^\/+|\/+$/g, '');
  const paths = [];
  if (sub && /\.json$/i.test(sub)) paths.push(sub);
  else {
    if (sub) for (const f of ['index.json', 'plugins.json', 'catalog.json', 'package.json']) paths.push(`${sub}/${f}`);
    for (const f of ['index.json', 'plugins.json', 'catalog.json', 'package.json']) paths.push(f);
  }
  // 优先 jsDelivr（无需 API、不受 GitHub 直连 TLS 影响），再试 raw.githubusercontent
  const urls = [];
  for (const br of branches) {
    for (const p of paths) {
      urls.push(`https://cdn.jsdelivr.net/gh/${owner}/${repo}@${encodeURIComponent(br)}/${p}`);
    }
  }
  for (const br of branches) {
    for (const p of paths) {
      urls.push(`https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(br)}/${p}`);
    }
  }
  let lastErr = '';
  for (const url of urls) {
    try {
      const json = await fetchJson(url);
      if (json && !Array.isArray(json) && !Array.isArray(json.plugins) && !Array.isArray(json?.data?.plugins)) {
        // 可能是 package.json：仓库本身是一个插件
        if (typeof json.name === 'string' && json.dsh) {
          const e = entryFromPackage(json, { owner, repo });
          if (e) return [e];
        }
        continue;
      }
      const entries = parseCatalog(json);
      if (entries.length > 0) return entries;
    } catch (e) {
      lastErr = e?.message ?? String(e);
    }
  }
  log(ctx, 'warn', `github catalog unavailable for ${owner}/${repo}: ${lastErr || 'no catalog json found'}`);
  return [];
}

function parseGithubSource(raw) {
  let s = raw.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) {
    let u;
    try { u = new URL(s); } catch { return { jsonUrl: s }; }
    const host = u.hostname.toLowerCase();
    if (host === 'raw.githubusercontent.com') {
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts.length >= 3) {
        return { owner: parts[0], repo: parts[1].replace(/\.git$/, ''), branch: parts[2], subpath: parts.slice(3).join('/') };
      }
      return { jsonUrl: s };
    }
    if (host === 'github.com' || host === 'www.github.com') {
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts.length >= 2) {
        const owner = parts[0];
        const repo = parts[1].replace(/\.git$/, '');
        if (parts[2] === 'blob' || parts[2] === 'raw') {
          return { owner, repo, branch: parts[3], subpath: parts.slice(4).join('/') };
        }
        if (parts[2] === 'tree') {
          return { owner, repo, branch: parts[3], subpath: parts.slice(4).join('/') };
        }
        return { owner, repo };
      }
    }
    if (/\.json(?:[?#].*)?$/i.test(s)) return { jsonUrl: s };
    // 其它 URL（例如 jsDelivr 链接）直接抓
    return { jsonUrl: s };
  }
  s = s.replace(/^github:/i, '');
  const parts = s.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return { owner: parts[0], repo: parts[1].replace(/\.git$/, ''), subpath: parts.slice(2).join('/') };
  }
  return null;
}

// ---------- 在线抓取与解析 ----------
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
    return parseCatalog(JSON.parse(stripBom(raw)));
  } catch { return []; }
}

export function parseCatalog(json) {
  const out = [];
  const plugins = Array.isArray(json) ? json : (json?.plugins ?? json?.data?.plugins);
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
  // 社区目录的 description 通常是 { zh, en }：展示用中文（没有则英文），
  // 但中英文两份都要保留给搜索打分用——只留中文会让英文查询匹配不到英文描述。
  const descriptionZh = typeof p.description === 'string'
    ? p.description
    : (typeof p.description?.zh === 'string' ? p.description.zh : '');
  const descriptionEn = typeof p.description === 'string'
    ? p.description
    : (typeof p.description?.en === 'string' ? p.description.en : '');
  const description = descriptionZh || descriptionEn;
  const keywords = Array.isArray(p.keywords) ? p.keywords.map(String)
    : (Array.isArray(p.metadata?.keywords) ? p.metadata.keywords.map(String) : []);
  const entry = {
    name,
    npm: typeof p.npm === 'string' ? p.npm : '',
    owner: typeof p.owner === 'string' ? p.owner : '',
    description: typeof description === 'string' ? description : '',
    descriptionZh,
    descriptionEn,
    install: typeof p.install === 'string' ? p.install : '',
    keywords,
    categories: normalizeCategories(p),
    downloads: num(p.downloads ?? p.metadata?.sortKeys?.downloads),
    stars: num(p.stars ?? p.metadata?.sortKeys?.stars),
  };
  if (typeof p.localPath === 'string' && p.localPath) entry.localPath = p.localPath;
  else if (typeof p.path === 'string' && p.path) entry.path = p.path;
  if (typeof p.git === 'string' && p.git) entry.git = p.git;
  else if (typeof p.github === 'string' && p.github) entry.git = p.github;
  else if (typeof p.repo === 'string' && p.repo) entry.repo = p.repo;
  return entry;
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

function expandHome(p) {
  const s = String(p || '').trim();
  if (s === '~') return homedir();
  if (s.startsWith('~/') || s.startsWith('~\\')) return join(homedir(), s.slice(2));
  return s;
}

function isAbsolutePath(p) {
  return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('/') || p.startsWith('\\\\');
}
