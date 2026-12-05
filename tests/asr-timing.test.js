const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const content = fs.readFileSync(path.resolve(__dirname, '..', 'content.js'), 'utf8');
const fixture = require('./fixtures/OT9Zcwqb20c-asr.json');

function extract(startMarker, endMarker) {
  const start = content.indexOf(startMarker);
  const end = content.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start);
  return content.slice(start, end);
}

function harness(events = fixture.events, language = 'en') {
  const context = {
    Intl,
    currentSourceLang: language,
    currentSettings: { lang: 'zh-CN' },
    currentCueIndex: -1,
    preloadedSentencesList: [],
    preloadedTranslations: new Map(),
    translationSources: new Map(),
    isAiTranslationSource: () => false,
    scheduleSubtitleTranslationCacheSave() {},
    downloadCaptionJson3: async () => ({ events })
  };
  vm.createContext(context);
  vm.runInContext([
    extract('function isSpaceDelimitedLang', 'function getHintMessage'),
    extract('const ASR_STRUCTURAL_GAP_SECONDS', 'const AUTO_FILE_RENDER_INTERVAL_MS'),
    extract('function normalizeCaptionText', 'function renderLiveAsrContent'),
    extract('async function downloadAndParseSubtitles', 'function waitForTranslationWarmup'),
    extract('function getCueVisibleEnd', 'function findNextCueIndexAtTime')
  ].join('\n'), context);
  context.parse = async () => {
    context.preloadedSentencesList = await context.downloadAndParseSubtitles('', null, { mergeRolling: true });
    return context.preloadedSentencesList;
  };
  return context;
}

function event(start, duration, segments) {
  return { tStartMs: start * 1000, dDurationMs: duration * 1000,
    segs: typeof segments === 'string' ? [{ utf8: segments }] : segments };
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 0.000001, `${actual} should equal ${expected}`);
}

function assertOrdered(cues) {
  for (let index = 0; index < cues.length; index += 1) {
    assert.ok(Number.isFinite(cues[index].start));
    assert.ok(cues[index].end > cues[index].start, cues[index].text);
    if (index) assert.ok(cues[index - 1].end <= cues[index].start, 'display intervals cannot overlap');
  }
}

test('sound labels preserve sentence boundaries, original text, and abbreviations', () => {
  const h = harness();
  for (const label of ['[music]', '[applause]', '[laughter]', '[音乐]']) {
    const text = `Geoysicists love that. ${label} Realizing`;
    const result = h.splitCompletedCaptionSentences(text, 'en');
    assert.deepEqual(Array.from(result.completed, sentence => sentence.text), ['Geoysicists love that.']);
    assert.equal(result.remainder, `${label} Realizing`);
  }
  const text = 'Dr. [music] Smith measured 3.14 units. Next sentence.';
  assert.deepEqual(Array.from(h.splitCompletedCaptionSentences(text, 'en').completed, s => s.text),
    ['Dr. [music] Smith measured 3.14 units.', 'Next sentence.']);
  assert.deepEqual(Array.from(h.splitCompletedCaptionSentences('J. [music] Smith finished. Next.', 'en').completed, s => s.text),
    ['J. [music] Smith finished.', 'Next.']);
});

test('real video retains sentence order and recorded word starts across overlapping ASR rows', async () => {
  const h = harness();
  const cues = await h.parse();
  assertOrdered(cues);
  const core = cues.find(cue => cue.text === "What's the core made of?");
  const geophysicists = cues.find(cue => cue.text === 'Geoysicists love that.');
  const realizing = cues.find(cue => cue.text.startsWith('[music] Realizing'));
  const next = cues.find(cue => cue.text.startsWith('And because'));
  assert.ok(core && geophysicists && realizing && next);
  close(core.start, 412.720);
  close(geophysicists.start, 414.479);
  close(realizing.start, 416.584);
  close(next.start, 431.759);
  assert.ok(core.end < geophysicists.start);
  assert.ok(realizing.end - realizing.start > 14, 'long speech must retain its time interval');
  assert.ok(!geophysicists.text.includes('Realizing'));

  // Exercise the renderer lookup continuously, including backwards seeks.
  let blankRun = 0;
  let longestBlank = 0;
  for (let tick = 41448; tick <= 43464; tick += 1) {
    const index = h.findCueIndexAtTime(tick / 100);
    h.currentCueIndex = index;
    blankRun = index < 0 ? blankRun + 1 : 0;
    longestBlank = Math.max(longestBlank, blankRun);
    if (index >= 0) assert.notEqual(cues[index].text, core.text);
  }
  assert.ok(longestBlank <= 5, 'no subtitle gap longer than 50 ms in this continuous speech');
  for (const time of [434, 420, 415, 430, 417, 433]) {
    const index = h.findCueIndexAtTime(time);
    assert.ok(index >= 0, `subtitle is present at ${time}`);
    h.currentCueIndex = index;
  }
});

