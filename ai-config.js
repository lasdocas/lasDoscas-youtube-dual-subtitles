// Shared by the service worker, settings panel, and isolated content script.
(() => {
  const indexTranslateBridgeUrl = 'http://127.0.0.1:8080/v1';
  const providers = Object.freeze({
    anthropic: { name: 'Anthropic - Claude', keyField: 'aiAnthropicApiKey', protocol: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1', model: 'claude-haiku-4-5', jsonMode: false,
      pricingUrl: 'https://platform.claude.com/docs/en/about-claude/pricing', keyUrl: 'https://platform.claude.com/settings/keys' },
    openai: { name: 'OpenAI - ChatGPT', keyField: 'aiOpenAIApiKey', protocol: 'chat',
      baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', jsonMode: true,
      pricingUrl: 'https://developers.openai.com/api/docs/pricing', keyUrl: 'https://platform.openai.com/api-keys' },
    gemini: { name: 'Google - Gemini', keyField: 'aiGeminiApiKey', protocol: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-3.5-flash-lite', jsonMode: true,
      pricingUrl: 'https://ai.google.dev/gemini-api/docs/pricing', keyUrl: 'https://aistudio.google.com/api-keys' },
    xai: { name: 'SpaceXAI - Grok', keyField: 'aiXaiApiKey', protocol: 'chat',
      baseUrl: 'https://api.x.ai/v1', model: 'grok-4.7', jsonMode: true,
      pricingUrl: 'https://docs.x.ai/developers/pricing', keyUrl: 'https://console.x.ai/' },
    meta: { name: 'Meta - Muse', keyField: 'aiMetaApiKey', protocol: 'chat',
      baseUrl: 'https://api.meta.ai/v1', model: 'muse-spark-1.3', jsonMode: true,
      pricingUrl: 'https://dev.meta.ai/docs/pricing-rate-limits', keyUrl: 'https://developers.meta.com/ai/' },
    deepseek: { name: 'Deepseek', keyField: 'aiDeepSeekApiKey', protocol: 'chat',
      baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', jsonMode: true,
      pricingUrl: 'https://api-docs.deepseek.com/quick_start/pricing', keyUrl: 'https://platform.deepseek.com/api_keys' },
    bilibiliindextranslate: { name: 'Bilibili - Index-Translate', keyField: 'aiIndexTranslateApiKey',
      keyRequired: false, protocol: 'chat', baseUrl: 'https://index-translate.bilibili.com/v1',
      model: 'Index-Translate-35B-A3B', jsonMode: true },
    qwen: { name: 'Alibaba - Qwen', keyField: 'aiQwenApiKey', protocol: 'chat',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', jsonMode: true,
      pricingUrl: 'https://help.aliyun.com/zh/model-studio/model-pricing', keyUrl: 'https://bailian.console.aliyun.com/' },
    mimo: { name: 'Xiaomi - Mimo', keyField: 'aiMimoApiKey', protocol: 'chat',
      baseUrl: 'https://api.xiaomimimo.com/v1', model: 'mimo-v2.6-flash', jsonMode: true,
      pricingUrl: 'https://mimo.mi.com/static/docs/price/pay-as-you-go.md', keyUrl: 'https://platform.xiaomimimo.com/#/console/api-keys' },
    groq: { name: 'Groq', keyField: 'aiGroqApiKey', protocol: 'chat',
      baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', jsonMode: true,
      pricingUrl: 'https://console.groq.com/docs/models', keyUrl: 'https://console.groq.com/keys' },
    openrouter: { name: 'OpenRouter', keyField: 'aiOpenRouterApiKey', protocol: 'chat',
      baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', jsonMode: true,
      pricingUrl: 'https://openrouter.ai/models', keyUrl: 'https://openrouter.ai/settings/keys' },
    custom: { name: 'Custom', keyField: 'aiCustomApiKey', protocol: 'chat',
      baseUrl: '', model: '', jsonMode: true }
  });
  const modelDocs = {
    anthropic: ['https://platform.claude.com/docs/en/about-claude/models/overview', ['claude-haiku-4-5', 'claude-sonnet-4-6']],
    openai: ['https://developers.openai.com/api/docs/models', ['gpt-4o-mini', 'gpt-4.1-mini']],
    gemini: ['https://ai.google.dev/gemini-api/docs/models', ['gemini-3.5-flash-lite', 'gemini-3.8-flash']],
    xai: ['https://docs.x.ai/developers/models', ['grok-4.7']],
    meta: ['https://dev.meta.ai/docs/models', ['muse-spark-1.3']],
    deepseek: ['https://api-docs.deepseek.com/quick_start/pricing', ['deepseek-flash']],
    bilibiliindextranslate: ['https://github.com/bilibili/Index-Translate',
      ['Index-Translate-35B-A3B', 'Index-Translate-9B', 'Index-Translate-2B']],
    qwen: ['https://help.aliyun.com/zh/model-studio/models', ['qwen-plus']],
    mimo: ['https://mimo.mi.com/static/docs/price/pay-as-you-go.md', ['mimo-v2.6-flash', 'mimo-v2.6-pro']],
    groq: ['https://console.groq.com/docs/models', ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']],
    openrouter: ['https://openrouter.ai/models', ['openai/gpt-4o-mini', 'openrouter/free']]
  };
  const baseUrlDocs = {
    anthropic: 'https://platform.claude.com/docs/en/api/overview',
    openai: 'https://developers.openai.com/api/reference/overview',
    gemini: 'https://ai.google.dev/api/generate-content',
    xai: 'https://docs.x.ai/developers/quickstart',
    meta: 'https://dev.meta.ai/docs/overview',
    deepseek: 'https://api-docs.deepseek.com/',
    bilibiliindextranslate: 'https://github.com/bilibili/Index-Translate/blob/main/docs/immersive_translate.md',
    qwen: 'https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope',
    mimo: 'https://mimo.mi.com/static/docs/quick-start/summary/first-api-call.md',
    groq: 'https://console.groq.com/docs/openai',
    openrouter: 'https://openrouter.ai/docs/quickstart'
  };
  Object.entries(providers).forEach(([id, preset]) => {
    const [modelsUrl, examples = []] = modelDocs[id] || [];
    Object.assign(preset, { modelsUrl, baseUrlDocsUrl: baseUrlDocs[id], examples: Object.freeze(examples) });
    Object.freeze(preset);
  });

  function normalizeBaseUrl(value, provider) {
    let url;
    try { url = new URL(String(value || '').trim()); } catch { throw new Error('invalid_base_url'); }
    if (url.username || url.password || url.search || url.hash) {
      throw new Error('invalid_base_url');
    }
    url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|messages)$/, '');
    const normalized = url.toString().replace(/\/+$/, '');
    if (url.protocol !== 'https:' && !isIndexTranslateBridge(provider, normalized)) {
      throw new Error('invalid_base_url');
    }
    return normalized;
  }

  function connection(provider, settings = {}, override) {
    const preset = providers[provider];
    if (!Object.hasOwn(providers, provider)) throw new Error('unsupported_provider');
    const saved = override || settings.aiConnections?.[provider] || {};
    const baseUrl = normalizeBaseUrl(saved.baseUrl ?? preset.baseUrl, provider);
    // Only legacy unset profiles use a default. Explicit IDs, including older
    // models, stay intact; an empty draft is an error rather than a hidden choice.
    const model = String(saved.model ?? preset.model).trim() || (!override && preset.protocol === 'gemini' ? preset.model : '');
    if (!model || model.length > 200 || /[\s?#]/.test(model)) {
      throw new Error('invalid_model');
    }
    return {
      provider, protocol: preset.protocol, baseUrl, model,
      jsonMode: preset.protocol === 'gemini' || (saved.jsonMode ?? preset.jsonMode) !== false,
      rememberKey: saved.rememberKey ?? settings.aiRememberKey ?? false
    };
  }

  function fingerprint(provider, settings = {}) {
    try {
      const config = connection(provider, settings);
      return JSON.stringify([provider, config.baseUrl, config.model, config.jsonMode]);
    } catch { return `${provider}:unconfigured`; }
  }

  // A legacy key is valid only for its original preset endpoint. Changing the
  // endpoint requires entering a key for that connection explicitly.
  function keyMatchesBaseUrl(provider, baseUrl, binding) {
    const expected = binding || providers[provider]?.baseUrl;
    try { return normalizeBaseUrl(expected, provider) === baseUrl; } catch { return false; }
  }

  function isOfficial(provider, baseUrl) {
    try {
      const normalized = normalizeBaseUrl(baseUrl);
      const preset = providers[provider];
      if (!preset || provider === 'custom') return false;
      if (normalized === preset.baseUrl) return true;
      return provider === 'qwen' && /^(?:dashscope(?:-intl)?\.aliyuncs\.com|cn-hongkong\.dashscope\.aliyuncs\.com|[\w-]+\.(?:cn-beijing|eu-central-1|ap-northeast-1|us-east-1)\.maas\.aliyuncs\.com)$/.test(new URL(normalized).hostname);
    } catch { return false; }
  }

  function requiresApiKey(provider, baseUrl) {
    const preset = providers[provider];
    if (!preset || preset.keyRequired !== false) return true;
    try {
      const normalized = normalizeBaseUrl(baseUrl, provider);
      return normalized !== preset.baseUrl && !isIndexTranslateBridge(provider, normalized);
    } catch { return true; }
  }

  function isIndexTranslateBridge(provider, baseUrl) {
    return provider === 'bilibiliindextranslate' && baseUrl === indexTranslateBridgeUrl;
  }

  function hostPermission(baseUrl) {
    const url = new URL(baseUrl);
    return `${url.protocol}//${url.hostname}/*`;
  }

  globalThis.LasDoscasAI = Object.freeze({
    providers, normalizeBaseUrl, connection, fingerprint, keyMatchesBaseUrl, isOfficial,
    requiresApiKey, hostPermission
  });
})();
