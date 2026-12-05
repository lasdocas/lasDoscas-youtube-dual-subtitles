const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const configSource = fs.readFileSync(path.join(root, 'ai-config.js'), 'utf8');
const modelUiSource = fs.readFileSync(path.join(root, 'ai-model-ui.js'), 'utf8');
const popupSource = fs.readFileSync(path.join(root, 'popup.js'), 'utf8');

function createPopupHarness(local = {}, session = {}, permission = true) {
  const elements = new Map();
  const messages = [];
  const modelMessages = [];
  const requestedOrigins = [];
  const pendingReads = [];
  let delayReads = false;
  let response = { ok: true };
  let storageChangedListener;
  let delayResponses = false;
  const pendingResponses = [];
  let delayPermissions = false;
  const pendingPermissions = [];
  let delayWrites = false;
  const pendingWrites = [];
  function element(id) {
    if (!elements.has(id)) {
      const handlers = {};
      elements.set(id, {
        value: '', checked: false, open: false, type: 'password', textContent: '',
        classList: { toggle() {}, add() {}, remove() {} },
        addEventListener(type, handler) { handlers[type] = handler; },
        emit(type) { handlers[type]?.({ target: this, stopPropagation() {}, preventDefault() {} }); },
        querySelector(selector) { return element(selector); },
        closest(selector) { return element(selector); },
        replaceChildren(...children) { this.children = children; },
        setAttribute(name, value) { this[name] = value; },
        focus() {}, scrollTo() {}, getBoundingClientRect() { return { top: 0 }; }
      });
    }
    return elements.get(id);
  }
  function storage(data) {
    return {
      get(keys, callback) {
        const read = () => callback(Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map(key => [key, data[key]])));
        if (delayReads) pendingReads.push(read); else read();
      },
      set(changes, callback) { Object.assign(data, changes); if (delayWrites && callback) pendingWrites.push(callback); else callback?.(); },
      remove(keys, callback) { (Array.isArray(keys) ? keys : [keys]).forEach(key => delete data[key]); callback?.(); }
    };
  }
  const context = {
    URL, navigator: { language: 'zh-CN' },
    window: { self: {}, top: {}, addEventListener() {} },
    document: { addEventListener() {}, getElementById: element, querySelector: element,
      createElement(tag) { return { tagName: tag, textContent: '', value: '' }; },
      querySelectorAll: () => [], body: element('body') },
    requestAnimationFrame(callback) { callback(); },
    chrome: {
      storage: { local: storage(local), session: storage(session), onChanged: { addListener(listener) { storageChangedListener = listener; } } },
      runtime: { onMessage: { addListener() {} }, sendMessage(message, callback) {
        if (message.action === 'list_ai_models') modelMessages.push(message);
        messages.push(message);
        if (delayResponses) pendingResponses.push(() => callback(response)); else callback(response);
      } },
      permissions: { contains(request, callback) { callback(permission); }, request(request, callback) { requestedOrigins.push(...request.origins); if (delayPermissions) pendingPermissions.push(() => callback(permission)); else callback(permission); } }
    }
  };
  vm.createContext(context);
  vm.runInContext([configSource, popupSource, modelUiSource].join('\n'), context);
  context.loadAiSettings();
  return {
    context, element, local, session, messages, modelMessages, requestedOrigins,
    setResponse(value) { response = value; },
    delayPermissions() { delayPermissions = true; },
    flushPermissions() { delayPermissions = false; while (pendingPermissions.length) pendingPermissions.shift()(); },
    delayWrites() { delayWrites = true; },
    flushWrites() { delayWrites = false; while (pendingWrites.length) pendingWrites.shift()(); },
    delayResponses() { delayResponses = true; },
    flushResponses() { delayResponses = false; while (pendingResponses.length) pendingResponses.shift()(); },
    emitStorage(changes, area = 'local') {
      const data = area === 'local' ? local : session;
      Object.entries(changes).forEach(([key, value]) => { data[key] = value.newValue; });
      storageChangedListener(changes, area);
    },
    delayReads() { delayReads = true; },
    flushReads() { delayReads = false; while (pendingReads.length) pendingReads.shift()(); }
  };
}

