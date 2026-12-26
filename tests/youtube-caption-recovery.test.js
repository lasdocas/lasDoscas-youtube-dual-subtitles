const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const bridgeSource = fs.readFileSync(path.join(rootDir, 'page-bridge.js'), 'utf8');
const contentSource = fs.readFileSync(path.join(rootDir, 'content.js'), 'utf8').replace(/\r\n/g, '\n');
const backgroundSource = fs.readFileSync(path.join(rootDir, 'background.js'), 'utf8');
const aiConfigSource = fs.readFileSync(path.join(rootDir, 'ai-config.js'), 'utf8');
const xContentSource = fs.readFileSync(path.join(rootDir, 'x-content.js'), 'utf8');

function extractBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(start, -1, `Missing start marker: ${startMarker}`);
  assert.notEqual(end, -1, `Missing end marker: ${endMarker}`);
  return source.slice(start, end);
}

function createBridgeHarness({
  href = 'https://www.youtube.com/watch?v=n6Ygsajbwis',
  fetchImpl = null
} = {}) {
  const windowListeners = new Map();
  const postedMessages = [];
  const selectedTrack = {
    baseUrl: 'https://www.youtube.com/api/timedtext?v=n6Ygsajbwis&lang=en',
    kind: '',
    languageCode: 'en',
    name: { simpleText: 'English' },
    vssId: '.en'
  };
  const moviePlayer = {
    isConnected: true,
    getPlayerResponse: () => ({
      videoDetails: { videoId: 'n6Ygsajbwis', title: 'Manual Caption Video' },
      captions: { playerCaptionsTracklistRenderer: { captionTracks: [selectedTrack] } }
    }),
    getOption: (mod, opt) => (mod === 'captions' && opt === 'translationLanguage' ? null : selectedTrack)
  };
  const ccButton = {
    isConnected: true,
    getAttribute: (name) => (name === 'aria-pressed' ? 'true' : null)
  };

  class MockXMLHttpRequest {
    constructor() {
      this._listeners = new Map();
      this.status = 200;
      this.responseType = '';
      this.responseText = '';
      this.responseURL = '';
    }
    open(method, url) {
      this._url = url;
      this.responseURL = url;
    }
    addEventListener(type, fn) {
      const list = this._listeners.get(type) || [];
      list.push(fn);
      this._listeners.set(type, list);
    }
    send() {
      // Triggered manually via emitLoad in tests
    }
    emitLoad(bodyText, status = 200) {
      this.status = status;
      this.responseText = bodyText;
      for (const fn of this._listeners.get('load') || []) fn.call(this);
    }
  }

  const window = {
    fetch: fetchImpl || ((url) => Promise.resolve({
      ok: true,
      url,
      clone: () => ({ text: () => Promise.resolve('') })
    })),
    XMLHttpRequest: MockXMLHttpRequest,
    location: new URL(href),
    performance: { getEntriesByType: () => [] },
    ytInitialPlayerResponse: null,
    addEventListener: (type, fn) => windowListeners.set(type, fn),
    postMessage: (msg) => postedMessages.push(msg)
  };

  const context = {
    console,
    document: {
      hidden: false,
      querySelector: (sel) => (sel === '#movie_player' ? moviePlayer : sel === '.ytp-subtitles-button' ? ccButton : null),
      addEventListener: () => {}
    },
    Map,
    Set,
    Date,
    setInterval: () => 1,
    URL,
    window
  };
  vm.createContext(context);
  vm.runInContext(bridgeSource, context);

  return {
    window,
    postedMessages,
    MockXMLHttpRequest: window.XMLHttpRequest,
    sendMessage(data) {
      windowListeners.get('message')({ source: window, data });
    }
  };
}

test('page-bridge captures native fetch JSON3 payload, pot URL, and notifies content script', async () => {
  const sampleJson3 = {
    events: [{ tStartMs: 1000, dDurationMs: 2500, segs: [{ utf8: 'Hello from native player.' }] }]
  };
  const potUrl = 'https://www.youtube.com/api/timedtext?v=n6Ygsajbwis&lang=en&fmt=json3&pot=TEST_POT_TOKEN';
  const bareUrl = 'https://www.youtube.com/api/timedtext?v=n6Ygsajbwis&lang=en&fmt=json3';

  const harness = createBridgeHarness({
    fetchImpl: (url) => Promise.resolve({
      ok: true,
      url,
      clone: () => ({
        text: () => Promise.resolve(url.includes('pot=') ? JSON.stringify(sampleJson3) : '')
      })
    })
  });

  await harness.window.fetch(potUrl);
  // A subsequent pot-less empty fetch must not overwrite the pot URL or cached payload.
  await harness.window.fetch(bareUrl);
  await new Promise((r) => setTimeout(r, 10));

  assert.ok(
    harness.postedMessages.some((m) => m.type === 'CAPTION_PAYLOAD_CAPTURED' && m.videoId === 'n6Ygsajbwis'),
    'Should emit CAPTION_PAYLOAD_CAPTURED on first valid JSON3 payload'
  );

  harness.sendMessage({
    source: 'lasdoscas-player-bridge-v1',
    type: 'REQUEST_SNAPSHOT',
    requestId: 'snap-1'
  });
  const snapMsg = harness.postedMessages.find((m) => m.requestId === 'snap-1');
  assert.equal(snapMsg.snapshot.observedCaptionUrl, potUrl);

  harness.sendMessage({
    source: 'lasdoscas-player-bridge-v1',
    type: 'REQUEST_CAPTURED_CAPTION',
    requestId: 'cap-1',
    videoId: 'n6Ygsajbwis',
    lang: 'en',
    kind: '',
    tlang: ''
  });
  const capMsg = harness.postedMessages.find((m) => m.requestId === 'cap-1');
  assert.deepEqual(JSON.parse(JSON.stringify(capMsg.data)), sampleJson3);
  assert.equal(capMsg.url, potUrl);
});

