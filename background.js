importScripts('ai-config.js');

const TRANSLATION_CACHE_MAX_ENTRIES = 500;
const TRANSLATION_CACHE_TTL_MS = 30 * 60 * 1000;
const TRANSLATION_CACHE_MAX_SOURCE_LENGTH = 2000;
const TRANSLATION_CACHE_STORAGE_KEY = 'lasdoscasTranslationCacheV1';
const TRANSLATION_CACHE_PERSIST_DEBOUNCE_MS = 1200;
const TRANSLATION_CACHE_MAX_PERSIST_CHARS = 1200000;
const translationCache = new Map();
let translationCacheLoadPromise = null;
let translationCachePersistTimer = null;
// Provider defaults and editable connection profiles are shared with the popup.
const AI_PROVIDER_CONFIG = LasDoscasAI.providers;
const AI_PROVIDER_STORAGE_KEY = 'aiProvider';
const AI_BATCH_PAYLOAD_PREFIX = 'LASDOSCAS_BATCH_V2\n';
const AI_SUBTITLE_MIN_BATCH_CUES = 2;
const AI_SUBTITLE_FORCE_BATCH_CUES = 12;
const AI_SUBTITLE_MIN_BATCH_TEXT_WEIGHT = 240;
const OPENAI_COMPATIBLE_TRANSLATION_TIMEOUT_MS = 30000;
const PROVIDER_MIN_REQUEST_INTERVAL_MS = 4000;
const providerQueues = new Map();
const cancelledAiSessions = new Set();
const activeAiControllers = new Map();
const providerRateStates = new Map();
const PROVIDER_RATE_STORAGE_KEY = 'aiProviderRateStates';
let providerRateLoadPromise = null;
const GEMINI_TRANSLATION_TIMEOUT_MS = 30000;
const geminiInflightTranslations = new Map();

function getSessionStorage() {
  return chrome.storage.session || chrome.storage.local;
}

function createGeminiHttpError(status, retryAfterMs = 0) {
  const error = new Error(`gemini_http_${status}`);
  error.status = status;
  error.retryAfterMs = retryAfterMs;
  return error;
}

function parseRetryAfterMs(response, errorText) {
  const retryAfter = response.headers?.get?.('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) return Math.max(0, retryAt - Date.now());
  }

  try {
    const errorData = JSON.parse(errorText);
    const retryInfo = errorData?.error?.details?.find((detail) =>
      String(detail?.['@type'] || '').endsWith('RetryInfo')
    );
    const retryDelay = String(retryInfo?.retryDelay || '');
    const match = retryDelay.match(/^(\d+(?:\.\d+)?)s$/);
    if (match) return Math.ceil(Number(match[1]) * 1000);
  } catch {
    // Some Google 429 responses are HTML or plain text.
  }
  return 0;
}

function getAiProvider(platform = 'youtube') {
  return new Promise((resolve) => {
    if (platform === 'x') {
      chrome.storage.local.get(['xSettings'], (data) => {
        const provider = String(data?.xSettings?.[AI_PROVIDER_STORAGE_KEY] || 'gemini').toLowerCase();
        resolve(Object.hasOwn(AI_PROVIDER_CONFIG, provider) ? provider : 'gemini');
      });
      return;
    }
    chrome.storage.local.get([AI_PROVIDER_STORAGE_KEY], (data) => {
      const provider = String(data?.[AI_PROVIDER_STORAGE_KEY] || 'gemini').toLowerCase();
      resolve(Object.hasOwn(AI_PROVIDER_CONFIG, provider) ? provider : 'gemini');
    });
  });
}

function getAiConnection(provider, override, platform = 'youtube') {
  return new Promise((resolve, reject) => {
    if (platform === 'x') {
      chrome.storage.local.get(['xSettings'], (data) => {
        const settings = data?.xSettings || {};
        try { resolve(LasDoscasAI.connection(provider, settings, override)); } catch (error) { reject(error); }
      });
      return;
    }
    chrome.storage.local.get(['aiConnections', 'aiRememberKey'], (settings) => {
      try { resolve(LasDoscasAI.connection(provider, settings, override)); } catch (error) { reject(error); }
    });
  });
}

function getAiApiKey(provider, connection, platform = 'youtube') {
  const config = AI_PROVIDER_CONFIG[provider];
  if (!config) return Promise.resolve('');
  return new Promise((resolve) => {
    const keyField = platform === 'x' ? `x_${config.keyField}` : config.keyField;
    const bindingField = `${keyField}BaseUrl`;
    const localKeys = platform === 'x'
      ? ['xSettings', keyField, bindingField]
      : ['aiRememberKey', keyField, bindingField];
    chrome.storage.local.get(localKeys, (localData) => {
      const readKey = (data) => {
        if (connection && !LasDoscasAI.keyMatchesBaseUrl(provider, connection.baseUrl, data[bindingField])) return '';
        return String(data[keyField] || '').trim();
      };
      const storedRemember = platform === 'x' ? localData?.xSettings?.aiRememberKey : localData.aiRememberKey;
      if (connection?.rememberKey ?? storedRemember) {
        resolve(readKey(localData));
        return;
      }
      const sessionStorage = chrome.storage.session || chrome.storage.local;
      sessionStorage.get([keyField, bindingField], (sessionData) => {
        resolve(readKey(sessionData || {}));
      });
    });
  });
}

function createProviderHttpError(provider, status, detail = '', retryAfterMs = 0) {
  const error = new Error(`${provider}_http_${status}`);
  error.status = status;
  error.provider = provider;
  error.detail = detail;
  error.retryAfterMs = retryAfterMs;
  return error;
}

