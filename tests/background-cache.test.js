const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const backgroundSource = fs.readFileSync(
  path.resolve(__dirname, '..', 'background.js'),
  'utf8'
);

const aiConfigSource = fs.readFileSync(path.resolve(__dirname, '..', 'ai-config.js'), 'utf8');

test('provider pacing waits before choosing queued work', () => {
  const start = backgroundSource.indexOf('function queueProviderRequest');
  const end = backgroundSource.indexOf('function validateAiTestBatch', start);
  assert.match(backgroundSource.slice(start, end), /await new Promise/);
});

test('AI prompt asks models to resolve spoken and domain-specific ambiguity', () => {
  assert.match(backgroundSource, /Infer domain-specific and idiomatic meanings from the full sentence/);
  assert.match(backgroundSource, /imperfect spoken-language transcription/);
});

test('AI batch prompt treats context as read-only and requires compact ids', () => {
  assert.match(backgroundSource, /LASDOSCAS_BATCH_V2/);
  assert.match(backgroundSource, /Use the context only to resolve pronouns, terminology, idioms/);
  assert.match(backgroundSource, /Do not translate or return the context/);
  assert.match(backgroundSource, /\{"i":\[\[id,"translation"\],\.\.\.\]\}/);
  assert.match(backgroundSource, /Return every input id exactly once and in the original order/);
  assert.match(backgroundSource, /console\.debug\('lasDoscas: AI request usage'/);
  assert.match(backgroundSource, /requestKind:[\s\S]*batchSize,[\s\S]*sourceChars,[\s\S]*payloadChars/);
});

function createBackgroundHarness(initialSessionStorage = {}) {
  let messageListener = null;
  let now = 1_000_000;
  let fetchCount = 0;
  let sessionStorage = { ...initialSessionStorage };
  let localStorage = {};
  let fetchHandler = async () => ({
    headers: { get: () => 'application/json' },
    json: async () => [[['translated']]],
    text: async () => '',
    ok: true,
    status: 200
  });

  class FakeDate extends Date {
    static now() {
      return now;
    }
  }

  const context = {
    chrome: {
      commands: { onCommand: { addListener() {} } },
      runtime: {
        onMessage: {
          addListener(listener) {
            messageListener = listener;
          }
        }
      },
      tabs: { query() {}, sendMessage() {} },
      storage: {
        local: {
          get(keys, callback) {
            callback(Object.fromEntries(keys.map((key) => [key, localStorage[key]])));
          },
          set(value, callback) {
            localStorage = { ...localStorage, ...value };
            callback?.();
          }
        },
        session: {
          get(key, callback) {
            const keys = Array.isArray(key) ? key : [key];
            callback(Object.fromEntries(keys.map(key => [key, sessionStorage[key]])));
          },
          set(value, callback) {
            sessionStorage = { ...sessionStorage, ...value };
            callback?.();
          }
        }
      }
    },
    console,
    crypto: require('node:crypto').webcrypto, TextEncoder, Uint8Array,
    URL,
    importScripts() {},
    Date: FakeDate,
    encodeURIComponent,
    fetch: async (...args) => {
      fetchCount += 1;
      return fetchHandler(...args);
    },
    Map,
    setTimeout(callback, delay, ...args) {
      // Advance the frozen clock through the four-second Gemini pacing window
      // without making fallback tests sleep in real time.
      if (delay === 4000) {
        now += delay;
        return setTimeout(callback, 0, ...args);
      }
      return setTimeout(callback, delay, ...args);
    },
    clearTimeout,
    AbortController
  };
  vm.createContext(context);
  vm.runInContext(
    `${aiConfigSource}\n${backgroundSource}\n;globalThis.cacheApi = {
      cacheTranslation,
      getCachedTranslation,
      translationCache
    }; globalThis.queueApi = { queueProviderRequest, queueGeminiRequest: (task, priority) => queueProviderRequest(LasDoscasAI.connection('gemini'), 'queue-key', priority, task) };`,
    context
  );

  return {
    cacheApi: context.cacheApi,
    queueApi: context.queueApi,
    getSessionStorage: () => sessionStorage,
    getLocalStorage: () => localStorage,
    setPermissionGranted(value) {
      context.chrome.permissions = { contains: async () => value };
    },
    getFetchCount: () => fetchCount,
    send(request, sender = {}) {
      return new Promise((resolve) => {
        assert.ok(messageListener, 'background message listener was not installed');
        messageListener(request, sender, resolve);
      });
    },
    setNow(value) {
      now = value;
    },
    setFetchHandler(handler) {
      fetchHandler = handler;
    },
    setSessionStorage(value) {
      sessionStorage = { ...value };
    },
    setLocalStorage(value) {
      localStorage = { ...value };
    }
  };
}

test('visible Gemini work overtakes queued prefetch work', async () => {
  const harness = createBackgroundHarness();
  const order = [];
  let releaseFirst;
  const first = harness.queueApi.queueGeminiRequest(() => new Promise((resolve) => {
    order.push('prefetch-active');
    releaseFirst = resolve;
  }), 'prefetch');
  await new Promise((resolve) => setImmediate(resolve));
  const stalePrefetch = harness.queueApi.queueGeminiRequest(() => {
    order.push('prefetch-queued');
    return 'prefetch';
  }, 'prefetch');
  const visible = harness.queueApi.queueGeminiRequest(() => {
    order.push('visible');
    return 'visible';
  }, 'visible');

  await new Promise((resolve) => setImmediate(resolve));
  releaseFirst('first');
  await Promise.all([first, stalePrefetch, visible]);
  assert.deepEqual(order, ['prefetch-active', 'visible', 'prefetch-queued']);
});

test('translation requests reuse normalized text and language cache keys', async () => {
  const harness = createBackgroundHarness();

  const firstResponse = await harness.send({
    action: 'translate',
    text: '  he\u200Bllo  ',
    lang: 'ES'
  });
  const cachedResponse = await harness.send({ action: 'translate', text: 'hello', lang: 'es' });
  assert.equal(firstResponse.translation, 'translated');
  assert.equal(cachedResponse.translation, 'translated');
  assert.equal(harness.getFetchCount(), 1);

  await harness.send({ action: 'translate', text: 'hello', lang: 'en' });
  assert.equal(harness.getFetchCount(), 2);
});

test('cache entries expire after thirty minutes', () => {
  const harness = createBackgroundHarness();
  harness.cacheApi.cacheTranslation('es\u0000hello', 'hola', 5);
  assert.equal(harness.cacheApi.getCachedTranslation('es\u0000hello'), 'hola');

  harness.setNow(1_000_000 + 30 * 60 * 1000 + 1);
  assert.equal(harness.cacheApi.getCachedTranslation('es\u0000hello'), null);
});

test('oversized source text is not cached', () => {
  const harness = createBackgroundHarness();
  harness.cacheApi.cacheTranslation('es\u0000large', 'translation', 2001);
  assert.equal(harness.cacheApi.getCachedTranslation('es\u0000large'), null);
});

test('LRU eviction keeps recently read entries', () => {
  const harness = createBackgroundHarness();
  for (let index = 0; index < 500; index += 1) {
    harness.cacheApi.cacheTranslation(`key-${index}`, `value-${index}`, 10);
  }

  assert.equal(harness.cacheApi.getCachedTranslation('key-0'), 'value-0');
  harness.cacheApi.cacheTranslation('key-500', 'value-500', 10);

  assert.equal(harness.cacheApi.translationCache.size, 500);
  assert.equal(harness.cacheApi.getCachedTranslation('key-1'), null);
  assert.equal(harness.cacheApi.getCachedTranslation('key-0'), 'value-0');
});

test('Gemini translation uses the session key and reports its source', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'gemini' });
  harness.setSessionStorage({ aiGeminiApiKey: 'session-key' });
  harness.setFetchHandler(async (url, options) => {
    assert.match(url, /gemini-3\.5-flash-lite:generateContent$/);
    assert.equal(options.headers['x-goog-api-key'], 'session-key');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Hola' }] } }]
      })
    };
  });

  const response = await harness.send({
    action: 'translate_ai',
    text: 'Hello',
    sourceLang: 'en',
    lang: 'es'
  });

  assert.equal(response.translation, 'Hola');
  assert.equal(response.source, 'gemini');
  assert.equal(response.cached, false);
});