test('page-bridge captures native XMLHttpRequest JSON3 caption payload', () => {
  const sampleJson3 = {
    events: [{ tStartMs: 500, dDurationMs: 2000, segs: [{ utf8: 'XHR caption line.' }] }]
  };
  const harness = createBridgeHarness();
  const xhr = new harness.MockXMLHttpRequest();
  xhr.open('GET', 'https://www.youtube.com/api/timedtext?v=n6Ygsajbwis&lang=en&fmt=json3&pot=XHR_POT');
  xhr.send();
  xhr.emitLoad(JSON.stringify(sampleJson3), 200);

  harness.sendMessage({
    source: 'lasdoscas-player-bridge-v1',
    type: 'REQUEST_CAPTURED_CAPTION',
    requestId: 'cap-xhr',
    videoId: 'n6Ygsajbwis',
    lang: 'en',
    kind: '',
    tlang: ''
  });
  const capMsg = harness.postedMessages.find((m) => m.requestId === 'cap-xhr');
  assert.deepEqual(JSON.parse(JSON.stringify(capMsg.data)), sampleJson3);
});

test('downloadCaptionJson3 reuses captured payload and prefers pot-authenticated URL before bare baseUrl', async () => {
  const fetchedUrls = [];
  const sampleJson3 = { events: [{ tStartMs: 0, dDurationMs: 1500, segs: [{ utf8: 'Captured cue' }] }] };
  const potJson3 = { events: [{ tStartMs: 0, dDurationMs: 1500, segs: [{ utf8: 'Pot fetched cue' }] }] };

  let capturedResponse = { data: sampleJson3, url: '' };
  const context = {
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    CAPTION_FETCH_TIMEOUT_MS: 5000,
    requestCapturedCaption: async () => capturedResponse,
    fetch: async (url) => {
      fetchedUrls.push(url);
      if (url.includes('pot=OK_POT')) {
        return { ok: true, text: async () => JSON.stringify(potJson3) };
      }
      // Simulate YouTube returning empty 200 body for pot-less requests
      return { ok: true, text: async () => '' };
    }
  };
  vm.createContext(context);
  vm.runInContext(
    extractBetween(contentSource, 'function buildJson3CandidateUrl', 'async function downloadAndParseSubtitles'),
    context
  );

  // 1) Captured JSON3 payload returns immediately without network fetch
  const fromCapture = await context.downloadCaptionJson3(
    'https://www.youtube.com/api/timedtext?v=n6Ygsajbwis&lang=en',
    null,
    '',
    { capturedTrack: { videoId: 'n6Ygsajbwis', lang: 'en', kind: '' } }
  );
  assert.deepEqual(fromCapture, sampleJson3);
  assert.equal(fetchedUrls.length, 0);

  // 2) No payload cached yet, but pot URL observed -> fetches pot URL first and succeeds
  capturedResponse = { data: null, url: 'https://www.youtube.com/api/timedtext?v=n6Ygsajbwis&lang=en&pot=OK_POT' };
  const fromPotUrl = await context.downloadCaptionJson3(
    'https://www.youtube.com/api/timedtext?v=n6Ygsajbwis&lang=en',
    null,
    '',
    { capturedTrack: { videoId: 'n6Ygsajbwis', lang: 'en', kind: '' } }
  );
  assert.deepEqual(JSON.parse(JSON.stringify(fromPotUrl)), potJson3);
  assert.equal(fetchedUrls.length, 1);
  assert.ok(fetchedUrls[0].includes('pot=OK_POT'));
  assert.ok(fetchedUrls[0].includes('fmt=json3'));
});

