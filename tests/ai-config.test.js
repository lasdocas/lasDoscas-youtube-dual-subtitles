const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const context = { URL };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '..', 'ai-config.js'), 'utf8'), context);
const config = context.LasDoscasAI;

test('base URL normalization handles trailing slashes and pasted completion endpoints', () => {
  assert.equal(config.normalizeBaseUrl(' https://example.test/custom/v1/chat/completions/ '), 'https://example.test/custom/v1');
  assert.equal(config.normalizeBaseUrl('https://api.deepseek.com/'), 'https://api.deepseek.com');
  assert.equal(config.normalizeBaseUrl('https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1'),
    'https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1');
});

for (const url of ['not a URL', 'http://example.test/v1', 'https://user:secret@example.test/v1',
  'https://example.test/v1?api_key=secret', 'https://example.test/v1#fragment', 'file:///secret']) {
  test(`rejects unsafe or ambiguous API base: ${url}`, () => {
    assert.throws(() => config.normalizeBaseUrl(url), /invalid_base_url/);
  });
}

test('provider configuration preserves legacy defaults and adds new services', () => {
  assert.equal(config.connection('groq').model, 'openai/gpt-oss-120b');
  assert.equal(config.connection('gemini').model, 'gemini-3.5-flash-lite');
  assert.equal(config.connection('deepseek').model, 'deepseek-flash');
  assert.equal(config.connection('qwen').baseUrl, 'https://dashscope.aliyuncs.com/compatible-mode/v1');
  assert.equal(config.connection('bilibiliindextranslate').baseUrl, 'https://index-translate.bilibili.com/v1');
  assert.equal(config.connection('bilibiliindextranslate').model, 'Index-Translate-35B-A3B');
  assert.equal(config.providers.bilibiliindextranslate.modelsUrl, 'https://github.com/bilibili/Index-Translate');
  const providerIds = Object.keys(config.providers);
  assert.equal(providerIds[providerIds.indexOf('deepseek') + 1], 'bilibiliindextranslate');
  assert.equal(config.requiresApiKey('bilibiliindextranslate', 'https://index-translate.bilibili.com/v1'), false);
  assert.equal(config.requiresApiKey('bilibiliindextranslate', 'https://example.test/v1'), true);
  assert.equal(config.requiresApiKey('gemini', config.providers.gemini.baseUrl), true);
  assert.throws(() => config.connection('custom'), /invalid_base_url/);
  assert.throws(() => config.connection('constructor'), /unsupported_provider/);
});

test('profile fingerprints isolate endpoint, model, and JSON-mode changes', () => {
  const fingerprint = settings => config.fingerprint('openrouter', { aiConnections: { openrouter: settings } });
  const original = fingerprint({});
  for (const settings of [{ model: 'other-model' }, { baseUrl: 'https://other.test/v1' }, { jsonMode: false }]) {
    assert.notEqual(fingerprint(settings), original);
  }
  assert.equal(fingerprint({ rememberKey: true }), original, 'storage preference does not alter translation identity');
});

test('plain HTTP is accepted only for the Index-Translate bridge address', () => {
  const bridge = 'http://127.0.0.1:8080/v1';
  assert.equal(config.connection('bilibiliindextranslate', {}, { baseUrl: bridge + '/chat/completions' }).baseUrl, bridge);
  assert.equal(config.requiresApiKey('bilibiliindextranslate', bridge), false);
  assert.equal(config.hostPermission(bridge), 'http://127.0.0.1/*');
  assert.throws(() => config.connection('custom', {}, { baseUrl: bridge, model: 'model' }), /invalid_base_url/);
  assert.throws(() => config.connection('bilibiliindextranslate', {}, { baseUrl: 'http://127.0.0.1:8081/v1' }), /invalid_base_url/);
  assert.equal(config.keyMatchesBaseUrl('bilibiliindextranslate', bridge, undefined), false);
});

test('legacy keys are only valid at the original endpoint and explicit bindings support custom endpoints', () => {
  assert.equal(config.keyMatchesBaseUrl('groq', 'https://api.groq.com/openai/v1'), true);
  assert.equal(config.keyMatchesBaseUrl('groq', 'https://other.test/v1'), false);
  assert.equal(config.keyMatchesBaseUrl('groq', 'https://other.test/v1', 'https://other.test/v1/'), true);
});

test('Gemini legacy defaults use an accessible current family while explicit models are preserved', () => {
  assert.equal(config.connection('gemini', { aiConnections: { gemini: { model: '' } } }).model, 'gemini-3.5-flash-lite');
  assert.equal(config.connection('gemini', { aiConnections: { gemini: { model: 'gemini-2.5-flash' } } }).model, 'gemini-2.5-flash');
  assert.throws(() => config.connection('gemini', {}, { baseUrl: config.providers.gemini.baseUrl, model: '' }), /invalid_model/);
});
