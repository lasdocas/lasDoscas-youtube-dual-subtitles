# lasDoscas - Dual Subtitles for YouTube & X

&lt;p align=&quot;center&quot;&gt;
  &lt;a href=&quot;#简体中文&quot;&gt;简体中文&lt;/a&gt; |
  &lt;a href=&quot;#english&quot;&gt;English&lt;/a&gt; |
  &lt;a href=&quot;#español&quot;&gt;Español&lt;/a&gt;
&lt;/p&gt;

## 简体中文

lasDoscas 是一款免费、开源、轻量的 YouTube 与 X（Twitter）双语字幕扩展。它会同时显示原文与译文，并根据视频播放时间独立同步字幕，适用于普通视图、影院模式（YouTube）和全屏模式。标准翻译无需账号或 API Key；需要更自然译文时，可为 YouTube 和 X 分别配置 AI 增强。

### 主要功能

- **双平台双语同步**：支持 YouTube（JSON3 人工字幕与自动生成字幕）及 X 视频软字幕（WebVTT、HLS 字幕轨及原生 `textTracks`），按播放器当前时间实时渲染，拖动进度条或切换字幕轨后自动重新同步。
- **YouTube 与 X 完全独立配置**：字幕样式、目标语言、开关状态以及 AI 服务商、模型、Base URL 与 API Key 均按平台完全独立保存，互不影响；仅界面语言与亮暗主题全局共享。
- **独立设置页与配置备份**：点击浏览器工具栏扩展图标直接打开独立设置页（`options.html`），主体左右两栏分别展示 YouTube 与 X 的完整设置（含独立开关、AI 增强与重置按钮），右侧配有独立的「字幕扩展工具」与「配置备份」板块，支持 JSON 一键导出与导入配置（默认不包含 API Key，可按需勾选包含，并提供即时状态提示）。
- **可选 AI 增强**：首次配置默认使用免 Key 的 Bilibili - Index-Translate，也支持 Anthropic - Claude、OpenAI - ChatGPT、Google - Gemini、SpaceXAI - Grok、Meta - Muse、Deepseek、Alibaba - Qwen、Xiaomi - Mimo、Groq、OpenRouter 及自定义兼容接口。AI 直接结合相邻字幕上下文翻译原文，成功后替换标准译文；失败时保留标准翻译。扩展不会强制开启 AI。
- **低请求量的上下文批处理**：对可下载字幕按播放窗口批量增强，使用稳定 ID 映射结果，并对缺失项有限重试；YouTube 实时 ASR 仍优先保证当前字幕延迟。
- **可靠回退与跨服务商缓存**：默认在 AI 不可用时继续使用标准翻译。YouTube 与 X 端经过验证的译文均会持久化缓存在本机及浏览器会话存储中（页面刷新及 MV3 后台休眠重启后仍可命中）；其中 AI 译文按「视频 + 字幕轨 + 目标语言 + AI 模式」跨服务商共享（仍与标准翻译隔离）。切换 AI 服务商或模型配置时，若当前视频已加载字幕，会弹出「已切换 AI 服务商，重新翻译？[是][否]」确认横幅，用户确认前不会清空已有译文或提前改变导出进度。
- **55 种翻译目标语言**：根据浏览器语言智能选择默认译文语言，也可在设置中随时更改。
- **融入播放器控件栏**：在 YouTube（适配新版胶囊控件栏与高分屏）与 X 播放器控制栏中紧贴 CC 按钮停靠 lasDoscas 图标与开关，点击图标可弹出当前平台的悬浮设置面板（小屏或矮窗口下自动收缩高度并滚动中间设置区，底部「重置 / 关闭」始终固定可见）；进入或退出全屏时悬浮面板自动关闭。X 视频无可用 CC 按钮时控件自动隐藏。
- **覆盖多种播放布局**：普通视图和影院模式在播放器下方显示字幕，全屏模式在播放器底部显示；X 端额外提供更大的全屏字号调节范围（上限 `3.25`，步长 `0.1`）。
- **复制当前字幕**：悬停字幕区域时复制按钮常驻显示，点击只复制当前原文；按住 `Shift` 点击可同时复制视频标题、发布日期（若可用）、视频链接和带时间戳的字幕。当前无字幕时按钮置灰提示且不会覆盖剪贴板。
- **字幕扩展工具（按平台可选）**：可在独立设置页为 YouTube 与 X 分别勾选开启（默认关闭）。开启后，字幕区域复制按钮左侧会显示「临时隐藏/显示译文」眼睛按钮（与设置面板开关解耦，临时隐藏时后台继续 AI 翻译与缓存，且绿色斜杠眼睛图标常驻方便随时恢复）及「导出字幕」按钮（顶部显示「标准 / AI」来源徽章与实时翻译进度，支持在暂停状态下点击「AI 译完全片」后台逐批译完并随时停止，全部译完后展示绿色对勾并启用双语 `.srt` / `.txt` 导出，同时提供「仅原文」导出；超长条数时弹窗自动向左平滑扩展）。
- **YouTube 智能字幕轨检测与一键切换**：当视频默认使用自动生成字幕但存在同语种人工字幕时，未开 AI 会正常翻译并悬浮提示一键切换，开启 AI 则先暂停 AI 请求并给出「切换 / 取消」二选一，避免浪费 AI 额度；当处于 YouTube 自动翻译或未打开 CC 时，字幕栏内居中直接提供一键「切换」至原始字幕或「打开」CC 按钮。
- **完整样式设置**：可分别控制原文和译文的显示、字号、粗体及颜色，并独立设置全屏字号、背景样式和背景透明度。
- **即时保存**：开关、语言和样式设置会立即保存到本机，不再需要点击“应用”。重置操作提供短暂的撤销机会。
- **三语设置界面**：支持简体中文、English 和 Español，并提供浅色、深色主题。

