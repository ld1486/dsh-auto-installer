/**
 * 插件依赖补齐：
 *   1. npm 依赖：宿主 pluginManager.installBundle 走 pnpm add，pnpm 会安装包的
 *      dependencies / optionalDependencies 并提升到 profile 的 node_modules。
 *   2. 系统工具依赖（npm 装不到的二进制，例如 dsh-media-tools 需要的 ffmpeg 与
 *      ffprobe）：本模块在安装插件后自动检测；缺失时从 npm registry 下载官方预编译
 *      包（@ffmpeg-installer/*、@ffprobe-installer/*），只解包其中的可执行文件到
 *      ~/.dsh/dsh-auto-installer/deps/bin，并把该目录加入当前进程的 PATH。
 *      宿主子进程运行时会继承当前进程 PATH，因此插件直接按名称解析即可找到它们。
 *
 * 安全与容错：仅在安装成功后触发；下载超时/失败/解包失败只记录警告并回报结果，
 * 不阻塞插件本身的安装；不会执行任何包里的脚本（只解 tar 里的二进制并 -version 校验）。
 */
import { existsSync, mkdirSync, writeFileSync, renameSync, chmodSync, statSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, delimiter, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { service, prop, bool, valueOf, log } from './util.js';

const METADATA_TIMEOUT_MS = 20_000;
const DOWNLOAD_TIMEOUT_MS = 300_000;
const VERIFY_TIMEOUT_MS = 20_000;

// 已知需要外部可执行文件的插件（键为 npm 包名/插件名的小写）。
// 以后其它插件需要系统工具时，可在此登记，或在它的 package.json 里声明
// `dsh.systemDependencies: ["cmd", ...]` / `dsh.autoInstaller.dependencies: [...]`。
const KNOWN_BIN_DEPS = {
  'dsh-media-tools': ['ffmpeg', 'ffprobe'],
};

// npm 上自带二进制文件的预编译包（仅列出确认存在的平台；其余平台会明确报错）。
const BIN_PACKAGES = {
  ffmpeg: {
    'win32-x64': '@ffmpeg-installer/win32-x64',
    'linux-x64': '@ffmpeg-installer/linux-x64',
  },
  ffprobe: {
    'win32-x64': '@ffprobe-installer/win32-x64',
    'linux-x64': '@ffprobe-installer/linux-x64',
  },
};

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh');
}

export function depsRootDir() {
  return join(dshHome(), 'dsh-auto-installer', 'deps');
}

export function depsBinDir() {
  return join(depsRootDir(), 'bin');
}

function exeNameOf(command) {
  return process.platform === 'win32' ? `${command}.exe` : command;
}

/** 把 deps/bin 放到当前进程 PATH 的最前面（已存在则跳过）。 */
export function ensureDepsOnPath() {
  try {
    const dir = depsBinDir();
    if (!existsSync(dir)) return false;
    const cur = process.env.PATH || process.env.Path || '';
    const parts = cur.split(delimiter).filter(Boolean);
    let present = false;
    for (const p of parts) {
      try {
        if (resolve(p).toLowerCase() === resolve(dir).toLowerCase()) { present = true; break; }
      } catch {}
    }
    if (!present) process.env.PATH = dir + (cur ? delimiter + cur : '');
    return true;
  } catch {
    return false;
  }
}