test('Groq translation uses the configured provider and OpenAI-compatible payload', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'groq', aiGroqApiKey: 'groq-key', aiRememberKey: true });
  harness.setFetchHandler(async (url, options) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer groq-key');
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'openai/gpt-oss-120b');
    assert.equal(body.messages[0].role, 'user');
    assert.match(body.messages[0].content, /Translate the subtitle text/);
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'Hola Groq' } }] })
    };
  });

  const response = await harness.send({
    action: 'translate_ai',
    text: 'Hello',
    sourceLang: 'en',
    lang: 'es'
  });

  assert.equal(response.translation, 'Hola Groq');
  assert.equal(response.source, 'groq');
  assert.equal(response.cached, false);
});

test('OpenAI-compatible batch requests enable JSON mode and a bounded larger output', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'groq', aiGroqApiKey: 'groq-key', aiRememberKey: true });
  const batchText = 'LASDOSCAS_BATCH_V2\n' + JSON.stringify({
    c: ['Earlier context'],
    i: [[0, 'First'], [1, 'Second']]
  });
  harness.setFetchHandler(async (url, options) => {
    const body = JSON.parse(options.body);
    assert.deepEqual(body.response_format, { type: 'json_object' });
    assert.equal(body.max_tokens, 4096);
    assert.match(body.messages[0].content, /Context: \["Earlier context"\]/);
    assert.match(body.messages[0].content, /Items: \[\[0,"First"\],\[1,"Second"\]\]/);
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: '{"i":[[0,"Uno"],[1,"Dos"]]}' } }] })
    };
  });

  const response = await harness.send({
    action: 'translate_ai',
    text: batchText,
    sourceLang: 'en',
    lang: 'es'
  });
  assert.equal(response.translation, '{"i":[[0,"Uno"],[1,"Dos"]]}');
  assert.equal(response.source, 'groq');
  await harness.send({ action: 'translate_ai', text: batchText, sourceLang: 'en', lang: 'es' });
  assert.equal(harness.getFetchCount(), 2, 'validated per-cue storage, not raw batch JSON, owns caching');
});