test('settings load a legacy session key and test the chosen provider', () => {
  const h = createPopupHarness({ aiProvider: 'groq' }, { aiGroqApiKey: 'legacy-key' });
  assert.equal(h.element('aiModel').value, 'openai/gpt-oss-120b');
  h.element('aiTestConnection').emit('click');
  assert.equal(h.messages[0].apiKey, 'legacy-key');
  assert.equal(h.messages[0].provider, 'groq');
  assert.equal(h.session.aiGroqApiKeyBaseUrl, undefined, 'testing does not persist draft settings or keys');
  assert.match(h.element('aiStatus').textContent, /字幕批量格式验证通过/);
});

test('Index-Translate is the keyless default and can be tested and applied', () => {
  const h = createPopupHarness();
  assert.equal(h.element('aiProvider').value, 'bilibiliindextranslate');
  assert.equal(h.element('aiModel').value, 'Index-Translate-35B-A3B');
  assert.equal(h.element('aiBaseUrl').value, 'https://index-translate.bilibili.com/v1');
  assert.equal(h.element('aiModelsLink').href, 'https://github.com/bilibili/Index-Translate');
  assert.equal(h.element('aiApiKey').value, '');
  assert.match(h.element('aiApiKey').placeholder, /可留空/);
  assert.match(h.element('aiCostBadge').textContent, /免费/);

  h.element('aiTestConnection').emit('click');
  assert.equal(h.messages[0].provider, 'bilibiliindextranslate');
  assert.equal(h.messages[0].apiKey, '');
  assert.ok(h.requestedOrigins.includes('https://index-translate.bilibili.com/*'));

  h.element('aiApplyKey').emit('click');
  assert.equal(h.local.aiProvider, 'bilibiliindextranslate');
  assert.equal(h.local.aiEnabled, true);
  assert.equal(h.session.aiIndexTranslateApiKey, undefined);
  assert.equal(h.local.aiIndexTranslateApiKey, undefined);
  assert.equal(h.element('aiFallback').checked, true);
});

test('Index-Translate can test and save a supplied API key for its official endpoint', () => {
  const h = createPopupHarness();
  h.element('aiApiKey').value = 'index-key';
  h.element('aiApiKey').emit('input');
  h.element('aiTestConnection').emit('click');
  assert.equal(h.messages[0].apiKey, 'index-key');
  h.element('aiApplyKey').emit('click');
  assert.equal(h.session.aiIndexTranslateApiKey, 'index-key');
  assert.equal(h.session.aiIndexTranslateApiKeyBaseUrl, 'https://index-translate.bilibili.com/v1');
});

test('Index-Translate explains HTTP 412 and accepts the official bridge with no key', () => {
  const h = createPopupHarness({ aiProvider: 'bilibiliindextranslate' }, {
    aiIndexTranslateApiKey: 'official-endpoint-key'
  });
  h.setResponse({ ok: false, code: 'bilibili_browser_blocked', status: 412 });
  h.element('aiTestConnection').emit('click');
  assert.match(h.element('aiStatus').textContent, /官方本地代理.*HTTP 412/);
  h.setResponse({ ok: true });
  h.element('aiBaseUrl').value = 'http://127.0.0.1:8080/v1';
  h.element('aiBaseUrl').emit('change');
  h.element('aiTestConnection').emit('click');
  assert.equal(h.messages[1].apiKey, '');
  assert.equal(h.messages[1].connection.baseUrl, 'http://127.0.0.1:8080/v1');
  assert.equal(h.requestedOrigins[1], 'http://127.0.0.1/*');
  h.element('aiApplyKey').emit('click');
  assert.equal(h.local.aiConnections.bilibiliindextranslate.baseUrl, 'http://127.0.0.1:8080/v1');
});

test('saved providers remain selected after the default changes', () => {
  const h = createPopupHarness({ aiProvider: 'gemini' });
  assert.equal(h.element('aiProvider').value, 'gemini');
});