test('real long-sentence display parts advance at their word times and survive late translation', async () => {
  const h = harness();
  const cue = (await h.parse()).find(cue => cue.text.startsWith('[music] Realizing'));
  const parts = h.buildBilingualDisplayParts(cue.text, '', cue.end - cue.start, cue.timingSpans);
  assert.equal(parts.length, 3);
  assert.ok(parts.every(part => part.source.length <= 84));
  assert.equal(parts.map(part => part.source).join(' '), cue.text);
  close(parts[1].start, 421.039); // "to" = 419.199 + 1.840
  close(parts[2].start, 426.639); // "through" = 424.080 + 2.559
  assert.equal(h.getDisplayPartIndex(cue, parts, 421.038), 0);
  assert.equal(h.getDisplayPartIndex(cue, parts, 421.039), 1);
  assert.equal(h.getDisplayPartIndex(cue, parts, 426.639), 2);
  const translated = h.buildBilingualDisplayParts(cue.text, '对应的中文译文。', cue.end - cue.start, cue.timingSpans);
  assert.deepEqual(Array.from(translated, part => [part.source, part.start]),
    Array.from(parts, part => [part.source, part.start]));
});

test('a one-second malformed cue cannot paint an entire paragraph at once', () => {
  const h = harness();
  const source = 'Geoysicists love that. [music] Realizing they could detach from the third stage in just the right way to ensure that third stage would collide with the moon, that would send a wave through the moon that the moon quake detectors would then be able to measure.';
  const parts = h.buildBilingualDisplayParts(source, '', 1.047);
  assert.equal(parts.length, 4);
  assert.ok(parts.every(part => part.source.length <= 84));
  assert.equal(parts.map(part => part.source).join(' '), source);
  assert.equal(h.getDisplayPartIndex({ start: 0, end: 1.047 }, parts, 0.001), 0);
  assert.equal(h.getDisplayPartIndex({ start: 0, end: 1.047 }, parts, 1.046), 3);
});

test('file rendering uses word times both before and after a translation arrives', async () => {
  const h = harness();
  const cues = await h.parse();
  const cueIndex = cues.findIndex(cue => cue.text.startsWith('[music] Realizing'));
  const rendered = [];
  Object.assign(h, {
    currentCueIndex: cueIndex,
    trackMode: 'FILE_READY',
    TRACK_MODE: { FILE_READY: 'FILE_READY' },
    renderedFileCueIndex: -1,
    renderedFileCuePartIndex: -1,
    getAiDisplayState: () => '',
    hideLoadingMessage() {},
    updateSubtitleContent(source, translation) { rendered.push({ source, translation }); }
  });
  vm.runInContext(extract('function displayFileCue', 'function shouldRefreshVisibleFileAiLookahead'), h);
  h.displayFileCue(cueIndex, '', 421.038);
  h.displayFileCue(cueIndex, '', 421.039);
  h.displayFileCue(cueIndex, '对应的中文译文。', 421.040);
  assert.equal(rendered.length, 3);
  assert.match(rendered[0].source, /^\[music\] Realizing/);
  assert.match(rendered[1].source, /^to ensure/);
  assert.equal(rendered[2].source, rendered[1].source);
  assert.ok(rendered[2].translation, 'the current part receives the late translation');
});