test('subtitle AI requests are rejected before fetch unless the batch is substantial', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'gemini' });
  harness.setSessionStorage({ aiGeminiApiKey: 'session-key' });
  const tabSender = { tab: { id: 7 } };

  const direct = await harness.send({
    action: 'translate_ai',
    text: 'Short subtitle',
    sourceLang: 'en',
    lang: 'es'
  }, tabSender);
  assert.equal(direct.error, 'ai_batch_required');

  const smallBatch = 'LASDOSCAS_BATCH_V2\n' + JSON.stringify({
    c: [],
    i: [[0, 'First'], [1, 'Second']]
  });
  const small = await harness.send({
    action: 'translate_ai',
    text: smallBatch,
    sourceLang: 'en',
    lang: 'es'
  }, tabSender);
  assert.equal(small.error, 'ai_batch_too_small');
  assert.equal(harness.getFetchCount(), 0);

  const items = [
    [0, `first-authored-subtitle-${'x'.repeat(105)}`],
    [1, `second-authored-subtitle-${'y'.repeat(105)}`]
  ];
  const validBatch = 'LASDOSCAS_BATCH_V2\n' + JSON.stringify({ c: [], i: items });
  harness.setFetchHandler(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: JSON.stringify({
        i: items.map(([index]) => [index, `translated-${index}`])
      }) }] } }]
    })
  }));
  const valid = await harness.send({
    action: 'translate_ai',
    text: validBatch,
    sourceLang: 'en',
    lang: 'es',
    requestKind: 'subtitle'
  }, tabSender);
  assert.match(valid.translation, /^\{"i":/);
  assert.equal(harness.getFetchCount(), 1);
});

test('visible subtitle batches may trade token efficiency for startup latency', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'gemini' });
  harness.setSessionStorage({ aiGeminiApiKey: 'session-key' });
  harness.setFetchHandler(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: '{"i":[[0,"Uno"],[1,"Dos"]]}' }] } }]
    })
  }));
  const smallBatch = 'LASDOSCAS_BATCH_V2\n' + JSON.stringify({
    c: [],
    i: [[0, 'First'], [1, 'Second']]
  });
  const singleCue = 'LASDOSCAS_BATCH_V2\n' + JSON.stringify({
    c: [],
    i: [[0, 'Only one']]
  });

  const rejected = await harness.send({
    action: 'translate_ai',
    text: singleCue,
    sourceLang: 'en',
    lang: 'es',
    priority: 'visible',
    requestKind: 'subtitle_visible'
  }, { tab: { id: 7 } });
  assert.equal(rejected.error, 'ai_batch_too_small');
  assert.equal(harness.getFetchCount(), 0);

  const response = await harness.send({
    action: 'translate_ai',
    text: smallBatch,
    sourceLang: 'en',
    lang: 'es',
    priority: 'visible',
    requestKind: 'subtitle_visible'
  }, { tab: { id: 7 } });

  assert.equal(response.translation, '{"i":[[0,"Uno"],[1,"Dos"]]}');
  assert.equal(harness.getFetchCount(), 1);
});

test('OpenRouter key test reports invalid credentials without using Gemini', async () => {
  const harness = createBackgroundHarness();
  harness.setFetchHandler(async (url, options) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer router-key');
    return {
      ok: false,
      status: 401,
      text: async () => '{"error":"unauthorized"}'
    };
  });

  const response = await harness.send({ action: 'test_ai_key', provider: 'openrouter', apiKey: 'router-key' });
  assert.equal(response.ok, false);
  assert.equal(response.code, 'invalid_key');
  assert.equal(response.status, 401);
  assert.equal(harness.getFetchCount(), 1);
});

test('concurrent identical Gemini translations share one request', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'gemini' });
  harness.setSessionStorage({ aiGeminiApiKey: 'session-key' });
  let releaseRequest;
  harness.setFetchHandler((url, options) => new Promise((resolve) => {
    releaseRequest = () => resolve({
      ok: true,
      status: 200,
      json: async () => ({ candidates: [{ content: { parts: [{ text: 'Hola' }] } }] })
    });
  }));

  const first = harness.send({ action: 'translate_ai', text: 'Hello', sourceLang: 'en', lang: 'es' });
  const second = harness.send({ action: 'translate_ai', text: 'Hello', sourceLang: 'en', lang: 'es' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(harness.getFetchCount(), 1);
  releaseRequest();
  assert.equal((await first).translation, 'Hola');
  assert.equal((await second).translation, 'Hola');

  const cached = await harness.send({
    action: 'translate_ai',
    text: 'Hello',
    sourceLang: 'en',
    lang: 'es'
  });
  assert.equal(cached.translation, 'Hola');
  assert.equal(cached.cached, true);
  assert.equal(harness.getFetchCount(), 1);
});

