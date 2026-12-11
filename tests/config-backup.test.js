const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');

function loadBackupModule() {
  const sandbox = { URL, globalThis: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'ai-config.js'), 'utf8'), sandbox);
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'config-backup.js'), 'utf8'), sandbox);
  return { AI: sandbox.LasDoscasAI, Backup: sandbox.LasDoscasBackup };
}

test('buildExportPayload excludes API keys by default and strips unknown fields', () => {
  const { AI, Backup } = loadBackupModule();
  const { payload, exportedApiKeyCount } = Backup.buildExportPayload({
    localData: {
      uiLang: 'zh',
      popupTheme: 'dark',
      enabled: true,
      srcSize: '1.15',
      aiGeminiApiKey: 'secret-yt-key',
      aiGeminiApiKeyBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      xSettings: {
        enabled: false,
        lang: 'ja',
        aiProvider: 'openai'
      },
      unknownExtra: 'should-not-export'
    },
    sessionData: {
      x_aiOpenAIApiKey: 'secret-x-session-key'
    },
    providers: AI.providers,
    includeApiKeys: false
  });

  assert.equal(payload.format, 'lasDoscas-settings');
  assert.equal(payload.includesApiKeys, false);
  assert.equal(exportedApiKeyCount, 0);
  assert.equal(payload.apiKeys, undefined);
  assert.deepEqual({ ...payload.shared }, { uiLang: 'zh', popupTheme: 'dark' });
  assert.equal(payload.youtube.srcSize, '1.15');
  assert.equal(payload.youtube.unknownExtra, undefined);
  assert.equal(payload.x.lang, 'ja');
  assert.ok(!JSON.stringify(payload).includes('secret-yt-key'));
  assert.ok(!JSON.stringify(payload).includes('secret-x-session-key'));
});

test('buildExportPayload includes local and session API keys when includeApiKeys is true', () => {
  const { AI, Backup } = loadBackupModule();
  const { payload, exportedApiKeyCount } = Backup.buildExportPayload({
    localData: {
      uiLang: 'en',
      aiGeminiApiKey: 'secret-yt-key',
      aiGeminiApiKeyBaseUrl: 'https://generativelanguage.googleapis.com/v1beta'
    },
    sessionData: {
      x_aiOpenAIApiKey: 'secret-x-session-key',
      x_aiOpenAIApiKeyBaseUrl: 'https://api.openai.com/v1'
    },
    providers: AI.providers,
    includeApiKeys: true
  });

  assert.equal(payload.includesApiKeys, true);
  assert.equal(exportedApiKeyCount, 2);
  assert.equal(payload.apiKeys.local.aiGeminiApiKey, 'secret-yt-key');
  assert.equal(payload.apiKeys.session.x_aiOpenAIApiKey, 'secret-x-session-key');
});

test('parseAndSanitizeImport validates JSON, whitelists settings, and restores API keys when present', () => {
  const { AI, Backup } = loadBackupModule();
  const exported = Backup.buildExportPayload({
    localData: {
      uiLang: 'es',
      popupTheme: 'dark',
      enabled: true,
      lang: 'zh-CN',
      aiProvider: 'deepseek',
      aiConnections: { deepseek: { baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', jsonMode: true } },
      aiDeepSeekApiKey: 'ds-key-123',
      xSettings: { enabled: true, srcSize: '0.9' }
    },
    providers: AI.providers,
    includeApiKeys: true
  }).payload;

  // Inject an untrusted key to verify sanitization strips it
  exported.youtube.maliciousField = 'drop-me';
  exported.apiKeys.local.notAValidKeyField = 'drop-me-too';

  const result = Backup.parseAndSanitizeImport(JSON.stringify(exported), AI.providers);
  assert.equal(result.ok, true);
  assert.equal(result.localPatch.uiLang, 'es');
  assert.equal(result.localPatch.popupTheme, 'dark');
  assert.equal(result.localPatch.maliciousField, undefined);
  assert.equal(result.xSettingsPatch.srcSize, '0.9');
  assert.equal(result.apiKeysLocalPatch.aiDeepSeekApiKey, 'ds-key-123');
  assert.equal(result.apiKeysLocalPatch.notAValidKeyField, undefined);
  assert.equal(result.stats.importedApiKeyCount, 1);
});

test('parseAndSanitizeImport rejects invalid JSON, wrong format, and empty configs', () => {
  const { AI, Backup } = loadBackupModule();
  assert.deepEqual({ ...Backup.parseAndSanitizeImport('{bad json', AI.providers) }, { ok: false, errorCode: 'invalid_json' });
  assert.deepEqual(
    { ...Backup.parseAndSanitizeImport(JSON.stringify({ format: 'other-app' }), AI.providers) },
    { ok: false, errorCode: 'invalid_format' }
  );
  assert.deepEqual(
    { ...Backup.parseAndSanitizeImport(JSON.stringify({ format: 'lasDoscas-settings', shared: {}, youtube: {}, x: {} }), AI.providers) },
    { ok: false, errorCode: 'empty_config' }
  );
});
