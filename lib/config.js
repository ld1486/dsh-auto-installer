import z from '@deepseek-ai/schemastery';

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
  // 插件来源：default = 当前在线社区目录（jsdelivr / awesome-dsh-plugin + 本地缓存）；
  // github = 某个 GitHub 仓库/目录；local = 本地文件夹。
  sourceType: editable(z.string().default('default')),
  githubSource: editable(z.string().default('')),
  localPath: editable(z.string().default('')),
  // 安装后是否立即热重载插件（宿主 hmr 服务；与 dsh-unlag 的刷新同源），默认开。
  hotReload: editable(z.boolean().default(true)),
  // 安装后是否自动补齐插件需要的依赖（npm 依赖由宿主 pnpm 安装；
  // ffmpeg/ffprobe 等系统工具由 lib/deps.js 自动下载预编译二进制并加入 PATH），默认开。
  installDependencies: editable(z.boolean().default(true)),
  maxCandidates: editable(z.number().default(5)),
  allowlist: editable(z.string().default('')),
  denylist: editable(z.string().default('')),
}).loose();

export const CATALOG_URLS = [
  'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json',
  'https://awesome-dsh-plugin.com/plugins.json',
];

export const COOLDOWN_MS = 60_000;
export const FETCH_TIMEOUT_MS = 15_000;
export const PICK_TIMEOUT_MS = 15_000;