test('translateLiveAsrSentence renders source immediately even when translation is pending or fails', async () => {
  const rendered = [];
  let resolveTrans;
  const context = {
    currentSettings: { showTrans: true, aiEnabled: true },
    preloadedTranslations: new Map(),
    translationSources: new Map(),
    liveFallbackExportCues: [],
    SUBTITLE_CACHE_MAX_CUES: 2500,
    liveAsrRenderSequence: 1,
    trackLoadGeneration: 1,
    lastText: '',
    lastMatchedSource: '',
    liveAsrPrefetchTimer: null,
    liveAsrCommitTimer: null,
    liveAsrClearTimer: null,
    liveAsrPendingText: '',
    liveAsrCommittedText: '',
    clearTimeout: () => {},
    hideLoadingMessage: () => {},
    getPlayerVideoElement: () => ({ currentTime: 12.5 }),
    normalizeCaptionText: (t) => String(t || '').trim(),
    getAutoGeneratedHintHtml: () => '',
    isAiTranslationSource: () => false,
    startAiEnhancement: () => null,
    updateSubtitleContent: (src, trans) => rendered.push({ src, trans }),
    ensureCueTranslation: () => new Promise((r) => { resolveTrans = r; })
  };
  vm.createContext(context);
  vm.runInContext(
    extractBetween(contentSource, 'function recordLiveFallbackCue', 'function commitLiveAsrSentence'),
    context
  );

  context.translateLiveAsrSentence('New spoken sentence', 1, 1);
  assert.equal(rendered.length, 1, 'Source line must render immediately without waiting for AI/standard translation');
  assert.deepEqual(rendered[0], { src: 'New spoken sentence', trans: '' });
  assert.equal(context.liveFallbackExportCues.length, 1);

  resolveTrans('新的口语句子');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(rendered.length, 2);
  assert.deepEqual(rendered[1], { src: 'New spoken sentence', trans: '新的口语句子' });
});

test('content.js invariants: MutationObserver watches characterData, AI toggle preserves FILE_READY track, and storage listener filters areaName', () => {
  assert.ok(
    contentSource.includes('observer.observe(containerTarget, { childList: true, subtree: true, characterData: true });'),
    'bindMutationObserver must observe characterData mutations for in-place YouTube caption updates'
  );
  assert.ok(
    contentSource.includes('chrome.storage.onChanged.addListener((changes, areaName) => {'),
    'content.js storage.onChanged listener must inspect areaName'
  );
  assert.ok(
    contentSource.includes('async function reloadTranslationsForCurrentTrack()'),
    'Toggling AI in FILE_READY mode must reload translations without discarding preloadedSentencesList'
  );
  assert.ok(
    contentSource.includes("requestKind: 'subtitle_fulltrack'"),
    'YouTube full-track AI translation must use subtitle_fulltrack requestKind'
  );
  assert.ok(
    xContentSource.includes("requestKind: 'subtitle_fulltrack'"),
    'X full-track AI translation must use subtitle_fulltrack requestKind'
  );
  assert.ok(
    contentSource.includes('trackMode === TRACK_MODE.LIVE_ASR || trackMode === TRACK_MODE.RETRYABLE_ERROR'),
    'getExportEntries should support recorded fallback cues in LIVE_ASR and RETRYABLE_ERROR modes'
  );
});

test('background.js accepts 1-cue subtitle_fulltrack tail batches while still rejecting 1-cue regular subtitle batches', () => {
  let messageHandler = null;
  let aiCallCount = 0;
  const context = {
    console: { info: () => {}, debug: () => {}, error: () => {} },
    URL,
    Map,
    Set,
    Date,
    setTimeout,
    clearTimeout,
    importScripts: () => {},
    chrome: {
      storage: {
        local: { get: (_keys, cb) => cb({ aiProvider: 'gemini', aiEnabled: true, aiConnections: {} }), set: () => {} },
        session: { get: (_keys, cb) => cb({}), set: () => {} }
      },
      runtime: {
        lastError: null,
        onMessage: { addListener: (fn) => { messageHandler = fn; } },
        getURL: (p) => `chrome-extension://test/${p}`
      },
      action: { onClicked: { addListener: () => {} } },
      tabs: { query: () => {}, create: () => {}, update: () => {}, sendMessage: () => {} },
      windows: { update: () => {} }
    }
  };
  vm.createContext(context);
  vm.runInContext(aiConfigSource, context);
  vm.runInContext(backgroundSource, context);

  // Stub getAiTranslation so we test the message-layer batch size gate cleanly.
  context.getAiTranslation = async () => {
    aiCallCount += 1;
    return { translation: '{"i":[[0,"最后一句"]]}', source: 'gemini', cached: false };
  };

  const oneCuePayload = 'LASDOSCAS_BATCH_V2\n' + JSON.stringify({ c: [], i: [[0, 'Final line']] });

  let regularResp = null;
  messageHandler(
    { action: 'translate_ai', text: oneCuePayload, requestKind: 'subtitle_visible', lang: 'zh-CN' },
    { tab: { id: 1 } },
    (resp) => { regularResp = resp; }
  );
  assert.equal(regularResp.error, 'ai_batch_too_small');
  assert.equal(aiCallCount, 0);

  return new Promise((resolve, reject) => {
    const keepOpen = messageHandler(
      { action: 'translate_ai', text: oneCuePayload, requestKind: 'subtitle_fulltrack', lang: 'zh-CN' },
      { tab: { id: 1 } },
      (resp) => {
        try {
          assert.equal(resp.translation, '{"i":[[0,"最后一句"]]}');
          assert.equal(resp.source, 'gemini');
          assert.equal(aiCallCount, 1);
          resolve();
        } catch (err) {
          reject(err);
        }
      }
    );
    assert.equal(keepOpen, true);
  });
});
