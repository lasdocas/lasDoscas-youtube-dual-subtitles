const POPUP_URL_PARAMS = new URLSearchParams(window.location.search);
const CURRENT_PLATFORM = POPUP_URL_PARAMS.get('platform') === 'x' ? 'x' : 'youtube';
const EMBED_MODE = POPUP_URL_PARAMS.get('embed') || ''; // '' | 'options'
const IS_X_PLATFORM = CURRENT_PLATFORM === 'x';
const IS_OPTIONS_EMBED = EMBED_MODE === 'options';
const X_SETTINGS_STORAGE_KEY = 'xSettings';
const SHARED_ROOT_KEYS = new Set(['uiLang', 'popupTheme']);

function applyPlatformRangeConfig() {
  if (!IS_X_PLATFORM) return;
  ['fsSrcSize', 'fsTransSize'].forEach((id) => {
    const slider = document.getElementById(id);
    if (!slider) return;
    slider.min = '0.75';
    slider.max = '3.25';
    slider.step = '0.1';
    slider.style.setProperty('--tick', '16%');
  });
}

function renderPlatformBadge() {
  if (IS_OPTIONS_EMBED && document.documentElement) {
    document.documentElement.classList.add('embed-options');
  }
  if (document.body) {
    document.body.setAttribute('data-platform', CURRENT_PLATFORM);
    if (EMBED_MODE) document.body.setAttribute('data-embed', EMBED_MODE);
  }
  applyPlatformRangeConfig();
  const badge = document.getElementById('platformBadge');
  if (!badge) return;
  if (EMBED_MODE) {
    badge.classList.add('is-hidden');
    return;
  }
  badge.classList.remove('is-hidden');
  if (IS_X_PLATFORM) {
    badge.innerHTML = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';
  } else {
    badge.innerHTML = '<svg viewBox="0 0 24 24"><path fill="#FF0000" d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"/><path fill="#FFFFFF" d="M9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>';
  }
}

function writePlatformScopedStorage(changes, callback) {
  const sharedPatch = {};
  const platformPatch = {};
  Object.entries(changes || {}).forEach(([k, v]) => {
    if (SHARED_ROOT_KEYS.has(k) || /ApiKey(?:BaseUrl)?$/.test(k)) {
      sharedPatch[k] = v;
    } else {
      platformPatch[k] = v;
    }
  });

  if (!IS_X_PLATFORM) {
    chrome.storage.local.set({ ...sharedPatch, ...platformPatch }, callback);
    return;
  }

  const hasPlatformChanges = Object.keys(platformPatch).length > 0;
  if (!hasPlatformChanges) {
    if (Object.keys(sharedPatch).length > 0) chrome.storage.local.set(sharedPatch, callback);
    else if (callback) callback();
    return;
  }

  chrome.storage.local.get([X_SETTINGS_STORAGE_KEY], (data) => {
    const nextX = { ...(data?.[X_SETTINGS_STORAGE_KEY] || {}), ...platformPatch };
    chrome.storage.local.set({ ...sharedPatch, [X_SETTINGS_STORAGE_KEY]: nextX }, callback);
  });
}

if (window.self === window.top) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0] && tabs[0].id) {
      
      chrome.tabs.sendMessage(tabs[0].id, { action: "close_settings_panel" }, () => {
        const suppressMsgError = chrome.runtime.lastError; 
      });
      
      const port = chrome.tabs.connect(tabs[0].id, { name: "native_popup_active" });
      port.onDisconnect.addListener(() => {

        const suppressConnError = chrome.runtime.lastError;
      });
      
    }
  });
}

const formFields = [
  'enabled', 'showSrc', 'showTrans', 'lang', 'font', 
  'srcSize', 'fsSrcSize', 'srcColor', 
  'transSize', 'fsTransSize', 'transColor', 
  'fsBgStyle', 'fsBgOpacity'
];

const hasSessionStorage = Boolean(chrome.storage.session);
const aiSessionStorage = chrome.storage.session || chrome.storage.local;
const aiDefaultSettings = {
  aiEnabled: false,
  aiPanelExpanded: null,
  aiProvider: 'gemini',
  aiConnections: {},
  aiRememberKey: false,
  aiFallback: true,
  aiApiKeyConfigured: false
};
let aiSettings = { ...aiDefaultSettings };
let aiKeyValue = '';
let aiStatusKey = 'aiNotConfigured';
let aiStatusType = '';
let aiStatusDetail = '';
let aiKeyBaseUrl = '';
let aiConnectionLoadSequence = 0;
const AI_KEY_STORAGE_FIELDS = Object.fromEntries(Object.entries(LasDoscasAI.providers).map(([id, config]) => [id, config.keyField]));
function getAiKeyStorageField(provider = aiSettings.aiProvider) {
  const baseField = AI_KEY_STORAGE_FIELDS[provider] || AI_KEY_STORAGE_FIELDS.gemini;
  return IS_X_PLATFORM ? `x_${baseField}` : baseField;
}

const toggleFields = ['srcNormalBold', 'srcFsBold', 'transNormalBold', 'transFsBold'];