test('changing an API address requires a new key before it can be tested or applied', () => {
  const h = createPopupHarness({ aiProvider: 'groq' }, { aiGroqApiKey: 'old-key' });
  h.element('aiBaseUrl').value = 'https://other.test/v1';
  h.element('aiBaseUrl').emit('change');
  h.element('aiTestConnection').emit('click');
  assert.equal(h.messages.length, 0);
  assert.deepEqual(h.requestedOrigins, []);
  assert.equal(h.session.aiGroqApiKey, 'old-key', 'editing a draft does not delete the old connection key');
  assert.match(h.element('aiStatus').textContent, /请先输入/);
});

test('custom configuration requests only its origin and saves a bound key after permission is granted', () => {
  const h = createPopupHarness({ aiProvider: 'custom' });
  h.element('aiBaseUrl').value = 'https://my-api.test/custom/v1/chat/completions/';
  h.element('aiModel').value = 'translator';
  h.element('aiApiKey').value = 'custom-key';
  h.element('aiApiKey').emit('input');
  h.element('aiApplyKey').emit('click');
  assert.deepEqual(h.requestedOrigins, ['https://my-api.test/*']);
  assert.equal(h.local.aiConnections.custom.baseUrl, 'https://my-api.test/custom/v1');
  assert.equal(h.local.aiConnections.custom.model, 'translator');
  assert.equal(h.session.aiCustomApiKeyBaseUrl, 'https://my-api.test/custom/v1');
  assert.equal(h.session.aiCustomApiKey, 'custom-key');
  assert.equal(h.local.aiCustomApiKey, undefined);
  assert.equal(h.local.aiEnabled, true);
});

test('denied origin permission leaves the draft unapplied and sends no request', () => {
  const h = createPopupHarness({ aiProvider: 'deepseek' }, {}, false);
  h.element('aiApiKey').value = 'key';
  h.element('aiApiKey').emit('input');
  h.element('aiApplyKey').emit('click');
  assert.equal(h.local.aiConnections, undefined);
  assert.equal(h.session.aiDeepSeekApiKey, undefined);
  assert.equal(h.messages.length, 0);
  assert.match(h.element('aiStatus').textContent, /访问权限/);
  assert.equal(h.element('aiApplyKey').disabled, false);
});

test('entering a custom key before its model keeps the key bound to the entered address', () => {
  const h = createPopupHarness({ aiProvider: 'custom' });
  h.element('aiBaseUrl').value = 'https://my-api.test/v1';
  h.element('aiApiKey').value = 'key-before-model';
  h.element('aiApiKey').emit('input');
  h.element('aiModel').value = 'translator';
  h.element('aiApplyKey').emit('click');
  assert.equal(h.session.aiCustomApiKey, 'key-before-model');
  assert.equal(h.local.aiEnabled, true);
});

test('late key loads after switching providers cannot overwrite a newly entered key', () => {
  const h = createPopupHarness({ aiProvider: 'groq' }, { aiDeepSeekApiKey: 'old-deepseek-key' });
  h.delayReads();
  h.element('aiProvider').value = 'deepseek';
  h.element('aiProvider').emit('change');
  h.element('aiApiKey').value = 'new-deepseek-key';
  h.element('aiApiKey').emit('input');
  h.flushReads();
  h.element('aiTestConnection').emit('click');
  assert.equal(h.messages[0].apiKey, 'new-deepseek-key');
});

test('remember-key storage preferences remain separate for each provider', () => {
  const h = createPopupHarness({ aiProvider: 'groq', aiConnections: {
    groq: { rememberKey: true }, deepseek: { rememberKey: false }
  }, aiGroqApiKey: 'remembered-groq' }, { aiDeepSeekApiKey: 'session-deepseek' });
  assert.equal(h.element('aiRememberKey').checked, true);
  h.element('aiProvider').value = 'deepseek';
  h.element('aiProvider').emit('change');
  assert.equal(h.element('aiRememberKey').checked, false);
  h.element('aiTestConnection').emit('click');
  assert.equal(h.messages[0].apiKey, 'session-deepseek');
  assert.equal(h.local.aiGroqApiKey, 'remembered-groq');
  assert.equal(h.local.aiDeepSeekApiKey, undefined);
});

