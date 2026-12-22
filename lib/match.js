import { valueOf } from './util.js';

// ---------- 匹配 ----------
export function toolTokens(toolName) {
  const s = String(toolName).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ').trim();
  const words = s.split(/\s+/).filter((w) => w.length >= 2);
  if (s.length >= 2 && !words.includes(s)) words.unshift(s);
  return words;
}

const flatText = (s) => String(s || '').toLowerCase().replace(/[_\-./]+/g, ' ');

export function scoreEntry(e, tokens) {
  const rawName = ((e.name || '') + ' ' + (e.npm || '')).toLowerCase();
  const rawDesc = String(e.description || '').toLowerCase();
  const rawKw = (e.keywords || []).join(' ').toLowerCase();
  const rawCat = (e.categories || []).join(' ').toLowerCase();
  const nameText = flatText(rawName);
  const descText = flatText(rawDesc);
  const kwText = flatText(rawKw);
  const catText = flatText(rawCat);
  let score = 0;
  for (const t of tokens) {
    if (!t) continue;
    const nt = flatText(t).trim();
    if (!nt) continue;
    if (nt.includes(' ')) {
      // 多词工具名（如 read_video）：先看原文里是否出现精确标识符（下划线/连字符/连写），
      // 精确命中远比 "read" 命中 "reader" 之类的泛词强。
      const ids = [nt.replace(/ /g, '_'), nt.replace(/ /g, '-'), nt.replace(/ /g, '')];
      let idHit = false;
      for (const id of ids) {
        if (rawName.includes(id) || rawKw.includes(id)) {
          score += 24;
          idHit = true;
          break;
        }
        if (rawDesc.includes(id) || rawCat.includes(id)) {
          score += 20;
          idHit = true;
          break;
        }
      }
      if (nameText.includes(nt)) score += idHit ? 0 : 10;
      else if (kwText.includes(nt)) score += idHit ? 0 : 6;
      else if (descText.includes(nt)) score += idHit ? 2 : 5;
      else if (catText.includes(nt)) score += idHit ? 0 : 4;
    } else if (nameText.includes(nt)) score += 8;
    else if (kwText.includes(nt)) score += 4;
    else if (catText.includes(nt)) score += 3;
    else if (descText.includes(nt)) score += 2;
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
  // 本地文件夹来源：绝对路径（宿主只接受绝对路径的 file:/link: 或裸绝对路径）
  if (typeof entry.localPath === 'string' && entry.localPath) return entry.localPath;
  if (entry.npm) return entry.npm;
  if (entry.install) {
    const s = extractSpec(entry.install);
    if (s) return s;
  }
  if (typeof entry.git === 'string' && entry.git) return entry.git;
  if (entry.owner && entry.name) return `github:${entry.owner}/${entry.name}`;
  if (typeof entry.repo === 'string' && entry.repo) return entry.repo;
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
  const out = {
    name: e.name,
    install: installSpecOf(e),
  };
  if (e.npm) out.npm = e.npm;
  if (typeof e.description === 'string') out.description = e.description.slice(0, 160);
  if (e.downloads !== undefined && e.downloads !== null) out.downloads = e.downloads;
  if (e.stars !== undefined && e.stars !== null) out.stars = e.stars;
  return out;
}
