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