// 面板 UI 自身的显示语言字典：只有中/英/西三种，按需求不要在这里增加更多语言。
// 注意这跟下面的字幕翻译目标语言（55 种，见 getSmartDefaultLang）是两个完全独立的概念，
// 千万不要混着改。
const i18nDict = {
  'zh': {
    masterSwitch: 'lasDoscas',
    fontSystemDefault: '系统默认',
    globalFont: '字体系列',
    firstSub: '第一字幕（原文）',
    secondSub: '第二字幕（译文）',
    cancelBtn: '关闭',
    fsBgStyleLabel: '字幕背景（全屏）',
    fsBgStyleNone: '无背景',
    fsBgStyleFit: '贴合字幕',
    fsBgStyleFixed: '锁定背景框',
    normalSize: '字号（默认视图及影院模式）',
    fsSize: '字号（全屏）',
    fsBgOpacityLabel: '背景透明度',
    aiSection: 'AI 增强',
    aiProvider: '服务商',
    aiGemini: 'Google - Gemini',
    aiIndexTranslate: 'Bilibili - Index-Translate',
    aiGroq: 'Groq',
    aiOpenRouter: 'OpenRouter',
    aiApiKey: 'API Key',
    aiKeyPlaceholder: '粘贴 API Key',
    aiSavedKeyPlaceholder: 'Key 已保存，输入新 Key 可替换',
    aiStorageHint: '当前浏览器会话内保存，不会发送给 YouTube',
    aiStorageRememberedHint: '已保存在此设备，关闭浏览器后仍会保留',
    aiRememberKey: '关闭浏览器后仍保留 Key',
    aiFallback: 'AI 不可用时使用标准翻译',
    aiTest: '测试连接',
    aiClear: '清除',
    aiApply: '应用设置',
    aiShow: '显示',
    aiHide: '隐藏',
    aiNotConfigured: '未配置',
    aiNoKeyRequired: '当前无需 API Key，可留空',
    aiIndexTranslateBlocked: 'Bilibili 拒绝了请求。若正在直连，可按 Base URL 旁的说明配置官方本地代理',
    aiConfigured: '已配置',
    aiConfiguredSession: '已配置：正在使用本次浏览器会话保存的 Key',
    aiConfiguredDevice: '已配置：正在使用此设备保存的 Key',
    aiTesting: '测试中…',
    aiTestSuccess: '连接成功，字幕批量格式验证通过',
    aiApplied: '设置已应用，AI 增强已开启',
    aiMissingKey: '请先输入 API Key',
    aiInvalidKey: 'Key 无效或没有访问权限',
    aiRateLimited: '服务商返回 429：额度已用完或暂时限流',
    aiNetworkError: '网络连接失败',
    aiTimeout: '连接超时，请检查网络或代理设置',
    aiExtensionError: '扩展后台未响应，请在 chrome://extensions 重新加载扩展',
    aiRequestFailed: '连接失败',
    aiCustom: "自定义兼容接口",
    aiBaseUrlHint: "填写接口根路径；兼容接口会自动补全 /chat/completions。修改地址后需重新输入 Key。",
    aiRegionHint: "Qwen 默认使用北京地域。其他地域或工作空间请填写控制台提供的 Base URL，并使用对应地域的 Key。",
    aiModel: "模型 ID",
    aiResetConnection: "恢复服务商默认配置",
    aiJsonMode: "使用 JSON 输出模式（接口不支持时可关闭）",
    aiInsufficientCredits: "余额或消费额度不足，请检查服务商账户",
    aiAccessDenied: "访问被拒绝，请检查模型权限、地域、预算或内容限制",
    aiModelUnavailable: "模型不存在、已停用或当前账户不可用",
    aiInvalidRequest: "服务商拒绝了请求参数，请检查模型和 JSON 模式",
    aiServiceUnavailable: "模型服务暂时不可用，请稍后重试",
    aiInvalidResponse: "服务商未返回有效的文本结果",
    aiInvalidBatchResponse: "字幕批量格式验证失败，译文 ID 缺失、重复或格式不正确",
    aiTruncatedResponse: "模型输出被截断，请更换模型或减小字幕批次",
    aiInvalidBaseUrl: "请填写有效的 HTTPS Base URL，不含密钥、查询参数或片段",
    aiInvalidModel: "请选择模型或填写有效的模型 ID",
    aiPermissionRequired: "尚未获得该接口地址的访问权限",
    aiRetryAfter: "秒后可重试",
    resetBtn: '重置'
  },
  'en': {
    masterSwitch: 'lasDoscas',
    fontSystemDefault: 'System default',
    globalFont: 'Font family',
    firstSub: 'Primary subtitle (original)',
    secondSub: 'Secondary subtitle (translation)',
    cancelBtn: 'Close',
    fsBgStyleLabel: 'Subtitle background (fullscreen)',
    fsBgStyleNone: 'None',
    fsBgStyleFit: 'Fit to text',
    fsBgStyleFixed: 'Fixed window',
    normalSize: 'Font size (default view and theater mode)',
    fsSize: 'Font size (fullscreen)',
    fsBgOpacityLabel: 'Background opacity',
    aiSection: 'AI enhancement',
    aiProvider: 'Provider',
    aiGemini: 'Google - Gemini',
    aiIndexTranslate: 'Bilibili - Index-Translate',
    aiGroq: 'Groq',
    aiOpenRouter: 'OpenRouter',
    aiApiKey: 'API key',
    aiKeyPlaceholder: 'Paste your API key',
    aiSavedKeyPlaceholder: 'Key saved; enter a new key to replace it',
    aiStorageHint: 'Saved for this browser session, never sent to YouTube',
    aiStorageRememberedHint: 'Saved on this device and retained after closing the browser',
    aiRememberKey: 'Keep the key after closing the browser',
    aiFallback: 'Use standard translation if AI is unavailable',
    aiTest: 'Test connection',
    aiClear: 'Clear',
    aiApply: 'Apply settings',
    aiShow: 'Show',
    aiHide: 'Hide',
    aiNotConfigured: 'Not configured',
    aiNoKeyRequired: 'Optional. No key currently required',
    aiIndexTranslateBlocked: 'Bilibili rejected the request. For direct connections, see the Base URL guide for the official local proxy',
    aiConfigured: 'Configured',
    aiConfiguredSession: 'Configured: using the key saved for this browser session',
    aiConfiguredDevice: 'Configured: using the key saved on this device',
    aiTesting: 'Testing…',
    aiTestSuccess: 'Connected; subtitle batch format verified',
    aiApplied: 'Key applied; AI enhancement is on',
    aiMissingKey: 'Enter an API key first',
    aiInvalidKey: 'Invalid key or access denied',
    aiRateLimited: 'Provider returned 429: quota exhausted or temporarily rate-limited',
    aiNetworkError: 'Network connection failed',
    aiTimeout: 'Connection timed out; check your network or proxy',
    aiExtensionError: 'Extension background did not respond; reload it at chrome://extensions',
    aiRequestFailed: 'Connection failed',
    aiCustom: "Custom compatible API",
    aiBaseUrlHint: "Enter the API base path; compatible APIs append /chat/completions automatically. Enter a key again after changing the address.",
    aiRegionHint: "Qwen defaults to Beijing. For another region or workspace, use the Base URL and matching regional key from your console.",
    aiModel: "Model ID",
    aiResetConnection: "Restore provider defaults",
    aiJsonMode: "Use JSON output mode (turn off if unsupported)",
    aiInsufficientCredits: "Insufficient credits or spending allowance; check your provider account",
    aiAccessDenied: "Access denied; check model access, region, budget, or content restrictions",
    aiModelUnavailable: "Model not found, retired, or unavailable to this account",
    aiInvalidRequest: "Provider rejected request parameters; check model and JSON mode",
    aiServiceUnavailable: "Model service is temporarily unavailable; try again later",
    aiInvalidResponse: "Provider did not return a valid text result",
    aiInvalidBatchResponse: "Subtitle batch validation failed: missing, duplicate, or invalid translation IDs",
    aiTruncatedResponse: "Model output was truncated; use another model or a smaller subtitle batch",
    aiInvalidBaseUrl: "Enter a valid HTTPS Base URL without credentials, query parameters, or fragments",
    aiInvalidModel: "Enter a valid model ID (Gemini may be left empty for automatic selection)",
    aiPermissionRequired: "Access to this API address has not been granted",
    aiRetryAfter: "seconds until retry",
    resetBtn: 'Reset'
  },
  'es': {
    masterSwitch: 'lasDoscas',
    fontSystemDefault: 'Predeterminado del sistema',
    globalFont: 'Familia de fuentes',
    firstSub: 'Primer subtítulo (original)',
    secondSub: 'Segundo subtítulo (traducción)',
    cancelBtn: 'Cerrar',
    fsBgStyleLabel: 'Fondo de subtítulos (pantalla completa)',
    fsBgStyleNone: 'Ninguno',
    fsBgStyleFit: 'Ajustado al texto',
    fsBgStyleFixed: 'Ventana fija',
    normalSize: 'Tamaño de fuente (predeterminado y cine)',
    fsSize: 'Tamaño de fuente (pantalla completa)',
    fsBgOpacityLabel: 'Opacidad del fondo',
    aiSection: 'Mejora con IA',
    aiProvider: 'Proveedor',
    aiGemini: 'Google - Gemini',
    aiIndexTranslate: 'Bilibili - Index-Translate',
    aiGroq: 'Groq',
    aiOpenRouter: 'OpenRouter',
    aiApiKey: 'Clave API',
    aiKeyPlaceholder: 'Pega tu clave API',
    aiSavedKeyPlaceholder: 'Clave guardada; introduce otra para reemplazarla',
    aiStorageHint: 'Guardada durante esta sesión, nunca se envía a YouTube',
    aiStorageRememberedHint: 'Guardada en este dispositivo incluso al cerrar el navegador',
    aiRememberKey: 'Conservar la clave al cerrar el navegador',
    aiFallback: 'Usar traducción estándar si la IA no está disponible',
    aiTest: 'Probar conexión',
    aiClear: 'Borrar',
    aiApply: 'Aplicar ajustes',
    aiShow: 'Mostrar',
    aiHide: 'Ocultar',
    aiNotConfigured: 'Sin configurar',
    aiNoKeyRequired: 'Opcional. Por ahora no se requiere clave',
    aiIndexTranslateBlocked: 'Bilibili rechazó la solicitud. Si usas conexión directa, consulta la guía del proxy local junto a Base URL',
    aiConfigured: 'Configurada',
    aiConfiguredSession: 'Configurada: usando la clave guardada para esta sesión',
    aiConfiguredDevice: 'Configurada: usando la clave guardada en este dispositivo',
    aiTesting: 'Probando…',
    aiTestSuccess: 'Conectado; formato de subtítulos validado',
    aiApplied: 'Clave aplicada; la mejora con IA está activa',
    aiMissingKey: 'Introduce primero una clave API',
    aiInvalidKey: 'Clave no válida o acceso denegado',
    aiRateLimited: 'El proveedor devolvió 429: cuota agotada o límite temporal',
    aiNetworkError: 'Falló la conexión de red',
    aiTimeout: 'La conexión agotó el tiempo; revisa tu red o proxy',
    aiExtensionError: 'El fondo de la extensión no respondió; recárgala en chrome://extensions',
    aiRequestFailed: 'Falló la conexión',
    aiCustom: "API compatible personalizada",
    aiBaseUrlHint: "Introduce la ruta base; se añade /chat/completions automáticamente en las API compatibles. Vuelve a introducir la clave al cambiar la dirección.",
    aiRegionHint: "Qwen usa Pekín por defecto. Para otra región o espacio de trabajo, usa la Base URL y la clave regional de tu consola.",
    aiModel: "ID del modelo",
    aiResetConnection: "Restaurar valores del proveedor",
    aiJsonMode: "Usar salida JSON (desactivar si no es compatible)",
    aiInsufficientCredits: "Saldo o presupuesto insuficiente; revisa la cuenta del proveedor",
    aiAccessDenied: "Acceso denegado; revisa permisos, región, presupuesto o restricciones de contenido",
    aiModelUnavailable: "Modelo inexistente, retirado o no disponible para esta cuenta",
    aiInvalidRequest: "El proveedor rechazó los parámetros; revisa el modelo y el modo JSON",
    aiServiceUnavailable: "El servicio del modelo no está disponible temporalmente",
    aiInvalidResponse: "El proveedor no devolvió un resultado de texto válido",
    aiInvalidBatchResponse: "Falló la validación de subtítulos: identificadores ausentes, duplicados o no válidos",
    aiTruncatedResponse: "La salida se truncó; usa otro modelo o un lote menor",
    aiInvalidBaseUrl: "Introduce una Base URL HTTPS válida sin credenciales, consultas ni fragmentos",
    aiInvalidModel: "Introduce un ID de modelo válido (Gemini puede dejarse vacío)",
    aiPermissionRequired: "No se ha concedido acceso a esta dirección de API",
    aiRetryAfter: "segundos para reintentar",
    resetBtn: 'Restablecer'
  }
};