test('Gemini 429 cools the selected model without trying other models', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'gemini' });
  harness.setSessionStorage({ aiGeminiApiKey: 'session-key' });
  harness.setFetchHandler(async () => ({
    ok: false,
    status: 429,
    headers: { get: () => null },
    text: async () => '{"error":{"status":"RESOURCE_EXHAUSTED"}}'
  }));

  const first = await harness.send({ action: 'translate_ai', text: 'First', sourceLang: 'en', lang: 'es' });
  const second = await harness.send({ action: 'translate_ai', text: 'Second', sourceLang: 'en', lang: 'es' });
  assert.equal(first.error, 'gemini_http_429');
  assert.equal(second.error, 'gemini_http_429');
  assert.equal(harness.getFetchCount(), 1);
});

test('Gemini quota exhaustion never switches to a model with different billing', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'gemini' });
  harness.setSessionStorage({ aiGeminiApiKey: 'session-key' });
  const attemptedModels = [];
  harness.setFetchHandler(async (url) => {
    const model = String(url).match(/models\/([^:]+)/)?.[1];
    attemptedModels.push(model);
    if (attemptedModels.length === 1) {
      return {
        ok: false,
        status: 429,
        headers: { get: () => null },
        text: async () => '{"error":{"status":"RESOURCE_EXHAUSTED"}}'
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ candidates: [{ content: { parts: [{ text: 'Hola Lite' }] } }] })
    };
  });

  const response = await harness.send({
    action: 'translate_ai',
    text: 'Hello fallback',
    sourceLang: 'en',
    lang: 'es'
  });

  assert.equal(response.error, 'gemini_http_429');
  assert.deepEqual(attemptedModels, ['gemini-3.5-flash-lite']);
});

test('Gemini connection test reports quota errors on the selected model', async () => {
  const harness = createBackgroundHarness();
  let requestCount = 0;
  harness.setFetchHandler(async () => {
    requestCount += 1;
    if (requestCount === 1) {
      return {
        ok: false,
        status: 429,
        headers: { get: () => null },
        text: async () => '{"error":{"status":"RESOURCE_EXHAUSTED"}}'
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ candidates: [{ content: { parts: [{ text: '{"i":[[0,"La habitación es luminosa."],[1,"Hay una silla junto a la ventana."]]}' }] } }] })
    };
  });

  const response = await harness.send({ action: 'test_gemini_key', apiKey: 'test-key' });
  assert.equal(response.ok, false);
  assert.equal(response.code, 'rate_limited');
  assert.equal(harness.getFetchCount(), 1);
});
const unavailableTests = [
  [400, 'invalid_request', 'Unsupported response_format parameter'],
  [400, 'model_unavailable', 'The model has been decommissioned'],
  [401, 'invalid_key', 'Invalid API key'],
  [402, 'insufficient_credits', 'Insufficient credits'],
  [403, 'access_denied', 'Organization budget exceeded'],
  [404, 'model_unavailable', 'Model not found'],
  [429, 'rate_limited', 'Rate limit exceeded'],
  [503, 'service_unavailable', 'No provider available']
];
for (const [status, code, message] of unavailableTests) {
  test(`OpenRouter preserves and classifies HTTP ${status}: ${code}`, async () => {
    const harness = createBackgroundHarness();
    harness.setFetchHandler(async () => ({
      ok: false, status, headers: { get: () => null },
      text: async () => JSON.stringify({ error: { code: status, message } })
    }));
    const response = await harness.send({ action: 'test_ai_key', provider: 'openrouter', apiKey: 'router-key' });
    assert.equal(response.code, code);
    assert.equal(response.detail, message);
    assert.equal(response.status, status);
    assert.equal(harness.getSessionStorage().aiLastDiagnostic.code, code);
  });
}

function chatResponse(content = '{"i":[[0,"Uno"],[1,"Dos"]]}', extraChoice = {}) {
  return {
    ok: true, status: 200,
    json: async () => ({ choices: [{ message: { content }, ...extraChoice }] })
  };
}

for (const content of [
  'Plain text', '{"i":[[0,"Uno"]]}', '{"i":[[0,"Uno"],[0,"Dos"]]}',
  '{"i":[[0,""],[1,"Dos"]]}', '{"i":[[0,"Uno"],[7,"Dos"]]}'
]) {
  test(`connection test rejects unusable or incomplete subtitle mapping: ${content}`, async () => {
    const harness = createBackgroundHarness();
    harness.setFetchHandler(async () => chatResponse(content));
    const response = await harness.send({ action: 'test_ai_key', provider: 'groq', apiKey: 'key' });
    assert.equal(response.code, 'invalid_batch_response');
  });
}

