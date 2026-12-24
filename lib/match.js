import { valueOf } from './util.js';

// ---------- 匹配 ----------
// 输入既可以是工具名（web_search、unlag_refresh），也可以是自然语言需求
// （「帮我找一个能联网搜索的插件」「read pdf」）。目录条目没有结构化的「能力」字段，
// 只能靠 name / npm / 中英文描述 / 分类 做关键词召回：
//   - 英文：按词切分、去停用词，保留 2~3 词的原文短语（web search）；
//   - 中文：先去掉口语停用词，再切成整段 + bigram（网页搜索 → 网页搜索 / 网页 / 页搜 / 搜索），
//     避免把整句话当成一个 token 导致一个都匹配不上；
//   - 概念扩展：中英文常见能力词互相映射（语音转文字 → whisper / transcri / speech / stt …；
//     主题 → theme / skin / appearance …），弥补描述语言与分类 id 不一致。
const CJK_RE = /[\u4e00-\u9fa5]/;
const CJK_SINGLE_RE = /^[\u4e00-\u9fa5]$/;

const EN_STOP = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'for', 'of', 'to', 'in', 'on', 'at', 'by', 'from',
  'with', 'without', 'into', 'onto', 'over', 'under', 'about', 'as', 'is', 'are', 'was', 'were', 'be', 'been',
  'being', 'am', 'do', 'does', 'did', 'done', 'have', 'has', 'had', 'can', 'could', 'would', 'should', 'will',
  'shall', 'may', 'might', 'must', 'i', 'me', 'my', 'mine', 'you', 'your', 'yours', 'we', 'us', 'our', 'ours',
  'they', 'them', 'their', 'he', 'she', 'it', 'its', 'this', 'that', 'these', 'those', 'there', 'here', 'what',
  'which', 'who', 'whom', 'whose', 'when', 'where', 'why', 'how', 'not', 'no', 'nor', 'so', 'than', 'too', 'very',
  'just', 'also', 'only', 'own', 'same', 'some', 'any', 'all', 'both', 'each', 'few', 'more', 'most', 'other',
  'such', 'get', 'gets', 'got', 'getting', 'make', 'makes', 'made', 'let', 'lets', 'please', 'help', 'need',
  'needs', 'needed', 'want', 'wants', 'wanted', 'find', 'finds', 'finding', 'plugin', 'plugins', 'tool', 'tools',
  'install', 'installs', 'installed', 'installing', 'installation', 'add', 'adds', 'added', 'adding', 'use', 'uses',
  'used', 'using', 'work', 'works', 'working', 'available', 'capable', 'capability', 'capabilities', 'support',
  'supports', 'supported', 'supporting', 'like', 'something', 'anything', 'everything', 'stuff', 'thing', 'things',
  'way', 'ways', 'via', 'able', 'enable', 'enabled', 'enables', 'give', 'gives', 'provide', 'provides', 'providing',
  'one', 'ones', 'new', 'best', 'good', 'great', 'nice', 'simple', 'easy', 'powerful', 'based', 'built', 'written',
  'open', 'source', 'opensource', 'want', 'let', 'me', 'my', 'i', 'dont', 'doesnt', 'im', 'ive',
]);

// 中文口语停用词（长词在前，先长后短替换）。只收多字词与语气助词，避免把「能力」「用户」拆坏。
const ZH_STOP = [
  '帮我找一下', '帮我找', '帮我', '帮忙找', '帮忙', '请帮', '我想找', '我想要', '我想', '我要', '想要', '想找', '想装',
  '需要', '有没有', '有哪些', '推荐', '找一个', '找个', '找一款', '一款', '一个', '一种', '一些', '装上', '装个',
  '装一个', '安装', '插件', '工具', '功能', '能够', '可以', '用于', '用来', '支持', '实现', '进行', '一下', '什么',
  '怎么', '如何', '哪些', '哪个', '这个', '那个', '的', '了', '吗', '呢', '啊', '吧', '呀', '这', '那', '哪',
];