// ⚠️ 这个函数决定的是"字幕翻译目标语言"（对应 <select id="lang"> 里的 55 个选项）的
// 默认值，跟面板 UI 语言（下面 defaultSettings.uiLang，只有 zh/en/es）是完全不同的两件事。
// 之前这里是一份简化版本（只会返回 'zh-CN' 或 'en'），跟 content.js 里那份更完整的版本
// 判断逻辑不一致，会导致：比如浏览器语言是日语的新用户，content.js 会正确默认给他 'ja'，
// 但设置面板首次打开时下拉框却显示 'en'，两边对不上。现在改成跟 content.js 完全一致的
// 判断逻辑，两处保持同步。
function getSmartDefaultLang() {
  const browserLang = navigator.language || 'en';
  const lowerLang = browserLang.toLowerCase();
  const prefix = lowerLang.split('-')[0];

  if (lowerLang === 'zh-tw' || lowerLang === 'zh-hk' || lowerLang === 'zh-mo') return 'zh-TW';
  if (lowerLang === 'fr-ca') return 'fr-CA';
  if (prefix === 'zh') return 'zh-CN';
  if (prefix === 'he' || prefix === 'iw') return 'iw';

  const supportedPrefixes = [
    'en', 'es', 'fr', 'de', 'ja', 'ko', 'pt', 'id', 'ms', 'ru', 
    'ar', 'hi', 'ta', 'th', 'vi', 'tr', 'pl', 'nl', 'sv', 'da', 
    'no', 'fi', 'it', 'ro', 'hu', 'cs', 'hr', 'el', 'tl', 'uk', 
    'eu', 'ca', 'gl', 'is',
    // 下面是新增的 17 种语言
    'sw', 'et', 'lv', 'lt', 'sk', 'sl', 'bg', 'sr', 'ur', 'fa', 
    'mr', 'bn', 'gu', 'te', 'kn', 'ml', 'am'
  ];
  if (supportedPrefixes.includes(prefix)) return prefix;
  return 'en';
}

const defaultSettings = {
  enabled: false,
  showSrc: true,
  showTrans: true,
  lang: getSmartDefaultLang(), 
  font: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  srcSize: '0.75',
  fsSrcSize: '1.15', 
  srcColor: '#63e6be',
  srcNormalBold: false, 
  srcFsBold: false,      
  transSize: '0.75',
  fsTransSize: '1.15', 
  transColor: '#ffffff',
  transNormalBold: false, 
  transFsBold: true,      
  fsBgStyle: 'none',
  fsBgOpacity: '75',  
  popupTheme: 'light',
  // 面板 UI 语言：这里保持原来"只在 zh/en/es 三者之间选"的逻辑不变，
  // 不要跟上面的 getSmartDefaultLang()（翻译目标语言，55 种）混在一起改。
  uiLang: (() => {
    const prefix = (navigator.language || 'en').toLowerCase().split('-')[0];
    if (prefix === 'zh' || prefix === 'es') return prefix;
    return 'en';
  })()
};