test('connection test uses the real JSON subtitle batch and accepts all IDs', async () => {
  const harness = createBackgroundHarness();
  harness.setFetchHandler(async (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'openai/gpt-oss-120b');
    assert.equal(body.reasoning_effort, 'low');
    assert.equal(body.include_reasoning, false);
    assert.deepEqual(body.response_format, { type: 'json_object' });
    assert.match(body.messages[0].content, /Items: \[\[0,/);
    return chatResponse();
  });
  assert.equal((await harness.send({ action: 'test_ai_key', provider: 'groq', apiKey: 'key' })).ok, true);
});

test('HTTP 200 provider error is classified as a service error instead of a network failure', async () => {
  const harness = createBackgroundHarness();
  harness.setFetchHandler(async () => ({ ok: true, status: 200, json: async () => ({ error: { code: 502, message: 'Upstream failed' } }) }));
  const result = await harness.send({ action: 'test_ai_key', provider: 'openrouter', apiKey: 'key' });
  assert.equal(result.code, 'service_unavailable');
  assert.equal(result.detail, 'Upstream failed');
});

test('truncated JSON output never passes a connection test', async () => {
  const harness = createBackgroundHarness();
  harness.setFetchHandler(async () => chatResponse('{"i":[', { finish_reason: 'length' }));
  const result = await harness.send({ action: 'test_ai_key', provider: 'openrouter', apiKey: 'key' });
  assert.equal(result.code, 'truncated_response');
});

test('provider error details redact the submitted key before reaching storage or UI', async () => {
  const harness = createBackgroundHarness();
  harness.setFetchHandler(async () => ({ ok: false, status: 401,
    text: async () => JSON.stringify({ error: { message: 'Rejected Bearer exact-private-key and exact-private-key' } }) }));
  const result = await harness.send({ action: 'test_ai_key', provider: 'openrouter', apiKey: 'exact-private-key' });
  assert.doesNotMatch(JSON.stringify(result), /exact-private-key/);
  assert.doesNotMatch(JSON.stringify(harness.getSessionStorage()), /exact-private-key/);
});

test('Retry-After pauses the entire connection and survives worker restart', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'openrouter', aiRememberKey: true, aiOpenRouterApiKey: 'key' });
  harness.setFetchHandler(async () => ({ ok: false, status: 429,
    headers: { get: name => name === 'retry-after' ? '60' : null },
    text: async () => '{"error":{"message":"Slow down"}}' }));
  const first = await harness.send({ action: 'translate_ai', text: 'First' });
  const second = await harness.send({ action: 'translate_ai', text: 'Second' });
  assert.equal(first.retryAfterMs, 60000);
  assert.equal(second.code, 'rate_limited');
  assert.equal(harness.getFetchCount(), 1);
  const restarted = createBackgroundHarness(harness.getSessionStorage());
  restarted.setLocalStorage({ aiProvider: 'openrouter', aiRememberKey: true, aiOpenRouterApiKey: 'key' });
  assert.equal((await restarted.send({ action: 'translate_ai', text: 'Third' })).code, 'rate_limited');
  assert.equal(restarted.getFetchCount(), 0);
  harness.setNow(1_061_000);
  harness.setFetchHandler(async () => chatResponse('Recovered'));
  assert.equal((await harness.send({ action: 'translate_ai', text: 'Fourth' })).translation, 'Recovered');
  assert.equal(harness.getFetchCount(), 2);
});

test('provider queue serializes requests and gives visible subtitles priority over queued prefetch', async () => {
  const harness = createBackgroundHarness();
  const connection = { provider: 'groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b' };
  const order = [];
  let release;
  const first = harness.queueApi.queueProviderRequest(connection, 'key', 'prefetch', () => new Promise(resolve => {
    order.push('active'); release = resolve;
  }));
  await new Promise(resolve => setImmediate(resolve));
  const second = harness.queueApi.queueProviderRequest(connection, 'key', 'prefetch', async () => { order.push('prefetch'); });
  const third = harness.queueApi.queueProviderRequest(connection, 'key', 'visible', async () => { order.push('visible'); });
  release();
  await Promise.all([first, second, third]);
  assert.deepEqual(order, ['active', 'visible', 'prefetch']);
});

