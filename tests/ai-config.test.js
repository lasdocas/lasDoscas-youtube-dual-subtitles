const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');

function loadAiConfig() {
  const sandbox = { URL, globalThis: {} };
  sandbox.globalThis = sandbox;
  const code = fs.readFileSync(path.join(rootDir, 'ai-config.js'), 'utf8');
  vm.runInNewContext(code, sandbox);
  return sandbox.LasDoscasAI;
}

test('LasDoscasAI.normalizeBaseUrl normalizes trailing slashes and endpoint suffixes', () => {
  const AI = loadAiConfig();
  assert.equal(
    AI.normalizeBaseUrl('https://api.openai.com/v1/chat/completions/', 'openai'),
    'https://api.openai.com/v1'
  );
  assert.equal(
    AI.normalizeBaseUrl('https://api.anthropic.com/v1/messages', 'anthropic'),
    'https://api.anthropic.com/v1'
  );
  assert.equal(
    AI.normalizeBaseUrl('http://127.0.0.1:8080/v1/', 'bilibiliindextranslate'),
    'http://127.0.0.1:8080/v1'
  );
});

test('LasDoscasAI.normalizeBaseUrl rejects insecure HTTP, credentials, query, and hash', () => {
  const AI = loadAiConfig();
  assert.throws(() => AI.normalizeBaseUrl('http://api.openai.com/v1', 'openai'), /invalid_base_url/);
  assert.throws(() => AI.normalizeBaseUrl('https://user:pass@api.openai.com/v1', 'openai'), /invalid_base_url/);
  assert.throws(() => AI.normalizeBaseUrl('https://api.openai.com/v1?key=123', 'openai'), /invalid_base_url/);
  assert.throws(() => AI.normalizeBaseUrl('https://api.openai.com/v1#frag', 'openai'), /invalid_base_url/);
});

test('LasDoscasAI.connection validates provider, model, and jsonMode defaults', () => {
  const AI = loadAiConfig();
  const gemini = AI.connection('gemini', {});
  assert.equal(gemini.protocol, 'gemini');
  assert.equal(gemini.jsonMode, true);
  assert.equal(gemini.baseUrl, 'https://generativelanguage.googleapis.com/v1beta');

  const anthropic = AI.connection('anthropic', {});
  assert.equal(anthropic.protocol, 'anthropic');
  assert.equal(anthropic.jsonMode, false);

  assert.throws(() => AI.connection('unknown_provider', {}), /unsupported_provider/);
  assert.throws(() => AI.connection('openai', {}, { baseUrl: 'https://api.openai.com/v1', model: 'bad model' }), /invalid_model/);
});

test('LasDoscasAI.requiresApiKey and hostPermission handle official and bridge endpoints', () => {
  const AI = loadAiConfig();
  assert.equal(AI.requiresApiKey('bilibiliindextranslate', 'https://index-translate.bilibili.com/v1'), false);
  assert.equal(AI.requiresApiKey('bilibiliindextranslate', 'http://127.0.0.1:8080/v1'), false);
  assert.equal(AI.requiresApiKey('bilibiliindextranslate', 'https://custom.example.com/v1'), true);
  assert.equal(AI.requiresApiKey('openai', 'https://api.openai.com/v1'), true);

  assert.equal(AI.hostPermission('https://api.openai.com/v1'), 'https://api.openai.com/*');
  assert.equal(AI.hostPermission('http://127.0.0.1:8080/v1'), 'http://127.0.0.1/*');
});

test('LasDoscasAI.isOfficial recognizes Qwen regional endpoints', () => {
  const AI = loadAiConfig();
  assert.equal(AI.isOfficial('qwen', 'https://dashscope.aliyuncs.com/compatible-mode/v1'), true);
  assert.equal(AI.isOfficial('qwen', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1'), true);
  assert.equal(AI.isOfficial('qwen', 'https://example.com/v1'), false);
});