let currentUiLang = defaultSettings.uiLang;
let tempSettings = {}; 
let isCCAvailable = false;
let settingsTabId = null;

let preResetSettings = null; 
let undoTimeout = null;      
let countdownInterval = null;
const RANGE_STORAGE_DEBOUNCE_MS = 150;
let pendingStorageChanges = {};
let storageDebounceTimer = null;

document.addEventListener('DOMContentLoaded', () => {
  renderPlatformBadge();
  if (IS_OPTIONS_EMBED) {
    updateCCAvailabilityUI(true);
  } else {
    updateCCAvailabilityUI(false);
    requestCCAvailability();
  }

  const fieldsToGet = [...formFields, ...toggleFields, 'popupTheme', 'uiLang'];
  const storageKeys = IS_X_PLATFORM ? [X_SETTINGS_STORAGE_KEY, 'popupTheme', 'uiLang'] : fieldsToGet;

  chrome.storage.local.get(storageKeys, (stored) => {
    const source = IS_X_PLATFORM ? (stored[X_SETTINGS_STORAGE_KEY] || {}) : stored;
    fieldsToGet.forEach(k => {
      if (k === 'popupTheme' || k === 'uiLang') {
        tempSettings[k] = stored[k] !== undefined ? stored[k] : defaultSettings[k];
      } else {
        tempSettings[k] = source[k] !== undefined ? source[k] : defaultSettings[k];
      }
    });

    applySettingsToUI(tempSettings);
    applyThemeUI(tempSettings['popupTheme']);
    currentUiLang = tempSettings['uiLang'];
    applyI18n(currentUiLang);

    bindHeaderEvents();
    bindFormInputsEvents();
    bindToggleButtonsEvents();
    bindColorPresetsEvents();
    bindFooterEvents();
  });

  loadAiSettings();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (changes.aiLastDiagnostic && (areaName === 'session' || !hasSessionStorage)) {
    showAiDiagnostic(changes.aiLastDiagnostic.newValue);
  }
  if (areaName !== 'local') return;
  if (changes.popupTheme?.newValue) {
    tempSettings.popupTheme = changes.popupTheme.newValue;
    applyThemeUI(changes.popupTheme.newValue);
  }
  if (changes.uiLang?.newValue) {
    tempSettings.uiLang = changes.uiLang.newValue;
    currentUiLang = changes.uiLang.newValue;
    applyI18n(currentUiLang);
  }
  if (IS_X_PLATFORM && changes[X_SETTINGS_STORAGE_KEY]) {
    const nextX = changes[X_SETTINGS_STORAGE_KEY].newValue || {};
    if (nextX.aiEnabled !== undefined) aiSettings.aiEnabled = Boolean(nextX.aiEnabled);
    if (nextX.enabled !== undefined) {
      tempSettings.enabled = Boolean(nextX.enabled);
      const enabledEl = document.getElementById('enabled');
      if (enabledEl) enabledEl.checked = tempSettings.enabled;
      updateSubSettingsArea(tempSettings.enabled && (IS_OPTIONS_EMBED || isCCAvailable));
    }
  } else if (!IS_X_PLATFORM) {
    if (changes.aiEnabled) aiSettings.aiEnabled = Boolean(changes.aiEnabled.newValue);
    if (changes.enabled) {
      tempSettings.enabled = Boolean(changes.enabled.newValue);
      const enabledEl = document.getElementById('enabled');
      if (enabledEl) enabledEl.checked = tempSettings.enabled;
      updateSubSettingsArea(tempSettings.enabled && (IS_OPTIONS_EMBED || isCCAvailable));
    }
  }
});

function loadAiSettings() {
  // Discard directory metadata left by versions with the retired model picker.
  chrome.storage.local.remove('aiModelCatalogs');
  const fields = Object.keys(aiDefaultSettings);
  const fetchFields = IS_X_PLATFORM ? [X_SETTINGS_STORAGE_KEY] : fields;
  chrome.storage.local.get(fetchFields, (localData) => {
    const aiSource = IS_X_PLATFORM ? (localData[X_SETTINGS_STORAGE_KEY] || {}) : localData;
    fields.forEach((field) => {
      if (aiSource[field] !== undefined) aiSettings[field] = aiSource[field];
    });
    if (!Object.hasOwn(LasDoscasAI.providers, aiSettings.aiProvider)) aiSettings.aiProvider = 'gemini';
    aiSettings.aiRememberKey = aiSettings.aiConnections?.[aiSettings.aiProvider]?.rememberKey ?? aiSettings.aiRememberKey;
    applyAiSettingsToUI();
    bindAiEvents();
    loadSelectedAiKey();
  });
}

function applyAiSettingsToUI() {
  document.getElementById('aiProvider').value = aiSettings.aiProvider;
  document.getElementById('aiRememberKey').checked = Boolean(aiSettings.aiRememberKey);
  document.getElementById('aiFallback').checked = Boolean(aiSettings.aiFallback);
  applyAiConnectionToUI();
  const keyInput = document.getElementById('aiApiKey');
  keyInput.value = '';
  updateAiKeyStorageUI();
  setAiStatus(aiStatusKey, aiStatusType, aiStatusDetail);
}

function updateAiKeyStorageUI() {
  const dict = i18nDict[currentUiLang] || i18nDict.en;
  const keyInput = document.getElementById('aiApiKey');
  const baseUrl = document.getElementById('aiBaseUrl').value;
  const requiresKey = LasDoscasAI.requiresApiKey(aiSettings.aiProvider, baseUrl);
  if (keyInput) {
    keyInput.placeholder = aiKeyValue
      ? dict.aiSavedKeyPlaceholder
      : dict[requiresKey ? 'aiKeyPlaceholder' : 'aiNoKeyRequired'];
  }

}

function setAiStatus(messageKey, type = '', detail = '') {
  aiStatusKey = messageKey;
  aiStatusType = type;
  aiStatusDetail = detail;
  const status = document.getElementById('aiStatus');
  const dict = i18nDict[currentUiLang] || i18nDict.en;
  status.textContent = (dict[messageKey] || '') + (detail ? ` — ${detail}` : '');
  status.className = `ai-status${type ? ` ${type}` : ''}`;
}

function updateAiPanelToggleUI() {
  const dict = i18nDict[currentUiLang] || i18nDict.en;
  const toggle = document.getElementById('aiPanelToggle');
  const details = document.getElementById('aiSettingsArea');
  if (!toggle || !details) return;
  const expanded = Boolean(details.open);
  toggle.setAttribute('aria-label', dict.aiPanelToggleLabel || 'Toggle AI settings');
  toggle.setAttribute('aria-expanded', String(expanded));
}

function saveAiSettings(changes, onComplete) {
  Object.assign(aiSettings, changes);
  writePlatformScopedStorage(changes, onComplete);
}

