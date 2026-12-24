/**
 * dsh-auto-installer 浏览器半（ModuleLoader 工厂，id 必须是 npm 包名）。
 *
 * 设置页「插件来源与安全」：
 *   - 插件来源：默认在线社区目录 / GitHub 仓库或目录 / 本地文件夹
 *   - 安全：总开关 enabled、安装前确认 requireApproval、自动安装 autoInstall、
 *           allowlist / denylist、npm 镜像区域 region、最多候选数 maxCandidates
 *   - 热重载：hotReload（安装或变更后经宿主 hmr 服务立即生效，与 dsh-unlag 刷新同源）
 *
 * 读写走宿主 configForms 缝（namespace = Loader 行 id 'dsh-auto-installer'）。
 */
window.__ModuleLoader__.load({
  id: 'dsh-auto-installer',
  factory: function (require) {
    var React = require('react');
    var h = React.createElement;

    var SETTINGS_NS = 'dsh-auto-installer';

    var CARD_STYLE =
      '.dai-card{font-size:13px;line-height:1.6;color:inherit;background:var(--dsw-alias-bg-l1,rgba(127,127,127,.07));border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));border-radius:12px;padding:14px 16px}' +
      '.dai-card h3{margin:0 0 6px;font-size:15px;font-weight:600}' +
      '.dai-desc{opacity:.8;margin:0 0 10px}' +
      '.dai-status{display:inline-flex;align-items:center;gap:6px;font-size:12px;padding:3px 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,currentColor);opacity:.78;margin-bottom:4px}' +
      '.dai-status .dot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-success,#4caf50)}' +
      '.dai-sec{display:flex;align-items:center;gap:7px;margin:16px 0 2px;font-size:12px;font-weight:700;letter-spacing:.02em;opacity:.72}' +
      '.dai-sec:before{content:"";width:3px;height:12px;border-radius:2px;background:var(--dsw-alias-brand-primary,#4f8cff)}' +
      '.dai-row{padding:9px 0;border-bottom:1px dashed var(--dsw-alias-border-l2,rgba(127,127,127,.16))}' +
      '.dai-row:last-child{border-bottom:0;padding-bottom:2px}' +
      '.dai-row-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:5px}' +
      '.dai-k{font-size:12.5px;font-weight:600}' +
      '.dai-d{font-size:11.5px;line-height:1.55;opacity:.74;margin-top:3px}' +
      '.dai-in{font:inherit;font-size:12px;line-height:1.5;padding:5px 9px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.4));background:var(--dsw-alias-bg-l2,rgba(127,127,127,.12));color:inherit;min-width:200px;flex:1 1 260px;box-sizing:border-box}' +
      '.dai-in:disabled{opacity:.5}' +
      '.dai-in:focus{outline:1.5px solid var(--dsw-alias-brand-primary,#4f8cff);outline-offset:0}' +
      '.dai-area{min-height:54px;resize:vertical;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;margin-top:5px;width:100%;display:block}' +
      '.dai-select{flex:0 1 190px;min-width:130px;max-width:100%}' +
      '.dai-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));column-gap:20px}' +
      '.dai-grid .dai-row{border-bottom:0}' +
      '.dai-btn{font:inherit;font-size:11.5px;line-height:1.4;padding:5px 12px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,currentColor);background:transparent;color:inherit;cursor:pointer;opacity:.82;white-space:nowrap}' +
      '.dai-btn:hover:not(:disabled){opacity:1}' +
      '.dai-btn:disabled{opacity:.35;cursor:default}' +
      '.dai-btn.primary{background:var(--dsw-alias-brand-primary,#4f8cff);border-color:transparent;color:#fff;opacity:.95;padding:6px 18px;font-weight:600}' +
      '.dai-btn.primary:hover:not(:disabled){opacity:1}' +
      '.dai-radios{display:flex;flex-direction:column;gap:7px;margin-top:6px}' +
      '.dai-radio{display:flex;align-items:flex-start;gap:8px;font-size:12.5px;cursor:pointer;line-height:1.45}' +
      '.dai-radio input{margin-top:3px;accent-color:var(--dsw-alias-brand-primary,#4f8cff)}' +
      '.dai-radio .sub{display:block;font-size:11.5px;opacity:.7;line-height:1.5;font-weight:400}' +
      '.dai-toggle-row{display:flex;align-items:center;justify-content:space-between;gap:16px}' +
      '.dai-toggle-text{flex:1 1 auto;min-width:0}' +
      '.dai-switch{position:relative;display:inline-flex;flex:0 0 auto;width:36px;height:20px;cursor:pointer}' +
      '.dai-switch input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer;z-index:1}' +
      '.dai-switch input:disabled{cursor:default}' +
      '.dai-switch-track{position:absolute;inset:0;border-radius:999px;background:var(--dsw-alias-bg-l2,rgba(127,127,127,.3));border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.32));transition:background .15s ease,border-color .15s ease;pointer-events:none}' +
      '.dai-switch-track:after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.28);transition:transform .15s ease}' +
      '.dai-switch input:checked+.dai-switch-track{background:var(--dsw-alias-brand-primary,#4f8cff);border-color:transparent}' +
      '.dai-switch input:checked+.dai-switch-track:after{transform:translateX(16px)}' +
      '.dai-switch input:disabled+.dai-switch-track{opacity:.45}' +
      '.dai-switch input:focus-visible+.dai-switch-track{outline:2px solid var(--dsw-alias-brand-primary,#4f8cff);outline-offset:2px}' +
      '.dai-err{font-size:11.5px;color:var(--dsw-alias-danger,#e5484d);margin-top:8px}' +
      '.dai-ok{font-size:11.5px;color:var(--dsw-alias-success,#2e9e5b);margin-top:8px}' +
      '.dai-hint{font-size:11.5px;line-height:1.6;opacity:.78;margin:8px 0 0}' +
      '.dai-fallback{margin-top:10px;font-size:11.5px;line-height:1.6;opacity:.85}' +
      '.dai-fallback pre{font-size:11px;overflow-x:auto;padding:8px 10px;border-radius:8px;background:rgba(127,127,127,.12);margin:6px 0 0}' +
      '.dai-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.16))}' +
      '.dai-actions .dai-hint{margin:0;flex:1 1 200px}' +
      // 卡尾：版本 + Star / 我已支持 / 反馈建议；点「我已支持」后收敛为仓库链接 + issue 按钮
      '.dai-foot{display:flex;flex-direction:column;align-items:flex-start;gap:6px;font-size:12px;line-height:1.6;color:inherit;opacity:.85;margin-top:10px}' +
      '.dai-foot:hover{opacity:1}' +
      '.dai-foot-line{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}' +
      '.dai-foot-ver{opacity:.6;font-variant-numeric:tabular-nums}' +
      '.dai-foot-dot{opacity:.4}' +
      '.dai-foot-ask{opacity:.8;font-weight:400}' +
      // 用 !important + 更高优先级的选择器压住宿主对 a / button 的链接蓝、下划线和默认按钮底色，保证所有按钮和 issue 按钮一样是灰色描边胶囊
      '.dai-foot .dai-foot-btn,.dai-foot-collapsed .dai-foot-btn,a.dai-foot-btn:link,a.dai-foot-btn:visited{display:inline-flex;align-items:center;gap:4px;flex:none;appearance:none;-webkit-appearance:none;font:inherit;font-size:11px;font-weight:400;line-height:1.5;height:auto!important;min-height:0!important;min-width:0!important;width:auto!important;margin:0!important;padding:2px 10px!important;border-radius:999px;border:1px solid currentColor!important;background:transparent!important;color:inherit!important;cursor:pointer;text-decoration:none!important;opacity:.75;box-shadow:none!important;letter-spacing:normal}' +
      '.dai-foot .dai-foot-btn:hover,.dai-foot-collapsed .dai-foot-btn:hover{opacity:1;background:rgba(127,127,127,.12)!important;color:inherit!important;text-decoration:none!important}' +
      '.dai-foot-collapsed{display:flex;flex-direction:row;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;line-height:1.6;color:inherit;opacity:.72;margin-top:10px}' +
      '.dai-foot-collapsed .dai-foot-repo{display:inline-flex;align-items:center;gap:7px;color:inherit!important;text-decoration:none!important;opacity:.8}' +
      '.dai-foot-collapsed .dai-foot-repo:hover{opacity:1;text-decoration:underline!important}' +
      '.dai-foot-collapsed .dai-foot-repo svg{width:14px;height:14px;flex:none;display:block}' +
      '.dai-foot-collapsed a{color:inherit!important;text-decoration:none!important}';

    function injectStyle() {
      if (typeof document === 'undefined') return;
      if (document.getElementById('dai-card-style')) return;
      var s = document.createElement('style');
      s.id = 'dai-card-style';
      s.textContent = CARD_STYLE;
      document.head.appendChild(s);
    }

    // ── 本地化 ──────────────────────────────────────────────────────────────────
    function detectLang() {
      var tags = [];
      try { if (typeof document !== 'undefined' && document.documentElement) tags.push(document.documentElement.lang || ''); } catch (e) {}
      try {
        var nav = typeof navigator !== 'undefined' ? navigator : null;
        if (nav) {
          if (nav.languages && nav.languages.length) { for (var i = 0; i < nav.languages.length; i++) tags.push(nav.languages[i]); }
          if (nav.language) tags.push(nav.language);
        }
      } catch (e) {}
      for (var j = 0; j < tags.length; j++) {
        var low = String(tags[j] || '').trim().toLowerCase();
        if (low.indexOf('zh') === 0) return 'zh';
        if (low.indexOf('en') === 0) return 'en';
      }
      return 'zh';
    }
    var LANG = detectLang();

    var TBL = {
      zh: {
        title: '插件来源与安全',
        desc: '管理 dsh-auto-installer 从哪里查找插件、安装时的安全约束，以及安装后的热重载。默认保持当前在线社区目录。',
        secSource: '插件来源',
        type: '来源类型',
        typeDefault: '默认：在线社区目录',
        typeDefaultSub: 'jsDelivr 的 dsh-plugin-catalog 与 awesome-dsh-plugin.com，失败时回退本地缓存。',
        typeGithub: 'GitHub 仓库 / 目录',
        typeGithubSub: '一个 GitHub 仓库（owner/repo 或完整链接），可指向目录 JSON 或插件仓库本身。',
        typeLocal: '本地文件夹',
        typeLocalSub: '本地目录：包含目录 JSON（index.json / plugins.json / catalog.json）、单个插件包，或直接子文件夹里的插件包。',
        github: 'GitHub 地址',
        githubPh: 'owner/repo 或 https://github.com/owner/repo/tree/main/plugins',
        githubHint: '支持 owner/repo、https://github.com/owner/repo、.../tree/<branch>/<subdir>、.../blob/... 的 JSON 链接，以及直接指向目录 JSON 的 URL。通过 jsDelivr / raw.githubusercontent 抓取。',
        local: '本地文件夹',
        localPh: '例如 C:\\Users\\you\\dsh-plugins',
        localHint: '绝对路径。目录内的 index.json / plugins.json / catalog.json 会被当作目录清单；否则会扫描该文件夹（最多两层）里的 DSH 插件包（package.json 带 dsh.bundle 或 dsh.client）。',
        catalogUrl: '自定义目录 URL（可选）',
        catalogUrlPh: '留空使用内置在线目录',
        catalogUrlHint: '仅默认来源使用：优先抓取该 JSON 目录地址（http/https），留空则用内置在线社区目录与本地缓存。',
        browse: '浏览…',
        browseUnavailable: '宿主未提供目录选择服务，请手动填写路径。',
        secSecurity: '安全',
        enabled: '启用插件（enabled）',
        enabledSub: '总开关。关闭后 AI 不能主动调用 dsh_auto_install / dsh_auto_reload，也不监听 UNKNOWN_TOOL、不自动安装。',
        requireApproval: '安装前需要确认（requireApproval）',
        requireApprovalSub: '安装前按会话的审批策略走 DSH 原生审批：策略为「询问」时弹窗、只有允许一次才继续；策略为「从不询问」（如「完全权限」预设）时不弹窗、直接放行。关闭后任何策略下都不经审批直接安装，风险更高。',
        autoInstall: '缺工具时兜底自动安装（autoInstall）',
        autoInstallSub: '兜底能力：模型调用不存在的工具（UNKNOWN_TOOL）时，自动挑选并安装对应插件。关闭后只搜索并提示；AI 仍可主动调用 dsh_auto_install 搜索、安装插件。',
        allowlist: '允许名单（allowlist，可选）',
        allowlistPh: '每行一个，例如：\ndsh-unlag\ndsh-browser-cdp',
        allowlistHint: '只考虑匹配这些名称 / npm 名 / 关键词的插件；留空表示不限制。',
        denylist: '禁止名单（denylist，可选）',
        denylistPh: '每行一个插件名或关键词',
        denylistHint: '命中的插件永远不会被搜索或安装（优先级高于允许名单）。',
        region: 'npm 镜像区域（region）',
        regionHint: 'china：使用 npmmirror 镜像源；global：使用默认 npm 源。',
        regionChina: 'china（npmmirror 镜像）',
        regionGlobal: 'global（npm 官方源）',
        maxCandidates: '最多候选数（maxCandidates）',
        maxCandidatesHint: '1–20，默认 5。',
        secReload: '热重载',
        hotReload: '安装 / 变更后自动热重载（hotReload）',
        hotReloadSub: '安装完成后立即通过宿主 hmr 服务让插件生效（与 dsh-unlag 的刷新按钮同一机制，不需要用户再按刷新）。关闭后需重启 DSH。',
        reloadHint: 'AI 也可以调用工具 dsh_auto_reload 主动热重载插件（如刚改了插件配置或手动装完插件）；该工具同样受 enabled 与 hotReload 约束。',
        installDependencies: '安装插件时自动补齐依赖（installDependencies）',
        installDependenciesSub: '安装（或重试已安装的插件）时检查它的依赖：npm 依赖由宿主 pnpm 一并安装；ffmpeg / ffprobe 等系统工具缺失时自动下载官方预编译二进制到 ~/.dsh/dsh-auto-installer/deps/bin 并加入本进程 PATH（例如 dsh-media-tools 需要的 ffmpeg / ffprobe）。',
        save: '保存',
        saving: '保存中…',
        saved: '已保存，配置已立即生效。',
        rejected: '宿主拒绝了这次修改（值可能超出 schema 约束）。',
        err: '保存失败：',
        noForms: '未取到宿主设置服务（configForms 未注入）。',
        noNs: '命名空间尚未注册到宿主设置服务（插件行可能未启用或未激活）。',
        fallbackHint: '设置服务不可用，请用 bundle patch 修改：',
        loading: '正在读取设置…',
        readOnly: '当前设置不可写。',
        saveHint: '保存后立即写入插件配置，无需重启。',
        dirtyHint: '有未保存的修改。',
        needGithub: '请填写 GitHub 仓库或目录地址（owner/repo 或完整链接）。',
        needLocal: '请填写本地文件夹的绝对路径。',
        needAbsLocal: '本地文件夹必须是绝对路径（例如 C:\\plugins 或 /opt/plugins）。',
        badUrl: '自定义目录 URL 需以 http:// 或 https:// 开头。',
        badMax: '最多候选数必须是 1–20 的整数。',
        starAsk: '觉得好用？',
        starBtn: '去 GitHub 点个 Star',
        starIssue: '反馈建议 / 提 issue',
        starSupport: '我已支持',
      },
      en: {
        title: 'Sources & Security',
        desc: 'Manage where dsh-auto-installer looks up plugins, the safety constraints for installing them, and hot reload after install. The default keeps the current online community catalog.',
        secSource: 'Plugin source',
        type: 'Source type',
        typeDefault: 'Default: online community catalog',
        typeDefaultSub: 'jsDelivr dsh-plugin-catalog and awesome-dsh-plugin.com, falling back to the local cache.',
        typeGithub: 'GitHub repository / directory',
        typeGithubSub: 'A GitHub repo (owner/repo or full URL), pointing at a catalog JSON or a plugin repository itself.',
        typeLocal: 'Local folder',
        typeLocalSub: 'A local directory: a catalog JSON (index.json / plugins.json / catalog.json), a single plugin package, or plugin packages in direct subfolders.',
        github: 'GitHub source',
        githubPh: 'owner/repo or https://github.com/owner/repo/tree/main/plugins',
        githubHint: 'Accepts owner/repo, https://github.com/owner/repo, .../tree/<branch>/<subdir>, a .../blob/... JSON link, or a direct URL to a catalog JSON. Fetched via jsDelivr / raw.githubusercontent.',
        local: 'Local folder',
        localPh: 'e.g. C:\\Users\\you\\dsh-plugins',
        localHint: 'Absolute path. An index.json / plugins.json / catalog.json inside is used as the catalog; otherwise the folder is scanned (up to two levels) for DSH plugin packages (package.json with dsh.bundle or dsh.client).',
        catalogUrl: 'Custom catalog URL (optional)',
        catalogUrlPh: 'Leave empty for the built-in online catalog',
        catalogUrlHint: 'Used only with the default source: this JSON catalog URL (http/https) is tried first; leave empty to use the built-in online catalogs and local cache.',
        browse: 'Browse…',
        browseUnavailable: 'The host does not provide a directory picker; enter the path manually.',
        secSecurity: 'Security',
        enabled: 'Enable this plugin (enabled)',
        enabledSub: 'Master switch. When off, the AI cannot call dsh_auto_install / dsh_auto_reload, UNKNOWN_TOOL is not observed, and nothing is auto-installed.',
        requireApproval: 'Ask for approval before installing (requireApproval)',
        requireApprovalSub: 'Uses the session approval policy before installing: "ask" prompts and proceeds only on Allow once; "never" (e.g. the full-access preset) installs without prompting to follow that session choice. When off, installs are never gated under any policy — higher risk.',
        autoInstall: 'Fallback auto-install on missing tools (autoInstall)',
        autoInstallSub: 'Fallback only: picks and installs a plugin when a model calls a non-existent tool (UNKNOWN_TOOL). When off, it only suggests candidates; the AI can still call dsh_auto_install proactively to search and install plugins.',
        allowlist: 'Allowlist (optional)',
        allowlistPh: 'One per line, e.g.\ndsh-unlag\ndsh-browser-cdp',
        allowlistHint: 'Only plugins matching these names / npm names / keywords are considered; empty means no restriction.',
        denylist: 'Denylist (optional)',
        denylistPh: 'One plugin name or keyword per line',
        denylistHint: 'Matching plugins are never searched or installed (takes precedence over the allowlist).',
        region: 'npm registry region (region)',
        regionHint: 'china uses the npmmirror registry; global uses the default npm registry.',
        regionChina: 'china (npmmirror)',
        regionGlobal: 'global (npm default)',
        maxCandidates: 'Max candidates (maxCandidates)',
        maxCandidatesHint: '1–20, default 5.',
        secReload: 'Hot reload',
        hotReload: 'Hot reload after install / change (hotReload)',
        hotReloadSub: 'After installing, immediately asks the host hmr service to activate the plugin (the same mechanism as dsh-unlag\'s refresh button — no manual refresh). When off, restart DSH instead.',
        reloadHint: 'The AI can also call the dsh_auto_reload tool to hot-reload plugins itself (e.g. after editing plugin config or installing one manually); it is bound by enabled and hotReload above.',
        installDependencies: 'Install plugin dependencies automatically (installDependencies)',
        installDependenciesSub: 'After installing (or retrying an installed plugin), checks its dependencies: npm dependencies are installed by the host pnpm; missing system tools such as ffmpeg / ffprobe are downloaded as official prebuilt binaries into ~/.dsh/dsh-auto-installer/deps/bin and added to this process\'s PATH (e.g. ffmpeg / ffprobe required by dsh-media-tools).',
        save: 'Save',
        saving: 'Saving…',
        saved: 'Saved. The configuration is in effect now.',
        rejected: 'The host rejected this change (the value may be outside the schema constraints).',
        err: 'Save failed: ',
        noForms: 'The host settings service was not reached (configForms was not injected).',
        noNs: 'The namespace is not registered with the host settings service yet (the plugin row may be disabled or inactive).',
        fallbackHint: 'Settings service unavailable — edit the bundle patch instead:',
        loading: 'Loading settings…',
        readOnly: 'Settings are not writable right now.',
        saveHint: 'Saves to the plugin config and takes effect immediately — no restart needed.',
        dirtyHint: 'Unsaved changes.',
        needGithub: 'Enter a GitHub repository or directory (owner/repo or a full URL).',
        needLocal: 'Enter the absolute path of the local folder.',
        needAbsLocal: 'The local folder must be an absolute path (e.g. C:\\plugins or /opt/plugins).',
        badUrl: 'The custom catalog URL must start with http:// or https://.',
        badMax: 'Max candidates must be an integer between 1 and 20.',
        starAsk: 'Finding it useful?',
        starBtn: 'Star on GitHub',
        starIssue: 'Feedback / open an issue',
        starSupport: 'Supported, thanks',
      },
    };
    function T(key) {
      var t = TBL[LANG] || TBL.en;
      return (t && t[key]) || TBL.en[key] || '';
    }

    // 数据源活引用：configForms / uiWorkspace 句柄在 inject 回调里填，卡片渲染时现取。
    var scopeRef = { forms: null, uiWorkspace: null };

    function currentForms() {
      var f = scopeRef.forms;
      if (!f) return null;
      try {
        if (typeof f.describe === 'function' && typeof f.get === 'function') return f;
      } catch (e) {}
      return null;
    }

    var EMPTY_SNAP = { status: 'loading', view: undefined, error: null };

    var FALLBACK_YML =
      'dsh-auto-installer:' + '\n' +
      '  enabled: true' + '\n' +
      '  sourceType: default' + '\n' +
      '  githubSource: ""' + '\n' +
      '  localPath: ""' + '\n' +
      '  requireApproval: true' + '\n' +
      '  autoInstall: true' + '\n' +
      '  hotReload: true' + '\n' +
      '  installDependencies: true' + '\n';

    function isAbsolutePath(p) {
      return /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(String(p || ''));
    }

    function toText(v, fallback) {
      return typeof v === 'string' ? v : (v === undefined || v === null ? (fallback || '') : String(v));
    }

    function savedOf(values) {
      var rawType = typeof values.sourceType === 'string' ? values.sourceType.trim().toLowerCase() : '';
      var type = (rawType === 'github' || rawType === 'local') ? rawType : 'default';
      var cand = Number(values.maxCandidates);
      if (!isFinite(cand) || cand < 1) cand = 5;
      var region = values.region === 'global' ? 'global' : 'china';
      return {
        sourceType: type,
        githubSource: toText(values.githubSource),
        localPath: toText(values.localPath),
        catalogUrl: toText(values.catalogUrl),
        enabled: values.enabled === true,
        requireApproval: values.requireApproval !== false,
        autoInstall: values.autoInstall !== false,
        allowlist: toText(values.allowlist),
        denylist: toText(values.denylist),
        region: region,
        maxCandidates: String(cand),
        hotReload: values.hotReload !== false,
        installDependencies: values.installDependencies !== false,
      };
    }

    function Fallback(props) {
      return h('div', { className: 'dai-fallback' },
        h('div', null, props.reason),
        h('div', { style: { marginTop: '6px' } }, T('fallbackHint')),
        h('pre', null, h('code', null, FALLBACK_YML))
      );
    }

    // ── 卡尾：版本 · 觉得好用？[⭐ 去 GitHub 点个 Star] · [我已支持] / [💬 反馈建议 / 提 issue] ──
    // Star / 我已支持 / issue 都是链接按钮，点击打开新标签页；其中「我已支持」同时记住状态并收敛。
    var REPO_URL = 'https://github.com/ld1486/dsh-auto-installer';
    var ISSUES_URL = REPO_URL + '/issues/new';
    // 与 package.json 的 version 保持一致
    var VERSION = '0.3.1';
    // 只有按「我已支持」才写这个键；点 Star / issue 不收敛。
    var SUPPORT_KEY = 'dsh.star.dsh-auto-installer.v4.supported';
    var GITHUB_MARK_PATH = 'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12';

    function starSupported() {
      try { return localStorage.getItem(SUPPORT_KEY) === '1'; } catch (e) { return false; }
    }

    function StarFooter() {
      React.useEffect(function () { injectStyle(); }, []);
      var st = React.useState(starSupported);
      var supported = st[0], setSupported = st[1];
      var linkProps = function (href, extra) {
        var p = { href: href, target: '_blank', rel: 'noopener noreferrer' };
        for (var k in extra) p[k] = extra[k];
        return p;
      };
      var issueLabel = '💬 ' + T('starIssue');
      if (supported) {
        // 收敛态（与截图一致）：GitHub 标 + 仓库名链接，右边一个独立的 issue 按钮；Star 话术与按钮不再出现。
        return h('div', { className: 'dai-foot-collapsed' },
          h('a', linkProps(REPO_URL, { className: 'dai-foot-repo' }),
            h('svg', { viewBox: '0 0 24 24', width: 14, height: 14, 'aria-hidden': true },
              h('path', { fill: 'currentColor', d: GITHUB_MARK_PATH })),
            h('span', null, 'ld1486/dsh-auto-installer')),
          h('a', linkProps(ISSUES_URL, { className: 'dai-foot-btn' }), issueLabel)
        );
      }
      // 「我已支持」只是普通按钮：只记状态并收起，不打开任何网页
      var onSupport = function () {
        try { localStorage.setItem(SUPPORT_KEY, '1'); } catch (e) {}
        setSupported(true);
      };
      return h('div', { className: 'dai-foot' },
        h('div', { className: 'dai-foot-line' },
          h('span', { className: 'dai-foot-ver' }, 'v' + VERSION),
          h('span', { className: 'dai-foot-dot' }, '·'),
          h('span', { className: 'dai-foot-ask' }, T('starAsk')),
          h('a', linkProps(REPO_URL, { className: 'dai-foot-btn' }), '⭐ ' + T('starBtn')),
          h('span', { className: 'dai-foot-dot' }, '·'),
          h('button', { type: 'button', className: 'dai-foot-btn', onClick: onSupport }, T('starSupport'))
        ),
        h('div', { className: 'dai-foot-line' },
          h('a', linkProps(ISSUES_URL, { className: 'dai-foot-btn' }), issueLabel)
        )
      );
    }

    function SettingsCard() {
      React.useEffect(function () { injectStyle(); }, []);
      var forms = currentForms();

      var sub = React.useCallback(function (listener) {
        var f = currentForms();
        if (!f) return function () {};
        try { return f.describe().subscribe(listener); } catch (e) { return function () {}; }
      }, []);
      var snap = React.useSyncExternalStore(sub, function () {
        var f = currentForms();
        if (!f) return EMPTY_SNAP;
        try { return f.describe().getSnapshot(); } catch (e) { return EMPTY_SNAP; }
      });

      var view = null;
      if (snap && snap.view && snap.view.namespaces) {
        for (var i = 0; i < snap.view.namespaces.length; i++) {
          if (snap.view.namespaces[i].ns === SETTINGS_NS) { view = snap.view.namespaces[i]; break; }
        }
      }
      var values = (view && view.value) || {};
      var saved = savedOf(values);
      var savedKey = JSON.stringify(saved);

      // 草稿状态：宿主值（或保存成功后的新宿主值）变化且无未保存修改时同步。
      var stDraft = React.useState(null);
      var draft = stDraft[0], setDraft = stDraft[1];
      var stDirty = React.useState(false);
      var dirty = stDirty[0], setDirty = stDirty[1];
      var stBusy = React.useState(false);
      var busy = stBusy[0], setBusy = stBusy[1];
      var stErr = React.useState('');
      var errText = stErr[0], setErr = stErr[1];
      var stOk = React.useState('');
      var okText = stOk[0], setOk = stOk[1];
      var lastSynced = React.useRef(null);

      React.useEffect(function () {
        if (dirty) return;
        if (lastSynced.current === savedKey) return;
        lastSynced.current = savedKey;
        setDraft(saved);
      }, [savedKey, dirty]);

      var cur = draft || saved;

      var appliesTag = view ? (view.applies !== undefined ? view.applies : (view.apply !== undefined ? view.apply : view.applyMode)) : undefined;
      var appliesLive = appliesTag === undefined || appliesTag === null || String(appliesTag) === 'live';
      var writable = !!view && (!snap.view || snap.view.writable !== false) && appliesLive;
      var disabled = !writable || busy;

      function setField(key, value) {
        setDraft(function (prev) {
          var base = prev || saved;
          var next = {};
          for (var k in base) next[k] = base[k];
          next[key] = value;
          return next;
        });
        setDirty(true);
        setOk('');
        setErr('');
      }
      function clearStatus() { setOk(''); setErr(''); }

      function onSave() {
        var f = currentForms();
        if (!f || !view) return;
        clearStatus();
        var gh = String(cur.githubSource || '').trim();
        var lp = String(cur.localPath || '').trim();
        var cat = String(cur.catalogUrl || '').trim();
        if (cur.sourceType === 'github' && !gh) { setErr(T('needGithub')); return; }
        if (cur.sourceType === 'local') {
          if (!lp) { setErr(T('needLocal')); return; }
          if (!isAbsolutePath(lp)) { setErr(T('needAbsLocal')); return; }
        }
        if (cat && !/^https?:\/\//i.test(cat)) { setErr(T('badUrl')); return; }
        var maxC = Number(cur.maxCandidates);
        if (!isFinite(maxC) || Math.floor(maxC) !== maxC || maxC < 1 || maxC > 20) { setErr(T('badMax')); return; }
        var form;
        try { form = f.get(SETTINGS_NS); } catch (e) { setErr(T('err') + String((e && e.message) || e)); return; }
        var ops = [
          { op: 'set', path: ['sourceType'], value: cur.sourceType },
          { op: 'set', path: ['githubSource'], value: gh },
          { op: 'set', path: ['localPath'], value: lp },
          { op: 'set', path: ['catalogUrl'], value: cat },
          { op: 'set', path: ['enabled'], value: !!cur.enabled },
          { op: 'set', path: ['requireApproval'], value: !!cur.requireApproval },
          { op: 'set', path: ['autoInstall'], value: !!cur.autoInstall },
          { op: 'set', path: ['allowlist'], value: String(cur.allowlist || '').trim() },
          { op: 'set', path: ['denylist'], value: String(cur.denylist || '').trim() },
          { op: 'set', path: ['region'], value: cur.region === 'global' ? 'global' : 'china' },
          { op: 'set', path: ['maxCandidates'], value: maxC },
          { op: 'set', path: ['hotReload'], value: !!cur.hotReload },
          { op: 'set', path: ['installDependencies'], value: !!cur.installDependencies },
        ];
        setBusy(true);
        Promise.resolve(form.mutate(ops, view ? view.revision : undefined)).then(function (accepted) {
          setBusy(false);
          var ok = accepted === true || (accepted && typeof accepted === 'object' && accepted.ok !== false);
          if (!ok) { setErr(T('rejected')); return; }
          setDirty(false);
          setOk(T('saved'));
        }, function (e) {
          setBusy(false);
          setErr(T('err') + String((e && e.message) || e));
        });
      }

      function onBrowse() {
        var ws = scopeRef.uiWorkspace;
        if (!ws || typeof ws.pickDirectory !== 'function') {
          setErr(T('browseUnavailable'));
          return;
        }
        clearStatus();
        Promise.resolve().then(function () { return ws.pickDirectory(); }).then(function (picked) {
          if (typeof picked === 'string' && picked) setField('localPath', picked);
        }, function (e) {
          var msg = String((e && e.message) || e);
          // 用户取消不是错误，不打扰
          if (/cancel/i.test(msg)) return;
          setErr(T('err') + msg);
        });
      }

      var header = h('div', null,
        h('h3', null, T('title')),
        h('p', { className: 'dai-desc' }, T('desc'))
      );

      var body;
      if (!forms || !view) {
        var reason;
        if (!forms) reason = T('noForms');
        else if (snap && snap.status === 'loading') reason = T('loading');
        else reason = SETTINGS_NS + ': ' + T('noNs');
        body = h('div', null,
          h('span', { className: 'dai-status' }, h('span', { className: 'dot' }), T('title')),
          h(Fallback, { reason: reason })
        );
      } else {
        var sec = function (key) { return h('div', { className: 'dai-sec', key: 'sec-' + key }, T(key)); };
        var radio = function (value, title, subText) {
          return h('label', { className: 'dai-radio', key: value },
            h('input', {
              type: 'radio',
              name: 'dai-source-type',
              value: value,
              checked: cur.sourceType === value,
              disabled: disabled,
              onChange: function () { if (cur.sourceType !== value) setField('sourceType', value); },
            }),
            h('span', null, title, h('span', { className: 'sub' }, subText))
          );
        };
        var toggle = function (key, label, subText) {
          return h('div', { className: 'dai-row dai-toggle-row', key: key },
            h('div', { className: 'dai-toggle-text' },
              h('div', { className: 'dai-k' }, label),
              h('div', { className: 'dai-d' }, subText)
            ),
            h('label', { className: 'dai-switch', title: label },
              h('input', {
                type: 'checkbox',
                checked: !!cur[key],
                disabled: disabled,
                'aria-label': label,
                onChange: function (e) { setField(key, !!e.target.checked); },
              }),
              h('span', { className: 'dai-switch-track' })
            )
          );
        };

        body = h('div', null,
          h('span', { className: 'dai-status' }, h('span', { className: 'dot' }), T('title')),
          errText ? h('div', { className: 'dai-err' }, errText) : null,
          okText ? h('div', { className: 'dai-ok' }, okText) : null,

          // ── 插件来源 ──────────────────────────────────────────────────────────
          sec('secSource'),
          h('div', { className: 'dai-row' },
            h('div', { className: 'dai-k' }, T('type')),
            h('div', { className: 'dai-radios' },
              radio('default', T('typeDefault'), T('typeDefaultSub')),
              radio('github', T('typeGithub'), T('typeGithubSub')),
              radio('local', T('typeLocal'), T('typeLocalSub'))
            )
          ),
          h('div', { className: 'dai-row' },
            h('div', { className: 'dai-k' }, T('github')),
            h('div', { className: 'dai-row-hd' },
              h('input', {
                className: 'dai-in',
                type: 'text',
                value: cur.githubSource,
                placeholder: T('githubPh'),
                disabled: disabled || cur.sourceType !== 'github',
                spellCheck: false,
                onChange: function (e) { setField('githubSource', e.target.value); },
              })
            ),
            h('div', { className: 'dai-d' }, T('githubHint'))
          ),
          h('div', { className: 'dai-row' },
            h('div', { className: 'dai-k' }, T('local')),
            h('div', { className: 'dai-row-hd' },
              h('input', {
                className: 'dai-in',
                type: 'text',
                value: cur.localPath,
                placeholder: T('localPh'),
                disabled: disabled || cur.sourceType !== 'local',
                spellCheck: false,
                onChange: function (e) { setField('localPath', e.target.value); },
              }),
              h('button', {
                type: 'button',
                className: 'dai-btn',
                disabled: disabled || cur.sourceType !== 'local',
                onClick: onBrowse,
              }, T('browse'))
            ),
            h('div', { className: 'dai-d' }, T('localHint'))
          ),
          h('div', { className: 'dai-row' },
            h('div', { className: 'dai-k' }, T('catalogUrl')),
            h('div', { className: 'dai-row-hd' },
              h('input', {
                className: 'dai-in',
                type: 'text',
                value: cur.catalogUrl,
                placeholder: T('catalogUrlPh'),
                disabled: disabled || cur.sourceType !== 'default',
                spellCheck: false,
                onChange: function (e) { setField('catalogUrl', e.target.value); },
              })
            ),
            h('div', { className: 'dai-d' }, T('catalogUrlHint'))
          ),

          // ── 安全 ──────────────────────────────────────────────────────────────
          sec('secSecurity'),
          toggle('enabled', T('enabled'), T('enabledSub')),
          toggle('requireApproval', T('requireApproval'), T('requireApprovalSub')),
          toggle('autoInstall', T('autoInstall'), T('autoInstallSub')),
          h('div', { className: 'dai-row' },
            h('div', { className: 'dai-k' }, T('allowlist')),
            h('textarea', {
              className: 'dai-in dai-area',
              value: cur.allowlist,
              placeholder: T('allowlistPh'),
              disabled: disabled,
              rows: 2,
              spellCheck: false,
              onChange: function (e) { setField('allowlist', e.target.value); },
            }),
            h('div', { className: 'dai-d' }, T('allowlistHint'))
          ),
          h('div', { className: 'dai-row' },
            h('div', { className: 'dai-k' }, T('denylist')),
            h('textarea', {
              className: 'dai-in dai-area',
              value: cur.denylist,
              placeholder: T('denylistPh'),
              disabled: disabled,
              rows: 2,
              spellCheck: false,
              onChange: function (e) { setField('denylist', e.target.value); },
            }),
            h('div', { className: 'dai-d' }, T('denylistHint'))
          ),
          h('div', { className: 'dai-grid' },
            h('div', { className: 'dai-row' },
              h('div', { className: 'dai-k' }, T('region')),
              h('div', { className: 'dai-row-hd' },
                h('select', {
                  className: 'dai-in dai-select',
                  value: cur.region,
                  disabled: disabled,
                  onChange: function (e) { setField('region', e.target.value); },
                },
                  h('option', { value: 'china' }, T('regionChina')),
                  h('option', { value: 'global' }, T('regionGlobal'))
                )
              ),
              h('div', { className: 'dai-d' }, T('regionHint'))
            ),
            h('div', { className: 'dai-row' },
              h('div', { className: 'dai-k' }, T('maxCandidates')),
              h('div', { className: 'dai-row-hd' },
                h('input', {
                  className: 'dai-in dai-select',
                  type: 'number',
                  min: 1,
                  max: 20,
                  step: 1,
                  value: cur.maxCandidates,
                  disabled: disabled,
                  onChange: function (e) { setField('maxCandidates', e.target.value); },
                })
              ),
              h('div', { className: 'dai-d' }, T('maxCandidatesHint'))
            )
          ),

          // ── 热重载 ────────────────────────────────────────────────────────────
          sec('secReload'),
          toggle('hotReload', T('hotReload'), T('hotReloadSub')),
          toggle('installDependencies', T('installDependencies'), T('installDependenciesSub')),
          h('p', { className: 'dai-hint' }, T('reloadHint')),

          h('div', { className: 'dai-actions' },
            h('button', {
              type: 'button',
              className: 'dai-btn primary',
              disabled: disabled || !dirty,
              onClick: onSave,
            }, busy ? T('saving') : T('save')),
            h('span', { className: 'dai-hint' }, !writable ? T('readOnly') : (dirty ? T('dirtyHint') : T('saveHint')))
          )
        );
      }

      return h('div', { className: 'dai-card' }, header, body, h(StarFooter, { key: 'star-foot' }));
    }

    // ── 模块导出 ────────────────────────────────────────────────────────────────
    var module = { exports: {} };
    var exports = module.exports;
    exports.name = 'dsh-auto-installer-client';
    // configForms 不进顶层 inject：它在老宿主上缺席，顶层声明会让整段 apply 静默死。
    exports.inject = ['slots'];
    exports.apply = function (ctx) {
      try {
        if (typeof ctx.inject === 'function') {
          ctx.inject(['configForms'], function (sctx) {
            try { if (sctx && sctx.configForms) scopeRef.forms = sctx.configForms; } catch (e) { console.warn('[dsh-auto-installer] configForms 句柄不可用：', e); }
          });
          ctx.inject(['uiWorkspace'], function (sctx) {
            try { if (sctx && sctx.uiWorkspace) scopeRef.uiWorkspace = sctx.uiWorkspace; } catch (e) {}
          });
        }
      } catch (e) { console.warn('[dsh-auto-installer] 服务注入失败：', e); }

      function mountSeat(seat, options, component) {
        try {
          ctx.slots.inject(seat, function () {
            return ctx.slots.register(options, component);
          });
        } catch (e) { console.warn('[dsh-auto-installer] ' + seat + ' 席位不可用：', e); }
      }

      if (typeof ctx.slots === 'object' && ctx.slots !== null &&
          typeof ctx.slots.inject === 'function' && typeof ctx.slots.register === 'function') {
        // order 设小一点（紧跟 General）：设置导航列表很长时也能在靠前位置看到。
        mountSeat('settings.section', {
          name: 'settings.section',
          id: 'dsh-auto-installer',
          order: 8,
          priority: 5,
          label: function () { return T('title'); },
          inject: function () { return {}; },
        }, SettingsCard);
        mountSeat('settings.section.icon', {
          name: 'settings.section.icon',
          id: 'dsh-auto-installer',
          inject: function () { return {}; },
        }, function Icon(props) {
          var size = (props && props.size) || 16;
          return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' },
            h('path', { d: 'M12 3.2v10.3' }),
            h('path', { d: 'M7.6 9.4 12 13.8l4.4-4.4' }),
            h('path', { d: 'M4.5 15.2v2.6a2.6 2.6 0 0 0 2.6 2.6h9.8a2.6 2.6 0 0 0 2.6-2.6v-2.6' }),
            h('path', { d: 'M19.6 2.6c.3 1.7.9 2.3 2.6 2.6-1.7.3-2.3.9-2.6 2.6-.3-1.7-.9-2.3-2.6-2.6 1.7-.3 2.3-.9 2.6-2.6Z', fill: 'currentColor', strokeWidth: 1.1 })
          );
        });
        mountSeat('plugins.bundle.config', {
          name: 'plugins.bundle.config',
          key: 'dsh-auto-installer',
          inject: function () { return {}; },
        }, SettingsCard);
      }
    };
    return exports;
  },
});