function safeProviderDetail(value, apiKey = '', sourceText = '') {
  let text = typeof value === 'string' ? value : String(value?.message || '');
  if (apiKey) text = text.split(apiKey).join('[redacted]');
  const batch = parseAiBatchPayload(sourceText);
  const fragments = batch ? [...batch.context, ...batch.items.map(item => item[1])] : [sourceText];
  fragments.filter(fragment => fragment.length >= 4).forEach(fragment => { text = text.split(fragment).join('[subtitle]'); });
  return text.replace(/Bearer\s+[^\s"']+|\b(?:sk-|gsk_)[\w-]+/gi, '[redacted]')
    .replace(/[\x00-\x1f]/g, ' ').slice(0, 320);
}

function describeAiError(error) {
  const status = Number(error?.status) || 0;
  const detail = error?.detail || '';
  const message = String(error?.message || 'request_failed');
  let code = error?.code || 'request_failed';
  if (error?.message === 'request_cancelled') code = 'request_cancelled';
  else if (error?.name === 'AbortError') code = 'timeout';
  else if (status === 401) code = 'invalid_key';
  else if (status === 402) code = 'insufficient_credits';
  else if (status === 403) code = 'access_denied';
  else if (status === 404 || /model.*(?:decommission|not.found|not.exist|unavailable)/i.test(detail)) code = 'model_unavailable';
  else if (status === 429) code = 'rate_limited';
  else if (status === 412 && error?.provider === 'bilibiliindextranslate') code = 'bilibili_browser_blocked';
  else if (status >= 500) code = 'service_unavailable';
  else if (status === 400 || status === 422) code = 'invalid_request';
  else if (['missing_key', 'invalid_base_url', 'invalid_model', 'permission_required', 'invalid_response', 'truncated_response', 'invalid_batch_response'].includes(message)) code = message;
  else if (/empty_.*_response/.test(message) || error instanceof SyntaxError) code = 'invalid_response';
  else if (error instanceof TypeError) code = 'network_error';
  return { code, status: status || undefined, detail, retryAfterMs: error?.retryAfterMs || 0 };
}

function publishAiDiagnostic(provider, connection, result) {
  if (result.code === 'request_cancelled' || result.code === 'stale_configuration') return;
  // Persist only sanitized diagnostics, never credentials or subtitle text.
  getSessionStorage().set({ aiLastDiagnostic: {
    provider, connection: connection ? LasDoscasAI.fingerprint(provider, { aiConnections: { [provider]: connection } }) : '',
    at: Date.now(), ...result
  } });
}

async function assertAiPermission(connection) {
  if (!chrome.permissions?.contains) return;
  const granted = await chrome.permissions.contains({ origins: [LasDoscasAI.hostPermission(connection.baseUrl)] });
  if (!granted) throw new Error('permission_required');
}

async function assertCurrentAiConnection(connection, apiKey, platform = 'youtube') {
  const [current, provider] = await Promise.all([
    getAiConnection(connection.provider, undefined, platform),
    getAiProvider(platform)
  ]);
  const identity = config => LasDoscasAI.fingerprint(config.provider, { aiConnections: { [config.provider]: config } });
  if (provider !== connection.provider || identity(current) !== identity(connection) ||
      await getAiApiKey(connection.provider, current, platform) !== apiKey) {
    throw new Error('stale_configuration');
  }
  const enabled = await new Promise(resolve => {
    const key = platform === 'x' ? 'xSettings' : 'aiEnabled';
    chrome.storage.local.get([key], data => {
      resolve(platform === 'x' ? data?.xSettings?.aiEnabled : data?.aiEnabled);
    });
  });
  if (enabled === false) throw new Error('request_cancelled');
  await assertAiPermission(current);
}

function aiSessionKey(sender, sessionId) {
  if (!sender.tab || typeof sessionId !== 'string' || !sessionId || sessionId.length > 160) return '';
  return `${sender.tab.id}|${sender.documentId || sender.frameId || 0}|${sessionId}`;
}

function assertAiRequestActive(context = {}) {
  if (context.sessionKey && cancelledAiSessions.has(context.sessionKey)) throw new Error('request_cancelled');
}

function trackAiController(context, controller) {
  assertAiRequestActive(context);
  if (!context.sessionKey) return () => {};
  let controllers = activeAiControllers.get(context.sessionKey);
  if (!controllers) activeAiControllers.set(context.sessionKey, controllers = new Set());
  controllers.add(controller);
  return () => {
    controllers.delete(controller);
    if (!controllers.size) activeAiControllers.delete(context.sessionKey);
  };
}

function aiHeaders(connection, apiKey) {
  if (connection.protocol === 'anthropic') return {
    'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true'
  };
  return { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) };
}

function getProviderRateKey(connection, apiKey) {
  // Isolate accounts without storing keys in rate-limit metadata.
  let hash = 5381;
  for (const char of apiKey) hash = ((hash * 33) ^ char.charCodeAt(0)) >>> 0;
  return `${connection.provider}|${connection.baseUrl}|${connection.model}|${hash.toString(16)}`;
}

async function loadProviderRateStates() {
  if (!providerRateLoadPromise) providerRateLoadPromise = new Promise((resolve) => {
    getSessionStorage().get(PROVIDER_RATE_STORAGE_KEY, (data) => {
      Object.entries(data?.[PROVIDER_RATE_STORAGE_KEY] || {}).forEach(([key, state]) => {
        if (Number(state.cooldownUntil) > Date.now()) providerRateStates.set(key, state);
      });
      resolve();
    });
  });
  await providerRateLoadPromise;
}

function setProviderCooldown(key, error) {
  if (![429, 503, 402].includes(error.status) &&
      !(error.status === 412 && error.provider === 'bilibiliindextranslate')) return;
  const duration = error.retryAfterMs || (error.status === 402 ? 5 * 60 * 1000 : 30 * 1000);
  providerRateStates.set(key, { cooldownUntil: Date.now() + duration, status: error.status, detail: error.detail });
  const active = Object.fromEntries(Array.from(providerRateStates).filter(([, state]) => state.cooldownUntil > Date.now()).slice(-50));
  getSessionStorage().set({ [PROVIDER_RATE_STORAGE_KEY]: active });
}

function queueProviderRequest(connection, apiKey, priority, task) {
  const key = getProviderRateKey(connection, apiKey);
  let queue = providerQueues.get(key);
  if (!queue) {
    queue = { visible: [], prefetch: [], running: false, nextRequestAt: 0 };
    providerQueues.set(key, queue);
  }
  const result = new Promise((resolve, reject) => {
    if (queue.visible.length + queue.prefetch.length >= 8) { reject(new Error('request_cancelled')); return; }
    queue[priority === 'prefetch' ? 'prefetch' : 'visible'].push({ task, resolve, reject });
  });
  const drain = async () => {
    if (queue.running) return;
    queue.running = true;
    try {
      await loadProviderRateStates();
      while (queue.visible.length || queue.prefetch.length) {
        // Wait before choosing the next job so newly visible work can overtake prefetch.
        const waitMs = Math.max(0, queue.nextRequestAt - Date.now());
        if (waitMs && !(providerRateStates.get(key)?.cooldownUntil > Date.now())) {
          await new Promise(resolve => setTimeout(resolve, waitMs));
        }
        const entry = queue.visible.shift() || queue.prefetch.shift();
        try {
          const state = providerRateStates.get(key);
          if (state?.cooldownUntil > Date.now()) {
            throw createProviderHttpError(connection.provider, state.status, state.detail, state.cooldownUntil - Date.now());
          }
          queue.nextRequestAt = Date.now() + PROVIDER_MIN_REQUEST_INTERVAL_MS;
          entry.resolve(await entry.task());
        } catch (error) { entry.reject(error); }
      }
    } finally { queue.running = false; }
  };
  void drain();
  return result;
}

function validateAiTestBatch(text, batch, requireAll = true) {
  let parsed;
  try { parsed = JSON.parse(String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')); }
  catch { throw new Error('invalid_batch_response'); }
  const ids = new Set(batch.items.map(item => item[0]));
  if (!requireAll) {
    if (Array.isArray(parsed?.i) && parsed.i.some(item => Array.isArray(item) && ids.has(item[0]) &&
        typeof item[1] === 'string' && item[1].trim())) return;
    throw new Error('invalid_batch_response');
  }
  if (!Array.isArray(parsed?.i) || parsed.i.length !== ids.size) throw new Error('invalid_batch_response');
  for (const item of parsed.i) {
    if (!Array.isArray(item) || !ids.delete(item[0]) || typeof item[1] !== 'string' || !item[1].trim()) {
      throw new Error('invalid_batch_response');
    }
  }
}

function parseAiBatchPayload(text) {
  if (!text.startsWith(AI_BATCH_PAYLOAD_PREFIX)) return null;
  try {
    const payload = JSON.parse(text.slice(AI_BATCH_PAYLOAD_PREFIX.length));
    const context = Array.isArray(payload?.c)
      ? payload.c.filter((item) => typeof item === 'string' && item).slice(-3)
      : [];
    const items = Array.isArray(payload?.i)
      ? payload.i.filter((item) =>
          Array.isArray(item) && Number.isInteger(item[0]) && typeof item[1] === 'string' && item[1]
        )
      : [];
    return items.length ? { context, items } : null;
  } catch {
    return null;
  }
}

function getAiBatchTextWeight(items) {
  return items.reduce((total, item) => total + Array.from(item[1]).reduce(
    (weight, character) => weight + (character.charCodeAt(0) > 0x7f ? 3 : 1),
    0
  ), 0);
}

function isSubtitleAiBatchLargeEnough(batch, allowShortBatch = false) {
  return batch.items.length >= AI_SUBTITLE_MIN_BATCH_CUES &&
    (allowShortBatch || batch.items.length >= AI_SUBTITLE_FORCE_BATCH_CUES ||
      getAiBatchTextWeight(batch.items) >= AI_SUBTITLE_MIN_BATCH_TEXT_WEIGHT);
}

const TARGET_LANG_PROMPT_NAMES = Object.freeze({
  'zh-cn': 'Simplified Chinese (zh-CN)',
  'zh-tw': 'Traditional Chinese (zh-TW)',
  'en': 'English (en)',
  'es': 'Spanish (es)',
  'ja': 'Japanese (ja)',
  'ko': 'Korean (ko)',
  'fr': 'French (fr)',
  'fr-ca': 'Canadian French (fr-CA)',
  'de': 'German (de)',
  'pt': 'Portuguese (pt)',
  'ru': 'Russian (ru)',
  'it': 'Italian (it)',
  'ar': 'Arabic (ar)',
  'hi': 'Hindi (hi)',
  'th': 'Thai (th)',
  'vi': 'Vietnamese (vi)',
  'id': 'Indonesian (id)',
  'tr': 'Turkish (tr)',
  'pl': 'Polish (pl)',
  'nl': 'Dutch (nl)',
  'uk': 'Ukrainian (uk)'
});

function formatTargetLangForPrompt(targetLang) {
  const raw = String(targetLang || 'zh-CN').trim();
  const key = raw.toLowerCase();
  return TARGET_LANG_PROMPT_NAMES[key] || raw;
}

function buildTranslationMessages(text, sourceLang, targetLang) {
  const batch = parseAiBatchPayload(text);
  const targetLabel = formatTargetLangForPrompt(targetLang);
  if (batch) {
    return {
      system: [
        `You are a professional subtitle translator. Translate each subtitle item from ${sourceLang || 'the detected source language'} into ${targetLabel}.`,
        'Use natural, concise subtitle phrasing and preserve meaning, tone, names, numbers, punctuation, and brand or code identifiers.',
        'Each item is a timed subtitle segment and may be a sentence fragment. Read Context and adjacent Items together to resolve pronouns, idioms, domain terms, and speech-recognition errors, but keep each translation strictly aligned to its own id; never merge, split, omit, renumber, or move meaning across ids.',
        'Keep non-speech tags such as [Music] or [Applause] brief and natural. Do not translate or return Context.',
        'Return only one compact JSON object in the exact form {"i":[[id,"translation"],...]} with every input id once in the original order, no explanations, and no Markdown.'
      ].join('\n'),
      user: [
        `Context: ${JSON.stringify(batch.context)}`,
        `Items: ${JSON.stringify(batch.items)}`
      ].join('\n')
    };
  }

  return {
    system: [
      `You are a professional subtitle translator. Translate the subtitle text from ${sourceLang || 'the detected source language'} into ${targetLabel}.`,
      'Use natural, concise subtitle phrasing and preserve meaning, tone, names, numbers, punctuation, and brand or code identifiers.',
      'Infer domain-specific and idiomatic meanings from the full sentence rather than translating literally. The input may contain speech-recognition errors; preserve the intended meaning without explaining or correcting the source.',
      'Return only the translation with no explanations, labels, or Markdown.'
    ].join('\n'),
    user: text
  };
}

function buildTranslationPrompt(text, sourceLang, targetLang) {
  const parts = buildTranslationMessages(text, sourceLang, targetLang);
  return `${parts.system}\n\n${parts.user}`;
}

function logAiUsage(provider, text, data, requestContext = {}) {
  const batch = parseAiBatchPayload(text);
  const batchSize = batch?.items.length || 1;
  const sourceChars = batch
    ? batch.items.reduce((total, item) => total + item[1].length, 0)
    : text.length;
  const usage = provider === 'gemini'
    ? {
        inputTokens: Number(data?.usageMetadata?.promptTokenCount) || 0,
        outputTokens: Number(data?.usageMetadata?.candidatesTokenCount) || 0,
        totalTokens: Number(data?.usageMetadata?.totalTokenCount) || 0,
        cachedInputTokens: Number(data?.usageMetadata?.cachedContentTokenCount) || 0
      }
    : {
        inputTokens: Number(data?.usage?.prompt_tokens) || 0,
        outputTokens: Number(data?.usage?.completion_tokens) || 0,
        totalTokens: Number(data?.usage?.total_tokens) || 0,
        cachedInputTokens: Number(data?.usage?.prompt_tokens_details?.cached_tokens) || 0
      };
  console.debug('lasDoscas: AI request usage', {
    provider,
    requestKind: requestContext.requestKind || (batch ? 'batch' : 'direct'),
    priority: requestContext.priority || '',
    batchSize,
    sourceChars,
    payloadChars: text.length,
    ...usage
  });
}

async function translateWithOpenAICompatible(
  provider,
  text,
  sourceLang,
  targetLang,
  apiKeyOverride,
  requestContext = {},
  connectionOverride
) {
  const config = await getAiConnection(provider, connectionOverride, requestContext.platform || 'youtube');
  const isConnectionTest = apiKeyOverride !== undefined;
  const apiKey = apiKeyOverride ?? await getAiApiKey(provider, config, requestContext.platform || 'youtube');
  if (!apiKey && LasDoscasAI.requiresApiKey(provider, config.baseUrl)) throw new Error('missing_key');
  await assertAiPermission(config);

  return queueProviderRequest(config, apiKey, requestContext.priority, async () => {
    assertAiRequestActive(requestContext);
    if (!isConnectionTest) await assertCurrentAiConnection(config, apiKey, requestContext.platform || 'youtube');
    const controller = new AbortController();
    const releaseController = trackAiController(requestContext, controller);
    const timeoutId = setTimeout(() => controller.abort(), OPENAI_COMPATIBLE_TRANSLATION_TIMEOUT_MS);
    try {
      const headers = aiHeaders(config, apiKey);
      if (provider === 'openrouter' && new URL(config.baseUrl).hostname === 'openrouter.ai') {
        headers['HTTP-Referer'] = 'https://github.com/lasDoscas';
        headers['X-Title'] = 'lasDoscas';
      }
      const isBatch = Boolean(parseAiBatchPayload(text));
      const promptParts = buildTranslationMessages(text, sourceLang, targetLang);
      const requestBody = {
        model: config.model,
        ...(config.protocol === 'anthropic'
          ? {
              system: promptParts.system,
              messages: [{ role: 'user', content: promptParts.user }]
            }
          : {
              messages: [
                { role: 'system', content: promptParts.system },
                { role: 'user', content: promptParts.user }
              ]
            }),
        temperature: 0.2,
        // Keep ~24-cue batches bounded with ample output room for compact JSON id mapping.
        max_tokens: isBatch ? 4096 : 2048
      };
      if (provider === 'bilibiliindextranslate') {
        requestBody.temperature = 0;
        requestBody.chat_template_kwargs = { enable_thinking: false };
      }
      if (['openai', 'anthropic', 'xai', 'meta', 'mimo'].includes(provider)) delete requestBody.temperature;
      if (provider === 'openai' || provider === 'mimo') {
        requestBody.max_completion_tokens = requestBody.max_tokens;
        delete requestBody.max_tokens;
      }
      if (isBatch && config.jsonMode && config.protocol !== 'anthropic') requestBody.response_format = { type: 'json_object' };
      if (provider === 'groq' && /^openai\/gpt-oss-/.test(config.model)) {
        requestBody.reasoning_effort = 'low';
        requestBody.include_reasoning = false;
      }
      if (provider === 'deepseek' && /^deepseek-(?:flash|v4)/.test(config.model)) {
        requestBody.thinking = { type: 'disabled' };
      }
      if (provider === 'qwen' && /^(?:qwen3|qwen-plus|qwen-flash)/.test(config.model)) {
        requestBody.enable_thinking = false;
      }
      if (provider === 'mimo' && /^mimo-v2\.6-/.test(config.model)) requestBody.thinking = { type: 'disabled' };
      if (provider === 'openrouter' && LasDoscasAI.isOfficial(provider, config.baseUrl)) {
        // Keep free requests on free routes, even if the account has credits.
        if (config.model.endsWith(':free') || config.model === 'openrouter/free') {
          requestBody.provider = { max_price: { prompt: 0, completion: 0 } };
        }
      }
      assertAiRequestActive(requestContext);
      const response = await fetch(`${config.baseUrl}/${config.protocol === 'anthropic' ? 'messages' : 'chat/completions'}`, {
        method: 'POST',
        headers,
        cache: 'no-store',
        signal: controller.signal,
        redirect: 'error',
        body: JSON.stringify(requestBody)
      });
      if (!response.ok) {
        const raw = await response.text().catch(() => '');
        let data;
        try { data = JSON.parse(raw); } catch { data = null; }
        const detail = safeProviderDetail(data?.error || data?.message || '', apiKey, text);
        throw createProviderHttpError(provider, response.status, detail, parseRetryAfterMs(response, raw));
      }
      let data;
      try { data = await response.json(); } catch { throw new Error('invalid_response'); }
      if (data?.error) {
        throw createProviderHttpError(provider, Number(data.error.code) || 502, safeProviderDetail(data.error, apiKey, text));
      }
      logAiUsage(provider, text, data, requestContext);
      assertAiRequestActive(requestContext);
      if (data?.choices?.[0]?.finish_reason === 'length' || data?.stop_reason === 'max_tokens') throw new Error('truncated_response');
      const translation = (config.protocol === 'anthropic'
        ? (data.content || []).filter(part => part.type === 'text').map(part => part.text || '').join('')
        : String(data?.choices?.[0]?.message?.content || '')).trim();
      if (!translation) throw new Error(`empty_${provider}_response`);
      if (isBatch) validateAiTestBatch(translation, parseAiBatchPayload(text), false);
      return translation;
    } catch (error) {
      assertAiRequestActive(requestContext);
      setProviderCooldown(getProviderRateKey(config, apiKey), error);
      throw error;
    } finally {
      releaseController();
      clearTimeout(timeoutId);
    }
  });
}

async function translateWithGemini(
  text,
  sourceLang,
  targetLang,
  apiKeyOverride = '',
  priority = 'visible',
  requestContext = {},
  connectionOverride
) {
  const connection = await getAiConnection('gemini', connectionOverride, requestContext.platform || 'youtube');
  const apiKey = apiKeyOverride || await getAiApiKey('gemini', connection, requestContext.platform || 'youtube');
  if (!apiKey) throw new Error('missing_key');
  await assertAiPermission(connection);

  const batch = parseAiBatchPayload(text);
  const promptParts = buildTranslationMessages(text, sourceLang, targetLang);

  const requestTask = async (model) => {
    assertAiRequestActive(requestContext);
    if (!apiKeyOverride) await assertCurrentAiConnection(connection, apiKey, requestContext.platform || 'youtube');
    const controller = new AbortController();
    const releaseController = trackAiController(requestContext, controller);
    const timeoutId = setTimeout(() => controller.abort(), GEMINI_TRANSLATION_TIMEOUT_MS);
    try {
      const response = await fetch(
        `${connection.baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          cache: 'no-store',
          signal: controller.signal,
          redirect: 'error',
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: promptParts.system }] },
            contents: [{ role: 'user', parts: [{ text: promptParts.user }] }],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: batch ? 4096 : 2048,
              ...(batch ? { responseMimeType: 'application/json' } : {})
            }
          })
        }
      );
      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        const retryAfterMs = parseRetryAfterMs(response, errorText);
        const error = createGeminiHttpError(response.status, retryAfterMs);
        try { error.detail = safeProviderDetail(JSON.parse(errorText)?.error, apiKey, text); } catch { /* No raw HTML in UI. */ }
        setProviderCooldown(getProviderRateKey(connection, apiKey), error);
        throw error;
      }
      const data = await response.json();
      logAiUsage('gemini', text, data, requestContext);
      if (data?.candidates?.[0]?.finishReason === 'MAX_TOKENS') throw new Error('truncated_response');
      assertAiRequestActive(requestContext);
      const translation = data?.candidates?.[0]?.content?.parts
        ?.filter((part) => !part.thought)
        ?.map((part) => part.text || '')
        .join('')
        .trim();
      if (!translation) throw new Error('empty_gemini_response');
      if (batch) validateAiTestBatch(translation, batch, false);
      return translation;
    } catch (error) {
      assertAiRequestActive(requestContext);
      throw error;
    } finally {
      releaseController();
      clearTimeout(timeoutId);
    }
  };
  // Always call the one explicitly selected (or migrated fixed default) model.
  return queueProviderRequest(connection, apiKey, priority, () => requestTask(connection.model));
}

function getGeminiTranslation(text, sourceLang, targetLang, priority = 'visible', requestContext = {}, connection) {
  const isBatch = Boolean(parseAiBatchPayload(text));
  const cacheKey = [
    'gemini',
    JSON.stringify(connection),
    String(sourceLang || '').toLowerCase(),
    String(targetLang || '').toLowerCase(),
    text
  ].join('\u0000');
  return ensureTranslationCacheLoaded().then(() => {
    if (!isBatch) {
      const cachedTranslation = getCachedTranslation(cacheKey);
      if (cachedTranslation !== null) {
        return { translation: cachedTranslation, cached: true };
      }
    }
    return getGeminiTranslationUncached(text, sourceLang, targetLang, priority, requestContext, connection, cacheKey, isBatch);
  });
}

function getGeminiTranslationUncached(text, sourceLang, targetLang, priority, requestContext, connection, cacheKey, isBatch) {
  const inflightKey = `${cacheKey}\u0000${requestContext.sessionKey || ''}`;
  if (geminiInflightTranslations.has(inflightKey)) return geminiInflightTranslations.get(inflightKey);

  const request = translateWithGemini(text, sourceLang, targetLang, '', priority, requestContext, connection)
    .then((translation) => {
      if (!isBatch) cacheTranslation(cacheKey, translation, text.length);
      return { translation, cached: false };
    })
    .finally(() => geminiInflightTranslations.delete(inflightKey));
  geminiInflightTranslations.set(inflightKey, request);
  return request;
}

function getAiTranslation(
  text,
  sourceLang,
  targetLang,
  providerOverride = '',
  priority = 'visible',
  requestContext = {}
) {
  const platform = requestContext.platform === 'x' ? 'x' : 'youtube';
  return getAiProvider(platform).then(async (storedProvider) => {
    const provider = String(providerOverride || storedProvider || 'gemini').toLowerCase();
    const connection = await getAiConnection(provider, undefined, platform);
    const fingerprint = LasDoscasAI.fingerprint(provider, { aiConnections: { [provider]: connection } });
    if (requestContext.connectionFingerprint && requestContext.connectionFingerprint !== fingerprint) throw new Error('stale_configuration');
    try {
      if (provider === 'gemini') {
        const result = await getGeminiTranslation(text, sourceLang, targetLang, priority, requestContext, connection);
        publishAiDiagnostic(provider, connection, { ok: true });
        return { translation: result.translation, source: provider, cached: result.cached };
      }
      if (!AI_PROVIDER_CONFIG[provider]) throw new Error('unsupported_provider');
      const isBatch = Boolean(parseAiBatchPayload(text));

      const cacheKey = [
        provider,
        fingerprint,
        String(sourceLang || '').toLowerCase(),
        String(targetLang || '').toLowerCase(),
        text
      ].join('\u0000');
      if (!isBatch) {
        await ensureTranslationCacheLoaded();
        const cachedTranslation = getCachedTranslation(cacheKey);
        if (cachedTranslation !== null) {
          publishAiDiagnostic(provider, connection, { ok: true });
          return { translation: cachedTranslation, source: provider, cached: true };
        }
      }
      return await translateWithOpenAICompatible(provider, text, sourceLang, targetLang, undefined, requestContext, connection)
        .then((translation) => {
          publishAiDiagnostic(provider, connection, { ok: true });
          if (!isBatch) cacheTranslation(cacheKey, translation, text.length);
          return { translation, source: provider, cached: false };
        });
    } catch (error) {
      publishAiDiagnostic(provider, connection, { ok: false, ...describeAiError(error) });
      throw error;
    }
  });
}

function ensureTranslationCacheLoaded() {
  if (translationCacheLoadPromise) return translationCacheLoadPromise;
  const storage = chrome.storage?.session;
  if (!storage?.get) {
    translationCacheLoadPromise = Promise.resolve();
    return translationCacheLoadPromise;
  }
  translationCacheLoadPromise = new Promise((resolve) => {
    try {
      storage.get([TRANSLATION_CACHE_STORAGE_KEY], (data) => {
        if (chrome.runtime.lastError) {
          resolve();
          return;
        }
        const entries = data?.[TRANSLATION_CACHE_STORAGE_KEY];
        const now = Date.now();
        if (Array.isArray(entries)) {
          for (const item of entries) {
            if (!Array.isArray(item) || item.length < 3) continue;
            const [key, translation, expiresAt] = item;
            if (typeof key !== 'string' || typeof translation !== 'string' || typeof expiresAt !== 'number') continue;
            if (expiresAt <= now) continue;
            if (!translationCache.has(key)) {
              translationCache.set(key, { translation, expiresAt });
            }
          }
          while (translationCache.size > TRANSLATION_CACHE_MAX_ENTRIES) {
            const oldestKey = translationCache.keys().next().value;
            translationCache.delete(oldestKey);
          }
        }
        resolve();
      });
    } catch {
      resolve();
    }
  });
  return translationCacheLoadPromise;
}

function scheduleTranslationCachePersist() {
  const storage = chrome.storage?.session;
  if (!storage?.set) return;
  if (translationCachePersistTimer) clearTimeout(translationCachePersistTimer);
  translationCachePersistTimer = setTimeout(() => {
    translationCachePersistTimer = null;
    const now = Date.now();
    const serialized = [];
    let totalChars = 0;
    const entries = Array.from(translationCache.entries());
    for (let i = entries.length - 1; i >= 0; i--) {
      const [key, entry] = entries[i];
      if (!entry || entry.expiresAt <= now) {
        translationCache.delete(key);
        continue;
      }
      const itemChars = key.length + entry.translation.length + 24;
      if (totalChars + itemChars > TRANSLATION_CACHE_MAX_PERSIST_CHARS) break;
      totalChars += itemChars;
      serialized.push([key, entry.translation, entry.expiresAt]);
      if (serialized.length >= TRANSLATION_CACHE_MAX_ENTRIES) break;
    }
    serialized.reverse();
    try {
      storage.set({ [TRANSLATION_CACHE_STORAGE_KEY]: serialized }, () => {
        const _ignore = chrome.runtime.lastError;
      });
    } catch {
      // Ignore transient storage errors
    }
  }, TRANSLATION_CACHE_PERSIST_DEBOUNCE_MS);
}

function getCachedTranslation(cacheKey) {
  if (!translationCache.has(cacheKey)) return null;
  const entry = translationCache.get(cacheKey);
  if (entry.expiresAt <= Date.now()) {
    translationCache.delete(cacheKey);
    scheduleTranslationCachePersist();
    return null;
  }
  translationCache.delete(cacheKey);
  translationCache.set(cacheKey, entry);
  return entry.translation;
}

function cacheTranslation(cacheKey, translation, sourceLength) {
  if (!translation || sourceLength > TRANSLATION_CACHE_MAX_SOURCE_LENGTH) return;
  translationCache.delete(cacheKey);
  translationCache.set(cacheKey, {
    translation,
    expiresAt: Date.now() + TRANSLATION_CACHE_TTL_MS
  });

  if (translationCache.size > TRANSLATION_CACHE_MAX_ENTRIES) {
    const oldestKey = translationCache.keys().next().value;
    translationCache.delete(oldestKey);
  }
  scheduleTranslationCachePersist();
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'fetch_x_subtitle_text') {
    let parsedUrl;
    try {
      parsedUrl = new URL(String(request.url || ''));
    } catch {
      sendResponse({ ok: false, error: 'invalid_url' });
      return false;
    }
    const isAllowedHost = parsedUrl.protocol === 'https:' && /(?:^|\.)twimg\.com$/i.test(parsedUrl.hostname);
    const isSubtitlePath = /\.(?:vtt|m3u8)(?:$|\?)/i.test(parsedUrl.pathname + parsedUrl.search) ||
      /\/subtitles\//i.test(parsedUrl.pathname);
    if (!isAllowedHost || !isSubtitlePath) {
      sendResponse({ ok: false, error: 'disallowed_url' });
      return false;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    fetch(parsedUrl.href, { signal: controller.signal })
      .then(async (res) => {
        clearTimeout(timer);
        if (!res.ok) {
          sendResponse({ ok: false, status: res.status });
          return;
        }
        const text = await res.text();
        if (text.length > 2 * 1024 * 1024) {
          sendResponse({ ok: false, error: 'payload_too_large' });
          return;
        }
        sendResponse({ ok: true, text });
      })
      .catch((err) => {
        clearTimeout(timer);
        sendResponse({ ok: false, error: err?.message || 'fetch_failed' });
      });
    return true;
  }

  if (request.action === 'cancel_ai_requests') {
    const key = aiSessionKey(sender, request.aiSessionId);
    if (key) {
      cancelledAiSessions.add(key);
      if (cancelledAiSessions.size > 1000) cancelledAiSessions.delete(cancelledAiSessions.values().next().value);
      activeAiControllers.get(key)?.forEach(controller => controller.abort());
    }
    sendResponse({ ok: true });
    return false;
  }
  // 1. 接收来自 popup.js 的关闭 iframe 指令 (需放在最上方)
  if (request.action === "close_popup_iframe") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0] && tabs[0].id) {
        chrome.tabs.sendMessage(tabs[0].id, { action: "close_settings_panel" });
      }
    });
    return false; // 不需要异步响应
  }

  if (request.action === 'translate_ai') {
    const text = String(request.text || '')
      .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
      .trim();
    if (!text || text.length > 24000) {
      sendResponse({ translation: '', source: '', error: text ? 'text_too_long' : 'empty_text' });
      return false;
    }

    const batch = parseAiBatchPayload(text);
    const isVisibleSubtitleRequest = request.requestKind === 'subtitle_visible';
    const isFullTrackSubtitleRequest = request.requestKind === 'subtitle_fulltrack';
    const isSubtitleRequest = request.requestKind === 'subtitle' ||
      isVisibleSubtitleRequest || isFullTrackSubtitleRequest || Boolean(sender?.tab);
    if (isSubtitleRequest && !batch) {
      sendResponse({ translation: '', source: '', error: 'ai_batch_required' });
      return false;
    }
    if (
      isSubtitleRequest &&
      !isFullTrackSubtitleRequest &&
      !isSubtitleAiBatchLargeEnough(batch, isVisibleSubtitleRequest)
    ) {
      sendResponse({ translation: '', source: '', error: 'ai_batch_too_small' });
      return false;
    }

    const provider = String(request.provider || '').toLowerCase();
    const priority = request.priority === 'prefetch' ? 'prefetch' : 'visible';
    getAiTranslation(
      text,
      request.sourceLang,
      request.lang || 'zh-CN',
      provider,
      priority,
      { requestKind: request.requestKind || (isSubtitleRequest ? 'subtitle' : 'unknown'), priority,
        platform: request.platform === 'x' ? 'x' : 'youtube',
        connectionFingerprint: request.connectionFingerprint || '', sessionKey: aiSessionKey(sender, request.aiSessionId) }
    )
      .then((result) => sendResponse(result))
      .catch((error) => {
        console.info('lasDoscas: AI 翻译未完成，将按设置决定是否回退。', error.message);
        sendResponse({ translation: '', source: '', error: error.message, ...describeAiError(error) });
      });
    return true;
  }

  // 2. 翻译请求逻辑
  if (request.action === "translate") {
    const targetLang = request.lang || "zh-CN"; 
    
    // 【优化 1：文本净化与严格编码】
    // 移除零宽字符、Bidi 控制符(如 U+202B 等)容易导致 Google 翻译接口 500 报错的隐藏字符，并去掉首尾空格
    const safeText = (request.text || "")
      .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '') 
      .trim();
    
    // 如果净化后文本为空，直接返回空翻译，无需发起网络请求
    if (!safeText) {
      sendResponse({ translation: "", source: '' });
      return false;
    }

    const translationCacheKey = `${String(targetLang).toLowerCase()}\u0000${safeText}`;
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(safeText)}`;

    const fetchWithRetry = async (targetUrl, retries = 2) => {
      for (let i = 0; i <= retries; i++) {
        try {
          const response = await fetch(targetUrl);
          if (response.status >= 500 && i < retries) {
            console.info(`[lasDoscas 翻译 API 波动] 状态码 ${response.status}，准备进行第 ${i + 1} 次重试...`);
            await new Promise(resolve => setTimeout(resolve, 800));
            continue;
          }
          return response;
        } catch (err) {
          if (i === retries) throw err;
          await new Promise(resolve => setTimeout(resolve, 800));
        }
      }
    };

    ensureTranslationCacheLoaded()
      .then(() => {
        const cachedTranslation = getCachedTranslation(translationCacheKey);
        if (cachedTranslation !== null) {
          sendResponse({ translation: cachedTranslation, source: 'standard' });
          return null;
        }
        return fetchWithRetry(url);
      })
      .then(async response => {
        if (!response) return undefined;
        return response;
      })
      .then(async response => {
        if (response === undefined) return '__CACHED_HANDLED__';
        return response;
      })
      .then(async response => {
        if (response === '__CACHED_HANDLED__') return '__CACHED_HANDLED__';
        if (!response.ok) {
          // 【优化 2：拦截 500 错误并优雅降级】
          // 如果重试结束后依然是 500 系列错误，静默拦截，不再抛出异常 (throw Error)
          if (response.status >= 500) {
             console.info(`[lasDoscas] Google 翻译服务端异常 (${response.status})，已静默拦截并降级显示原文。`);
             return null; // 返回 null 传递给下一个 then，触发降级
          }

          const errorHtml = await response.text();
          if (response.status === 429 || response.status === 403) {
            console.info(`[lasDoscas] 翻译服务暂时限流 (${response.status})，已降级显示原文。`);
            throw new Error("请求太频繁，被 Google 暂时封禁 IP 了");
          }
          console.error(`HTTP 错误 [${response.status}]:`, errorHtml.substring(0, 200) + "...");
          throw new Error(`网络请求失败 (状态码: ${response.status})`);
        }

        const contentType = response.headers.get("content-type");
        if (!contentType || !contentType.includes("application/json")) {
          const wrongText = await response.text();
          console.error("服务器返回了非 JSON 格式:", wrongText.substring(0, 200) + "...");
          throw new Error("接口返回了网页而不是数据，可能是网络被劫持或需人机验证");
        }

        return response.json();
      })
      .then(data => {
        if (data === '__CACHED_HANDLED__') return;
        // 【优化 2 续：接收 null，优雅降级】
        if (!data) {
          sendResponse({ translation: "", source: '' });
          return;
        }

        if (data && data[0]) {
          const translatedText = data[0].map(item => item[0]).join('');
          cacheTranslation(translationCacheKey, translatedText, safeText.length);
          sendResponse({ translation: translatedText, source: 'standard' });
        } else {
          // 如果返回的数据格式异常，同样降级处理
          sendResponse({ translation: "", source: '' });
        }
      })
      .catch(error => {
        console.info("lasDoscas: 翻译请求未完成，已降级显示原文。", error.message);
        // 静默处理，不让前端字幕框报错崩溃，直接返回空字符串
        sendResponse({ translation: "", source: '' });
      });

    return true; // 保持消息通道开启
  }

  if (request.action === "test_gemini_key" || request.action === 'test_ai_key') {
    const provider = request.action === 'test_gemini_key'
      ? 'gemini'
      : String(request.provider || '').toLowerCase();
    if (!Object.hasOwn(AI_PROVIDER_CONFIG, provider)) {
      sendResponse({ ok: false, code: 'unsupported_provider' });
      return false;
    }
    const apiKey = String(request.apiKey || '').trim();

    // Test only the selected model, using the same subtitle mapping as playback.
    const testContext = { requestKind: 'key-test', priority: 'visible' };
    const testText = AI_BATCH_PAYLOAD_PREFIX + JSON.stringify({
      c: ['A short conversation at home.'],
      i: [[0, 'The room is bright.'], [1, 'There is a chair by the window.']]
    });
    let testedConnection;
    const testPlatform = request.platform === 'x' ? 'x' : 'youtube';
    const testRequest = getAiConnection(provider, request.connection, testPlatform).then(async (connection) => {
      testedConnection = connection;
      if (!apiKey && LasDoscasAI.requiresApiKey(provider, connection.baseUrl)) throw new Error('missing_key');
      const translation = provider === 'gemini'
        ? await translateWithGemini(testText, 'en', 'es', apiKey, 'visible', testContext, connection)
        : await translateWithOpenAICompatible(provider, testText, 'en', 'es', apiKey, testContext, connection);
      validateAiTestBatch(translation, parseAiBatchPayload(testText));
    });
    testRequest.then(() => {
      publishAiDiagnostic(provider, testedConnection, { ok: true });
      sendResponse({ ok: true });
    }).catch((error) => {
      const result = { ok: false, ...describeAiError(error) };
      publishAiDiagnostic(provider, testedConnection, result);
      sendResponse(result);
    });
    return true;
  }
});

// 3. 点击浏览器工具栏图标时打开（或聚焦）独立双栏设置页
chrome.action.onClicked.addListener(() => {
  const optionsUrl = chrome.runtime.getURL('options.html');
  chrome.tabs.query({}, (tabs) => {
    const existing = tabs.find((tab) => tab.url && tab.url.startsWith(optionsUrl));
    if (existing && existing.id) {
      chrome.tabs.update(existing.id, { active: true });
      if (existing.windowId !== undefined) {
        chrome.windows.update(existing.windowId, { focused: true });
      }
    } else {
      chrome.tabs.create({ url: optionsUrl });
    }
  });
});