function applyAiConnectionToUI() {
  const preset = LasDoscasAI.providers[aiSettings.aiProvider];
  const saved = aiSettings.aiConnections?.[aiSettings.aiProvider] || {};
  document.getElementById('aiBaseUrl').value = saved.baseUrl ?? preset.baseUrl;
  document.getElementById('aiModel').value = preset.protocol === 'gemini' ? saved.model || preset.model : saved.model ?? preset.model;
  document.getElementById('aiModel').placeholder = preset.model;
  document.getElementById('aiJsonMode').checked = (saved.jsonMode ?? preset.jsonMode) !== false;
  updateAiKeyStorageUI();
  updateAiJsonModeAvailability();
  renderAiConnectionHelp();
}

function updateAiJsonModeAvailability() {
  const protocol = LasDoscasAI.providers[aiSettings.aiProvider].protocol;
  const option = document.getElementById('aiJsonMode');
  const row = document.getElementById('aiJsonModeRow');
  row.hidden = false;
  option.disabled = protocol !== 'chat';
  row.setAttribute('aria-disabled', String(option.disabled));
  // Gemini handles structured output natively; Claude has no equivalent toggle.
  if (option.disabled) option.checked = protocol === 'gemini';
}

function readAiConnection() {
  return LasDoscasAI.connection(aiSettings.aiProvider, aiSettings, {
    baseUrl: document.getElementById('aiBaseUrl').value,
    model: document.getElementById('aiModel').value,
    jsonMode: document.getElementById('aiJsonMode').checked,
    rememberKey: document.getElementById('aiRememberKey').checked
  });
}

function loadSelectedAiKey() {
  const sequence = ++aiConnectionLoadSequence;
  const provider = aiSettings.aiProvider;
  const field = getAiKeyStorageField(provider);
  const binding = `${field}BaseUrl`;
  let baseUrl;
  try { baseUrl = LasDoscasAI.normalizeBaseUrl(document.getElementById('aiBaseUrl').value, provider); } catch { baseUrl = ''; }
  aiKeyValue = '';
  aiKeyBaseUrl = baseUrl;
  document.getElementById('aiApiKey').value = '';
  document.getElementById('aiApiKey').type = 'password';
  document.getElementById('aiToggleKey').textContent = (i18nDict[currentUiLang] || i18nDict.en).aiShow;
  chrome.storage.local.get([field, binding], (localData) => {
    aiSessionStorage.get([field, binding, 'aiLastDiagnostic'], (sessionData) => {
      if (sequence !== aiConnectionLoadSequence || provider !== aiSettings.aiProvider) return;
      const data = aiSettings.aiRememberKey ? localData : sessionData;
      if (baseUrl && LasDoscasAI.keyMatchesBaseUrl(provider, baseUrl, data[binding])) aiKeyValue = String(data[field] || '').trim();
      aiSettings.aiApiKeyConfigured = Boolean(aiKeyValue);
      updateAiKeyStorageUI();
      const requiresKey = LasDoscasAI.requiresApiKey(provider, baseUrl);
      setAiStatus(aiKeyValue ? (aiSettings.aiRememberKey ? 'aiConfiguredDevice' : 'aiConfiguredSession')
        : requiresKey ? 'aiNotConfigured' : 'aiNoKeyRequired');
      showAiDiagnostic(sessionData.aiLastDiagnostic);
    });
  });
}

function showAiDiagnostic(result) {
  if (!result || result.provider !== aiSettings.aiProvider) return;
  if (result.connection && result.connection !== LasDoscasAI.fingerprint(aiSettings.aiProvider, aiSettings)) return;
  if (result.ok) {
    if (aiStatusType === 'error') {
      const requiresKey = LasDoscasAI.requiresApiKey(aiSettings.aiProvider, document.getElementById('aiBaseUrl').value);
      setAiStatus(requiresKey ? 'aiConfigured' : 'aiNoKeyRequired');
    }
    return;
  }
  const keys = {
    missing_key: 'aiMissingKey', invalid_key: 'aiInvalidKey', rate_limited: 'aiRateLimited',
    network_error: 'aiNetworkError', timeout: 'aiTimeout', insufficient_credits: 'aiInsufficientCredits',
    access_denied: 'aiAccessDenied', model_unavailable: 'aiModelUnavailable', invalid_request: 'aiInvalidRequest',
    bilibili_browser_blocked: 'aiIndexTranslateBlocked',
    service_unavailable: 'aiServiceUnavailable', invalid_response: 'aiInvalidResponse',
    invalid_batch_response: 'aiInvalidBatchResponse', truncated_response: 'aiTruncatedResponse',
    invalid_base_url: 'aiInvalidBaseUrl', invalid_model: 'aiInvalidModel', permission_required: 'aiPermissionRequired'
  };
  const dict = i18nDict[currentUiLang] || i18nDict.en;
  const remaining = result.at ? result.retryAfterMs - (Date.now() - result.at) : result.retryAfterMs;
  const detail = [result.status ? `HTTP ${result.status}` : '', result.detail || '',
    remaining > 0 ? `${Math.ceil(remaining / 1000)} ${dict.aiRetryAfter}` : ''].filter(Boolean).join(' · ');
  setAiStatus(keys[result.code] || 'aiRequestFailed', 'error', detail);
}

function persistAiKey(onComplete) {
  // Chrome versions with storage.session keep non-remembered keys out of disk.
  // The local fallback is only for older browsers that do not expose session storage.
  const useLocalStorage = aiSettings.aiRememberKey || !hasSessionStorage;
  const targetStorage = useLocalStorage ? chrome.storage.local : aiSessionStorage;
  const otherStorage = useLocalStorage ? aiSessionStorage : chrome.storage.local;
  const keyField = getAiKeyStorageField();
  const finish = () => {
    if (onComplete) onComplete();
  };

  // Draft address edits never move an existing key to another destination.
  let connection;
  try { connection = readAiConnection(); } catch { finish(); return; }
  if (!aiKeyValue || aiKeyBaseUrl !== connection.baseUrl) { finish(); return; }
  const binding = `${keyField}BaseUrl`;
  if (otherStorage !== targetStorage) otherStorage.remove([keyField, binding]);
  targetStorage.set({ [keyField]: aiKeyValue, [binding]: connection.baseUrl }, finish);
}

