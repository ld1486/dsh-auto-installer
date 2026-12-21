import { valueOf } from './util.js';

// ---------- 匹配 ----------
export function toolTokens(toolName) {
  const s = String(toolName).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ').trim();
  const words = s.split(/\s+/).filter((w) => w.length >= 2);
  if (s.length >= 2 && !words.includes(s)) words.unshift(s);
  return words;
}

export function scoreEntry(e, tokens) {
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

export function parseList(s) {
  return (s || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).map((x) => x.toLowerCase());
}

export function allowed(entry, config) {
  const allow = parseList(valueOf(config.allowlist));
  const deny = parseList(valueOf(config.denylist));
  const name = (entry.name || '').toLowerCase();
  const npm = (entry.npm || '').toLowerCase();
  if (deny.length && (deny.includes(name) || (npm && deny.includes(npm)))) return false;
  if (allow.length && !(allow.includes(name) || (npm && allow.includes(npm)))) return false;
  return true;
}

// ---------- 安装目标 ----------
export function installSpecOf(entry) {
  if (entry.npm) return entry.npm;
  if (entry.install) {
    const s = extractSpec(entry.install);
    if (s) return s;
  }
  if (entry.owner && entry.name) return `github:${entry.owner}/${entry.name}`;
  return entry.name;
}

export function extractSpec(install) {
  if (!install) return null;
  const m = install.match(/add\s+(?:-w\s+)?["']?([^\s"']+)/);
  if (m) return m[1];
  const t = install.trim();
  if (/^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/i.test(t)) return t;
  if (/^(?:github|gitlab|bitbucket|gist):/i.test(t)) return t;
  return null;
}

export function summarizeEntry(e) {
  return {
    name: e.name,
    npm: e.npm || undefined,
    description: typeof e.description === 'string' ? e.description.slice(0, 160) : undefined,
    downloads: e.downloads,
    stars: e.stars,
    install: installSpecOf(e),
  };
}