test('provider diagnostics show a specific cause and server detail without HTML interpretation', () => {
  const h = createPopupHarness({ aiProvider: 'openrouter' }, { aiOpenRouterApiKey: 'key' });
  h.setResponse({ ok: false, code: 'insufficient_credits', status: 402, detail: '<b>Insufficient credits</b>' });
  h.element('aiTestConnection').emit('click');
  assert.match(h.element('aiStatus').textContent, /余额或消费额度不足/);
  assert.match(h.element('aiStatus').textContent, /HTTP 402/);
  assert.match(h.element('aiStatus').textContent, /<b>Insufficient credits<\/b>/);
});

test('saved runtime errors reappear when opening the settings for the same connection', () => {
  const h = createPopupHarness({ aiProvider: 'openrouter' }, {
    aiOpenRouterApiKey: 'key',
    aiLastDiagnostic: { provider: 'openrouter', ok: false, code: 'model_unavailable', status: 404, detail: 'Retired model' }
  });
  assert.match(h.element('aiStatus').textContent, /模型不存在/);
  assert.match(h.element('aiStatus').textContent, /Retired model/);
});

test('choosing and testing a different provider never changes the applied provider or model', () => {
  const h = createPopupHarness({ aiProvider: 'groq', aiEnabled: true, aiConnections: { groq: { model: 'saved-model' } } },
    { aiOpenAIApiKey: 'key' });
  h.element('aiProvider').value = 'openai';
  h.element('aiProvider').emit('change');
  h.element('aiModel').value = 'draft-model';
  h.element('aiTestConnection').emit('click');
  assert.equal(h.messages[0].provider, 'openai');
  assert.equal(h.messages[0].connection.model, 'draft-model');
  assert.equal(h.local.aiProvider, 'groq');
  assert.equal(h.local.aiConnections.openai, undefined);
  h.element('aiApplyKey').emit('click');
  assert.equal(h.local.aiProvider, 'openai');
  assert.equal(h.local.aiConnections.openai.model, 'draft-model');
});

test('manual model entry updates help and cost without directory requests or changing saved settings', () => {
  const h = createPopupHarness({ aiProvider: 'gemini' }, { aiGeminiApiKey: 'key' });
  assert.equal(h.element('aiModel').value, 'gemini-3.5-flash-lite');
  assert.match(h.element('aiCostBadge').textContent, /免费额度/);
  assert.equal(h.element('aiModelsLink').href, 'https://ai.google.dev/gemini-api/docs/models');
  h.element('aiModel').value = 'gemini-2.5-flash';
  h.element('aiModel').emit('input');
  assert.equal(h.element('aiModelWarning').hidden, false);
  assert.match(h.element('aiModelWarning').textContent, /限制账户访问/);
  assert.equal(h.modelMessages.length, 0);
  assert.equal(h.local.aiConnections, undefined);
  h.element('aiTestConnection').emit('click');
  assert.equal(h.messages[0].connection.model, 'gemini-2.5-flash');
  assert.match(h.element('aiStatus').textContent, /应用设置/);
});

test('restoring Gemini defaults repairs the previous default without silently saving it or clearing the key', () => {
  const h = createPopupHarness({ aiProvider: 'gemini', aiConnections: { gemini: { model: 'gemini-2.5-flash' } } }, { aiGeminiApiKey: 'key' });
  assert.equal(h.element('aiModel').value, 'gemini-2.5-flash');
  h.element('aiResetConnection').emit('click');
  assert.equal(h.element('aiModel').value, 'gemini-3.5-flash-lite');
  assert.equal(h.local.aiConnections.gemini.model, 'gemini-2.5-flash');
  h.element('aiTestConnection').emit('click');
  assert.equal(h.messages[0].apiKey, 'key');
  assert.equal(h.messages[0].connection.model, 'gemini-3.5-flash-lite');
  h.element('aiApplyKey').emit('click');
  assert.equal(h.local.aiConnections.gemini.model, 'gemini-3.5-flash-lite');
  assert.equal(h.modelMessages.length, 0);
});