function bindAiEvents() {
  const details = document.getElementById('aiSettingsArea');
  const panelToggle = document.getElementById('aiPanelToggle');

  const summary = details.querySelector('summary');
  const keyInput = document.getElementById('aiApiKey');
  const toggleKey = document.getElementById('aiToggleKey');
  const rememberKey = document.getElementById('aiRememberKey');
  const fallback = document.getElementById('aiFallback');
  const testButton = document.getElementById('aiTestConnection');
  const applyButton = document.getElementById('aiApplyKey');
  const stopButton = document.getElementById('aiStopUsing');
  const providerSelect = document.getElementById('aiProvider');
  const scrollArea = document.getElementById('settingsScrollArea');
  let pendingFinish = null;

  const updateAiExpansionLayout = () => {
    document.body.classList.toggle('ai-expanded', details.open);
    if (!details.open) {
      scrollArea.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const scrollRect = scrollArea.getBoundingClientRect();
        const detailsRect = details.getBoundingClientRect();
        scrollArea.scrollTo({
          top: Math.max(0, scrollArea.scrollTop + detailsRect.top - scrollRect.top - 8),
          behavior: 'smooth'
        });
      });
    });
  };
  details.open = IS_OPTIONS_EMBED ? true : (aiSettings.aiPanelExpanded ?? aiSettings.aiEnabled);
  updateAiPanelToggleUI();
  details.addEventListener('toggle', () => {
    if (IS_OPTIONS_EMBED) {
      if (!details.open) details.open = true;
      return;
    }
    saveAiSettings({ aiPanelExpanded: details.open });
    updateAiPanelToggleUI();
    updateAiExpansionLayout();
  });
  updateAiExpansionLayout();

  panelToggle.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!IS_OPTIONS_EMBED) details.open = !details.open;
  });
  stopButton.addEventListener('click', () => {
    ++aiConnectionLoadSequence;
    pendingFinish?.();
    saveAiSettings({ aiEnabled: false });
    setAiStatus('aiStopped');
  });

  providerSelect.addEventListener('change', () => {
    aiSettings.aiProvider = providerSelect.value;
    aiSettings.aiRememberKey = aiSettings.aiConnections?.[aiSettings.aiProvider]?.rememberKey ?? aiSettings.aiRememberKey;
    document.getElementById('aiRememberKey').checked = aiSettings.aiRememberKey;
    applyAiConnectionToUI();
    loadSelectedAiKey();
  });

  document.getElementById('aiBaseUrl').addEventListener('change', () => {
    ++aiConnectionLoadSequence;
    let baseUrl;
    try { baseUrl = LasDoscasAI.normalizeBaseUrl(document.getElementById('aiBaseUrl').value, aiSettings.aiProvider); } catch { baseUrl = ''; }
    if (baseUrl !== aiKeyBaseUrl) {
      aiKeyValue = '';
      keyInput.value = '';
      aiKeyBaseUrl = baseUrl;
      const requiresKey = LasDoscasAI.requiresApiKey(aiSettings.aiProvider, baseUrl);
      setAiStatus(requiresKey ? 'aiMissingKey' : 'aiNoKeyRequired');
    }
    updateAiKeyStorageUI();
    renderAiConnectionHelp();
  });
  document.getElementById('aiResetConnection').addEventListener('click', () => {
    const preset = LasDoscasAI.providers[aiSettings.aiProvider];
    const keepDraftKey = aiKeyBaseUrl === preset.baseUrl;
    ++aiConnectionLoadSequence;
    document.getElementById('aiBaseUrl').value = preset.baseUrl;
    document.getElementById('aiModel').value = preset.model;
    document.getElementById('aiJsonMode').checked = preset.jsonMode;
    updateAiJsonModeAvailability();
    renderAiConnectionHelp();
    if (keepDraftKey) setAiStatus('aiDraftChanged');
    else loadSelectedAiKey();
  });

  keyInput.addEventListener('input', () => {
    ++aiConnectionLoadSequence;
    try { aiKeyBaseUrl = LasDoscasAI.normalizeBaseUrl(document.getElementById('aiBaseUrl').value, aiSettings.aiProvider); } catch { aiKeyBaseUrl = ''; }
    aiKeyValue = keyInput.value.trim();
    updateAiKeyStorageUI();
    const requiresKey = LasDoscasAI.requiresApiKey(aiSettings.aiProvider, aiKeyBaseUrl);
    setAiStatus(aiKeyValue ? 'aiConfigured' : requiresKey ? 'aiNotConfigured' : 'aiNoKeyRequired');
    renderAiConnectionHelp();
  });

  toggleKey.addEventListener('click', () => {
    const show = keyInput.type === 'password';
    if (show && !keyInput.value && aiKeyValue) keyInput.value = aiKeyValue;
    keyInput.type = show ? 'text' : 'password';
    toggleKey.textContent = (i18nDict[currentUiLang] || i18nDict.en)[show ? 'aiHide' : 'aiShow'];
  });

  rememberKey.addEventListener('change', () => {
    const provider = aiSettings.aiProvider;
    const saved = aiSettings.aiConnections?.[provider] || {};
    saveAiSettings({ aiRememberKey: rememberKey.checked, aiConnections: {
      ...aiSettings.aiConnections, [provider]: { ...saved, rememberKey: rememberKey.checked }
    } });
    persistAiKey();
    updateAiKeyStorageUI();
    if (aiKeyValue) {
      setAiStatus(rememberKey.checked ? 'aiConfiguredDevice' : 'aiConfiguredSession');
    }
  });

  fallback.addEventListener('change', () => {
    saveAiSettings({ aiFallback: fallback.checked });
  });

  document.getElementById('aiClearKey').addEventListener('click', () => {
    aiKeyValue = '';
    keyInput.value = '';
    keyInput.type = 'password';
    const keyField = getAiKeyStorageField();
    ++aiConnectionLoadSequence;
    chrome.storage.local.remove([keyField, `${keyField}BaseUrl`]);
    aiSessionStorage.remove([keyField, `${keyField}BaseUrl`]);
    updateAiKeyStorageUI();
    const requiresKey = LasDoscasAI.requiresApiKey(aiSettings.aiProvider, document.getElementById('aiBaseUrl').value);
    setAiStatus(requiresKey ? 'aiNotConfigured' : 'aiNoKeyRequired');
    renderAiConnectionHelp();
  });

  const runConnectionAction = (testOnly) => {
    let connection;
    try { connection = readAiConnection(); }
    catch (error) { showAiDiagnostic({ provider: aiSettings.aiProvider, code: error.message }); return; }
    const provider = aiSettings.aiProvider;
    if (LasDoscasAI.requiresApiKey(provider, connection.baseUrl) &&
        (!aiKeyValue || aiKeyBaseUrl !== connection.baseUrl)) {
      setAiStatus('aiMissingKey', 'error');
      keyInput.focus();
      return;
    }
    const operation = ++aiConnectionLoadSequence;
    const controls = [testButton, applyButton, providerSelect, keyInput, rememberKey, toggleKey,
      document.getElementById('aiClearKey'),
      document.getElementById('aiBaseUrl'), document.getElementById('aiModel'),
      document.getElementById('aiJsonMode'), document.getElementById('aiResetConnection')];
    controls.forEach(control => { control.disabled = true; });
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      pendingFinish = null;
      controls.forEach(control => { control.disabled = false; });
      updateAiJsonModeAvailability();
    };
    pendingFinish = finish;
    // Called directly from the button gesture; request only this endpoint's origin.
    chrome.permissions.request({ origins: [LasDoscasAI.hostPermission(connection.baseUrl)] }, (granted) => {
      if (operation !== aiConnectionLoadSequence) { finish(); return; }
      if (chrome.runtime.lastError || !granted) {
        finish();
        showAiDiagnostic({ provider, code: 'permission_required' });
        return;
      }
      if (testOnly) {
        setAiStatus('aiTesting');
        const apiKey = aiKeyBaseUrl === connection.baseUrl ? aiKeyValue : '';
        chrome.runtime.sendMessage({ action: 'test_ai_key', platform: CURRENT_PLATFORM, provider, apiKey, connection }, (response) => {
          finish();
          if (operation !== aiConnectionLoadSequence) return;
          if (chrome.runtime.lastError) { setAiStatus('aiExtensionError', 'error'); return; }
          if (response?.ok) setAiStatus('aiTestSuccess', 'success');
          else showAiDiagnostic({ ...response, provider });
        });
        return;
      }
      persistAiKey(() => {
        if (operation !== aiConnectionLoadSequence) { finish(); return; }
        const changes = {
          aiProvider: provider,
          aiConnections: { ...aiSettings.aiConnections, [provider]: connection },
          aiRememberKey: connection.rememberKey,
          aiEnabled: true
        };
        saveAiSettings(changes, () => {
          finish();
          if (operation !== aiConnectionLoadSequence) return;
          setAiStatus('aiApplied', 'success');
        });
      });
    });
  };
  applyButton.addEventListener('click', () => runConnectionAction(false));
  testButton.addEventListener('click', () => runConnectionAction(true));
  const invalidateTest = () => {
    ++aiConnectionLoadSequence;
    setAiStatus('aiDraftChanged');
    renderAiConnectionHelp();
  };
  document.getElementById('aiModel').addEventListener('input', invalidateTest);
  document.getElementById('aiJsonMode').addEventListener('change', invalidateTest);
  bindAiHelpEvents();

}