for (const [provider, baseUrl, model, expectedParameter] of [
  ['deepseek', 'https://api.deepseek.com', 'deepseek-flash', ['thinking', { type: 'disabled' }]],
  ['qwen', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus', ['enable_thinking', false]]
]) {
  test(`${provider} uses its preset endpoint, model, and subtitle latency settings`, async () => {
    const harness = createBackgroundHarness();
    harness.setFetchHandler(async (url, options) => {
      assert.equal(url, baseUrl + '/chat/completions');
      assert.equal(options.redirect, 'error');
      const body = JSON.parse(options.body);
      assert.equal(body.model, model);
      assert.deepEqual(body[expectedParameter[0]], expectedParameter[1]);
      return chatResponse();
    });
    assert.equal((await harness.send({ action: 'test_ai_key', provider, apiKey: 'key' })).ok, true);
  });
}

test('Index-Translate uses the free official endpoint without an API key', async () => {
  const harness = createBackgroundHarness();
  harness.setFetchHandler(async (url, options) => {
    assert.equal(url, 'https://index-translate.bilibili.com/v1/chat/completions');
    assert.equal(options.headers.Authorization, undefined);
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'Index-Translate-35B-A3B');
    assert.equal(body.temperature, 0);
    assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false });
    assert.deepEqual(body.response_format, { type: 'json_object' });
    return chatResponse();
  });

  const response = await harness.send({ action: 'test_ai_key', provider: 'bilibiliindextranslate', apiKey: '' });
  assert.equal(response.ok, true, JSON.stringify(response));
  assert.equal(harness.getFetchCount(), 1);
});

test('an unset provider defaults to keyless Index-Translate for AI translation', async () => {
  const harness = createBackgroundHarness();
  harness.setFetchHandler(async (url, options) => {
    assert.equal(url, 'https://index-translate.bilibili.com/v1/chat/completions');
    assert.equal(options.headers.Authorization, undefined);
    assert.equal(JSON.parse(options.body).model, 'Index-Translate-35B-A3B');
    return chatResponse();
  });

  const response = await harness.send({
    action: 'translate_ai',
    text: 'LASDOSCAS_BATCH_V2\n' + JSON.stringify({ i: [[0, 'Hello'], [1, 'Goodbye']] })
  });
  assert.equal(response.source, 'bilibiliindextranslate');
  assert.equal(response.translation, '{"i":[[0,"Uno"],[1,"Dos"]]}');
});

test('Index-Translate uses a saved optional key for playback but not for a keyless test', async () => {
  const harness = createBackgroundHarness({ aiIndexTranslateApiKey: 'saved-key' });
  const authHeaders = [];
  harness.setFetchHandler(async (url, options) => {
    authHeaders.push(options.headers.Authorization);
    return chatResponse();
  });
  const provider = 'bilibiliindextranslate';
  assert.equal((await harness.send({ action: 'test_ai_key', provider, apiKey: '' })).ok, true);
  assert.equal((await harness.send({ action: 'translate_ai', text: 'Hello' })).source, provider);
  assert.deepEqual(authHeaders, [undefined, 'Bearer saved-key']);
});

test('Index-Translate diagnoses HTTP 412 and can connect to the bridge independently', async () => {
  const harness = createBackgroundHarness();
  const provider = 'bilibiliindextranslate';
  const bridge = 'http://127.0.0.1:8080/v1';
  harness.setFetchHandler(async (url, options) => {
    if (url.startsWith('https://index-translate.bilibili.com/')) {
      return { ok: false, status: 412, text: async () => '<html>Request rejected</html>' };
    }
    assert.equal(url, bridge + '/chat/completions');
    assert.equal(options.headers.Authorization, undefined);
    return chatResponse();
  });
  const blocked = await harness.send({ action: 'test_ai_key', provider });
  assert.equal(blocked.code, 'bilibili_browser_blocked');
  assert.equal(blocked.status, 412);
  assert.equal(blocked.detail, '');
  assert.equal((await harness.send({ action: 'test_ai_key', provider, connection: { baseUrl: bridge } })).ok, true);
});

test('custom connection honors its base URL, model and disabled JSON mode', async () => {
  const harness = createBackgroundHarness();
  harness.setFetchHandler(async (url, options) => {
    assert.equal(url, 'https://example.test/custom/v2/chat/completions');
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'my-translator');
    assert.equal(body.response_format, undefined);
    assert.equal(body.thinking, undefined);
    assert.equal(options.headers.Authorization, 'Bearer custom-key');
    return chatResponse();
  });
  const response = await harness.send({ action: 'test_ai_key', provider: 'custom', apiKey: 'custom-key',
    connection: { baseUrl: 'https://example.test/custom/v2/chat/completions/', model: 'my-translator', jsonMode: false } });
  assert.equal(response.ok, true);
});

test('changing model invalidates background translation cache without changing provider', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'openrouter', aiRememberKey: true, aiOpenRouterApiKey: 'key' });
  harness.setFetchHandler(async (url, options) => chatResponse(JSON.parse(options.body).model));
  assert.equal((await harness.send({ action: 'translate_ai', text: 'Hello' })).translation, 'openai/gpt-4o-mini');
  harness.setLocalStorage({ aiProvider: 'openrouter', aiRememberKey: true, aiOpenRouterApiKey: 'key',
    aiConnections: { openrouter: { model: 'another-model' } } });
  assert.equal((await harness.send({ action: 'translate_ai', text: 'Hello' })).translation, 'another-model');
  assert.equal(harness.getFetchCount(), 2);
});