test('missing word offsets use original row boundaries instead of overlapping display tails', async () => {
  const h = harness([
    event(10, 10, 'First. Second.'),
    event(12, 8, 'Third sentence.'),
    event(14, 2, 'Fourth sentence.')
  ]);
  const cues = await h.parse();
  assertOrdered(cues);
  assert.deepEqual(Array.from(cues, cue => cue.text), ['First.', 'Second.', 'Third sentence.', 'Fourth sentence.']);
  assert.ok(cues[1].start < 12);
  close(cues[2].start, 12);
  close(cues[3].start, 14);
});

test('rolling snapshots deduplicate text while keeping newly appended word times', async () => {
  const h = harness([
    event(10, 4, [{ utf8: 'Hello' }, { utf8: ' world', tOffsetMs: 400 }]),
    event(10.5, 4, [{ utf8: 'Hello' }, { utf8: ' world', tOffsetMs: 100 }, { utf8: ' again.', tOffsetMs: 700 }]),
    event(12, 3, [{ utf8: 'again.' }, { utf8: ' Next', tOffsetMs: 300 }, { utf8: ' sentence.', tOffsetMs: 600 }])
  ]);
  const cues = await h.parse();
  assertOrdered(cues);
  assert.deepEqual(Array.from(cues, cue => cue.text), ['Hello world again.', 'Next sentence.']);
  const again = cues[0].timingSpans.find(span => cues[0].text.slice(span.startIndex, span.endIndex) === 'again.');
  close(again.start, 11.2);
  close(cues[1].start, 12.3);
});

test('compact-language sentences keep word times and annotation text', async () => {
  const h = harness([
    event(10, 8, [{ utf8: '第一句。' }, { utf8: '[音乐]第二句。', tOffsetMs: 1200 }]),
    event(13, 2, '第三句。')
  ], 'zh-CN');
  const cues = await h.parse();
  assertOrdered(cues);
  assert.deepEqual(Array.from(cues, cue => cue.text), ['第一句。', '[音乐]第二句。', '第三句。']);
  close(cues[1].start, 11.2);
  close(cues[2].start, 13);
});

test('partial source events cannot seed a whole-event translated sentence', async () => {
  const h = harness([event(10, 4, [{ utf8: 'First.' }, { utf8: ' Second.', tOffsetMs: 2000 }])]);
  const cues = await h.parse();
  assert.ok(cues.every(cue => cue.translationRangeComplete === false));
  assert.equal(h.seedTranslationsFromYouTubeTrack(cues, {
    events: [event(10, 4, '合并了两句的译文。')]
  }, 'zh-CN', true), 0);
  assert.equal(h.preloadedTranslations.size, 0);

  const whole = harness([event(10, 3, 'One whole sentence.')]);
  assert.equal(whole.seedTranslationsFromYouTubeTrack(await whole.parse(), {
    events: [event(10, 3, '完整的一句。')]
  }, 'zh-CN', true), 1);
});

test('punctuation-free ASR still flushes safely at speaker changes and long gaps', async () => {
  const h = harness([
    event(10, 1, 'first speaker'), event(11, 1, '>> second speaker'), event(20, 1, 'after silence')
  ]);
  const cues = await h.parse();
  assertOrdered(cues);
  assert.deepEqual(Array.from(cues, cue => cue.text), ['first speaker', 'second speaker', 'after silence']);
});

test('equal or invalid word offsets do not reverse or discard sentence text', async () => {
  const h = harness([event(10, 4, [
    { utf8: 'One.', tOffsetMs: 0 }, { utf8: ' Two.', tOffsetMs: 0 },
    { utf8: ' Three.', tOffsetMs: -500 }, { utf8: ' Four.' }
  ])]);
  const cues = await h.parse();
  assertOrdered(cues);
  assert.equal(cues.map(cue => cue.text).join(' '), 'One. Two. Three. Four.');
});

test('large punctuation-free events retain every word when emergency limits split the buffer', async () => {
  const text = Array.from({ length: 150 }, (_, i) => `word${i}`).join(' ');
  const h = harness([event(10, 50, text)]);
  const cues = await h.parse();
  assertOrdered(cues);
  assert.ok(cues.length > 3);
  assert.ok(cues.every(cue => cue.text.length <= 320));
  assert.equal(cues.map(cue => cue.text).join(' '), text);
});