### 安装

#### Chrome 应用商店（推荐）

1. 打开 [Chrome Web Store](https://www.google.com/search?q=https%3A%2F%2Fchromewebstore.google.com%2Fdetail%2Flasdoscas-youtube-dual-su%2Floefcmgapbdgdldkcekokidchffegceg)。
2. 点击“添加至 Chrome”。Edge 用户首次从 Chrome 应用商店安装扩展时，需要先允许来自其他商店的扩展。

#### 开发者模式

1. 下载本仓库源码并解压。
2. 打开 `chrome://extensions/`；Edge 请打开 `edge://extensions/`。
3. 开启“开发者模式”。
4. 点击“加载已解压的扩展程序”，选择包含 `manifest.json` 的项目根目录。
5. 更新源码后，在扩展管理页点击“重新加载”，并刷新已经打开的 YouTube 或 X 页面。

### 使用方法

#### YouTube
1. 打开一个带字幕的 YouTube 视频。
2. 在 YouTube 字幕菜单中选择原始字幕轨或“自动生成”字幕轨（若当前处于未开 CC 或 YouTube 自动翻译状态，可直接点击字幕栏内的「打开」或「切换」按钮一键处理；若默认自动字幕存在同语种人工字幕，也可通过上方提示条一键切换）。
3. 使用播放器控制栏中的 lasDoscas 开关启用扩展，点击左侧图标可打开 YouTube 悬浮设置面板。

#### X（Twitter）
1. 打开一个包含软字幕的 X 视频。
2. 使用播放器控制栏中紧贴 CC 按钮右侧的 lasDoscas 开关启用双语字幕，点击左侧图标可打开 X 悬浮设置面板。

#### 独立设置页
- 点击浏览器工具栏中的扩展图标，即可打开左右双栏设置页，同时查看并分别调整 YouTube 与 X 的全部设置。所有改动即时生效并保存在本机。

### 可选：配置 AI 增强

1. 在独立设置页中，YouTube 与 X 的“AI 增强”区域默认直接展开；在播放器悬浮设置面板中，点击“AI 增强”右侧的收展箭头即可展开或收起。服务商顺序为 Anthropic - Claude、OpenAI - ChatGPT、Google - Gemini、SpaceXAI - Grok、Meta - Muse、Deepseek、Bilibili - Index-Translate、Alibaba - Qwen、Xiaomi - Mimo、Groq、OpenRouter、自定义兼容接口。首次使用默认选中 Bilibili - Index-Translate，AI 本身仍需用户开启。
2. Bilibili - Index-Translate 默认使用官方免 Key 免费公开 API。其他服务商需填写对应平台的 API Key。模型 ID 和 Base URL 直接显示并预填默认值；需要其他型号时点击“查询模型 ID”查看官方文档；Base URL 旁的“查询 Base URL”可打开官方接入说明。自定义接口需向接口提供方查询地址。字段旁的 i 气泡提供说明和 1–2 个 ID 示例。Claude 使用原生 Messages API。
3. 点击“测试连接”验证两条示例字幕的 ID 映射，再点击“应用设置”保存配置并启用 AI。点击“应用设置”右侧的“停止使用”可停止 AI 翻译，保留面板与配置供继续编辑。测试不会开启 AI。编辑或测试草稿不会更换正在使用的模型；测试本身可能产生少量费用。
4. 需要 Key 的服务商默认只在当前浏览器会话保存 Key。勾选“在此设备记住 Key”才会持久保存，偏好按平台及服务商分别记录。Key 不会发送给 YouTube 或 X。为遵循最小权限原则，所有 AI 服务商接口域名均在点击“测试连接”或“应用设置”时按需动态申请站点权限；修改接口地址后需重新输入 Key。
5. 建议保留“AI 不可用时使用标准翻译”。点击字幕左侧的 AI 状态图标（灰/黄/红/绿对应不同工作状态）可打开精简两行弹窗，查看当前工作状态并随时切换 AI 翻译开关（ON/OFF）。

如果 Index-Translate 直连返回 HTTP 412，可在官方仓库目录运行 `python inference/llm/call_api.py --serve`。在扩展中将 Base URL 改为 `http://127.0.0.1:8080/v1`，保留模型 ID，API Key 留空，然后测试并应用设置。[官方本地代理说明](https://www.google.com/search?q=https%3A%2F%2Fgithub.com%2Fbilibili%2FIndex-Translate%2Fblob%2Fmain%2Fdocs%2Fimmersive_translate_zh.md)

设置页不获取或缓存模型目录，不提供模型搜索、下拉列表或免费筛选。模型 ID 必须与接口文档一致，示例不保证账户权限或持续可用性。i 提示支持悬浮、键盘聚焦及点击，Escape 可关闭。

费用区保留简短提示与官方价格链接。Bilibili - Index-Translate 提供免 Key 的公开免费 API，额度和可用性以官方为准。Gemini 默认型号和 Groq 指定型号有受账户、地区及配额限制的免费层；有免费额度不代表当前账户一定免费。其他服务提示 API 调用可能产生费用，自定义地址提示向接口提供方查询。扩展不维护实时单价，实际费用以服务商账单为准。

扩展不自动切换模型，未指定型号的旧 Gemini 配置使用 `gemini-3.5-flash-lite`，已保存的明确 ID 保持不变。Gemini 2.5 型号可能限制账户访问；若上一版连接失败，可点击“恢复默认配置”，测试后应用设置。OpenRouter 的 `:free` 请求约束输入、输出路由单价为零，不配置收费备用型号。AI 按当前字幕附近的时间与条数窗口预加载，失败的单条字幕在同一加载周期最多尝试两次；暂停、跳转、隐藏页面或切换视频会取消过期工作。已经发出的请求仍可能被服务商计费。本版不提供硬预算或费用估算；严格消费上限请使用服务商控制台支持的 Key／项目限制。

Alibaba - Qwen 默认北京地域；其他地域或工作空间需要对应地址和 Key。兼容接口的 Base URL 无需 `/chat/completions`，粘贴完整地址会自动规范化。支持的 DeepSeek、Qwen、MiMo 型号默认关闭思考；JSON 模式不兼容时可关闭，但字幕 ID 校验仍保留。

### 复制字幕与字幕扩展工具

- **点击复制按钮**：复制当前原文字幕，不含时间戳（悬停字幕区时常驻，无字幕时置灰且不覆盖剪贴板）。
- **按住 `Shift` 点击复制按钮**：复制视频标题、发布日期（若平台提供）、标准视频链接以及带时间戳的当前原文字幕。
- **临时隐藏/显示译文**（需在设置页按平台开启字幕扩展工具）：点击字幕栏眼睛图标即可临时隐藏译文用于听力练习，不影响后台 AI 继续翻译与缓存，隐藏期间带斜杠的绿色眼睛图标保持常驻显示；如需彻底关闭译文并停止调度新的 AI 批次，请在设置面板关闭「第二字幕（译文）」。
- **导出字幕**（需在设置页按平台开启字幕扩展工具）：点击下载图标弹出自适应向左扩展的导出菜单，顶部居中显示「标准 / AI」来源徽章与实时翻译进度（如 `120/120 已译`，全部译完后带绿色实心对勾）。开启 AI 且未译完时可点击「AI 译完全片」在暂停或后台状态下逐批译完（支持随时停止），并按当前轨道确认后的服务商状态统计进度；支持导出「双语」与「仅原文」`.srt` 或 `.txt` 文件（未全部译完前双语按钮自动置灰）。

### 使用提示

- YouTube 端在 `/watch` 视频页面运行，要求视频提供可用字幕；X 端支持带有软字幕轨（WebVTT/HLS）的视频（不含硬烧录字幕）。
- 标准翻译可能使用 YouTube 翻译字幕轨或 Google Translate 接口；开启 AI 后，需要翻译的字幕文本和最多 3 条相邻上下文会发送给你选择的 AI 服务商。API Key 仅发送给该服务商用于鉴权。
- 扩展不会收集账号、浏览历史或使用分析数据。设置、Key 和字幕译文缓存保存在浏览器存储中；可通过“清除”移除当前服务商的 Key。
- 如果字幕轨刚切换、字幕未立即出现或扩展刚重新加载，请刷新视频页面后重试。
- YouTube 与 X 的网页结构和字幕接口可能发生变化。如遇问题，请在 [GitHub Issues](https://www.google.com/search?q=https%3A%2F%2Fgithub.com%2Flasdocas%2FlasDoscas-youtube-dual-subtitles%2Fissues) 中附上浏览器版本、视频链接、字幕类型和复现步骤。

---

## English

lasDoscas is a free, open-source, lightweight dual-subtitle extension for YouTube and X (Twitter). It displays the original caption and its translation together, synchronized against the video's playback time in default view, theater mode (YouTube), and fullscreen. Standard translation requires no account or API key; optional AI enhancement can be configured independently for YouTube and X.

### Highlights

- **Time-synchronized dual subtitles on YouTube & X**: Reads YouTube JSON3 caption tracks (manual and auto-generated) as well as X soft subtitle tracks (WebVTT, HLS, and native `textTracks`), rendering both rows against `video.currentTime` through seeking and track switches.
- **Fully independent platform settings**: Subtitle styles, target language, enabled state, and AI enhancement configurations (provider, model, Base URL, API key) are stored separately for YouTube and X. Only UI language and light/dark theme are shared globally.
- **Side-by-side Settings page & Backup**: Clicking the browser toolbar icon opens a dedicated Settings page (`options.html`) displaying complete YouTube and X configurations side by side, accompanied by dedicated **Subtitle Extras** and **Backup & Restore** panels on the right for per-platform learning controls and JSON export/import (excluding API keys by default, with an optional **Include API keys** checkbox and inline status feedback).
- **Optional AI enhancement**: First-time setup defaults to Bilibili - Index-Translate's free public API, which requires no key. Anthropic - Claude, OpenAI - ChatGPT, Google - Gemini, SpaceXAI - Grok, Meta - Muse, Deepseek, Alibaba - Qwen, Xiaomi - Mimo, Groq, OpenRouter, and custom compatible APIs are also supported. Valid AI translations replace the standard result, while the standard translation remains available when AI fails. AI is not enabled automatically.
- **Context-aware batching with fewer requests**: Downloadable tracks are enhanced in playback-sized batches with stable result IDs and bounded retries; YouTube live ASR continues to prioritize current-caption latency.
- **Fallback and cross-provider caching**: Standard translation remains available by default when AI is unavailable. Validated translations on both YouTube and X are persisted in local storage and browser session storage (surviving page reloads and MV3 service worker restarts); AI translations are shared across AI providers per video, track, and target language (kept separate from standard translations). Switching AI providers prompts a **Retranslate? [Yes][No]** banner whenever subtitles are loaded, keeping existing translations and export progress intact until you confirm.
- **55 translation languages**: Select any supported target language; new installations use a smart default based on the browser language.
- **In-player controls**: Docks cleanly right next to the native CC button on both YouTube (supporting the frosted pill bar and big-mode layouts) and X, letting you toggle subtitles or open platform-specific floating settings without leaving the video. Both the popup and floating settings panel adapt automatically to smaller screens with scrollable settings and a fixed Reset/Close footer; the floating panel closes automatically when entering or exiting fullscreen, and X controls stay hidden on videos without a CC button.
- **All player layouts**: Supports default view, theater mode (YouTube), and fullscreen, with an extended fullscreen font size range on X (`0.75`–`3.25`, step `0.1`).
- **Subtitle copy tools**: The copy button stays visible whenever you hover over the subtitle area. Click to copy the source caption text, or hold `Shift` while clicking to include the video title, publication date when available, canonical URL, and timestamped caption. When no caption is active, the button appears dimmed and will not overwrite your clipboard.
- **Subtitle Extras (per-platform optional)**: Independently enable for YouTube and/or X in the Settings page (off by default). Adds a **Temporarily hide/Show translation** eye button (decoupled from the Settings toggle so AI keeps translating/caching in the background, with the slashed green eye staying visible for quick restore) and a subtitle export popover featuring **Standard / AI** mode badges, live translation progress, a pause-safe **Translate all with AI** button (with stop control), leftward width expansion for long counts, and **Dual** / **Original** `.srt` and `.txt` downloads.
- **YouTube smart caption detection & one-click switching**: Detects when a same-language manual track exists alongside auto-generated captions (non-blocking banner when AI is off; pauses AI with **Switch / Cancel** when AI is on to avoid wasting tokens) and provides centered one-click **Switch** (from YouTube Auto-translate) and **Turn on** (when CC is off) prompts directly inside the subtitle bar.
- **Detailed styling**: Choose a global font; configure each row's visibility, size, weight, color, and fullscreen size; and select a fullscreen background mode and opacity.
- **Instant saving**: Every setting is saved locally as soon as it changes. Reset includes a short undo window.
- **Trilingual settings UI**: English, Simplified Chinese, and Spanish, with light and dark themes.

### Installation

#### Chrome Web Store (recommended)

1. Open the [Chrome Web Store listing](https://www.google.com/search?q=https%3A%2F%2Fchromewebstore.google.com%2Fdetail%2Flasdoscas-youtube-dual-su%2Floefcmgapbdgdldkcekokidchffegceg).
2. Click **Add to Chrome**. In Microsoft Edge, first allow extensions from other stores if prompted.

#### Developer mode

1. Download and extract this repository.
2. Open `chrome://extensions/`, or `edge://extensions/` in Microsoft Edge.
3. Enable **Developer mode**.
4. Select **Load unpacked** and choose the project root containing `manifest.json`.
5. After changing the source, reload the extension from the extensions page and refresh any open YouTube or X tabs.

### Usage

#### YouTube
1. Open a YouTube video that provides captions.
2. Select an original or auto-generated caption track (if CC is off or YouTube **Auto-translate** is active, click **Turn on** or **Switch** directly inside the subtitle bar; when a same-language manual track is available alongside auto-generated captions, use the floating prompt to switch in one click).
3. Turn on lasDoscas from the switch in the player controls; click the lasDoscas icon to open YouTube's floating settings panel.

#### X (Twitter)
1. Open an X video that includes soft subtitles.
2. Turn on lasDoscas from the switch right next to the CC button in the player control bar; click the lasDoscas icon to open X's floating settings panel.

#### Settings Page
- Click the browser toolbar icon anytime to open the two-column Settings page and customize YouTube and X independently. Changes apply and save immediately.

### Optional: Configure AI Enhancement

1. In the standalone Settings page, **AI enhancement** is always expanded for both YouTube and X. In the in-player floating panel, click the chevron arrow next to **AI enhancement** to expand or collapse it. Providers are ordered Anthropic - Claude, OpenAI - ChatGPT, Google - Gemini, SpaceXAI - Grok, Meta - Muse, Deepseek, Bilibili - Index-Translate, Alibaba - Qwen, Xiaomi - Mimo, Groq, OpenRouter, and a custom compatible API. First-time setup selects Bilibili - Index-Translate by default. AI still requires an explicit user action to enable it.
2. Bilibili - Index-Translate uses the official free public API without a key. Enter an API key for other providers. Model ID and Base URL are visible and prefilled. Use Find model IDs for model documentation and Find Base URL for official endpoint instructions. Ask custom endpoint providers for their URLs; the i tooltips explain fields and show one or two example IDs. Claude uses its native Messages API.
3. **Test connection** validates two sample subtitle IDs; **Apply settings** saves the profile and enables AI. **Stop using**, to the right of Apply settings, stops AI translation and keeps the panel and configuration editable. Testing does not enable AI. Editing or testing a draft does not change the applied model. The connection test may incur a small charge.
4. Keys for providers that require them stay in browser session storage unless **Remember key on this device** is enabled for that provider and platform. Keys are stored independently for YouTube and X and are never sent to YouTube or X. To minimize install-time permissions, AI provider origins are requested on demand only when you test or apply that endpoint; editing an endpoint requires entering its key again.
5. Keep **Use standard translation if AI is unavailable** enabled. Click the AI status icon on the left of the subtitle bar (gray/yellow/red/green by state) to open a compact two-row popover showing the current AI status and an ON/OFF toggle.

If Index-Translate returns HTTP 412, run `python inference/llm/call_api.py --serve` from the official repository. Set the extension's Base URL to `http://127.0.0.1:8080/v1`, keep the model ID, leave the API key blank, then test and apply the settings. [Official local proxy guide](https://www.google.com/search?q=https%3A%2F%2Fgithub.com%2Fbilibili%2FIndex-Translate%2Fblob%2Fmain%2Fdocs%2Fimmersive_translate.md)

Settings do not fetch or cache model directories, and have no model search, dropdown or free-model filter. IDs must match the API documentation; examples do not guarantee account access or continued availability. Help bubbles support hover, keyboard focus and click; Escape closes them.

A short cost label and official pricing link remain visible. Bilibili - Index-Translate offers a free public API without a key, subject to its official availability and limits. The default Gemini model and specific Groq models have free tiers subject to account, region and quota. Free-tier availability does not guarantee free use. Other services warn that API calls may incur charges; custom endpoints refer users to their provider. The extension does not maintain live unit prices. Provider billing is authoritative.

Models are never switched automatically. Unset legacy Gemini profiles use `gemini-3.5-flash-lite`; explicit saved IDs are preserved. Gemini 2.5 access may be restricted. If the previous default fails, restore defaults, test and apply settings. OpenRouter `:free` requests require zero input/output route prices and have no paid backup models. AI preloading is bounded by nearby caption count/time; each failed cue is attempted at most twice per track load. Pausing, seeking, hiding the page or navigating cancels obsolete work. Requests already sent may still be billed. This release does not estimate spending or enforce a hard budget; use provider-supported key/project limits for strict caps.

Alibaba - Qwen defaults to Beijing; other regions/workspaces require matching URLs and keys. Compatible Base URLs omit `/chat/completions`; pasted full URLs are normalized. Thinking is disabled for supported DeepSeek, Qwen and MiMo models. JSON mode can be disabled for incompatible chat APIs; subtitle ID validation remains required.

### Copy Captions & Subtitle Extras

- **Click the copy button**: Copies the current source caption without a timestamp (stays visible on hover; dimmed with a tooltip when no caption is active without clearing your clipboard).
- **`Shift` + click the copy button**: Copies the video title, publication date when available, canonical video URL, and timestamped source caption.
- **Temporarily hide/Show translation** (when enabled per platform in Settings): Click the eye icon on the subtitle bar to visually hide the translated line while AI continues translating and caching in the background; the slashed green eye remains visible for one-click restore. Turning off the translated subtitle in Settings stops scheduling new AI batches.
- **Export subtitles** (when enabled per platform in Settings): Click the download icon to open the popover menu showing the **Standard / AI** mode badge and live translation progress (e.g. `120/120 translated`, with a green checkmark once 100% translated). When AI is enabled and translation is incomplete, click **Translate all with AI** to batch-translate the full track even while paused (and stop anytime); progress stays locked to the confirmed track provider(s). Download **Dual** (enabled once fully translated) or **Original** `.srt` / `.txt` files.

### Notes

- On YouTube, the extension runs on `/watch` pages and requires an available caption track. On X, it works on videos that include soft subtitle tracks (WebVTT/HLS, not burned-in subtitles).
- Standard translation may use a YouTube translated caption track or the Google Translate endpoint. When AI is enabled, caption text plus up to three nearby context captions is sent to the selected AI provider; the API key is sent only to that provider for authentication.
- The extension does not collect accounts, browsing history, or analytics. Settings, keys, and subtitle translation caches remain in browser storage; **Clear** removes the selected provider's key.
- If captions do not appear after changing tracks or reloading the extension, refresh the video page and try again.
- YouTube and X can change their page structure and caption endpoints. When reporting an issue in [GitHub Issues](https://www.google.com/search?q=https%3A%2F%2Fgithub.com%2Flasdocas%2FlasDoscas-youtube-dual-subtitles%2Fissues), include the browser version, video URL, caption type, and reproduction steps.

---

## Español

lasDoscas es una extensión gratuita, de código abierto y ligera de subtítulos duales para YouTube y X (Twitter). Muestra el subtítulo original y su traducción a la vez, sincronizados con el tiempo de reproducción en la vista predeterminada, el modo cine (YouTube) y la pantalla completa. La traducción estándar no requiere cuenta ni clave API; la mejora opcional con IA se puede configurar de forma independiente para YouTube y X.

### Funciones principales

- **Subtítulos duales sincronizados en YouTube y X**: Lee pistas JSON3 de YouTube (manuales y generadas automáticamente) y subtítulos suaves en X (WebVTT, HLS y `textTracks` nativos), renderizando ambas líneas según `video.currentTime` incluso tras adelantar o cambiar de pista.
- **Configuración totalmente independiente**: Los estilos, el idioma de destino, el estado de activación y la configuración de IA (proveedor, modelo, Base URL y clave API) se guardan por separado para YouTube y X. Solo el idioma de la interfaz y el tema claro/oscuro se comparten globalmente.
- **Página de configuración y copia de seguridad**: Pulsar el icono de la extensión en la barra del navegador abre `options.html`, con YouTube y X lado a lado junto a paneles independientes de **Extras de subtítulos** y **Copia de seguridad** a la derecha para exportar e importar ajustes en JSON (sin claves API por defecto, con casilla opcional **Incluir claves API** y avisos de estado).
- **Mejora con IA opcional**: La primera configuración selecciona Bilibili - Index-Translate, cuya API pública oficial no requiere clave. También admite Anthropic - Claude, OpenAI - ChatGPT, Google - Gemini, SpaceXAI - Grok, Meta - Muse, Deepseek, Alibaba - Qwen, Xiaomi - Mimo, Groq, OpenRouter y API compatibles personalizadas. Las traducciones de IA válidas sustituyen la traducción estándar, que permanece disponible cuando falla la IA. La IA no se activa automáticamente.
- **Procesamiento contextual por lotes**: Las pistas descargables se mejoran en lotes ajustados a la reproducción, con identificadores estables y reintentos limitados; el ASR en vivo de YouTube sigue priorizando la latencia del subtítulo actual.
- **Respaldo y caché compartida entre proveedores**: De forma predeterminada se conserva la traducción estándar si la IA no está disponible. Las traducciones validadas tanto en YouTube como en X se guardan de forma persistente en el almacenamiento local y de sesión (manteniéndose tras recargar la página o suspender el service worker de MV3); las traducciones de IA se comparten entre proveedores por video, pista e idioma de destino (separadas de la traducción estándar). Al cambiar de proveedor de IA se muestra un aviso **¿Retraducir? [Sí][No]**, manteniendo intactas las traducciones y el progreso de exportación hasta que confirmes.
- **55 idiomas de traducción**: Permite elegir el idioma de destino y selecciona un valor inicial inteligente según el idioma del navegador.
- **Controles dentro del reproductor**: Se integra justo junto al botón CC nativo en YouTube (compatible con la nueva barra de controles y el modo grande) y en X, permitiendo activar subtítulos o abrir la configuración flotante sin salir del video. Tanto el panel emergente como el flotante se adaptan automáticamente a pantallas pequeñas con desplazamiento interno y los botones Restablecer/Cerrar siempre visibles; el panel flotante se cierra al entrar o salir de pantalla completa, y en X los controles se ocultan si el video no tiene botón CC.
- **Todos los modos de visualización**: Compatible con la vista predeterminada, el modo cine (YouTube) y la pantalla completa, con rango ampliado de tamaño de fuente en pantalla completa para X (`0.75`–`3.25`, paso `0.1`).
- **Copia de subtítulos**: El botón de copia permanece visible al pasar el cursor sobre el área de subtítulos. Púlsalo para copiar el texto original sin marca de tiempo, o mantén `Shift` al pulsar para añadir el título, la fecha de publicación si está disponible, el enlace del video y el subtítulo con su marca de tiempo. Cuando no hay subtítulo activo, el botón aparece atenuado y no sobrescribe el portapapeles.
- **Extras de subtítulos (opcional por plataforma)**: Actívalos por separado para YouTube y/o X desde la página de configuración (desactivados por defecto). Añade un botón de **Ocultar temporalmente / Mostrar traducción** (independiente del interruptor de ajustes para que la IA siga traduciendo en segundo plano, manteniendo visible el icono verde tachado para restaurar al instante) y un menú de exportación con insignia **Estándar / IA**, progreso en tiempo real, botón **Traducir todo con IA** (funciona incluso en pausa y se puede detener en cualquier momento), expansión automática hacia la izquierda y descargas **Dual** y **Original** en `.srt` / `.txt`.
- **Detección inteligente de subtítulos y cambio en un clic en YouTube**: Detecta si existe una pista manual del mismo idioma cuando YouTube usa subtítulos automáticos (aviso no bloqueante sin IA; pausa la IA con **Cambiar / Cancelar** cuando la IA está activa) y ofrece botones centrados en la barra de subtítulos para **Cambiar** desde la traducción automática de YouTube o **Activar** CC en un clic.
- **Estilos detallados**: Configura por separado la visibilidad, el tamaño, la negrita y el color del original y la traducción, además del tamaño y el fondo en pantalla completa.
- **Guardado inmediato**: Cada cambio se guarda localmente en el momento. La acción de restablecer incluye un breve periodo para deshacerla.
- **Interfaz trilingüe**: Español, English y chino simplificado, con temas claro y oscuro.

### Instalación

#### Chrome Web Store (recomendado)

1. Abre la [ficha de Chrome Web Store](https://www.google.com/search?q=https%3A%2F%2Fchromewebstore.google.com%2Fdetail%2Flasdoscas-youtube-dual-su%2Floefcmgapbdgdldkcekokidchffegceg).
2. Pulsa **Añadir a Chrome**. En Microsoft Edge, permite primero las extensiones de otras tiendas si el navegador lo solicita.

#### Modo de desarrollador

1. Descarga y descomprime este repositorio.
2. Abre `chrome://extensions/`, o `edge://extensions/` en Microsoft Edge.
3. Activa el **Modo de desarrollador**.
4. Selecciona **Cargar descomprimida** y elige la carpeta raíz que contiene `manifest.json`.
5. Después de modificar el código, vuelve a cargar la extensión y actualiza las pestañas abiertas de YouTube o X.

### Uso

#### YouTube
1. Abre un video de YouTube que tenga subtítulos.
2. Selecciona una pista original o generada automáticamente (si CC está desactivado o usas la traducción automática de YouTube, pulsa **Activar** o **Cambiar** directamente en la barra de subtítulos; si hay una pista manual del mismo idioma junto a subtítulos automáticos, usa el aviso superior para cambiar en un clic).
3. Activa lasDoscas desde el interruptor del reproductor; pulsa el icono de lasDoscas para abrir el panel flotante de YouTube.

#### X (Twitter)
1. Abre un video de X que incluya subtítulos suaves.
2. Activa lasDoscas desde el interruptor situado junto al botón CC en los controles del reproductor; pulsa el icono para abrir el panel flotante de X.

#### Página de configuración
- Pulsa el icono de la extensión en la barra del navegador para abrir la página de configuración de dos columnas y ajustar YouTube y X por separado. Los cambios se aplican y guardan inmediatamente.

### Opcional: Configurar la mejora con IA

1. En la página de configuración, **Mejora con IA** se muestra siempre desplegada para YouTube y X; en el panel flotante del reproductor, pulsa la flecha junto a **Mejora con IA** para desplegar u ocultar la sección. El orden de proveedores es Anthropic - Claude, OpenAI - ChatGPT, Google - Gemini, SpaceXAI - Grok, Meta - Muse, Deepseek, Bilibili - Index-Translate, Alibaba - Qwen, Xiaomi - Mimo, Groq, OpenRouter y API compatible personalizada. La primera configuración selecciona Bilibili - Index-Translate, pero la IA requiere activación explícita.
2. Bilibili - Index-Translate usa la API pública oficial gratuita sin clave. Para otros servicios, introduce la clave API correspondiente. El ID y Base URL se muestran directamente con valores predeterminados. Consulta los ID y la URL de la API en los enlaces oficiales; para una API personalizada, pide la dirección a su proveedor; los botones i ofrecen ayuda y ejemplos. Claude utiliza su API Messages nativa.
3. **Probar conexión** valida dos subtítulos de ejemplo y puede generar un pequeño cargo. **Aplicar ajustes** guarda el perfil y activa la IA. **Dejar de usar**, a la derecha de Aplicar ajustes, detiene la traducción y mantiene el panel y la configuración editables. La prueba no activa la IA. Editar o probar un borrador no cambia el modelo aplicado.
4. La clave solo se conserva durante la sesión, salvo que actives su almacenamiento persistente para ese proveedor y plataforma. Las claves de YouTube y X se almacenan por separado y nunca se envían a YouTube ni a X. Para minimizar los permisos al instalar, el acceso a los dominios de proveedores de IA se solicita bajo demanda al probar o aplicar el perfil; cambiar la dirección requiere volver a introducir su clave.
5. Mantén activada la traducción estándar de respaldo. Pulsa el icono de estado de IA a la izquierda de la barra de subtítulos (gris/amarillo/rojo/verde según el estado) para abrir un panel compacto con el estado actual y el interruptor ON/OFF.

Si Index-Translate devuelve HTTP 412, ejecuta `python inference/llm/call_api.py --serve` desde el repositorio oficial. Configura `http://127.0.0.1:8080/v1` como Base URL, conserva el ID del modelo, deja la clave vacía y después prueba y aplica los ajustes. [Guía oficial del proxy local](https://www.google.com/search?q=https%3A%2F%2Fgithub.com%2Fbilibili%2FIndex-Translate%2Fblob%2Fmain%2Fdocs%2Fimmersive_translate.md)

La configuración no consulta ni almacena catálogos y no ofrece buscador, lista de modelos ni filtro gratuito. Los ID deben coincidir con la documentación; los ejemplos no garantizan permisos ni disponibilidad futura. La ayuda admite ratón, foco del teclado y clic; Escape la cierra.

Se muestra un aviso breve de coste y un enlace a los precios oficiales. Bilibili - Index-Translate ofrece una API pública gratuita sin clave, sujeta a la disponibilidad y los límites oficiales. El modelo Gemini predeterminado y ciertos modelos Groq ofrecen cuotas gratuitas sujetas a cuenta, región y límites. No se garantiza uso gratuito. Otros servicios pueden generar cargos; consulta con el proveedor de una API personalizada. La extensión no mantiene precios en tiempo real. Prevalece la factura del proveedor.

No se cambia automáticamente de modelo. Los perfiles Gemini antiguos sin ID usan `gemini-3.5-flash-lite`; se conservan los ID explícitos. Gemini 2.5 puede tener acceso restringido. Si falla el valor anterior, restaura los valores, prueba y aplica los ajustes. Las solicitudes OpenRouter `:free` exigen rutas con precio cero de entrada/salida, sin modelos de pago de respaldo. La precarga se limita a subtítulos cercanos, con dos intentos por subtítulo fallido en cada carga. Pausar, buscar otra posición, ocultar la página o cambiar de video cancela trabajo obsoleto. Las solicitudes ya enviadas aún pueden generar cargos. Esta versión no estima gastos ni impone un presupuesto estricto; usa los límites del proveedor.

Alibaba - Qwen usa Pekín por defecto. Otras regiones requieren dirección y clave correspondientes. Las URL completas de Chat Completions se normalizan. Se desactiva el razonamiento en modelos DeepSeek, Qwen y MiMo compatibles. Puedes desactivar el modo JSON si la API no lo admite; se siguen validando los ID de subtítulos.

### Copiar subtítulos y extras de subtítulos

- **Pulsa el botón de copia**: Copia el subtítulo original actual sin marca de tiempo (siempre visible al pasar el cursor; atenuado sin sobrescribir el portapapeles cuando no hay subtítulo).
- **`Shift` + botón de copia**: Copia el título, la fecha de publicación si está disponible, la URL del video y el subtítulo original con su marca de tiempo.
- **Ocultar temporalmente / Mostrar traducción** (al activarlo por plataforma en Ajustes): Pulsa el icono del ojo en la barra de subtítulos para ocultar visualmente la traducción sin detener la traducción ni la caché de IA en segundo plano; el ojo verde tachado permanece visible para restaurarla con un clic. Desactivar la traducción desde Ajustes detiene la programación de nuevos lotes de IA.
- **Exportar subtítulos** (al activarlo por plataforma en Ajustes): Pulsa el icono de descarga para ver la insignia **Estándar / IA** y el progreso en tiempo real (p. ej. `120/120 traducidos`, con marca verde al completarse). Con la IA activada, puedes pulsar **Traducir todo con IA** para traducir la pista completa incluso con el video en pausa (y detenerlo cuando quieras); el progreso se mantiene bloqueado al proveedor confirmado. Guarda archivos `.srt` o `.txt` **Dual** (habilitados al 100%) u **Original**.

### Notas

- En YouTube, la extensión se ejecuta en páginas `/watch` con pista de subtítulos disponible; en X, funciona en videos que incluyan pistas de subtítulos suaves (WebVTT/HLS, no subtítulos incrustados en el video).
- La traducción estándar puede usar una pista traducida de YouTube o el servicio de Google Translate. Al activar la IA, el texto del subtítulo y hasta tres subtítulos cercanos de contexto se envían al proveedor elegido; la clave API solo se envía a ese proveedor para autenticar la solicitud.
- La extensión no recopila cuentas, historial de navegación ni analíticas. La configuración, las claves y la caché de traducciones permanecen en el almacenamiento del navegador; **Borrar** elimina la clave del proveedor seleccionado.
- Si los subtítulos no aparecen después de cambiar de pista o recargar la extensión, actualiza la página del video.
- YouTube y X pueden cambiar su estructura y sus servicios de subtítulos. Al informar de un problema en [GitHub Issues](https://www.google.com/search?q=https%3A%2F%2Fgithub.com%2Flasdocas%2FlasDoscas-youtube-dual-subtitles%2Fissues), incluye la versión del navegador, la URL del video, el tipo de subtítulo y los pasos para reproducirlo.

---

## License

[MIT License](https://www.google.com/search?q=LICENSE.txt) © 2026 [lasdocas](https://github.com/lasdocas)