test('custom endpoints show provider pricing and model guidance without invented official links', () => {
  const h = createPopupHarness({ aiProvider: 'custom' });
  assert.equal(h.element('aiModelsLink').hidden, true);
  assert.equal(h.element('aiGetKey').hidden, true);
  assert.equal(h.element('aiPricingLink').hidden, true);
  assert.match(h.element('aiCostBadge').textContent, /接口提供方/);
  assert.match(h.context.aiHelpText('model'), /接口提供方/);
});

test('empty Gemini model drafts are rejected instead of using a hidden default', () => {
  const h = createPopupHarness({ aiProvider: 'gemini' }, { aiGeminiApiKey: 'key' });
  h.element('aiModel').value = '';
  h.element('aiTestConnection').emit('click');
  assert.equal(h.messages.length, 0);
  assert.match(h.element('aiStatus').textContent, /有效的模型 ID/);
});

test('restoring defaults at the same endpoint preserves a newly typed unsaved key', () => {
  const h = createPopupHarness({ aiProvider: 'gemini' });
  h.element('aiApiKey').value = 'unsaved-key';
  h.element('aiApiKey').emit('input');
  h.element('aiModel').value = 'gemini-2.5-flash';
  h.element('aiResetConnection').emit('click');
  h.element('aiTestConnection').emit('click');
  assert.equal(h.messages[0].apiKey, 'unsaved-key');
  assert.equal(h.messages[0].connection.model, 'gemini-3.5-flash-lite');
  assert.equal(h.session.aiGeminiApiKey, undefined);
});

for (const [provider, keyField, checked] of [['gemini', 'aiGeminiApiKey', true], ['anthropic', 'aiAnthropicApiKey', false]]) {
  test(`${provider} keeps JSON output visible and disabled after testing, applying, or restoring defaults`, () => {
    const h = createPopupHarness({ aiProvider: provider }, { [keyField]: 'key' });
    const assertUnavailable = () => {
      assert.equal(h.element('aiJsonModeRow').hidden, false);
      assert.equal(h.element('aiJsonModeRow')['aria-disabled'], 'true');
      assert.equal(h.element('aiJsonMode').disabled, true);
      assert.equal(h.element('aiJsonMode').checked, checked);
    };
    assertUnavailable();
    h.element('aiTestConnection').emit('click');
    assertUnavailable();
    h.setResponse({ ok: false, code: 'rate_limited' });
    h.element('aiTestConnection').emit('click');
    assertUnavailable();
    h.element('aiApplyKey').emit('click');
    assertUnavailable();
    h.element('aiResetConnection').emit('click');
    assertUnavailable();
    h.element('aiProvider').value = 'openai';
    h.element('aiProvider').emit('change');
    assert.equal(h.element('aiJsonMode').disabled, false);
    assert.equal(h.element('aiJsonModeRow')['aria-disabled'], 'false');
  });
}

test('stopping keeps drafts editable and testing does not restart AI; applying explicitly restarts it', () => {
  const h = createPopupHarness({ aiProvider: 'gemini', aiEnabled: true }, { aiGeminiApiKey: 'key' });
  h.element('aiModel').value = 'different-model';
  h.element('aiStopUsing').emit('click');
  assert.equal(h.local.aiEnabled, false);
  assert.equal(h.element('aiSettingsArea').open, true);
  assert.equal(h.element('aiModel').value, 'different-model');
  h.element('aiTestConnection').emit('click');
  assert.equal(h.local.aiEnabled, false);
  h.element('aiApplyKey').emit('click');
  assert.equal(h.local.aiEnabled, true);
  assert.equal(h.local.aiConnections.gemini.model, 'different-model');
});

