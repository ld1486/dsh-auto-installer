// 安全读宿主对象/服务的辅助函数。
// Cordis 对「未声明」的服务直接读属性会 throw，所以一律 try/catch 兜底。

export const prop = (obj, key) => {
  try { return obj?.[key]; } catch { return undefined; }
};

export function service(ctx, name) {
  try { return ctx?.get?.(name); } catch { return undefined; }
}

export function log(ctx, level, msg) {
  try {
    const logger = prop(ctx, 'logger');
    if (logger && typeof logger[level] === 'function') {
      logger[level](`[dsh-auto-installer] ${msg}`);
      return;
    }
  } catch {}
  try { (console[level] ?? console.log)(`[dsh-auto-installer] ${msg}`); } catch {}
}

export const bool = (v, dflt) => (v === undefined || v === null ? dflt : !!v);

// 新宿主可能把 config 字段作为 live reference 交回（带 .get()），须先取值（dshmarket #1144）。
export const valueOf = (field) => (field && typeof field.get === 'function' ? field.get() : field);
