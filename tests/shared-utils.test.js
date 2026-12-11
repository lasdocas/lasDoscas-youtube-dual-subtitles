const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');

function loadSharedUtils() {
  const sandbox = { globalThis: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'ai-config.js'), 'utf8'), sandbox);
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'shared-utils.js'), 'utf8'), sandbox);
  return sandbox.LasDoscasShared;
}

test('getSmartDefaultLang maps special locales and falls back to en for unsupported prefixes', () => {
  const Shared = loadSharedUtils();
  assert.equal(Shared.getSmartDefaultLang('zh-TW'), 'zh-TW');
  assert.equal(Shared.getSmartDefaultLang('zh-HK'), 'zh-TW');
  assert.equal(Shared.getSmartDefaultLang('zh-CN'), 'zh-CN');
  assert.equal(Shared.getSmartDefaultLang('fr-CA'), 'fr-CA');
  assert.equal(Shared.getSmartDefaultLang('he-IL'), 'iw');
  assert.equal(Shared.getSmartDefaultLang('ja-JP'), 'ja');
  assert.equal(Shared.getSmartDefaultLang('es-ES'), 'es');
  assert.equal(Shared.getSmartDefaultLang('zu-ZA'), 'en');
});

test('getDefaultUiLang restricts UI language to zh, es, or en', () => {
  const Shared = loadSharedUtils();
  assert.equal(Shared.getDefaultUiLang('zh-CN'), 'zh');
  assert.equal(Shared.getDefaultUiLang('es-MX'), 'es');
  assert.equal(Shared.getDefaultUiLang('ja-JP'), 'en');
  assert.equal(Shared.getDefaultUiLang('fr-FR'), 'en');
});

test('isRtlLanguage detects RTL scripts accurately', () => {
  const Shared = loadSharedUtils();
  assert.equal(Shared.isRtlLanguage('ar'), true);
  assert.equal(Shared.isRtlLanguage('iw'), true);
  assert.equal(Shared.isRtlLanguage('fa-IR'), true);
  assert.equal(Shared.isRtlLanguage('zh-CN'), false);
  assert.equal(Shared.isRtlLanguage('en'), false);
});

test('formatPlaybackTimestamp formats mm:ss and h:mm:ss cleanly', () => {
  const Shared = loadSharedUtils();
  assert.equal(Shared.formatPlaybackTimestamp(0), '0:00');
  assert.equal(Shared.formatPlaybackTimestamp(-5), '0:00');
  assert.equal(Shared.formatPlaybackTimestamp(65.9), '1:05');
  assert.equal(Shared.formatPlaybackTimestamp(3661), '1:01:01');
});

test('buildAiBatchPayload and parseAiBatchResponse* handle valid, fenced, and malformed payloads', () => {
  const Shared = loadSharedUtils();
  const payload = Shared.buildAiBatchPayload(['Hello', 'World'], ['Prev']);
  assert.ok(payload.startsWith('LASDOSCAS_BATCH_V2\n'));
  assert.deepEqual(JSON.parse(payload.slice('LASDOSCAS_BATCH_V2\n'.length)), {
    c: ['Prev'],
    i: [[0, 'Hello'], [1, 'World']]
  });

  const fenced = '```json\n{"i":[[0,"你好"],[1,"世界"],[99,"越界"]]}\n```';
  const byIdx = Shared.parseAiBatchResponseByIndex(fenced, ['Hello', 'World']);
  assert.equal(byIdx.size, 2);
  assert.equal(byIdx.get(0), '你好');
  assert.equal(byIdx.get(1), '世界');

  const byText = Shared.parseAiBatchResponseByText(fenced, ['Hello', 'World']);
  assert.equal(byText.get('Hello'), '你好');
  assert.equal(byText.get('World'), '世界');

  assert.equal(Shared.parseAiBatchResponseByIndex('not json', ['Hello']).size, 0);
  assert.equal(Shared.parseAiBatchResponseByText('not json', ['Hello']), null);
});

test('isAiTranslationSource identifies configured AI providers', () => {
  const Shared = loadSharedUtils();
  assert.equal(Shared.isAiTranslationSource('gemini'), true);
  assert.equal(Shared.isAiTranslationSource('deepseek'), true);
  assert.equal(Shared.isAiTranslationSource('standard'), false);
  assert.equal(Shared.isAiTranslationSource(''), false);
});

test('formatSrtTimestamp, buildBilingualSrt, buildBilingualTxt, and sanitizeDownloadFilename work cleanly', () => {
  const Shared = loadSharedUtils();
  assert.equal(Shared.formatSrtTimestamp(0), '00:00:00,000');
  assert.equal(Shared.formatSrtTimestamp(65.25), '00:01:05,250');
  assert.equal(Shared.formatSrtTimestamp(3661.5), '01:01:01,500');

  const entries = [
    { start: 1.5, end: 4.0, source: 'Hello world', translation: '你好，世界' },
    { start: 5.0, end: 7.2, source: 'Same line', translation: 'Same line' }
  ];

  const srt = Shared.buildBilingualSrt(entries);
  assert.ok(srt.includes('1\n00:00:01,500 --> 00:00:04,000\nHello world\n你好，世界'));
  assert.ok(srt.includes('2\n00:00:05,000 --> 00:00:07,200\nSame line'));
  assert.equal(srt.includes('Same line\nSame line'), false);

  const txt = Shared.buildBilingualTxt(entries);
  assert.ok(txt.includes('[0:01] Hello world\n你好，世界'));
  assert.ok(txt.includes('[0:05] Same line'));

  assert.equal(Shared.sanitizeDownloadFilename('My: Video / Test? *2026*'), 'My Video Test 2026');
  assert.equal(Shared.sanitizeDownloadFilename('   ', 'fallback'), 'fallback');
});

test('buildSourceSrt, buildSourceTxt, and getExportTranslationStats handle partial and empty translations', () => {
  const Shared = loadSharedUtils();
  const entries = [
    { start: 1, end: 3.5, source: 'Hello world', translation: '你好世界' },
    { start: 4, end: 6, source: 'Second line', translation: '' }
  ];

  const stats = Shared.getExportTranslationStats(entries);
  assert.equal(stats.total, 2);
  assert.equal(stats.translated, 1);

  const srt = Shared.buildSourceSrt(entries);
  assert.ok(srt.includes('Hello world'));
  assert.ok(srt.includes('Second line'));
  assert.ok(!srt.includes('你好世界'));

  const txt = Shared.buildSourceTxt(entries);
  assert.ok(txt.includes('[0:01] Hello world'));
  assert.ok(txt.includes('[0:04] Second line'));
  assert.ok(!txt.includes('你好世界'));
});