test('the heading switch only changes expansion, independently of runtime state and key availability', () => {
  const h = createPopupHarness({ aiProvider: 'gemini', aiEnabled: false });
  h.element('aiPanelToggle').checked = true;
  h.element('aiPanelToggle').emit('change');
  h.element('aiSettingsArea').emit('toggle');
  assert.equal(h.element('aiSettingsArea').open, true);
  assert.equal(h.local.aiPanelExpanded, true);
  assert.equal(h.local.aiEnabled, false);
  assert.equal(h.requestedOrigins.length, 0);
  assert.equal(h.messages.length, 0);
  h.emitStorage({ aiEnabled: { newValue: true } });
  assert.equal(h.element('aiSettingsArea').open, true);
  h.element('aiPanelToggle').checked = false;
  h.element('aiPanelToggle').emit('change');
  h.element('aiSettingsArea').emit('toggle');
  assert.equal(h.local.aiEnabled, true);
  const reopened = createPopupHarness(h.local);
  assert.equal(reopened.element('aiSettingsArea').open, false);
  assert.equal(reopened.element('aiPanelToggle').checked, false);
});

test('applying saves the draft and starts AI without generating a test request', () => {
  const h = createPopupHarness({ aiProvider: 'gemini', aiEnabled: false, aiPanelExpanded: true }, { aiGeminiApiKey: 'key' });
  h.element('aiModel').value = 'chosen-model';
  h.element('aiApplyKey').emit('click');
  assert.equal(h.local.aiEnabled, true);
  assert.equal(h.local.aiConnections.gemini.model, 'chosen-model');
  assert.match(h.element('aiStatus').textContent, /AI 翻译已开启/);
  assert.equal(h.messages.length, 0);
});

test('stopping during a pending test immediately unlocks settings and ignores its late result', () => {
  const h = createPopupHarness({ aiProvider: 'gemini', aiEnabled: true }, { aiGeminiApiKey: 'key' });
  h.delayResponses();
  h.element('aiTestConnection').emit('click');
  assert.notEqual(h.element('aiStopUsing').disabled, true);
  h.element('aiStopUsing').emit('click');
  assert.equal(h.local.aiEnabled, false);
  assert.equal(h.element('aiApplyKey').disabled, false);
  h.flushResponses();
  assert.equal(h.local.aiEnabled, false);
  assert.match(h.element('aiStatus').textContent, /AI 翻译已停止/);
  assert.equal(h.element('aiSettingsArea').open, true);
});

for (const stage of ['Permissions', 'Writes']) {
  test(`stop wins over an apply waiting for ${stage.toLowerCase()}`, () => {
    const h = createPopupHarness({ aiProvider: 'gemini', aiEnabled: true }, { aiGeminiApiKey: 'key' });
    h[`delay${stage}`]();
    h.element('aiApplyKey').emit('click');
    h.element('aiStopUsing').emit('click');
    assert.equal(h.local.aiEnabled, false);
    h[`flush${stage}`]();
    assert.equal(h.local.aiEnabled, false);
    assert.match(h.element('aiStatus').textContent, /AI 翻译已停止/);
    assert.equal(h.element('aiApplyKey').disabled, false);
  });
}

test('a stale test cannot unlock controls or overwrite a newer test after stopping', () => {
  const h = createPopupHarness({ aiProvider: 'gemini', aiEnabled: true }, { aiGeminiApiKey: 'key' });
  h.delayResponses();
  h.element('aiTestConnection').emit('click');
  h.element('aiStopUsing').emit('click');
  h.element('aiTestConnection').emit('click');
  h.flushResponses();
  assert.equal(h.local.aiEnabled, false);
  assert.match(h.element('aiStatus').textContent, /连接成功/);
});

test('applying without a key leaves AI stopped and settings editable', () => {
  const h = createPopupHarness({ aiProvider: 'gemini', aiEnabled: false, aiPanelExpanded: true });
  h.element('aiApplyKey').emit('click');
  assert.equal(h.local.aiEnabled, false);
  assert.equal(h.element('aiSettingsArea').open, true);
  assert.match(h.element('aiStatus').textContent, /请先输入/);
});