test('a changed endpoint cannot receive a legacy key bound to the original provider URL', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'openrouter', aiRememberKey: true, aiOpenRouterApiKey: 'key',
    aiConnections: { openrouter: { baseUrl: 'https://another.test/v1' } } });
  assert.equal((await harness.send({ action: 'translate_ai', text: 'Hello' })).code, 'missing_key');
  assert.equal(harness.getFetchCount(), 0);
});

test('stale content requests cannot run against newly selected connection settings', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'groq', aiRememberKey: true, aiGroqApiKey: 'key' });
  const result = await harness.send({ action: 'translate_ai', text: 'Hello', connectionFingerprint: 'previous-configuration' });
  assert.equal(result.error, 'stale_configuration');
  assert.equal(harness.getFetchCount(), 0);
});

test('API requests require access to the configured origin before sending a key', async () => {
  const harness = createBackgroundHarness();
  harness.setPermissionGranted(false);
  const result = await harness.send({ action: 'test_ai_key', provider: 'groq', apiKey: 'key' });
  assert.equal(result.code, 'permission_required');
  assert.equal(harness.getFetchCount(), 0);
});

test('an explicitly bound custom endpoint can use a saved session key', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'custom', aiConnections: {
    custom: { baseUrl: 'https://example.test/v1', model: 'translator', rememberKey: false }
  } });
  harness.setSessionStorage({ aiCustomApiKey: 'session-key', aiCustomApiKeyBaseUrl: 'https://example.test/v1' });
  harness.setFetchHandler(async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer session-key');
    return chatResponse('Translated');
  });
  assert.equal((await harness.send({ action: 'translate_ai', text: 'Hello' })).translation, 'Translated');
});

test('a custom Gemini model cannot poison the default model fallback state', async () => {
  const harness = createBackgroundHarness();
  harness.setFetchHandler(async () => ({ ok: false, status: 404,
    text: async () => '{"error":{"message":"Model not found"}}' }));
  const failed = await harness.send({ action: 'test_ai_key', provider: 'gemini', apiKey: 'key',
    connection: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'missing-model' } });
  assert.equal(failed.code, 'model_unavailable');
  harness.setFetchHandler(async url => {
    assert.match(url, /gemini-3\.5-flash-lite:generateContent$/);
    return { ok: true, status: 200, json: async () => ({
      candidates: [{ content: { parts: [{ text: '{"i":[[0,"Uno"],[1,"Dos"]]}' }] } }]
    }) };
  });
  assert.equal((await harness.send({ action: 'test_ai_key', provider: 'gemini', apiKey: 'key' })).ok, true);
});

test('queued requests for a changed model are discarded before another network call', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'groq', aiRememberKey: true, aiGroqApiKey: 'key' });
  let release;
  harness.setFetchHandler(() => new Promise(resolve => { release = () => resolve(chatResponse('First result')); }));
  const first = harness.send({ action: 'translate_ai', text: 'First' });
  await new Promise(resolve => setImmediate(resolve));
  const second = harness.send({ action: 'translate_ai', text: 'Second' });
  await new Promise(resolve => setImmediate(resolve));
  harness.setLocalStorage({ aiProvider: 'groq', aiRememberKey: true, aiGroqApiKey: 'key',
    aiConnections: { groq: { model: 'new-model' } } });
  release();
  assert.equal((await first).translation, 'First result');
  assert.equal((await second).error, 'stale_configuration');
  assert.equal(harness.getFetchCount(), 1);
});

test('successful recovery replaces the saved runtime error diagnostic', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'openrouter', aiRememberKey: true, aiOpenRouterApiKey: 'key' });
  harness.setFetchHandler(async () => ({ ok: false, status: 429,
    headers: { get: () => null }, text: async () => '{"error":{"message":"Slow down"}}' }));
  await harness.send({ action: 'translate_ai', text: 'First' });
  assert.equal(harness.getSessionStorage().aiLastDiagnostic.code, 'rate_limited');
  harness.setNow(1_060_000);
  harness.setFetchHandler(async () => chatResponse('Recovered'));
  await harness.send({ action: 'translate_ai', text: 'Second' });
  assert.equal(harness.getSessionStorage().aiLastDiagnostic.ok, true);
});