function updateCCAvailabilityUI(ccAvailable) {
  isCCAvailable = Boolean(ccAvailable);
  const enabledSwitch = document.getElementById('enabled');
  if (!enabledSwitch) return;

  enabledSwitch.disabled = !isCCAvailable;
  const switchLabel = enabledSwitch.closest('.switch');
  if (switchLabel) {
    switchLabel.classList.toggle('disabled', !isCCAvailable);
    switchLabel.setAttribute('aria-disabled', String(!isCCAvailable));
  }

  updateSubSettingsArea(Boolean(tempSettings.enabled) && isCCAvailable);
}

function requestCCAvailability() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const activeTab = tabs[0];
    if (!activeTab?.id) {
      settingsTabId = null;
      updateCCAvailabilityUI(false);
      return;
    }

    settingsTabId = activeTab.id;
    chrome.tabs.sendMessage(activeTab.id, { action: 'get_cc_availability' }, (response) => {
      if (chrome.runtime.lastError) {
        updateCCAvailabilityUI(false);
        return;
      }
      updateCCAvailabilityUI(response?.ccAvailable);
    });
  });
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (
    message?.action === 'cc_availability_changed' &&
    sender.tab?.id === settingsTabId
  ) {
    updateCCAvailabilityUI(message.ccAvailable);
  }
});

function saveSettings(changes) {
  Object.assign(tempSettings, changes);
  Object.keys(changes).forEach((key) => delete pendingStorageChanges[key]);
  if (!Object.keys(pendingStorageChanges).length) {
    clearTimeout(storageDebounceTimer);
    storageDebounceTimer = null;
  }
  writePlatformScopedStorage(changes);
}

function flushPendingSettings() {
  clearTimeout(storageDebounceTimer);
  storageDebounceTimer = null;
  if (!Object.keys(pendingStorageChanges).length) return;

  const changes = pendingStorageChanges;
  pendingStorageChanges = {};
  writePlatformScopedStorage(changes);
}

function saveSettingsDebounced(changes) {
  Object.assign(tempSettings, changes);
  Object.assign(pendingStorageChanges, changes);
  clearTimeout(storageDebounceTimer);
  storageDebounceTimer = setTimeout(flushPendingSettings, RANGE_STORAGE_DEBOUNCE_MS);
}

function applySettingsToUI(settingsObj) {
  formFields.forEach(f => {
    const el = document.getElementById(f);
    if (el) {
      if (el.type === 'checkbox') el.checked = settingsObj[f];
      else el.value = settingsObj[f];
    }
  });

  updateToggleBtnUI('srcNormalBoldBtn', settingsObj.srcNormalBold);
  updateToggleBtnUI('srcFsBoldBtn', settingsObj.srcFsBold);
  updateToggleBtnUI('transNormalBoldBtn', settingsObj.transNormalBold);
  updateToggleBtnUI('transFsBoldBtn', settingsObj.transFsBold);

  updateSubSettingsArea(settingsObj.enabled && isCCAvailable);
  updateOpacityWrapper(settingsObj.fsBgStyle);
}

function updateToggleBtnUI(btnId, isActive) {
  const btn = document.getElementById(btnId);
  if (btn) {
    if (isActive) btn.classList.add('active');
    else btn.classList.remove('active');
  }
}

function updateSubSettingsArea(isEnabled) {
  const area = document.getElementById('subSettingsArea');
  if (area) {
    if (isEnabled) area.classList.remove('disabled');
    else area.classList.add('disabled');
  }
}

function updateOpacityWrapper(bgStyle) {
  const wrapper = document.getElementById('opacityWrapper');
  if (wrapper) {
    if (bgStyle === 'none') wrapper.classList.add('disabled');
    else wrapper.classList.remove('disabled');
  }
}

function applyThemeUI(theme) {
  const body = document.body;
  if (theme === 'dark') {
    body.classList.add('dark-theme');
  } else {
    body.classList.remove('dark-theme');
  }
}

function applyI18n(lang) {
  const dict = i18nDict[lang];
  if (!dict) return;
  
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n'); 
    if (dict[key]) el.textContent = dict[key]; 
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (dict[key]) el.setAttribute('placeholder', dict[key]);
  });

  if (document.getElementById('aiStatus')) setAiStatus(aiStatusKey, aiStatusType, aiStatusDetail);
  if (document.getElementById('aiPanelToggle')) updateAiPanelToggleUI();
  if (document.getElementById('aiApiKey')) updateAiKeyStorageUI();
  if (typeof renderAiConnectionHelp === 'function') renderAiConnectionHelp();
  document.querySelectorAll('[data-i18n-aria]').forEach(el => {
    const label = dict[el.getAttribute('data-i18n-aria')];
    if (label) el.setAttribute('aria-label', label);
  });
  const keyToggle = document.getElementById('aiToggleKey');
  if (keyToggle) {
    keyToggle.textContent = (document.getElementById('aiApiKey')?.type === 'text')
      ? (dict.aiHide || 'Hide')
      : (dict.aiShow || 'Show');
  }

  const toggleBtn = document.getElementById('uiLangToggleBtn');
  if (toggleBtn) {
    if (lang === 'zh') toggleBtn.textContent = 'ZH';
    else if (lang === 'en') toggleBtn.textContent = 'EN';
    else if (lang === 'es') toggleBtn.textContent = 'ES';
  }
}