// 概念 → 触发词 → 扩展 token。扩展 token 直接参与打分（包含匹配），中英文都可用。
const CONCEPTS = [
  { terms: ['搜索', '搜', '检索', '联网', '上网', '查资料', 'search', 'google', 'bing', 'duckduckgo', 'searxng', 'tavily', 'exa', 'brave', '查询'],
    expand: ['search', 'web', '搜索', '联网', '检索', 'internet', 'online'] },
  { terms: ['浏览器', '浏览网页', '打开网页', '网页自动化', 'browser', 'playwright', 'puppeteer', 'selenium', 'chrome', 'edge', 'chromium'],
    expand: ['browser', 'playwright', 'puppeteer', 'selenium', 'chrome', '浏览器'] },
  { terms: ['语音转文字', '语音识别', '语音输入', '听写', '转写', '语音转写', 'transcri', 'whisper', 'speech to text', 'stt', 'dictation'],
    expand: ['transcri', 'whisper', 'speech', 'dictation', 'stt', '语音识别', '语音输入', '语音转文字', '听写', '转写'] },
  { terms: ['文字转语音', '语音合成', '语音朗读', '朗读', 'tts', 'text to speech', '配音', '语音播报', '语音回复'],
    expand: ['tts', 'speech', 'voice', '语音合成', '朗读', '配音', '播报'] },
  { terms: ['语音', '声音', '录音', '麦克风', 'voice', 'audio', 'microphone'],
    expand: ['voice', 'audio', '语音', '麦克风', '录音'] },
  { terms: ['截图', '截屏', 'screenshot', '截取屏幕', '屏幕截图', '录屏'],
    expand: ['screenshot', 'capture', '截图', '截屏', '录屏'] },
  { terms: ['画图', '绘图', '生成图片', '生成图像', '图片生成', '文生图', '生图', 'image generation', 'generate image', 'draw', '配图', '海报'],
    expand: ['image', 'generat', 'draw', '图片', '绘图', '生成', '海报'] },
  { terms: ['ocr', '图片识别', '图像识别', '识别图片', '识别文字', '文字识别', '看图', 'vision', '图片转文字', '提取文字', '扫描件'],
    expand: ['ocr', 'vision', 'image', '图片', '识别', '文字', '提取'] },
  { terms: ['视频', 'video', 'youtube', 'bilibili', 'b站', '抖音', '短视频'],
    expand: ['video', '视频', 'youtube', 'bilibili', '抖音'] },
  { terms: ['下载', 'download', 'downloader', 'yt-dlp', 'ytdlp'],
    expand: ['download', '下载', 'yt dlp', 'ytdlp'] },
  { terms: ['翻译', 'translate', 'translation', 'translator', '双语', '中英'],
    expand: ['translat', '翻译', '双语'] },
  { terms: ['记忆', '记住', '回忆', 'memory', 'recall', '知识库', 'knowledge', 'rag', '长期记忆'],
    expand: ['memory', 'recall', '记忆', '知识库', 'knowledge', 'rag'] },
  { terms: ['定时', '计划任务', '周期任务', '提醒', 'cron', 'schedule', 'scheduled', 'scheduler', 'reminder', 'timer', 'alarm', '日历', 'calendar'],
    expand: ['cron', 'schedul', 'timer', 'reminder', 'alarm', '定时', '提醒', '日历', 'calendar'] },
  { terms: ['邮件', '邮箱', '发信', '收信', 'email', 'mail', 'smtp', 'inbox', 'gmail'],
    expand: ['email', 'mail', 'smtp', 'inbox', '邮件', '邮箱'] },
  { terms: ['通知', '推送', 'notify', 'notification', 'push', 'webhook'],
    expand: ['notify', 'notification', 'push', 'webhook', '通知', '推送'] },
  { terms: ['飞书', 'feishu', 'lark', '钉钉', 'dingtalk', '企业微信', 'wecom', '微信', 'wechat', 'telegram', 'discord', 'slack', 'qq'],
    expand: ['feishu', 'lark', '钉钉', 'dingtalk', 'wecom', '企业微信', '微信', 'wechat', 'telegram', 'discord', 'slack', 'qq'] },
  { terms: ['主题', '皮肤', '外观', '配色', '壁纸', 'theme', 'skin', 'appearance', 'wallpaper'],
    expand: ['theme', 'skin', 'appearance', 'wallpaper', '主题', '皮肤', '外观', '配色', '壁纸'] },
  { terms: ['界面', 'ui', '侧边栏', 'sidebar', '面板', 'panel', '按钮', 'button'],
    expand: ['ui', 'sidebar', 'panel', '界面', '侧边栏'] },
  { terms: ['音乐', 'music', '网易云', 'qq音乐', 'spotify', '歌'],
    expand: ['music', '音乐', '网易云', 'spotify', '歌'] },
  { terms: ['天气', 'weather', '气温', '预报'],
    expand: ['weather', '天气', '气温', '预报'] },
  { terms: ['地图', 'map', 'maps', '导航', '位置', '定位'],
    expand: ['map', 'maps', '导航', '定位', '位置'] },
  { terms: ['图表', '流程图', 'mermaid', 'diagram', 'chart', 'excalidraw', '画布', 'canvas', 'plot', '可视化', 'visualiz'],
    expand: ['chart', 'diagram', 'mermaid', 'excalidraw', 'canvas', 'plot', '可视化', '图表', '流程图'] },
  { terms: ['思维导图', 'mindmap', 'mind map', 'xmind'],
    expand: ['mindmap', 'mind map', '思维导图', 'xmind'] },
  { terms: ['笔记', '记事', 'note', 'notes', '备忘录', 'memo', 'obsidian', 'notion', 'flomo'],
    expand: ['note', 'notes', 'obsidian', 'notion', 'flomo', '笔记', '备忘录'] },
  { terms: ['git', 'github', 'gitlab', 'commit', 'pull request', '代码审查', 'code review', 'review', '审查'],
    expand: ['git', 'github', 'gitlab', 'commit', 'review', '审查'] },
  { terms: ['终端', '命令行', 'terminal', 'shell', 'bash', 'powershell', 'cmd'],
    expand: ['terminal', 'shell', 'bash', 'powershell', 'command', '终端', '命令'] },
  { terms: ['远程', 'ssh', 'remote', '服务器', 'server', '云服务器', 'vps'],
    expand: ['ssh', 'remote', 'server', '远程', '服务器'] },
  { terms: ['文件', '文件夹', '目录', 'file', 'files', 'folder', 'directory', '资源管理器'],
    expand: ['file', 'folder', 'directory', '文件', '目录', '文件夹'] },
  { terms: ['数据库', 'database', 'sql', 'sqlite', 'mysql', 'postgres', 'mongo'],
    expand: ['database', 'sql', 'sqlite', 'mysql', 'postgres', '数据库'] },
  { terms: ['代码', '编程', 'code', 'coding', 'developer', 'ide', '编辑器'],
    expand: ['code', 'coding', 'developer', 'ide', '编辑器', '代码'] },
  { terms: ['技能', 'skill', 'skills', '提示词', 'prompt', '预设', 'preset'],
    expand: ['skill', 'prompt', 'preset', '技能', '提示词'] },
  { terms: ['人格', '角色', '人设', 'persona', '角色扮演'],
    expand: ['persona', '人设', '角色', '人格'] },
  { terms: ['会话', '对话', '聊天', 'session', 'chat', '历史记录'],
    expand: ['session', 'chat', 'history', '会话', '对话', '聊天', '历史'] },
  { terms: ['游戏', 'game', '娱乐', '宠物', '桌宠', 'pet', '动漫', '二次元', '表情包', 'meme'],
    expand: ['game', 'fun', 'pet', '桌宠', '游戏', '宠物', '表情包'] },
  { terms: ['监控', '状态', '监测', 'monitor', 'status', '用量', '统计', 'token', '费用', 'cost', '账单'],
    expand: ['monitor', 'status', 'usage', 'cost', '监控', '状态', '统计', '费用'] },
  { terms: ['自动化', 'automat', 'workflow', '工作流', '编排', 'subagent', '子代理'],
    expand: ['automat', 'workflow', 'agent', 'subagent', '自动化', '工作流'] },
  { terms: ['网络', 'network', 'http', 'api', '抓取', '爬虫', 'crawl', 'scrape', 'fetch', '网页抓取', '网页内容'],
    expand: ['network', 'http', 'api', 'fetch', 'crawl', 'scrape', '抓取', '爬虫', '网页'] },
  { terms: ['rss', '新闻', 'news', '资讯', '订阅'],
    expand: ['rss', 'news', '订阅', '新闻', '资讯'] },
  { terms: ['股票', '基金', '行情', 'finance', 'stock', 'crypto', '汇率', '记账'],
    expand: ['stock', 'finance', 'crypto', '汇率', '记账', '行情'] },
  { terms: ['安全', 'security', '密钥', '密码', 'password', 'secret', '加密'],
    expand: ['security', 'secret', 'password', '安全', '加密'] },
  { terms: ['插件市场', '插件商店', '插件管理', 'marketplace', 'market', 'install'],
    expand: ['market', 'marketplace', 'plugin manager', '插件市场', '市场', '安装', '管理'] },
  { terms: ['模型', 'model', 'llm', 'openai', 'claude', 'gemini', 'deepseek', '提供商', 'provider'],
    expand: ['model', 'llm', 'provider', '模型', '提供商'] },
  { terms: ['身份', 'identity', '账号', '登录', 'auth', 'login', 'cookie'],
    expand: ['identity', 'auth', 'login', '账号', '登录', '身份'] },
];