/** 在 PATH 中查找可执行文件（用于判断系统是否已有 ffmpeg 等）。 */
export function findOnPath(command) {
  try {
    const exts = process.platform === 'win32'
      ? (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
      : [''];
    const dirs = (process.env.PATH || process.env.Path || '').split(delimiter).filter(Boolean);
    for (const dir of dirs) {
      for (const ext of exts) {
        const full = join(dir, command + ext);
        try {
          if (existsSync(full) && statSync(full).isFile()) return full;
        } catch {}
      }
    }
  } catch {}
  return undefined;
}

function verifyExecutable(file) {
  try {
    const r = spawnSync(file, ['-version'], { timeout: VERIFY_TIMEOUT_MS, windowsHide: true, encoding: 'utf8' });
    return !r.error && r.status === 0;
  } catch {
    return false;
  }
}

/** 纯 JS 解包 .tgz：找到名为 exeFileName 的文件并返回其内容（不落盘、不执行脚本）。 */
export function extractBinaryFromTgz(tgzBuffer, exeFileName) {
  const tar = gunzipSync(tgzBuffer);
  const want = String(exeFileName).toLowerCase();
  let offset = 0;
  let pendingLongName;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    let allZero = true;
    for (let i = 0; i < 512; i++) if (header[i] !== 0) { allZero = false; break; }
    if (allZero) break;
    const name = header.toString('utf8', 0, 100).replace(/\0.*$/, '');
    const prefix = header.toString('utf8', 345, 500).replace(/\0.*$/, '');
    const full = prefix ? `${prefix}/${name}` : name;
    const sizeRaw = header.toString('utf8', 124, 136).replace(/\0.*$/, '').trim();
    const size = parseInt(sizeRaw, 8) || 0;
    const type = header[156];
    const dataStart = offset + 512;
    if (type === 0x4c /* 'L' GNU long name */) {
      pendingLongName = tar.toString('utf8', dataStart, dataStart + size).replace(/\0.*$/, '');
    } else {
      const entryName = pendingLongName || full;
      pendingLongName = undefined;
      const base = entryName.split('/').pop().toLowerCase();
      if (base === want) return Buffer.from(tar.subarray(dataStart, dataStart + size));
    }
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  throw new Error(`tarball 里没有找到可执行文件 ${exeFileName}`);
}

function registryOrder(config) {
  const region = String(valueOf(config?.region) || 'china').toLowerCase();
  const mirror = 'https://registry.npmmirror.com/';
  const official = 'https://registry.npmjs.org/';
  return region === 'global' ? [official, mirror] : [mirror, official];
}

function packumentUrl(registry, pkg) {
  const encoded = pkg.startsWith('@')
    ? '@' + encodeURIComponent(pkg.slice(1))
    : encodeURIComponent(pkg);
  return registry + encoded;
}

export async function resolveTarballUrl(pkg, config) {
  const errors = [];
  for (const registry of registryOrder(config)) {
    try {
      const r = await fetch(packumentUrl(registry, pkg), {
        headers: { 'user-agent': 'dsh-auto-installer' },
        signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      const latest = j?.['dist-tags']?.latest;
      const v = latest ? j?.versions?.[latest] : undefined;
      const url = v?.dist?.tarball;
      if (typeof url !== 'string' || !url) throw new Error('元数据缺少 dist.tarball');
      return { url, version: latest, registry };
    } catch (e) {
      errors.push(`${registry}: ${e?.message ?? e}`);
    }
  }
  throw new Error(`无法解析 ${pkg} 的下载地址（${errors.join('；')}）`);
}

async function downloadTarball(url) {
  const r = await fetch(url, {
    headers: { 'user-agent': 'dsh-auto-installer' },
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    redirect: 'follow',
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

async function provisionOne(ctx, config, command) {
  const existing = findOnPath(command);
  if (existing) return { command, ok: true, path: existing, existing: true };

  const platformKey = `${process.platform}-${process.arch}`;
  const pkg = BIN_PACKAGES[command]?.[platformKey];
  if (!pkg) {
    return { command, ok: false, error: `当前平台 ${platformKey} 没有可自动安装的 ${command} 预编译包` };
  }

  const exeName = exeNameOf(command);
  const binDir = depsBinDir();
  const dest = join(binDir, exeName);
  if (existsSync(dest) && verifyExecutable(dest)) {
    ensureDepsOnPath();
    return { command, ok: true, path: dest, cached: true, package: pkg };
  }

  try {
    log(ctx, 'info', `provisioning dependency ${command} via ${pkg} (${platformKey})`);
    const tarInfo = await resolveTarballUrl(pkg, config);
    const tgz = await downloadTarball(tarInfo.url);
    const binary = extractBinaryFromTgz(tgz, exeName);
    mkdirSync(binDir, { recursive: true });
    const tmp = dest + `.download-${process.pid}`;
    writeFileSync(tmp, binary);
    if (process.platform !== 'win32') { try { chmodSync(tmp, 0o755); } catch {} }
    try {
      renameSync(tmp, dest);
    } catch (e) {
      // Windows 上目标已存在时 rename 可能失败：直接覆盖。
      try { writeFileSync(dest, binary); } catch (e2) { throw e2; }
    }
    ensureDepsOnPath();
    if (!verifyExecutable(dest)) throw new Error(`${command} 已下载但无法执行（-version 校验失败）`);
    log(ctx, 'info', `dependency ${command} installed: ${dest} (${pkg}@${tarInfo.version})`);
    return { command, ok: true, path: dest, installed: true, package: pkg, version: tarInfo.version };
  } catch (e) {
    return { command, ok: false, error: String(e?.message ?? e) };
  }
}

function requirementsOf(pkgName, pluginDir) {
  const key = String(pkgName || '').toLowerCase();
  const out = [];
  const add = (c) => { if (typeof c === 'string' && c.trim() && !out.includes(c.trim())) out.push(c.trim()); };
  for (const c of KNOWN_BIN_DEPS[key] || []) add(c);
  if (pluginDir) {
    try {
      const pkgFile = join(pluginDir, 'package.json');
      if (existsSync(pkgFile)) {
        const j = JSON.parse(readText(pkgFile).replace(/^\uFEFF/, ''));
        const dsh = j?.dsh;
        const declared = dsh?.systemDependencies ?? dsh?.autoInstaller?.dependencies ?? dsh?.autoInstaller?.binaries;
        if (Array.isArray(declared)) for (const c of declared) add(c);
      }
    } catch {}
  }
  return out;
}

function readText(file) {
  return readFileSync(file, 'utf8');
}

function pluginDirOf(ctx, pkgName) {
  try {
    const manager = service(ctx, 'pluginManager');
    const dir = prop(prop(manager, 'profile'), 'dir');
    if (typeof dir === 'string' && dir) return join(dir, 'node_modules', pkgName);
  } catch {}
  return undefined;
}

/**
 * 为刚安装（或已安装）的插件补齐依赖。永不抛错，返回可 JSON 化的结果：
 *   { status: 'ready'|'partial'|'failed'|'nothing-needed', plugin, tools: [...], binDir }
 */
export async function ensurePluginDependencies(ctx, config, plugin, options = {}) {
  const pkgName = typeof plugin === 'string' ? plugin : (plugin?.npm || plugin?.name || '');
  if (!pkgName) return { status: 'nothing-needed', plugin: '', tools: [] };
  if (bool(valueOf(config?.installDependencies), true) === false) {
    return { status: 'skipped', plugin: pkgName, tools: [] };
  }
  const pluginDir = options.pluginDir || pluginDirOf(ctx, pkgName);
  const requirements = requirementsOf(pkgName, pluginDir);
  if (requirements.length === 0) return { status: 'nothing-needed', plugin: pkgName, tools: [] };

  const tools = [];
  for (const command of requirements) {
    try {
      tools.push(await provisionOne(ctx, config, command));
    } catch (e) {
      tools.push({ command, ok: false, error: String(e?.message ?? e) });
    }
  }
  const okCount = tools.filter((t) => t.ok).length;
  const status = okCount === tools.length ? 'ready' : (okCount > 0 ? 'partial' : 'failed');
  return { status, plugin: pkgName, tools, binDir: depsBinDir() };
}