function bindHeaderEvents() {
  document.getElementById('themeToggleBtn').addEventListener('click', () => {
    const nextTheme = tempSettings['popupTheme'] === 'light' ? 'dark' : 'light';
    saveSettings({ popupTheme: nextTheme });
    applyThemeUI(nextTheme);
  });

  document.getElementById('uiLangToggleBtn').addEventListener('click', () => {
    // 面板 UI 语言循环切换：固定只在 zh/en/es 三者之间轮换，不要加入更多语言。
    const langSequence = ['zh', 'en', 'es'];
    let currentIndex = langSequence.indexOf(currentUiLang);
    currentUiLang = langSequence[(currentIndex + 1) % langSequence.length];
    
    saveSettings({ uiLang: currentUiLang });
    applyI18n(currentUiLang);
  });
}

function bindFormInputsEvents() {
  formFields.forEach(f => {
    const el = document.getElementById(f);
    if (el) {
      const evType = (el.type === 'checkbox' || el.tagName === 'SELECT') ? 'change' : 'input';
      el.addEventListener(evType, () => {
        const value = el.type === 'checkbox' ? el.checked : el.value;
        if (el.type === 'text' && !/^#[0-9a-f]{6}$/i.test(value)) return;

        const changes = { [f]: value };
        
        if (f === 'enabled') updateSubSettingsArea(el.checked && isCCAvailable);
        if (f === 'fsBgStyle') {
          updateOpacityWrapper(el.value);
          if (el.value === 'none') {
            changes.srcFsBold = false;
            changes.transFsBold = true;
            updateToggleBtnUI('srcFsBoldBtn', false);
            updateToggleBtnUI('transFsBoldBtn', true);
          } 
          else if (el.value === 'fit' || el.value === 'fixed') {
            changes.srcFsBold = false;
            changes.transFsBold = false;
            updateToggleBtnUI('srcFsBoldBtn', false);
            updateToggleBtnUI('transFsBoldBtn', false);
          }
        }

        if (el.type === 'range') saveSettingsDebounced(changes);
        else saveSettings(changes);
      });

      if (el.type === 'range') {
        el.addEventListener('change', flushPendingSettings);
      }
    }
  });
}

function bindToggleButtonsEvents() {
  const toggleMap = {
    'srcNormalBoldBtn': 'srcNormalBold',
    'srcFsBoldBtn': 'srcFsBold',
    'transNormalBoldBtn': 'transNormalBold',
    'transFsBoldBtn': 'transFsBold'
  };

  Object.keys(toggleMap).forEach(btnId => {
    const btn = document.getElementById(btnId);
    if (btn) {
      btn.addEventListener('click', () => {
        const settingKey = toggleMap[btnId];
        const nextValue = !tempSettings[settingKey];
        updateToggleBtnUI(btnId, nextValue);
        saveSettings({ [settingKey]: nextValue });
      });
    }
  });
}

function bindColorPresetsEvents() {
  document.querySelectorAll('.preset-color').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const targetId = e.target.getAttribute('data-target'); 
      const colorHex = e.target.getAttribute('data-color');  
      
      const inputEl = document.getElementById(targetId);
      if (inputEl) {
        inputEl.value = colorHex;
        saveSettings({ [targetId]: colorHex });
      }
    });
  });
}

function bindFooterEvents() {
  const btnReset = document.getElementById('btnReset');
  
  btnReset.addEventListener('click', () => {
    if (btnReset.classList.contains('undo-state')) {
      applySettingsToUI(preResetSettings);
      tempSettings = { ...preResetSettings }; 
      saveSettings(tempSettings);
      
      clearTimeout(undoTimeout);
      clearInterval(countdownInterval);
      btnReset.classList.remove('undo-state');
      btnReset.textContent = i18nDict[currentUiLang].resetBtn || '重置';
      return;
    }

    preResetSettings = { ...tempSettings }; 
    
    const pureDefaults = { ...defaultSettings };
    pureDefaults.uiLang = tempSettings.uiLang;
    pureDefaults.popupTheme = tempSettings.popupTheme;
    pureDefaults.enabled = tempSettings.enabled; 
    
    tempSettings = { ...pureDefaults };
    applySettingsToUI(pureDefaults); 
    saveSettings(tempSettings);

    btnReset.classList.add('undo-state');
    let timeLeft = 3; 
    const undoPrefix = currentUiLang === 'zh' ? '撤销' : (currentUiLang === 'es' ? 'Deshacer' : 'Undo');
    btnReset.textContent = `${undoPrefix} (${timeLeft}s)`;

    countdownInterval = setInterval(() => {
      timeLeft--;
      if (timeLeft > 0) btnReset.textContent = `${undoPrefix} (${timeLeft}s)`;
    }, 1000);

    undoTimeout = setTimeout(() => {
      clearInterval(countdownInterval);
      btnReset.classList.remove('undo-state');
      btnReset.textContent = i18nDict[currentUiLang].resetBtn || '重置';
    }, 3000); 
  });

  document.getElementById('btnCancel').addEventListener('click', () => {
    // 静默处理 lastError
    chrome.runtime.sendMessage({ action: "close_popup_iframe" }, () => {
      const suppressError = chrome.runtime.lastError;
    });
    window.close();
  });

}

window.addEventListener('pagehide', () => {
  flushPendingSettings();
  persistAiKey();
});

if (window.self !== window.top) {
  document.addEventListener('DOMContentLoaded', () => {
    if (!document.body) return;

    const parentOrigin = (window.location.ancestorOrigins && window.location.ancestorOrigins[0]) || '*';
    let resizeFrame = null;
    const notifyParentResize = () => {
      if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = null;
        // scrollHeight is never smaller than the iframe viewport. Measure the
        // final content edge so a collapsed details element can shrink an iframe
        // that was previously expanded.
        if (IS_OPTIONS_EMBED) {
          const scrollArea = document.getElementById('settingsScrollArea');
          const footer = document.querySelector('.action-footer');
          const scrollNatural = scrollArea ? scrollArea.offsetHeight : 0;
          const footerHeight = footer ? footer.offsetHeight : 0;
          // Body padding (10px top + 14px bottom) + 4px buffer; footer already includes padding-top: 10px
          const measured = Math.ceil(scrollNatural + footerHeight + 42);
          window.parent.postMessage({
            action: 'lasdoscas_options_resize',
            height: measured
          }, parentOrigin);
        } else {
          window.parent.postMessage({
            action: 'lasdoscas_resize',
            height: 580
          }, parentOrigin);
        }
      });
    };

    const resizeObserver = new ResizeObserver(notifyParentResize);
    const observeTargets = IS_OPTIONS_EMBED
      ? [
          document.getElementById('settingsScrollArea'),
          document.getElementById('aiSettingsContent'),
          document.querySelector('.action-footer')
        ].filter(Boolean)
      : [document.getElementById('popupContent')].filter(Boolean);
    observeTargets.forEach((el) => resizeObserver.observe(el));

    if (IS_OPTIONS_EMBED) {
      const mutationObserver = new MutationObserver(notifyParentResize);
      mutationObserver.observe(document.getElementById('settingsScrollArea'), {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['hidden', 'class', 'open', 'style']
      });
    }

    document.getElementById('aiSettingsArea')?.addEventListener('toggle', notifyParentResize);
    window.addEventListener('load', notifyParentResize, { once: true });
    notifyParentResize();
  });
}