function termHit(q, term) {
  const t = String(term || '').toLowerCase();
  if (!t) return false;
  if (/^[a-z0-9+#.]+$/.test(t)) {
    // 短英文词（ui / git / pr / pdf / ocr …）必须整词匹配，避免 "build" 命中 ui、"digital" 命中 git。
    if (t.length <= 3) {
      const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?:^|[^a-z0-9])${esc}(?:[^a-z0-9]|$)`).test(q);
    }
    return q.includes(t);
  }
  return q.includes(t);
}

export function toolTokens(toolName) {
  const s = String(toolName || '').toLowerCase().replace(/[_\-./]+/g, ' ').replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ').trim();
  if (!s) return [];
  const out = [];
  const seen = new Set();
  const push = (t) => {
    const v = String(t || '').trim();
    if (!v || seen.has(v)) return;
    seen.add(v);
    out.push(v);
  };
  const rawWords = s.split(/\s+/).filter(Boolean);

  // 1) 纯英文 2~3 词原文短语（web search / read pdf / read video）
  if (!CJK_RE.test(s) && rawWords.length >= 2 && rawWords.length <= 3) push(s);

  // 2) 英文单词（去停用词）
  for (const w of rawWords) {
    if (CJK_RE.test(w)) continue;
    if (w.length < 2 || EN_STOP.has(w)) continue;
    push(w);
  }

  // 3) 中文：先去掉口语停用词，再按连续汉字段切出整段 + bigram
  let zh = s;
  for (const w of ZH_STOP) zh = zh.split(w).join(' ');
  for (const run of zh.match(/[\u4e00-\u9fa5]+/g) || []) {
    if (run.length === 1) { push(run); continue; }
    push(run);
    for (let i = 0; i < run.length - 1; i++) push(run.slice(i, i + 2));
  }

  // 4) 概念扩展（中英文互译 + 同义能力词）
  const q = ` ${s} `;
  for (const concept of CONCEPTS) {
    if (!concept.terms.some((t) => termHit(q, t))) continue;
    for (const ex of concept.expand) push(ex);
  }
  return out;
}

const flatText = (s) => String(s || '').toLowerCase().replace(/[_\-./]+/g, ' ');

export function scoreEntry(e, tokens) {
  const rawName = ((e.name || '') + ' ' + (e.npm || '')).toLowerCase();
  // 中英文描述都参与打分（社区目录的 description 通常是 { zh, en }）
  const rawDesc = [e.description, e.descriptionEn, e.descriptionZh].filter(Boolean).join(' ').toLowerCase();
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
    // 单个汉字（停用词切完剩下的零散字）只给很低的权重，避免「图」「网」这类字把无关插件抬上来。
    const w = CJK_SINGLE_RE.test(nt) ? 0.35 : 1;
    if (nt.includes(' ')) {
      // 多词工具名（如 read_video）：先看原文里是否出现精确标识符（下划线/连字符/连写），
      // 精确命中远比 "read" 命中 "reader" 之类的泛词强。
      const ids = [nt.replace(/ /g, '_'), nt.replace(/ /g, '-'), nt.replace(/ /g, '')];
      let idHit = false;
      for (const id of ids) {
        if (rawName.includes(id) || rawKw.includes(id)) {
          score += 24 * w;
          idHit = true;
          break;
        }
        if (rawDesc.includes(id) || rawCat.includes(id)) {
          score += 20 * w;
          idHit = true;
          break;
        }
      }
      if (nameText.includes(nt)) score += (idHit ? 0 : 10) * w;
      else if (kwText.includes(nt)) score += (idHit ? 0 : 6) * w;
      else if (descText.includes(nt)) score += (idHit ? 2 : 5) * w;
      else if (catText.includes(nt)) score += (idHit ? 0 : 4) * w;
    } else if (nameText.includes(nt)) score += 8 * w;
    else if (kwText.includes(nt)) score += 4 * w;
    else if (catText.includes(nt)) score += 3 * w;
    else if (descText.includes(nt)) score += 2 * w;
  }
  // 精确标识符加权：用户直接写插件名或 npm 包名（如 dshmarket）时，让这个插件本身排到第一，
  // 而不是被概念扩展出来的同义词（market/plugin manager/插件市场…）淹没。
  const exactIds = [String(e.npm || '').trim().toLowerCase(), String(e.name || '').trim().toLowerCase()].filter(Boolean);
  for (const t of tokens) {
    const nt = String(t || '').trim().toLowerCase();
    if (nt && exactIds.includes(nt)) { score += 40; break; }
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
  if (typeof e.description === 'string') out.description = e.description.slice(0, 200);
  if (Array.isArray(e.categories) && e.categories.length) out.categories = e.categories;
  if (e.downloads !== undefined && e.downloads !== null) out.downloads = e.downloads;
  if (e.stars !== undefined && e.stars !== null) out.stars = e.stars;
  return out;
}