for (const provider of ['anthropic', 'openai', 'xai', 'meta', 'mimo']) {
  test(`${provider} uses its native authentication, endpoint and bounded subtitle payload`, async () => {
    const harness = createBackgroundHarness();
    harness.setFetchHandler(async (url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(options.redirect, 'error');
      assert.equal(body.temperature, undefined);
      assert.ok((body.max_tokens || body.max_completion_tokens) <= 4096);
      assert.equal(body.messages[0].role, 'user');
      if (provider === 'anthropic') {
        assert.equal(url, 'https://api.anthropic.com/v1/messages');
        assert.equal(options.headers['x-api-key'], 'test-key');
        assert.equal(options.headers.Authorization, undefined);
        assert.equal(options.headers['anthropic-version'], '2023-06-01');
        assert.equal(body.response_format, undefined);
        return { ok: true, json: async () => ({ content: [
          { type: 'thinking', thinking: 'Do not display' },
          { type: 'text', text: '{"i":[[0,"Uno"],[1,"Dos"]]}' }
        ], stop_reason: 'end_turn' }) };
      }
      assert.equal(options.headers.Authorization, 'Bearer test-key');
      assert.equal(body.response_format.type, 'json_object');
      if (provider === 'openai') {
        assert.equal(url, 'https://api.openai.com/v1/chat/completions');
        assert.equal(body.max_tokens, undefined);
      }
      if (provider === 'mimo') {
        assert.equal(url, 'https://api.xiaomimimo.com/v1/chat/completions');
        assert.equal(body.thinking.type, 'disabled');
        assert.equal(body.max_tokens, undefined);
      }
      return chatResponse('{"i":[[0,"Uno"],[1,"Dos"]]}');
    });
    assert.equal((await harness.send({ action: 'test_ai_key', provider, apiKey: 'test-key' })).ok, true);
    assert.equal(harness.getFetchCount(), 1);
  });
}

test('OpenRouter free requests prohibit paid routes and do not include alternative models', async () => {
  const harness = createBackgroundHarness();
  harness.setFetchHandler(async (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'vendor/chat:free');
    assert.deepEqual(body.provider.max_price, { prompt: 0, completion: 0 });
    assert.equal(body.models, undefined);
    return chatResponse('{"i":[[0,"Uno"],[1,"Dos"]]}');
  });
  assert.equal((await harness.send({ action: 'test_ai_key', provider: 'openrouter', apiKey: 'key',
    connection: { model: 'vendor/chat:free' } })).ok, true);
});

test('cancelling an obsolete playback session discards queued work before fetch', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'groq', aiRememberKey: true, aiGroqApiKey: 'key' });
  let release;
  harness.setFetchHandler(() => new Promise(resolve => { release = () => resolve(chatResponse('{"i":[[0,"Uno"],[1,"Dos"]]}')); }));
  const sender = { tab: { id: 7 }, documentId: 'document' };
  const request = { action: 'translate_ai', requestKind: 'subtitle_visible',
    text: 'LASDOSCAS_BATCH_V2\n' + JSON.stringify({ i: [[0, 'One'], [1, 'Two']] }) };
  const first = harness.send({ ...request, aiSessionId: 'current' }, sender);
  await new Promise(resolve => setImmediate(resolve));
  const queued = harness.send({ ...request, aiSessionId: 'old' }, sender);
  await new Promise(resolve => setImmediate(resolve));
  await harness.send({ action: 'cancel_ai_requests', aiSessionId: 'old' }, sender);
  release();
  assert.ok((await first).translation);
  assert.equal((await queued).error, 'request_cancelled');
  assert.equal(harness.getFetchCount(), 1);
});

test('cancelling playback aborts the active request without reporting a timeout', async () => {
  const harness = createBackgroundHarness();
  harness.setLocalStorage({ aiProvider: 'groq', aiRememberKey: true, aiGroqApiKey: 'key' });
  let signal;
  harness.setFetchHandler((url, options) => new Promise((resolve, reject) => {
    signal = options.signal;
    signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  }));
  const sender = { tab: { id: 1 }, documentId: 'doc' };
  const response = harness.send({ action: 'translate_ai', requestKind: 'subtitle_visible', aiSessionId: 'old',
    text: 'LASDOSCAS_BATCH_V2\n' + JSON.stringify({ i: [[0, 'One'], [1, 'Two']] }) }, sender);
  await new Promise(resolve => setImmediate(resolve));
  await harness.send({ action: 'cancel_ai_requests', aiSessionId: 'old' }, sender);
  assert.equal(signal.aborted, true);
  assert.equal((await response).code, 'request_cancelled');
  assert.equal(harness.getSessionStorage().aiLastDiagnostic, undefined);
});

for (const [saved, expected] of [[{ model: '' }, 'gemini-3.5-flash-lite'], [{ model: 'gemini-2.5-flash' }, 'gemini-2.5-flash']]) {
  test(`Gemini playback uses ${expected} without replacing an explicit saved ID`, async () => {
    const harness = createBackgroundHarness();
    harness.setLocalStorage({ aiProvider: 'gemini', aiRememberKey: true, aiGeminiApiKey: 'legacy-key', aiConnections: { gemini: saved } });
    harness.setFetchHandler(async (url, options) => {
      assert.equal(url, `https://generativelanguage.googleapis.com/v1beta/models/${expected}:generateContent`);
      assert.equal(options.headers['x-goog-api-key'], 'legacy-key');
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Hola' }] } }] }) };
    });
    const result = await harness.send({ action: 'translate_ai', text: 'Hello', sourceLang: 'en', lang: 'es' });
    assert.equal(result.translation, 'Hola');
    assert.equal(harness.getFetchCount(), 1);
  });
}
