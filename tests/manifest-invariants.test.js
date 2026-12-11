const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');

test('manifest.json enforces least-privilege host_permissions and valid file references', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));

  // No AI provider API origins should be required upfront in host_permissions.
  const requiredHosts = manifest.host_permissions || [];
  const forbiddenUpfrontHosts = [
    'generativelanguage.googleapis.com',
    'api.anthropic.com',
    'api.openai.com',
    'api.x.ai',
    'api.meta.ai',
    'api.xiaomimimo.com',
    'api.groq.com',
    'openrouter.ai',
    'api.deepseek.com',
    'index-translate.bilibili.com',
    'dashscope.aliyuncs.com'
  ];
  for (const host of forbiddenUpfrontHosts) {
    assert.equal(
      requiredHosts.some((entry) => entry.includes(host)),
      false,
      `AI provider host ${host} should be requested on demand via optional_host_permissions`
    );
  }

  assert.ok(manifest.optional_host_permissions.includes('https://*/*'));
  assert.ok(manifest.optional_host_permissions.includes('http://127.0.0.1/*'));

  // Verify every script referenced by content_scripts and web_accessible_resources exists.
  for (const cs of manifest.content_scripts || []) {
    for (const file of [...(cs.js || []), ...(cs.css || [])]) {
      assert.ok(fs.existsSync(path.join(rootDir, file)), `Missing content_script file: ${file}`);
    }
  }
  for (const war of manifest.web_accessible_resources || []) {
    for (const file of war.resources || []) {
      assert.ok(fs.existsSync(path.join(rootDir, file)), `Missing web_accessible_resource: ${file}`);
    }
  }
});

test('options theme labels use 浅色/深色 and popup.html has no duplicate dark-theme selector lines', () => {
  const optionsJs = fs.readFileSync(path.join(rootDir, 'options.js'), 'utf8');
  const optionsHtml = fs.readFileSync(path.join(rootDir, 'options.html'), 'utf8');
  const popupHtml = fs.readFileSync(path.join(rootDir, 'popup.html'), 'utf8');

  assert.ok(optionsJs.includes("themeLight: '浅色'"));
  assert.ok(optionsJs.includes("themeDark: '深色'"));
  assert.ok(!optionsJs.includes('亮色主题'));
  assert.ok(!optionsJs.includes('暗色主题'));
  assert.ok(optionsHtml.includes('<span id="optionsThemeText">浅色</span>'));
  assert.equal(
    popupHtml.includes('body.dark-theme .setting-item > label,\n    body.dark-theme .setting-item > label,'),
    false
  );
});

test('YouTube player control bar cleans up on orphan, supports nested pill containers, and options footer matches spec', () => {
  const contentJs = fs.readFileSync(path.join(rootDir, 'content.js'), 'utf8');
  const styleCss = fs.readFileSync(path.join(rootDir, 'style.css'), 'utf8');
  const optionsHtml = fs.readFileSync(path.join(rootDir, 'options.html'), 'utf8');
  const optionsJs = fs.readFileSync(path.join(rootDir, 'options.js'), 'utf8');

  assert.ok(contentJs.includes('.lasdoscas-player-control:not([data-platform="x"])'));
  assert.ok(contentJs.includes('width="24" height="24"'));
  assert.ok(contentJs.includes('ccBtn.parentElement && controls.contains(ccBtn.parentElement)'));
  assert.ok(!styleCss.includes('float: left !important;'));
  assert.ok(styleCss.includes('.ytp-big-mode .lasdoscas-player-control'));
  assert.ok(optionsHtml.includes('href="https://github.com/lasdocas"'));
  assert.ok(optionsHtml.includes('id="optionsFooterText"'));
  assert.ok(optionsJs.includes("footerCrafted: 'Crafted with love by lasdocas'"));
  assert.ok(optionsJs.includes("footerCrafted: 'Hecho con cariño por lasdocas'"));
});

test('X content script persists subtitle cache, guards captionless fullscreen wrapper, and docks after CC button', () => {
  const xJs = fs.readFileSync(path.join(rootDir, 'x-content.js'), 'utf8');
  assert.ok(xJs.includes('lasdoscasXSubtitleCache:'));
  assert.ok(xJs.includes('loadXSubtitleCache'));
  assert.ok(xJs.includes('scheduleXSubtitleCacheSave'));
  assert.ok(xJs.includes('!session.cues?.length'));
  assert.ok(xJs.includes('removeWrapperForSession'));
  assert.ok(xJs.includes('findXCCButton'));
  assert.ok(xJs.includes('barContainer.insertBefore(control, ccAnchor.nextSibling)'));
});

test('temporary hide button is decoupled from showTrans, AI green indicator stays sticky, and export status is centered', () => {
  const sharedJs = fs.readFileSync(path.join(rootDir, 'shared-utils.js'), 'utf8');
  const contentJs = fs.readFileSync(path.join(rootDir, 'content.js'), 'utf8');
  const xJs = fs.readFileSync(path.join(rootDir, 'x-content.js'), 'utf8');
  const styleCss = fs.readFileSync(path.join(rootDir, 'style.css'), 'utf8');

  assert.ok(sharedJs.includes("hideTrans: '临时隐藏'"));
  assert.ok(sharedJs.includes("hideTrans: 'Temporarily hide'"));
  assert.ok(sharedJs.includes("hideTrans: 'Ocultar temporalmente'"));
  assert.ok(contentJs.includes('hasAnyAiTranslationInTrack()'));
  assert.ok(!contentJs.includes('if (changes.showTrans && !currentSettings.showTrans) resetAiTranslationScheduling();'));
  assert.ok(contentJs.includes('isTransTemporarilyHidden'));
  assert.ok(xJs.includes('isTransTemporarilyHidden'));
  assert.ok(styleCss.includes('justify-content: center !important;'));
});
