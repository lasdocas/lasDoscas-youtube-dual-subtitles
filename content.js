let isOrphaned = false;
let fullscreenSettingsIframe = null; 

// ==========================================
// 🚀 源语言状态与本地化资源
// ==========================================
let currentSourceLang = 'en';
let loadingMessageVisible = false;
const {
  loadingMessageDict,
  aiLoadingMessageDict,
  youtubeCaptionsDisabledMessageDict,
  hintMessageDict,
  autoTranslateSelectionMessageDict,
  copyUiText,
  liveAsrUiText,
  resolveLocalizedMessage
} = globalThis.lasDoscasMessages;

function getLoadingMessage() {
  const dictionary = currentSettings.aiEnabled ? aiLoadingMessageDict : loadingMessageDict;
  return resolveLocalizedMessage(dictionary, currentSettings.uiLang);
}

function getYouTubeCaptionsDisabledMessage() {
  return resolveLocalizedMessage(youtubeCaptionsDisabledMessageDict, currentSettings.uiLang);
}

function isSpaceDelimitedLang(langCode) {
  if (!langCode) return true;
  const prefix = langCode.toLowerCase().split('-')[0];
  return !['ja', 'zh', 'ko', 'th', 'lo', 'km', 'my'].includes(prefix);
}

function isRtlLanguage(lang) {
  return globalThis.LasDoscasShared.isRtlLanguage(lang);
}

function getHintMessage(targetLang) {
  return resolveLocalizedMessage(hintMessageDict, targetLang);
}

function getAutoTranslateSelectionMessage() {
  return resolveLocalizedMessage(autoTranslateSelectionMessageDict, currentSettings.uiLang);
}

function getLiveAsrUiText() {
  const language = String(currentSettings.uiLang || 'en').toLowerCase().split('-')[0];
  return liveAsrUiText[language] || liveAsrUiText.en;
}

function updateLiveAsrIndicator(wrapper = document.querySelector('.custom-subtitle-wrapper')) {
  if (!wrapper) return;
  const indicator = wrapper.querySelector('.lasdoscas-live-asr-indicator');
  if (!indicator) return;

  const text = getLiveAsrUiText();
  const label = indicator.querySelector('.lasdoscas-live-asr-label');
  const tooltip = indicator.querySelector('.lasdoscas-live-asr-tooltip');
  if (label) label.textContent = text.label;
  if (tooltip) tooltip.textContent = text.notice;
  indicator.setAttribute('aria-label', text.label);
  indicator.setAttribute('tabindex', liveAsrConfirmed ? '0' : '-1');
  indicator.setAttribute('aria-hidden', liveAsrConfirmed ? 'false' : 'true');
  wrapper.setAttribute('data-live-asr-confirmed', liveAsrConfirmed ? 'true' : 'false');
  wrapper.setAttribute('data-live-asr-notice-open', liveAsrNoticeOpen ? 'true' : 'false');
}

function setLiveAsrConfirmed(confirmed) {
  liveAsrConfirmed = Boolean(confirmed);
  if (!liveAsrConfirmed) {
    clearTimeout(liveAsrNoticeTimer);
    liveAsrNoticeTimer = null;
    liveAsrNoticeOpen = false;
  }
  updateLiveAsrIndicator();
}

function confirmLiveAsrFallback() {
  setLiveAsrConfirmed(true);
  const videoKey = getCurrentVideoId() || window.location.href;
  if (shownLiveAsrNoticeVideos.has(videoKey)) return;

  shownLiveAsrNoticeVideos.add(videoKey);
  liveAsrNoticeOpen = true;
  updateLiveAsrIndicator();
  clearTimeout(liveAsrNoticeTimer);
  liveAsrNoticeTimer = setTimeout(() => {
    liveAsrNoticeTimer = null;
    liveAsrNoticeOpen = false;
    updateLiveAsrIndicator();
  }, LIVE_ASR_NOTICE_DURATION_MS);
}

function dieQuietly() {
  if (isOrphaned) return;
  isOrphaned = true; 
  resetPlayerElementCache();
  document.body?.removeAttribute('data-yt-dual-sub-active');
  document.querySelector('.custom-subtitle-wrapper')?.remove();
  document.querySelectorAll('.lasdoscas-player-control:not([data-platform="x"])').forEach((el) => el.remove());
  playerPluginControl = null;
  playerPluginSwitch = null;
  
  if (observer) observer.disconnect();
  if (flexyObserver) flexyObserver.disconnect();
  if (playerResizeObserver) playerResizeObserver.disconnect();
  if (ccButtonObserver) ccButtonObserver.disconnect();
  if (containerMonitor) clearInterval(containerMonitor);
  if (playerControlMonitor) clearInterval(playerControlMonitor);
  clearTimeout(copyFeedbackTimer);
  setLiveAsrConfirmed(false);
  cancelTrackLoad();
  stopFileRenderer();
  resetLiveAsrBuffer();
  
  if (fullscreenSettingsIframe) {
    fullscreenSettingsIframe.remove();
    fullscreenSettingsIframe = null;
  }
  
  console.log("lasDocas: Detected that the extension has been reloaded; the old script has safely exited silently.");
}

function checkContext() {
  try {
    if (!chrome.runtime || !chrome.runtime.id) {
      dieQuietly();
      return false;
    }
    return true;
  } catch (e) {
    dieQuietly();
    return false;
  }
}

function safeGetRuntimeUrl(path) {
  if (isOrphaned || !checkContext()) return '';
  try {
    return chrome.runtime.getURL(path);
  } catch {
    dieQuietly();
    return '';
  }
}

function isYouTubeWatchPage() {
  return window.location.pathname === '/watch' && new URLSearchParams(window.location.search).has('v');
}

function getSmartDefaultLang() {
  return globalThis.LasDoscasShared.getSmartDefaultLang();
}

function getDefaultUiLang() {
  return globalThis.LasDoscasShared.getDefaultUiLang();
}


let lastText = "";
let lastMatchedSource = "";
let lastAiIndicatorSource = "";
let observer = null;
let flexyObserver = null;
let playerResizeObserver = null; 
let ccButtonObserver = null; 
let playerPluginControl = null;
let playerPluginSwitch = null;
let playerControlMonitor = null;
let isCCAvailable = false;
let isYouTubeCCEnabled = null;
let captionTrackAvailability = null;
let captionTrackAvailabilityVideoId = '';
let isSyncingPluginState = false;

let currentCaptionContainer = null;
let containerMonitor = null;
let cachedMoviePlayerElement = null;
let cachedVideoElement = null;

const TRACK_MODE = Object.freeze({
  UNKNOWN: 'UNKNOWN',
  WAITING_FOR_YOUTUBE_CAPTIONS: 'WAITING_FOR_YOUTUBE_CAPTIONS',
  DISCOVERING: 'DISCOVERING',
  YOUTUBE_AUTO_TRANSLATE: 'YOUTUBE_AUTO_TRANSLATE',
  FILE_WARMING: 'FILE_WARMING',
  FILE_READY: 'FILE_READY',
  LIVE_ASR: 'LIVE_ASR',
  NO_CAPTIONS: 'NO_CAPTIONS',
  RETRYABLE_ERROR: 'RETRYABLE_ERROR'
});

const PLAYER_BRIDGE_SOURCE = 'lasdoscas-player-bridge-v1';
const PLAYER_SNAPSHOT_TIMEOUT_MS = 1500;
const CAPTION_FETCH_TIMEOUT_MS = 8000;
const TRACK_RETRY_DELAYS_MS = [350, 900, 1800, 3200];
const AUTO_FILE_TRANSLATION_RETRY_MS = 2000;
const FILE_CUE_TRANSLATION_GRACE_MS = 240;
const YOUTUBE_TRANSLATION_WARMUP_MS = 300;
const INITIAL_TRANSLATION_LOOKAHEAD = 6;
const AUTO_TRANSLATION_LOOKAHEAD_SECONDS = 60;
const AUTO_TRANSLATION_WINDOW_MAX_CUES = 48;
const AUTO_TRANSLATION_WINDOW_CONCURRENCY = 4;
const AUTO_TRANSLATION_WINDOW_REFRESH_SECONDS = 5;
const AUTO_FILE_WARMUP_TIMEOUT_MS = 800;
const PRELOAD_BATCH_DELAY_MS = 80;
const STANDARD_TRANSLATION_BATCH_SIZE = 16;
// Keep roughly 50 nearby cues in one request while the serialized-size guard
// below caps unusually long subtitles.
const AI_TRANSLATION_BATCH_CUE_LIMIT = 24;
const AI_TRANSLATION_VISIBLE_BATCH_CUE_LIMIT = 4;
const AI_TRANSLATION_MIN_BATCH_CUES = 2;
const AI_TRANSLATION_FORCE_BATCH_CUES = 12;
const AI_TRANSLATION_MIN_BATCH_TEXT_WEIGHT = 240;
const AI_TRANSLATION_MAX_CHARS = 2400;
const AI_TRANSLATION_CONTEXT_CUE_LIMIT = 3;
const AI_TRANSLATION_LOOKAHEAD_SECONDS = 75;
const AI_BATCH_RETRY_CUE_LIMIT = 8;
const AI_TRANSLATION_RETRY_COOLDOWN_MS = 30 * 1000;
const AI_BATCH_PAYLOAD_PREFIX = 'LASDOSCAS_BATCH_V2\n';
const SUBTITLE_CACHE_VERSION = 3;
const SUBTITLE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SUBTITLE_CACHE_MAX_CUES = 2500;
const SUBTITLE_CACHE_SAVE_DEBOUNCE_MS = 1200;
const DOM_TRANSLATION_DEBOUNCE_MS = 80;
const LIVE_ASR_PREFETCH_MS = 120;
const LIVE_ASR_COMMIT_STABILITY_MS = 260;
const LIVE_ASR_NOTICE_DURATION_MS = 5000;
const ASR_STRUCTURAL_GAP_SECONDS = 1.6;
const ASR_EMERGENCY_MAX_DURATION_SECONDS = 30;
const ASR_EMERGENCY_MAX_CHARS = 320;
const ASR_EMERGENCY_MAX_COMPACT_CHARS = 128;
// Keep each timed display part near two readable subtitle lines. Downloaded
// ASR cues may remain longer for stability, but the renderer advances through
// smaller parts instead of painting the whole merged cue at once.
const DISPLAY_MAX_CHARS = 84;
const DISPLAY_MAX_COMPACT_CHARS = 32;
const DISPLAY_MAX_PARTS = 4;
const DISPLAY_MIN_WORDS_PER_PART = 3;
const DISPLAY_MIN_COMPACT_CHARS_PER_PART = 4;
const DISPLAY_MIN_PART_DURATION_SECONDS = 1.5;
const AUTO_FILE_RENDER_INTERVAL_MS = 50;
const FILE_RENDER_INTERVAL_MS = 50;
const COPY_FEEDBACK_DURATION_MS = 500;
const BASE_PLAYER_WIDTH_PX = 850;
const PLAYER_SCALE_EXPONENT = 0.5;
const MIN_PLAYER_SCALE = 0.75;
const MAX_PLAYER_SCALE = 1.4;
const MIN_MEASURABLE_PLAYER_WIDTH_PX = 200;
const FULLSCREEN_WRAPPER_WIDTH_RATIO = 0.8;

function calculatePlayerScale(playerWidth) {
  const normalizedWidth = Number(playerWidth);
  if (!Number.isFinite(normalizedWidth) || normalizedWidth <= 0) return MIN_PLAYER_SCALE;
  const baseRatio = normalizedWidth / BASE_PLAYER_WIDTH_PX;
  const scale = Math.pow(baseRatio, PLAYER_SCALE_EXPONENT);
  return Math.max(MIN_PLAYER_SCALE, Math.min(scale, MAX_PLAYER_SCALE));
}

let trackMode = TRACK_MODE.UNKNOWN;
let isAutoGenerated = false;
let liveAsrConfirmed = false;
let liveAsrNoticeOpen = false;
let liveAsrNoticeTimer = null;
const shownLiveAsrNoticeVideos = new Set();
const allowedAsrVideos = new Set();
const dismissedManualSuggestionVideos = new Set();
const manualTrackSeenVideos = new Set();
let activeTrackBannerState = null;
let autoTranslateRecommendedTrack = null;
let lastLoadedSubtitleSnapshot = { videoId: '', entries: [] };
let liveFallbackExportCues = [];
let fullTrackAiRunId = 0;
let isFullTrackAiRunning = false;
let activeFullTrackAiSessionId = '';
let exportAllowedAiProviders = null;

function collectTrackAiProviders(fallbackProvider = '') {
  const found = new Set();
  for (const src of translationSources.values()) {
    const normalized = String(src || '').trim().toLowerCase();
    if (normalized && isAiTranslationSource(normalized)) found.add(normalized);
  }
  if (!found.size && fallbackProvider) {
    found.add(String(fallbackProvider).trim().toLowerCase());
  }
  return Array.from(found);
}

function getExportAllowedAiProviders() {
  if (Array.isArray(exportAllowedAiProviders) && exportAllowedAiProviders.length) {
    return exportAllowedAiProviders;
  }
  const current = String(currentSettings.aiProvider || 'gemini').trim().toLowerCase();
  return current ? [current] : [];
}

function refreshExportMenuIfOpen() {
  const wrapper = document.querySelector('.custom-subtitle-wrapper');
  if (wrapper && typeof wrapper.__lasDoscasRefreshExportMenu === 'function') {
    wrapper.__lasDoscasRefreshExportMenu();
  }
}

function stopFullTrackAiTranslation() {
  fullTrackAiRunId += 1;
  const oldSessionId = activeFullTrackAiSessionId;
  activeFullTrackAiSessionId = '';
  if (oldSessionId) {
    try {
      chrome.runtime.sendMessage({ action: 'cancel_ai_requests', aiSessionId: oldSessionId }, () => {
        void chrome.runtime.lastError;
      });
    } catch { /* ignore */ }
  }
  if (isFullTrackAiRunning) {
    isFullTrackAiRunning = false;
    refreshExportMenuIfOpen();
  }
}

async function startFullTrackAiTranslation() {
  if (isFullTrackAiRunning) {
    stopFullTrackAiTranslation();
    return;
  }
  if (isOrphaned || !currentSettings.enabled || !currentSettings.aiEnabled || !Array.isArray(preloadedSentencesList) || !preloadedSentencesList.length) {
    return;
  }
  const runId = ++fullTrackAiRunId;
  const generation = trackLoadGeneration;
  const targetProvider = String(currentSettings.aiProvider || 'gemini').toLowerCase();
  const fullTrackSessionId = `fulltrack-${Date.now()}-${runId}`;
  activeFullTrackAiSessionId = fullTrackSessionId;
  isFullTrackAiRunning = true;
  refreshExportMenuIfOpen();

  let consecutiveFailures = 0;
  const cueAttempts = new Map();
  try {
    while (
      runId === fullTrackAiRunId &&
      generation === trackLoadGeneration &&
      !isOrphaned &&
      currentSettings.enabled &&
      currentSettings.aiEnabled &&
      String(currentSettings.aiProvider || 'gemini').toLowerCase() === targetProvider
    ) {
      const pendingTexts = [];
      const seen = new Set();
      let firstCueIdx = -1;
      for (let i = 0; i < preloadedSentencesList.length; i += 1) {
        const text = String(preloadedSentencesList[i]?.text || '').trim();
        if (!text || seen.has(text)) continue;
        seen.add(text);
        if ((cueAttempts.get(text) || 0) >= 2) continue;
        const existingSrc = String(translationSources.get(text) || '').toLowerCase();
        const allowedSet = new Set(getExportAllowedAiProviders());
        if ((existingSrc === targetProvider || allowedSet.has(existingSrc)) && preloadedTranslations.get(text)) continue;
        if (firstCueIdx < 0) firstCueIdx = i;
        const candidate = [...pendingTexts, text];
        const contextTexts = firstCueIdx > 0
          ? Array.from(new Set(
              preloadedSentencesList
                .slice(Math.max(0, firstCueIdx - AI_TRANSLATION_CONTEXT_CUE_LIMIT), firstCueIdx)
                .map((cue) => cue.text)
                .filter(Boolean)
            ))
          : [];
        if (
          pendingTexts.length > 0 &&
          (candidate.length > AI_TRANSLATION_BATCH_CUE_LIMIT ||
            buildAiBatchPayload(candidate, contextTexts).length > AI_TRANSLATION_MAX_CHARS)
        ) {
          break;
        }
        pendingTexts.push(text);
        if (pendingTexts.length >= AI_TRANSLATION_BATCH_CUE_LIMIT) break;
      }

      if (!pendingTexts.length) break;

      const contextTexts = firstCueIdx > 0
        ? Array.from(new Set(
            preloadedSentencesList
              .slice(Math.max(0, firstCueIdx - AI_TRANSLATION_CONTEXT_CUE_LIMIT), firstCueIdx)
              .map((cue) => cue.text)
              .filter(Boolean)
          ))
        : [];

      const result = await requestAiTranslation(
        buildAiBatchPayload(pendingTexts, contextTexts),
        currentSettings.lang,
        'prefetch',
        true,
        {
          bypassPlaybackGuard: true,
          aiSessionId: fullTrackSessionId,
          provider: targetProvider,
          requestKind: 'subtitle_fulltrack'
        }
      ).catch((error) => ({ text: '', source: '', error: error?.message || 'request_failed' }));

      if (runId !== fullTrackAiRunId || generation !== trackLoadGeneration) break;

      if (!result?.text || !isAiTranslationSource(result.source)) {
        consecutiveFailures += 1;
        if (consecutiveFailures >= 3) break;
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }

      const translations = parseAiBatchResponse(result.text, pendingTexts);
      let appliedCount = 0;
      pendingTexts.forEach((sourceText, index) => {
        const translated = translations.get(index);
        if (translated && !isSuspiciouslyOversizedTranslation(sourceText, translated)) {
          if (applyAiTranslation(sourceText, { text: translated, source: result.source, cached: false }, generation)) {
            appliedCount += 1;
            return;
          }
        }
        cueAttempts.set(sourceText, (cueAttempts.get(sourceText) || 0) + 1);
      });

      if (appliedCount > 0) {
        consecutiveFailures = 0;
        refreshExportMenuIfOpen();
      } else {
        consecutiveFailures += 1;
        if (consecutiveFailures >= 3) break;
      }
    }
  } finally {
    if (runId === fullTrackAiRunId) {
      activeFullTrackAiSessionId = '';
      isFullTrackAiRunning = false;
      refreshExportMenuIfOpen();
    }
  }
}

function getTrackBannerTextMap() {
  const language = String(currentSettings.uiLang || 'en').toLowerCase().split('-')[0];
  const dicts = {
    zh: {
      manualPrefix: '检测到人工字幕 ',
      manualSuffixAiPaused: '，AI 翻译已暂停',
      autoTranslateInlinePrefix: '检测到 YouTube 自动翻译',
      autoTranslateInlineTo: '至',
      ccOffText: 'YouTube 字幕已关闭',
      enableCcBtn: '打开',
      aiProviderChangedText: '已切换 AI 服务商，重新翻译？',
      yesBtn: '是',
      noBtn: '否',
      switchBtn: '切换',
      cancelBtn: '取消',
      switching: '切换中...',
      closeLabel: '关闭提示'
    },
    es: {
      manualPrefix: 'Subtítulos manuales disponibles ',
      manualSuffixAiPaused: '; IA en pausa',
      autoTranslateInlinePrefix: 'Traducción automática de YouTube',
      autoTranslateInlineTo: 'a',
      ccOffText: 'Subtítulos de YouTube desactivados',
      enableCcBtn: 'Activar',
      aiProviderChangedText: 'Proveedor de IA cambiado. ¿Retraducir?',
      yesBtn: 'Sí',
      noBtn: 'No',
      switchBtn: 'Cambiar',
      cancelBtn: 'Cancelar',
      switching: 'Cambiando...',
      closeLabel: 'Cerrar'
    },
    en: {
      manualPrefix: 'Manual captions available ',
      manualSuffixAiPaused: '; AI paused',
      autoTranslateInlinePrefix: 'YouTube auto-translate active',
      autoTranslateInlineTo: 'to',
      ccOffText: 'YouTube captions are off',
      enableCcBtn: 'Turn on',
      aiProviderChangedText: 'AI provider changed. Retranslate?',
      yesBtn: 'Yes',
      noBtn: 'No',
      switchBtn: 'Switch',
      cancelBtn: 'Cancel',
      switching: 'Switching...',
      closeLabel: 'Dismiss'
    }
  };
  return dicts[language] || dicts.en;
}

function formatTrackDisplayLabel(track) {
  const raw = String(track?.name || track?.languageCode || '').trim() || 'CC';
  const isAsr = track?.kind === 'asr' || String(track?.vssId || '').startsWith('a.');
  if (isAsr && !/auto|自动|generad/i.test(raw)) {
    return `${raw} (Auto-generated)`;
  }
  return raw;
}

function clearInlineStatus(wrapper = document.querySelector('.custom-subtitle-wrapper')) {
  if (!wrapper) return;
  wrapper.removeAttribute('data-inline-status');
  const statusNode = wrapper.querySelector('.lasdoscas-inline-status');
  if (statusNode) {
    statusNode.hidden = true;
    statusNode.textContent = '';
  }
}

function renderInlineStatus(wrapper, mode) {
  if (!wrapper) return;
  let statusNode = wrapper.querySelector('.lasdoscas-inline-status');
  if (!statusNode) {
    statusNode = document.createElement('div');
    statusNode.className = 'lasdoscas-inline-status';
    const transNode = wrapper.querySelector('.custom-translated-text');
    if (transNode && transNode.parentNode === wrapper) {
      transNode.insertAdjacentElement('afterend', statusNode);
    } else {
      wrapper.appendChild(statusNode);
    }
  }

  const copy = getTrackBannerTextMap();
  statusNode.hidden = false;
  statusNode.textContent = '';
  wrapper.setAttribute('data-inline-status', 'true');

  if (mode === 'cc-off') {
    const msgSpan = document.createElement('span');
    msgSpan.className = 'lasdoscas-inline-status-text';
    msgSpan.textContent = copy.ccOffText;

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'lasdoscas-track-banner-btn is-primary';
    openBtn.textContent = copy.enableCcBtn;
    openBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const ccBtn = document.querySelector('.ytp-subtitles-button');
      if (ccBtn && ccBtn.getAttribute('aria-pressed') !== 'true') {
        ccBtn.click();
      }
      isYouTubeCCEnabled = true;
      openBtn.disabled = true;
      setTimeout(() => {
        if (!isOrphaned && currentSettings.enabled && isYouTubeWatchPage()) {
          beginTrackLoad('one-click enable YouTube CC');
        }
      }, 150);
    });

    statusNode.append(msgSpan, openBtn);
    return;
  }

  if (mode === 'auto-translate') {
    const targetTrack = autoTranslateRecommendedTrack;
    if (!targetTrack) {
      const fallbackSpan = document.createElement('span');
      fallbackSpan.className = 'lasdoscas-inline-status-text';
      fallbackSpan.textContent = getAutoTranslateSelectionMessage();
      statusNode.appendChild(fallbackSpan);
      return;
    }

    const prefixSpan = document.createElement('span');
    prefixSpan.className = 'lasdoscas-inline-status-text';
    prefixSpan.textContent = copy.autoTranslateInlinePrefix;

    const switchBtn = document.createElement('button');
    switchBtn.type = 'button';
    switchBtn.className = 'lasdoscas-track-banner-btn is-primary';
    switchBtn.textContent = copy.switchBtn;
    switchBtn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (switchBtn.disabled) return;
      switchBtn.disabled = true;
      switchBtn.textContent = copy.switching;
      const result = await requestSwitchCaptionTrack(targetTrack);
      if (result?.ok) {
        autoTranslateRecommendedTrack = null;
        clearInlineStatus(wrapper);
        beginTrackLoad('one-click caption track switch');
      } else {
        switchBtn.disabled = false;
        switchBtn.textContent = copy.switchBtn;
      }
    });

    const toSpan = document.createElement('span');
    toSpan.className = 'lasdoscas-inline-status-text';
    toSpan.textContent = copy.autoTranslateInlineTo;

    const langStrong = document.createElement('strong');
    langStrong.className = 'lasdoscas-track-banner-lang';
    langStrong.textContent = formatTrackDisplayLabel(targetTrack);

    statusNode.append(prefixSpan, switchBtn, toSpan, langStrong);
  }
}

function isAiPausedForManualTrackChoice() {
  if (!activeTrackBannerState || activeTrackBannerState.mode !== 'manual-suggest' || !activeTrackBannerState.aiPaused) {
    return false;
  }
  const currentVid = getCurrentVideoId() || '';
  if (!activeTrackBannerState.videoId || activeTrackBannerState.videoId !== currentVid) return false;
  return !allowedAsrVideos.has(activeTrackBannerState.videoId);
}

function setTrackBanner(nextState) {
  activeTrackBannerState = nextState || null;
  updateTrackBanner();
}

function clearTrackBanner() {
  if (!activeTrackBannerState) return;
  activeTrackBannerState = null;
  updateTrackBanner();
}

function updateTrackBanner(wrapper = document.querySelector('.custom-subtitle-wrapper')) {
  if (!wrapper) return;
  let banner = wrapper.querySelector('.lasdoscas-track-banner');
  const currentVid = getCurrentVideoId() || '';
  const state = activeTrackBannerState;

  if (!state || (!state.track && state.mode !== 'ai-provider-changed') || (state.videoId && currentVid && state.videoId !== currentVid)) {
    if (banner) {
      banner.hidden = true;
      banner.textContent = '';
    }
    wrapper.removeAttribute('data-track-banner-open');
    return;
  }

  if (!banner) {
    banner = document.createElement('div');
    banner.className = 'lasdoscas-track-banner';
    banner.setAttribute('role', 'region');
    wrapper.appendChild(banner);
  }

  const copy = getTrackBannerTextMap();
  banner.hidden = false;
  banner.textContent = '';
  wrapper.setAttribute('data-track-banner-open', 'true');

  if (state.mode === 'ai-provider-changed') {
    const textEl = document.createElement('span');
    textEl.className = 'lasdoscas-track-banner-text';
    textEl.textContent = copy.aiProviderChangedText;
    banner.appendChild(textEl);

    const actionsEl = document.createElement('div');
    actionsEl.className = 'lasdoscas-track-banner-actions';

    const yesBtn = document.createElement('button');
    yesBtn.type = 'button';
    yesBtn.className = 'lasdoscas-track-banner-btn is-primary';
    yesBtn.textContent = copy.yesBtn;
    yesBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      activeTrackBannerState = null;
      exportAllowedAiProviders = null;
      updateTrackBanner(wrapper);
      const cacheKey = getSubtitleCacheKey();
      if (cacheKey) {
        try { chrome.storage.local.remove(cacheKey); } catch { /* ignore */ }
      }
      lastText = '';
      lastMatchedSource = '';
      lastAiIndicatorSource = '';
      preloadedTranslations.clear();
      translationSources.clear();
      aiTranslationOrigins.clear();
      settledAiTranslations.clear();
      failedAiTranslations.clear();
      aiTranslationAttempts.clear();
      resetAiTranslationScheduling();
      aiTranslationStates.clear();
      setWrapperAiDisplayState(wrapper, currentSettings.aiEnabled ? 'standby' : 'off');
      refreshExportMenuIfOpen();
      beginTrackLoad('retranslate with new AI provider');
    });

    const noBtn = document.createElement('button');
    noBtn.type = 'button';
    noBtn.className = 'lasdoscas-track-banner-btn is-secondary';
    noBtn.textContent = copy.noBtn;
    noBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      activeTrackBannerState = null;
      const nextProvider = String(currentSettings.aiProvider || 'gemini').trim().toLowerCase();
      const keptProviders = Array.isArray(exportAllowedAiProviders) && exportAllowedAiProviders.length
        ? exportAllowedAiProviders
        : collectTrackAiProviders(nextProvider);
      exportAllowedAiProviders = Array.from(new Set([...keptProviders, nextProvider].filter(Boolean)));
      updateTrackBanner(wrapper);
      refreshExportMenuIfOpen();
      if (canRunAiPlayback()) {
        if (trackMode === TRACK_MODE.FILE_READY) {
          void startInitialFileAiWarmup(trackLoadGeneration);
          renderFileCue();
        } else {
          flushRealtimeAiBatch();
        }
      }
    });

    actionsEl.append(yesBtn, noBtn);
    banner.appendChild(actionsEl);
    return;
  }

  const label = formatTrackDisplayLabel(state.track);

  const textEl = document.createElement('span');
  textEl.className = 'lasdoscas-track-banner-text';
  const langStrong = document.createElement('strong');
  langStrong.className = 'lasdoscas-track-banner-lang';
  langStrong.textContent = label;
  if (state.mode === 'auto-translate') {
    textEl.append(document.createTextNode(copy.autoTranslatePrefix), langStrong);
  } else {
    textEl.append(document.createTextNode(copy.manualPrefix), langStrong);
    if (state.aiPaused) {
      textEl.append(document.createTextNode(copy.manualSuffixAiPaused));
    }
  }
  banner.appendChild(textEl);

  const actionsEl = document.createElement('div');
  actionsEl.className = 'lasdoscas-track-banner-actions';

  const primaryBtn = document.createElement('button');
  primaryBtn.type = 'button';
  primaryBtn.className = 'lasdoscas-track-banner-btn is-primary';
  primaryBtn.disabled = Boolean(state.switching);
  primaryBtn.textContent = state.switching ? copy.switching : copy.switchBtn;
  primaryBtn.addEventListener('click', async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!activeTrackBannerState || activeTrackBannerState.switching) return;
    const targetTrack = activeTrackBannerState.track;
    activeTrackBannerState = { ...activeTrackBannerState, switching: true };
    updateTrackBanner(wrapper);
    const result = await requestSwitchCaptionTrack(targetTrack);
    if (result?.ok) {
      activeTrackBannerState = null;
      updateTrackBanner(wrapper);
      beginTrackLoad('one-click caption track switch');
    } else if (activeTrackBannerState) {
      activeTrackBannerState = { ...activeTrackBannerState, switching: false };
      updateTrackBanner(wrapper);
    }
  });
  actionsEl.appendChild(primaryBtn);

  if (state.mode === 'manual-suggest' && state.aiPaused) {
    const keepBtn = document.createElement('button');
    keepBtn.type = 'button';
    keepBtn.className = 'lasdoscas-track-banner-btn is-secondary';
    keepBtn.disabled = Boolean(state.switching);
    keepBtn.textContent = copy.cancelBtn;
    keepBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const vid = state.videoId || getCurrentVideoId() || '';
      if (vid) {
        allowedAsrVideos.add(vid);
        dismissedManualSuggestionVideos.add(vid);
      }
      activeTrackBannerState = null;
      updateTrackBanner(wrapper);
      if (canRunAiPlayback()) {
        if (trackMode === TRACK_MODE.FILE_READY) {
          void startInitialFileAiWarmup(trackLoadGeneration);
          pendingFileCueIndex = -1;
          renderedFileCueIndex = -1;
          renderFileCue();
        } else {
          flushRealtimeAiBatch();
        }
      }
    });
    actionsEl.appendChild(keepBtn);
  } else if (state.mode === 'manual-suggest') {
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'lasdoscas-track-banner-close';
    closeBtn.setAttribute('aria-label', copy.closeLabel);
    closeBtn.title = copy.closeLabel;
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const vid = state.videoId || getCurrentVideoId() || '';
      if (vid) dismissedManualSuggestionVideos.add(vid);
      activeTrackBannerState = null;
      updateTrackBanner(wrapper);
    });
    actionsEl.appendChild(closeBtn);
  }

  banner.appendChild(actionsEl);
}
let currentTrackKey = '';
let trackLoadGeneration = 0;
let trackAbortController = null;
let trackRetryTimer = null;
let fileRendererTimer = null;
let fileCueTranslationRetryTimer = null;
let fileCueTranslationGraceTimer = null;
let currentCueIndex = -1;
let pendingFileCueIndex = -1;
let renderedFileCueIndex = -1;
let renderedFileCuePartIndex = -1;
let visibleFileAiWindowAnchorCueIndex = -1;
let autoTranslationWindowSequence = 0;
let autoTranslationWindowAnchor = -1;
let autoTranslationAiAnchorCueIndex = -1;
let bridgeRequestSequence = 0;
const bridgeRequests = new Map();
const inflightTranslations = new Map();
const inflightAiTranslations = new Map();
const pendingRealtimeAiTranslations = new Map();
const settledAiTranslations = new Set();
const failedAiTranslations = new Map();
const aiTranslationAttempts = new Map();
const AI_MAX_ATTEMPTS_PER_CUE = 2;
let aiPlaybackSequence = 0;
let aiPlaybackSession = `${Date.now()}-0`;
const queuedAiTranslations = new Set();
const aiTranslationStates = new Map();
const aiTranslationOrigins = new Map();
// Green means AI has successfully participated in this track. Keep it sticky
// so later network activity cannot make the indicator oscillate per cue.
let aiIndicatorSessionState = 'standby';
let aiIndicatorSessionOrigin = '';
let activeAiPrefetchJob = null;
let pendingAiPrefetchJob = null;
let activeVisibleAiJob = null;
let pendingVisibleAiJob = null;
let isShiftPressed = false;
let copyFeedbackTimer = null;
let currentVideoMetadata = { videoId: '', title: '', publishDate: '' };

let preloadedTranslations = new Map();
let translationSources = new Map();
function isAiTranslationSource(source) {
  return globalThis.LasDoscasShared.isAiTranslationSource(source);
}
function getNextAiIndicatorSessionState(currentState, requestedState) {
  if (currentState === 'enhanced' || requestedState === 'enhanced') return 'enhanced';
  return requestedState === 'processing' ? 'processing' : 'standby';
}
function getNextAiIndicatorSessionOrigin(currentOrigin, requestedOrigin) {
  if (currentOrigin === 'live' || requestedOrigin === 'live') return 'live';
  return requestedOrigin === 'cache' || currentOrigin === 'cache' ? 'cache' : '';
}
function getAiIndicatorTitle(state, origin) {
  const language = String(currentSettings.uiLang || 'en').toLowerCase().split('-')[0];
  const messages = {
    zh: {
      off: 'AI 增强已关闭，点击开启',
      standby: 'AI 增强已开启，当前处于待命状态；点击关闭',
      processing: '正在等待第一条 AI 增强结果；点击关闭',
      live: 'AI 已在本次播放中实时增强字幕；点击关闭',
      cache: '正在使用缓存的 AI 增强译文，本次播放未发起新的 API 请求；点击关闭',
      enhanced: 'AI 已增强当前字幕轨；点击关闭'
    },
    en: {
      off: 'AI enhancement is off; click to enable',
      standby: 'AI enhancement is enabled and standing by; click to disable',
      processing: 'Waiting for the first AI-enhanced result; click to disable',
      live: 'AI enhanced subtitles through a live request in this playback; click to disable',
      cache: 'Using cached AI-enhanced subtitles; no new API request was made in this playback; click to disable',
      enhanced: 'AI has enhanced this subtitle track; click to disable'
    },
    es: {
      off: 'La mejora con IA está desactivada; haz clic para activarla',
      standby: 'La mejora con IA está activada y en espera; haz clic para desactivarla',
      processing: 'Esperando el primer resultado mejorado por IA; haz clic para desactivarla',
      live: 'La IA mejoró los subtítulos mediante una solicitud en esta reproducción; haz clic para desactivarla',
      cache: 'Se usan subtítulos de IA en caché; no se hizo una nueva solicitud de API; haz clic para desactivarla',
      enhanced: 'La IA ha mejorado esta pista de subtítulos; haz clic para desactivarla'
    }
  };
  const dictionary = messages[language] || messages.en;
  if (state === 'enhanced') return dictionary[origin] || dictionary.enhanced;
  return dictionary[state] || dictionary.standby;
}
let aiToggleWriteInFlight = false;

function setWrapperAiDisplayState(wrapper, state) {
  if (!wrapper) return;
  const displayState = currentSettings.aiEnabled ? (state || 'standby') : 'off';
  wrapper.setAttribute('data-ai-state', displayState);
  const origin = displayState === 'enhanced' ? aiIndicatorSessionOrigin : '';
  if (origin) wrapper.setAttribute('data-ai-origin', origin);
  else wrapper.removeAttribute('data-ai-origin');
  const indicator = wrapper.querySelector('.lasdoscas-ai-indicator');
  if (!indicator) return;
  const statusText = getAiIndicatorTitle(displayState, origin);
  indicator.setAttribute('aria-pressed', String(currentSettings.aiEnabled));
  indicator.setAttribute('aria-label', statusText);
  const tooltip = indicator.querySelector('.lasdoscas-ai-tooltip');
  if (tooltip) tooltip.textContent = statusText;
  globalThis.LasDoscasShared?.syncAiStatusPopover?.(wrapper, {
    enabled: Boolean(currentSettings.aiEnabled),
    state: displayState,
    origin,
    uiLang: currentSettings.uiLang,
    busy: aiToggleWriteInFlight
  });
}
function setAiIndicatorSessionState(state, origin = '') {
  aiIndicatorSessionState = getNextAiIndicatorSessionState(aiIndicatorSessionState, state);
  if (aiIndicatorSessionState === 'enhanced') {
    aiIndicatorSessionOrigin = getNextAiIndicatorSessionOrigin(aiIndicatorSessionOrigin, origin);
  }
  const wrapper = document.querySelector('.custom-subtitle-wrapper');
  if (!wrapper || !currentSettings.aiEnabled) return;
  const displaySource = lastMatchedSource || lastAiIndicatorSource || lastText;
  const translationSource = translationSources.get(displaySource) || '';
  const displayState = getAiDisplayState(displaySource, translationSource) ||
    getIdleAiDisplayState(wrapper);
  setWrapperAiDisplayState(wrapper, displayState);
}
let isTransTemporarilyHidden = false;

function hasAnyAiTranslationInTrack() {
  for (const src of translationSources.values()) {
    if (isAiTranslationSource(src)) return true;
  }
  return false;
}

function hasSubtitlesForRetranslatePrompt() {
  const currentVid = getCurrentVideoId() || '';
  return hasAnyAiTranslationInTrack() ||
    (Array.isArray(preloadedSentencesList) && preloadedSentencesList.length > 0) ||
    preloadedTranslations.size > 0 ||
    Boolean(lastText) ||
    Boolean(currentVid && lastLoadedSubtitleSnapshot.videoId === currentVid && lastLoadedSubtitleSnapshot.entries.length > 0);
}

function getAiDisplayState(sourceText, translationSource = '') {
  if (!currentSettings.aiEnabled || !String(sourceText || '').trim()) return '';
  if (
    aiIndicatorSessionState === 'enhanced' ||
    isAiTranslationSource(translationSource) ||
    hasAnyAiTranslationInTrack()
  ) {
    aiIndicatorSessionState = 'enhanced';
    aiIndicatorSessionOrigin = getNextAiIndicatorSessionOrigin(
      aiIndicatorSessionOrigin,
      aiTranslationOrigins.get(sourceText) || 'cache'
    );
    return 'enhanced';
  }
  // A track-level provider request takes precedence over stale per-cue standby
  // state left by an earlier, undersized scheduling attempt.
  if (aiIndicatorSessionState === 'processing') return 'processing';
  return aiTranslationStates.get(sourceText) || aiIndicatorSessionState || 'standby';
}
function getIdleAiDisplayState(wrapper) {
  if (!currentSettings.aiEnabled || !wrapper) return '';
  return wrapper.getAttribute('data-layout-mode') === 'fullscreen'
    ? ''
    : aiIndicatorSessionState || 'standby';
}
function setAiTranslationState(sourceText, state) {
  if (!sourceText) return;
  if (state) aiTranslationStates.set(sourceText, state);
  else aiTranslationStates.delete(sourceText);

  if (trackMode === TRACK_MODE.FILE_READY && sourceText === lastMatchedSource) {
    renderFileCue();
    return;
  }
  if (sourceText !== lastText && sourceText !== lastAiIndicatorSource) return;
  const wrapper = document.querySelector('.custom-subtitle-wrapper');
  if (!wrapper) return;
  const translationSource = translationSources.get(sourceText) || '';
  const displayState = getAiDisplayState(sourceText, translationSource) || getIdleAiDisplayState(wrapper);
  setWrapperAiDisplayState(wrapper, displayState);
}
let preloadedSentencesList = [];
let subtitleCacheLoadPromise = null;
let subtitleCacheSaveTimer = null;

function getSubtitleCacheKey() {
  const videoId = String(currentVideoMetadata.videoId || getCurrentVideoId() || '').trim();
  const trackKey = String(currentTrackKey || '').trim();
  const language = String(currentSettings.lang || '').toLowerCase();
  const modeBucket = currentSettings.aiEnabled ? 'ai' : 'standard';
  const identity = trackKey;
  if (!videoId || !trackKey || !language) return '';
  // Keep storage keys compact even when YouTube's baseUrl is long.
  let hash = 5381;
  for (let index = 0; index < identity.length; index += 1) {
    hash = ((hash * 33) ^ identity.charCodeAt(index)) >>> 0;
  }
  return `lasdoscasSubtitleCache:${videoId}:${hash.toString(16)}:${language}:${modeBucket}`;
}

function loadSubtitleTranslationCache() {
  const cacheKey = getSubtitleCacheKey();
  if (!cacheKey) return Promise.resolve(false);
  subtitleCacheLoadPromise = new Promise((resolve) => {
    chrome.storage.local.get(cacheKey, (data) => {
      const entry = data?.[cacheKey];
      // Earlier caches may contain translations assembled from adjacent cues.
      if (!entry || entry.version !== SUBTITLE_CACHE_VERSION ||
          Number(entry.expiresAt) <= Date.now() || !entry.translations ||
          typeof entry.translations !== 'object') {
        resolve(false);
        return;
      }
      Object.entries(entry.translations).forEach(([source, translation]) => {
        if (source && typeof translation === 'string' && translation &&
            !isSuspiciouslyOversizedTranslation(source, translation)) {
          const translationSource = entry.sources?.[source] || 'standard';
          preloadedTranslations.set(source, translation);
          translationSources.set(source, translationSource);
          if (isAiTranslationSource(translationSource)) aiTranslationOrigins.set(source, 'cache');
          else aiTranslationOrigins.delete(source);
        }
      });
      resolve(true);
    });
  });
  return subtitleCacheLoadPromise;
}

function scheduleSubtitleTranslationCacheSave() {
  const cacheKey = getSubtitleCacheKey();
  if (!cacheKey || !preloadedTranslations.size) return;
  clearTimeout(subtitleCacheSaveTimer);
  subtitleCacheSaveTimer = setTimeout(() => {
    const translations = {};
    const sources = {};
    let count = 0;
    preloadedTranslations.forEach((translation, source) => {
      if (count >= SUBTITLE_CACHE_MAX_CUES || !source || !translation) return;
      translations[source] = translation;
      sources[source] = translationSources.get(source) || 'standard';
      count += 1;
    });
    chrome.storage.local.set({
      [cacheKey]: { version: SUBTITLE_CACHE_VERSION, expiresAt: Date.now() + SUBTITLE_CACHE_TTL_MS, translations, sources }
    });
  }, SUBTITLE_CACHE_SAVE_DEBOUNCE_MS);
}

let currentSettings = {
  enabled: false,
  learningToolsEnabled: false,
  showSrc: true,
  showTrans: true,
  lang: getSmartDefaultLang(), 
  font: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",  
  srcSize: '0.75',
  fsSrcSize: '1.15', 
  srcColor: '#63e6be',
  srcNormalBold: false,
  srcFsBold: true,
  transSize: '0.75',
  fsTransSize: '1.15',
  transColor: '#ffffff',
  transNormalBold: false,
  transFsBold: true,
  fsBgStyle: 'none',
  fsBgOpacity: '75',
  aiEnabled: false,
  aiProvider: 'gemini',
  aiConnections: {},
  aiFallback: true,
  uiLang: getDefaultUiLang()
};

const LAYOUT_SETTING_KEYS = new Set([
  'showSrc', 'showTrans', 'font',
  'srcSize', 'fsSrcSize', 'srcColor', 'srcNormalBold', 'srcFsBold',
  'transSize', 'fsTransSize', 'transColor', 'transNormalBold', 'transFsBold',
  'fsBgStyle', 'fsBgOpacity'
]);

function loadAndApplySettings() {
  if (!checkContext()) return;
  chrome.storage.local.get(Object.keys(currentSettings), (settings) => {
    if (isOrphaned) return;
    Object.assign(currentSettings, settings);
    syncPluginState();
  });
}

async function reloadTranslationsForCurrentTrack() {
  const generation = trackLoadGeneration;
  if (isOrphaned || !currentSettings.enabled || trackMode !== TRACK_MODE.FILE_READY || !preloadedSentencesList.length) {
    beginTrackLoad('settings changed');
    return;
  }

  stopFullTrackAiTranslation();
  exportAllowedAiProviders = null;
  inflightTranslations.clear();
  preloadedTranslations.clear();
  translationSources.clear();
  aiTranslationOrigins.clear();
  settledAiTranslations.clear();
  aiTranslationAttempts.clear();
  resetAiTranslationScheduling();
  aiTranslationStates.clear();
  lastText = '';
  lastMatchedSource = '';
  lastAiIndicatorSource = '';

  const wrapper = document.querySelector('.custom-subtitle-wrapper');
  if (wrapper) setWrapperAiDisplayState(wrapper, currentSettings.aiEnabled ? 'standby' : 'off');

  await loadSubtitleTranslationCache();
  if (generation !== trackLoadGeneration || isOrphaned || !currentSettings.enabled) return;

  if (isSameCaptionLanguage(currentSourceLang, currentSettings.lang)) {
    preloadedSentencesList.forEach((cue) => {
      if (cue.text && !isAiTranslationSource(translationSources.get(cue.text))) {
        preloadedTranslations.set(cue.text, cue.text);
        translationSources.set(cue.text, 'standard');
      }
    });
  }

  if (currentSettings.aiEnabled) {
    void startInitialFileAiWarmup(generation);
  }

  pendingFileCueIndex = -1;
  renderedFileCueIndex = -1;
  renderedFileCuePartIndex = -1;
  renderFileCue();
  refreshExportMenuIfOpen();

  if (isAutoGenerated) {
    warmAutoFileTranslations(generation).catch((error) => {
      if (generation === trackLoadGeneration) {
        console.info(`lasDoscas: AI 自动字幕预翻译未完成：${error.message}`);
      }
    });
  } else {
    preloadTranslations(generation);
  }
}

try {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (!checkContext() || isOrphaned) return;
    const isSessionArea = areaName === 'session';
    if (areaName && areaName !== 'local' && !isSessionArea) return;

    const prevAiProvider = String(currentSettings.aiProvider || 'gemini').trim().toLowerCase();
    const changedKeys = Object.keys(changes);
    const isYouTubeApiKeyChange = (key) => /^(?!x_).*ApiKey(?:BaseUrl)?$/.test(key);

    if (isSessionArea) {
      if (!currentSettings.enabled || !currentSettings.aiEnabled) return;
      if (!changedKeys.some(isYouTubeApiKeyChange)) return;
      const keyActuallyChanged = changedKeys.some(
        (key) => isYouTubeApiKeyChange(key) && changes[key].oldValue !== changes[key].newValue
      );
      if (!keyActuallyChanged) return;
      stopFullTrackAiTranslation();
      resetAiTranslationScheduling();
      failedAiTranslations.clear();
      aiTranslationAttempts.clear();
      if (canRunAiPlayback()) {
        if (trackMode === TRACK_MODE.FILE_READY) {
          void startInitialFileAiWarmup(trackLoadGeneration);
          renderFileCue();
        } else {
          flushRealtimeAiBatch();
        }
      }
      return;
    }

    for (const key of changedKeys) {
      if (Object.hasOwn(currentSettings, key)) {
        currentSettings[key] = changes[key].newValue;
      }
    }

    const enabledChanged = changedKeys.includes('enabled');
    const layoutChanged = changedKeys.some((key) => LAYOUT_SETTING_KEYS.has(key));
    if (enabledChanged) {
      syncPluginState();
    } else if (layoutChanged) {
      triggerLayoutUpdate();
    }
    if (changedKeys.includes('learningToolsEnabled') || changedKeys.includes('showTrans')) {
      const wrapper = document.querySelector('.custom-subtitle-wrapper');
      if (wrapper) {
        globalThis.LasDoscasShared.syncLearningToolsState(wrapper, {
          enabled: Boolean(currentSettings.learningToolsEnabled),
          uiLang: currentSettings.uiLang,
          showTrans: Boolean(currentSettings.showTrans),
          tempHidden: isTransTemporarilyHidden
        });
      }
    }
    if (changedKeys.includes('uiLang')) {
      updateCopyButtonLanguage();
      const wrapper = document.querySelector('.custom-subtitle-wrapper');
      if (wrapper) {
        setWrapperAiDisplayState(wrapper, wrapper.getAttribute('data-ai-state') || 'standby');
        updateLiveAsrIndicator(wrapper);
        updateTrackBanner(wrapper);
        globalThis.LasDoscasShared.syncLearningToolsState(wrapper, {
          enabled: Boolean(currentSettings.learningToolsEnabled),
          uiLang: currentSettings.uiLang,
          showTrans: Boolean(currentSettings.showTrans),
          tempHidden: isTransTemporarilyHidden
        });
      }
      if (loadingMessageVisible) {
        showLoadingMessage();
      } else if (trackMode === TRACK_MODE.YOUTUBE_AUTO_TRANSLATE) {
        showYouTubeAutoTranslateWarning();
      } else if (trackMode === TRACK_MODE.WAITING_FOR_YOUTUBE_CAPTIONS) {
        showYouTubeCaptionsDisabledMessage();
      }
    }

    // Turning off showTrans in Settings stops scheduling new AI batches without resetting the sticky AI indicator or aborting in-flight work.
    if (changes.showTrans && trackMode === TRACK_MODE.FILE_READY) {
      pendingFileCueIndex = -1;
      renderedFileCueIndex = -1;
      renderFileCue();
    }
    const didSettingChange = (key) => Boolean(changes[key]) && changes[key].oldValue !== changes[key].newValue;
    const trackReloadRequired = Boolean(didSettingChange('lang') || didSettingChange('enabled'));
    const aiModeChanged = Boolean(didSettingChange('aiEnabled') || didSettingChange('aiFallback'));
    const fullReloadChanged = trackReloadRequired || aiModeChanged;
    const aiProviderConfigChanged = Boolean(
      didSettingChange('aiProvider') ||
      changes.aiConnections ||
      changedKeys.some(isYouTubeApiKeyChange)
    );

    if (fullReloadChanged) {
      exportAllowedAiProviders = null;
      if (currentSettings.enabled) {
        if (!trackReloadRequired && trackMode === TRACK_MODE.FILE_READY && preloadedSentencesList.length > 0) {
          void reloadTranslationsForCurrentTrack();
        } else {
          lastText = "";
          lastMatchedSource = "";
          lastAiIndicatorSource = "";
          preloadedTranslations.clear();
          translationSources.clear();
          aiTranslationOrigins.clear();
          settledAiTranslations.clear();
          resetAiTranslationScheduling();
          aiTranslationStates.clear();
          const wrapper = document.querySelector('.custom-subtitle-wrapper');
          if (wrapper) setWrapperAiDisplayState(wrapper, currentSettings.aiEnabled ? 'standby' : 'off');
          beginTrackLoad('settings changed');
        }
      } else {
        lastText = "";
        lastMatchedSource = "";
        lastAiIndicatorSource = "";
        cancelTrackLoad();
        stopFileRenderer();
        resetLiveAsrBuffer();
      }
    } else if (aiProviderConfigChanged && currentSettings.enabled && currentSettings.aiEnabled) {
      stopFullTrackAiTranslation();
      resetAiTranslationScheduling();
      failedAiTranslations.clear();
      aiTranslationAttempts.clear();
      if (hasSubtitlesForRetranslatePrompt()) {
        if (!Array.isArray(exportAllowedAiProviders) || !exportAllowedAiProviders.length) {
          const existing = collectTrackAiProviders(prevAiProvider);
          exportAllowedAiProviders = existing.length ? existing : [prevAiProvider];
        }
        setTrackBanner({
          mode: 'ai-provider-changed',
          videoId: getCurrentVideoId() || ''
        });
        refreshExportMenuIfOpen();
      } else {
        exportAllowedAiProviders = null;
        if (canRunAiPlayback()) {
          if (trackMode === TRACK_MODE.FILE_READY) {
            void startInitialFileAiWarmup(trackLoadGeneration);
            renderFileCue();
          } else {
            flushRealtimeAiBatch();
          }
        }
      }
    }
  });
} catch (e) {
  dieQuietly();
}

function syncPluginState() {
  if (isOrphaned || isSyncingPluginState) return;
  isSyncingPluginState = true;

  try {
    initCCButtonObserver();
    const shouldRun = currentSettings.enabled && isCCAvailable && isYouTubeWatchPage();

    if (shouldRun) document.body.setAttribute('data-yt-dual-sub-active', 'true');
    else document.body.removeAttribute('data-yt-dual-sub-active');

    const wrapper = document.querySelector('.custom-subtitle-wrapper');
    if (!shouldRun) {
      loadingMessageVisible = false;
      setLiveAsrConfirmed(false);
      if (wrapper) wrapper.remove();
      if (flexyObserver) flexyObserver.disconnect();
      if (playerResizeObserver) playerResizeObserver.disconnect();

      if (observer) observer.disconnect();
      if (containerMonitor) clearInterval(containerMonitor);
      cancelTrackLoad();
      stopFileRenderer();
      resetLiveAsrBuffer();
      currentCaptionContainer = null;

      clearSubtitleContent();
      return;
    }

    triggerLayoutUpdate();
    startContainerMonitor();
    initLayoutObserver();
    initPlayerResizeObserver();
  } finally {
    isSyncingPluginState = false;
  }
}

function showLoadingMessage() {
  loadingMessageVisible = true;
  lastText = getLoadingMessage();
  lastMatchedSource = '';
  const wrapper = ensureSubtitleContainer();
  if (!wrapper) {
    setTimeout(() => {
      if (loadingMessageVisible && currentSettings.enabled && isCCAvailable && isYouTubeWatchPage() && !isOrphaned) {
        showLoadingMessage();
      }
    }, 150);
    return;
  }
  updateSubtitleContent('\u00A0', getSecondSubtitleStatusHtml(lastText), true);
  applyStylesToDOM();
}

function showYouTubeCaptionsDisabledMessage() {
  setLiveAsrConfirmed(false);
  clearTrackBanner();
  clearInlineStatus();
  cancelTrackLoad();
  stopFileRenderer();
  resetLiveAsrBuffer();
  hideLoadingMessage();
  trackMode = TRACK_MODE.WAITING_FOR_YOUTUBE_CAPTIONS;
  const message = getYouTubeCaptionsDisabledMessage();
  lastText = message;
  lastMatchedSource = '';
  const wrapper = ensureSubtitleContainer();
  if (!wrapper) {
    setTimeout(() => {
      if (trackMode === TRACK_MODE.WAITING_FOR_YOUTUBE_CAPTIONS && currentSettings.enabled &&
          isCCAvailable && isYouTubeWatchPage() && !isOrphaned) {
        showYouTubeCaptionsDisabledMessage();
      }
    }, 150);
    return;
  }
  updateSubtitleContent('\u00A0', '\u00A0', false);
  renderInlineStatus(wrapper, 'cc-off');
  applyStylesToDOM();
  updateWrapperVisibility();
}

function hideLoadingMessage() {
  const wasVisible = loadingMessageVisible;
  loadingMessageVisible = false;
  if (!wasVisible) return;

  // showLoadingMessage() writes the status into the subtitle DOM. Clearing
  // only the boolean leaves that old text visible until another cue renders.
  clearSubtitleContent();
  applyStylesToDOM();
}

function getLayoutMode() {
  const watchFlexy = document.querySelector('ytd-watch-flexy');
  const moviePlayer = getMoviePlayerElement();
  const isFs = document.fullscreenElement != null || 
               (watchFlexy && watchFlexy.hasAttribute('fullscreen')) || 
               (moviePlayer && moviePlayer.classList.contains('ytp-fullscreen'));
  if (isFs) return 'fullscreen';
  if (watchFlexy && watchFlexy.hasAttribute('theater')) return 'theater';
  return 'default';
}

function getCopyUiText() {
  return copyUiText[currentSettings.uiLang] || copyUiText.en;
}

function getCurrentVideoId() {
  return new URLSearchParams(window.location.search).get('v') || '';
}

function cachePlayerSnapshotMetadata(snapshot) {
  const currentVideoId = getCurrentVideoId();
  if (!snapshot?.videoId || snapshot.videoId !== currentVideoId) return;

  const isSameVideo = currentVideoMetadata.videoId === snapshot.videoId;
  currentVideoMetadata = {
    videoId: snapshot.videoId,
    title: snapshot.videoTitle || (isSameVideo ? currentVideoMetadata.title : ''),
    publishDate: snapshot.publishDate || (isSameVideo ? currentVideoMetadata.publishDate : '')
  };
}

function resetCurrentVideoMetadata() {
  currentVideoMetadata = { videoId: getCurrentVideoId(), title: '', publishDate: '' };
}

function resetPlayerElementCache() {
  cachedMoviePlayerElement = null;
  cachedVideoElement = null;
}

function getMoviePlayerElement() {
  if (!cachedMoviePlayerElement?.isConnected) {
    cachedMoviePlayerElement = document.querySelector('#movie_player');
    cachedVideoElement = null;
  }
  return cachedMoviePlayerElement;
}

function getPlayerVideoElement() {
  const moviePlayer = getMoviePlayerElement();
  if (!moviePlayer) return null;

  const cachedVideoIsCurrent = cachedVideoElement?.isConnected &&
    cachedVideoElement.closest('#movie_player') === moviePlayer;
  if (!cachedVideoIsCurrent) {
    cachedVideoElement =
      moviePlayer.querySelector('video.html5-main-video') ||
      moviePlayer.querySelector('video');
  }
  return cachedVideoElement;
}

function getVisibleVideoTitle() {
  const selectors = [
    'ytd-watch-metadata h1 yt-formatted-string',
    'ytd-watch-metadata h1',
    '#above-the-fold #title h1 yt-formatted-string'
  ];

  for (const selector of selectors) {
    for (const titleNode of document.querySelectorAll(selector)) {
      const rect = titleNode.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const title = (titleNode.textContent || '').trim();
      if (title) return title;
    }
  }
  return '';
}

function getDateOnly(value) {
  const date = String(value || '').trim();
  const isoDate = date.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  return isoDate || date;
}

function getCurrentVideoMetadata() {
  const videoId = getCurrentVideoId();
  const cached = currentVideoMetadata.videoId === videoId ? currentVideoMetadata : null;
  const visibleTitle = getVisibleVideoTitle();
  const metaTitle = document.querySelector('meta[name="title"], meta[property="og:title"]')?.content || '';
  const documentTitle = document.title.replace(/\s*-\s*YouTube\s*$/, '').trim();
  const metaDate = document.querySelector(
    'meta[itemprop="datePublished"], meta[itemprop="uploadDate"]'
  )?.content || '';

  return {
    videoId,
    title: visibleTitle || metaTitle || cached?.title || documentTitle,
    publishDate: getDateOnly(cached?.publishDate || metaDate)
  };
}

function getCurrentSourceSubtitle(wrapper = document.querySelector('.custom-subtitle-wrapper')) {
  const text = wrapper?.querySelector('.custom-source-text')?.textContent || '';
  return text.replace(/\u00a0/g, ' ').trim();
}

function formatPlaybackTimestamp(seconds) {
  return globalThis.LasDoscasShared.formatPlaybackTimestamp(seconds);
}

function buildTimestampedSubtitle(sourceSubtitle) {
  const video = getPlayerVideoElement();
  return `[${formatPlaybackTimestamp(video?.currentTime)}]  ${sourceSubtitle}`;
}

function buildFullCopyText(sourceSubtitle) {
  const metadata = getCurrentVideoMetadata();
  const heading = metadata.title
    ? (metadata.publishDate ? `${metadata.title} (${metadata.publishDate})` : metadata.title)
    : '';
  const videoUrl = metadata.videoId
    ? `https://www.youtube.com/watch?v=${encodeURIComponent(metadata.videoId)}`
    : window.location.href;
  const timestampedSubtitle = buildTimestampedSubtitle(sourceSubtitle);

  const lines = [];
  if (heading) lines.push(heading);
  lines.push(videoUrl, '', timestampedSubtitle);
  return lines.join('\n');
}

async function writeTextToClipboard(text) {
  await globalThis.LasDoscasShared.writeTextToClipboard(text, { throwOnFailure: true });
}

function updateCopyButtonLanguage(wrapper = document.querySelector('.custom-subtitle-wrapper')) {
  const button = wrapper?.querySelector('.lasdoscas-copy-button');
  if (!button) return;

  const text = getCopyUiText();
  const isAvailable = wrapper.getAttribute('data-copy-available') === 'true';
  const lang = String(currentSettings.uiLang || 'en').toLowerCase().split('-')[0];
  const emptyLabel = lang === 'zh' ? '当前无字幕' : lang === 'es' ? 'Sin subtítulo ahora' : 'No caption right now';
  const modeLabel = button.getAttribute('data-copy-mode') === 'full' ? text.fullLabel : text.subtitleLabel;
  const label = button.classList.contains('is-copied') ? text.copied : (isAvailable ? modeLabel : emptyLabel);
  button.setAttribute('aria-label', label);
  button.setAttribute('title', label);
  button.setAttribute('aria-disabled', isAvailable ? 'false' : 'true');
}

function updateCopyButtonIcon(wrapper = document.querySelector('.custom-subtitle-wrapper')) {
  if (isOrphaned || !checkContext()) return;
  const button = wrapper?.querySelector('.lasdoscas-copy-button');
  const icon = button?.querySelector('.lasdoscas-copy-main-icon');
  if (!button || !icon || button.classList.contains('is-copied')) return;

  const useFullCopy = isShiftPressed;
  const iconUrl = safeGetRuntimeUrl(useFullCopy ? 'copyfull48.svg' : 'copy48.svg');
  if (!iconUrl) return;
  icon.src = iconUrl;
  button.setAttribute('data-copy-mode', useFullCopy ? 'full' : 'subtitle');
  updateCopyButtonLanguage(wrapper);
}

function updateCopyAvailability(wrapper = document.querySelector('.custom-subtitle-wrapper')) {
  if (!wrapper) return;
  const isAvailable = !loadingMessageVisible && Boolean(getCurrentSourceSubtitle(wrapper));
  const button = wrapper.querySelector('.lasdoscas-copy-button');
  wrapper.setAttribute('data-copy-available', isAvailable ? 'true' : 'false');
  if (button) {
    button.tabIndex = isAvailable ? 0 : -1;
    updateCopyButtonLanguage(wrapper);
  }
}

function showCopySuccess(button) {
  clearTimeout(copyFeedbackTimer);
  button.classList.add('is-copied');
  button.setAttribute('aria-label', getCopyUiText().copied);
  copyFeedbackTimer = setTimeout(() => {
    button.classList.remove('is-copied');
    updateCopyButtonLanguage(button.closest('.custom-subtitle-wrapper'));
    updateCopyButtonIcon(button.closest('.custom-subtitle-wrapper'));
  }, COPY_FEEDBACK_DURATION_MS);
}

function showCopyFailure(button) {
  button.setAttribute('aria-label', getCopyUiText().failed);
  button.classList.remove('is-copy-error');
  void button.offsetWidth;
  button.classList.add('is-copy-error');
  setTimeout(() => {
    button.classList.remove('is-copy-error');
    updateCopyButtonLanguage(button.closest('.custom-subtitle-wrapper'));
  }, COPY_FEEDBACK_DURATION_MS);
}

async function copyCurrentSubtitle(event) {
  if (!checkContext() || isOrphaned) return;
  const button = event.currentTarget;
  const wrapper = button.closest('.custom-subtitle-wrapper');
  const sourceSubtitle = getCurrentSourceSubtitle(wrapper);
  if (!sourceSubtitle) return;

  const copyFullDetails = Boolean(event.shiftKey || isShiftPressed);
  const copyText = copyFullDetails
    ? buildFullCopyText(sourceSubtitle)
    : sourceSubtitle;
  try {
    await writeTextToClipboard(copyText);
    showCopySuccess(button);
  } catch (error) {
    console.warn('lasDoscas: 无法写入剪贴板。', error);
    showCopyFailure(button);
  }
}

function bindCopyButton(wrapper) {
  const button = wrapper.querySelector('.lasdoscas-copy-button');
  if (!button) return;

  button.addEventListener('pointerdown', (event) => event.stopPropagation());
  button.addEventListener('dblclick', (event) => event.stopPropagation());
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    copyCurrentSubtitle(event);
  });
  wrapper.addEventListener('pointerenter', (event) => {
    isShiftPressed = Boolean(event.shiftKey);
    updateCopyButtonIcon(wrapper);
  });
  updateCopyButtonLanguage(wrapper);
  updateCopyButtonIcon(wrapper);
  updateCopyAvailability(wrapper);
}

function bindAiToggleButton(wrapper) {
  const button = wrapper.querySelector('.lasdoscas-ai-indicator');
  if (!button) return;

  globalThis.LasDoscasShared?.mountAiStatusPopover?.(wrapper, {
    onToggleAi: () => {
      if (aiToggleWriteInFlight) return;
      const previousValue = currentSettings.aiEnabled;
      const nextValue = !previousValue;
      currentSettings.aiEnabled = nextValue;
      aiToggleWriteInFlight = true;
      setWrapperAiDisplayState(wrapper, nextValue ? 'standby' : 'off');
      chrome.storage.local.set({ aiEnabled: nextValue }, () => {
        aiToggleWriteInFlight = false;
        if (!chrome.runtime.lastError) {
          setWrapperAiDisplayState(wrapper, nextValue ? aiIndicatorSessionState : 'off');
          return;
        }
        currentSettings.aiEnabled = previousValue;
        setWrapperAiDisplayState(wrapper, previousValue ? aiIndicatorSessionState : 'off');
        console.warn('lasDoscas: 无法更新 AI 增强开关。', chrome.runtime.lastError);
      });
    }
  });
}

document.addEventListener('keydown', (event) => {
  if (isOrphaned || event.key !== 'Shift' || isShiftPressed) return;
  isShiftPressed = true;
  updateCopyButtonIcon();
});

document.addEventListener('keyup', (event) => {
  if (isOrphaned || event.key !== 'Shift') return;
  isShiftPressed = false;
  updateCopyButtonIcon();
});

window.addEventListener('blur', () => {
  if (isOrphaned || !isShiftPressed) return;
  isShiftPressed = false;
  updateCopyButtonIcon();
});

function applyStylesToDOM() {
  if (isOrphaned) return;
  const wrapper = document.querySelector('.custom-subtitle-wrapper');
  if (!wrapper) return;

  const layoutMode = getLayoutMode();
  wrapper.setAttribute('data-layout-mode', layoutMode);
  const isFullscreen = (layoutMode === 'fullscreen');

  const sourceText = wrapper.querySelector('.custom-source-text');
  const transText = wrapper.querySelector('.custom-translated-text');

  let srcScale = parseFloat(isFullscreen ? currentSettings.fsSrcSize : currentSettings.srcSize);
  if (isNaN(srcScale)) srcScale = isFullscreen ? 1.15 : 0.75;
  
  let transScale = parseFloat(isFullscreen ? currentSettings.fsTransSize : currentSettings.transSize);
  if (isNaN(transScale)) transScale = isFullscreen ? 1.15 : 0.75;

  const needsAutoShadow = (isFullscreen && currentSettings.fsBgStyle === 'none');
  const autoShadowStyle = "0 2px 6px rgba(0,0,0,0.9), 0 0 2px rgba(0,0,0,1)";
  const autoStrokeStyle = "1.5px #0a192f"; 

  const isSrcBold = isFullscreen ? currentSettings.srcFsBold : currentSettings.srcNormalBold;
  const isTransBold = isFullscreen ? currentSettings.transFsBold : currentSettings.transNormalBold;
  const hasInlineStatus = wrapper.getAttribute('data-inline-status') === 'true';
  const forceStatusLayout = loadingMessageVisible ||
    trackMode === TRACK_MODE.WAITING_FOR_YOUTUBE_CAPTIONS ||
    trackMode === TRACK_MODE.YOUTUBE_AUTO_TRANSLATE;

  if (sourceText) {
    sourceText.style.setProperty('font-family', currentSettings.font, 'important');
    sourceText.style.setProperty('color', currentSettings.srcColor, 'important');
    sourceText.style.setProperty('font-weight', isSrcBold ? '800' : '400', 'important'); 
    sourceText.style.setProperty('--user-scale', srcScale, 'important');
    sourceText.style.setProperty(
      'display',
      hasInlineStatus ? 'none' : (currentSettings.showSrc || forceStatusLayout ? 'block' : 'none'),
      'important'
    );
    
    if (needsAutoShadow) {
      sourceText.style.setProperty('text-shadow', autoShadowStyle, 'important');
      sourceText.style.setProperty('-webkit-text-stroke', autoStrokeStyle, 'important');
      sourceText.style.setProperty('paint-order', 'stroke fill', 'important'); 
    } else {
      sourceText.style.setProperty('text-shadow', 'none', 'important');
      sourceText.style.setProperty('-webkit-text-stroke', '0px', 'important');
    }
  }

  if (transText) {
    transText.style.setProperty('font-family', currentSettings.font, 'important');
    transText.style.setProperty('color', currentSettings.transColor, 'important');
    transText.style.setProperty('font-weight', isTransBold ? '800' : '400', 'important'); 
    transText.style.setProperty('--user-scale', transScale, 'important');
    transText.style.setProperty(
      'display',
      hasInlineStatus ? 'none' : ((currentSettings.showTrans && !isTransTemporarilyHidden) || forceStatusLayout ? 'block' : 'none'),
      'important'
    );
    
    if (needsAutoShadow) {
      transText.style.setProperty('text-shadow', autoShadowStyle, 'important');
      transText.style.setProperty('-webkit-text-stroke', autoStrokeStyle, 'important');
      transText.style.setProperty('paint-order', 'stroke fill', 'important');
    } else {
      transText.style.setProperty('text-shadow', 'none', 'important');
      transText.style.setProperty('-webkit-text-stroke', '0px', 'important');
    }
  }

  wrapper.setAttribute('data-fs-bg-style', currentSettings.fsBgStyle);
  
  if (isFullscreen) {
    if (currentSettings.fsBgStyle === 'none') {
      wrapper.style.setProperty('background', 'transparent', 'important');
      wrapper.style.setProperty('box-shadow', 'none', 'important');
    } else {
      const opacityVal = (parseInt(currentSettings.fsBgOpacity, 10) || 75) / 100;
      wrapper.style.setProperty('background', `rgba(31, 31, 31, ${opacityVal})`, 'important');
      wrapper.style.setProperty('box-shadow', currentSettings.fsBgStyle === 'fit' ? '0 4px 15px rgba(0, 0, 0, 0.4)' : '0 10px 30px rgba(0, 0, 0, 0.6)', 'important');
    }
  } else {
    wrapper.style.setProperty('background', '#1f1f1f', 'important');
    wrapper.style.setProperty('box-shadow', '0 4px 15px rgba(0, 0, 0, 0.3)', 'important');
  }
}

function updateWrapperVisibility() {
  if (isOrphaned) return;
  const wrapper = document.querySelector('.custom-subtitle-wrapper');
  if (!wrapper) return;
  const canRenderWithoutCc = trackMode === TRACK_MODE.FILE_READY ||
    trackMode === TRACK_MODE.LIVE_ASR ||
    trackMode === TRACK_MODE.RETRYABLE_ERROR ||
    trackMode === TRACK_MODE.WAITING_FOR_YOUTUBE_CAPTIONS ||
    trackMode === TRACK_MODE.YOUTUBE_AUTO_TRANSLATE;
  const isFullscreen = wrapper.getAttribute('data-layout-mode') === 'fullscreen';
  const keepIdleBackground = !isFullscreen &&
    currentSettings.enabled &&
    isCCAvailable &&
    isYouTubeWatchPage();
  
  const isEmpty = !lastText && !lastMatchedSource && !liveAsrConfirmed;
  const bothHidden = !loadingMessageVisible &&
    !currentSettings.showSrc &&
    !currentSettings.showTrans &&
    !liveAsrConfirmed &&
    trackMode !== TRACK_MODE.WAITING_FOR_YOUTUBE_CAPTIONS &&
    trackMode !== TRACK_MODE.YOUTUBE_AUTO_TRANSLATE;

  if (!keepIdleBackground && (
      bothHidden ||
      (!loadingMessageVisible && isEmpty) ||
      (!canRenderWithoutCc && !lastText && !lastMatchedSource && !loadingMessageVisible)
    )) {
    wrapper.style.setProperty('display', 'none', 'important');
  } else {
    if (isFullscreen && (currentSettings.fsBgStyle === 'none' || currentSettings.fsBgStyle === 'fit') && isEmpty) {
      wrapper.style.setProperty('display', 'none', 'important');
    } else {
      wrapper.style.removeProperty('display');
    }
  }
}

function ensureSubtitleContainer() {
  if (isOrphaned || !currentSettings.enabled || !isCCAvailable) return null;
  
  const watchFlexy = document.querySelector('ytd-watch-flexy');
  const moviePlayer = getMoviePlayerElement();
  if (!watchFlexy || !moviePlayer) return null;

  const layoutMode = getLayoutMode();
  let wrapper = document.querySelector('.custom-subtitle-wrapper');
  
  if (!wrapper) {
    wrapper = document.createElement('div');
    wrapper.className = 'custom-subtitle-wrapper';
    wrapper.setAttribute('role', 'status');
    wrapper.setAttribute('aria-live', 'polite');
    wrapper.setAttribute('aria-atomic', 'true');

    wrapper.innerHTML = `
      <button type="button" class="lasdoscas-ai-indicator" aria-pressed="false">
        <img class="lasdoscas-ai-off-icon" alt="" src="${safeGetRuntimeUrl('ai_off.svg')}">
        <img class="lasdoscas-ai-loading-icon" alt="" src="${safeGetRuntimeUrl('ai_loading.svg')}">
        <img class="lasdoscas-ai-standby-icon" alt="" src="${safeGetRuntimeUrl('ai_standby.svg')}">
        <img class="lasdoscas-ai-ready-icon" alt="" src="${safeGetRuntimeUrl('ai.svg')}">
        <span class="lasdoscas-ai-tooltip" role="tooltip"></span>
      </button>
      <div class="lasdoscas-live-asr-indicator" role="status" tabindex="-1"
           aria-hidden="true" aria-describedby="lasdoscas-live-asr-tooltip">
        <span class="lasdoscas-live-asr-dot" aria-hidden="true"></span>
        <span class="lasdoscas-live-asr-label"></span>
        <span id="lasdoscas-live-asr-tooltip" class="lasdoscas-live-asr-tooltip" role="tooltip"></span>
      </div>
      <div class="custom-source-text" dir="auto">&nbsp;</div>
      <div class="custom-translated-text" dir="auto">&nbsp;</div>
      <button type="button" class="lasdoscas-copy-button" data-copy-mode="subtitle" tabindex="-1">
        <span class="lasdoscas-copy-icon" aria-hidden="true">
          <img class="lasdoscas-copy-main-icon" alt="" src="${safeGetRuntimeUrl('copy48.svg')}">
          <img class="lasdoscas-copy-check-icon" alt="" src="${safeGetRuntimeUrl('check48.svg')}">
        </span>
      </button>
    `;
    wrapper.style.setProperty('color-scheme', 'only light', 'important');
    bindAiToggleButton(wrapper);
    bindCopyButton(wrapper);
    globalThis.LasDoscasShared.mountLearningTools(wrapper, {
      getUiLang: () => currentSettings.uiLang,
      getShowTrans: () => Boolean(currentSettings.showTrans),
      getTempHidden: () => isTransTemporarilyHidden,
      onToggleTranslation: () => {
        if (!checkContext() || !currentSettings.showTrans) return;
        isTransTemporarilyHidden = !isTransTemporarilyHidden;
        applyStylesToDOM();
        globalThis.LasDoscasShared.syncLearningToolsState(wrapper, {
          enabled: Boolean(currentSettings.learningToolsEnabled),
          uiLang: currentSettings.uiLang,
          showTrans: Boolean(currentSettings.showTrans),
          tempHidden: isTransTemporarilyHidden
        });
      },
      getFilenameBase: () => (document.title || '').replace(/\s*-\s*YouTube$/i, '').trim() || 'youtube-subtitles',
      getExportModeInfo: () => ({
        aiEnabled: Boolean(currentSettings.aiEnabled),
        aiProvider: String(currentSettings.aiProvider || 'gemini').toLowerCase(),
        aiProviders: getExportAllowedAiProviders(),
        fullAiRunning: isFullTrackAiRunning
      }),
      onToggleFullAiTranslate: () => {
        if (isFullTrackAiRunning) stopFullTrackAiTranslation();
        else void startFullTrackAiTranslation();
      },
      getExportEntries: () => {
        const currentVid = getCurrentVideoId() || '';
        if (Array.isArray(preloadedSentencesList) && preloadedSentencesList.length) {
          const entries = preloadedSentencesList.map((cue, idx) => {
            const nextCue = preloadedSentencesList[idx + 1];
            const end = Number.isFinite(cue.end) ? cue.end : (nextCue ? nextCue.start : (cue.start || 0) + 2);
            return {
              start: cue.start || 0,
              end,
              source: cue.text || '',
              translation: preloadedTranslations.get(cue.text) || '',
              translationSource: translationSources.get(cue.text) || ''
            };
          });
          if (currentVid) {
            lastLoadedSubtitleSnapshot = { videoId: currentVid, entries };
          }
          return entries;
        }
        if (
          currentVid &&
          lastLoadedSubtitleSnapshot.videoId === currentVid &&
          Array.isArray(lastLoadedSubtitleSnapshot.entries) &&
          lastLoadedSubtitleSnapshot.entries.length
        ) {
          return lastLoadedSubtitleSnapshot.entries;
        }
        const isFallbackRenderMode =
          trackMode === TRACK_MODE.LIVE_ASR || trackMode === TRACK_MODE.RETRYABLE_ERROR;
        if (loadingMessageVisible || !isFallbackRenderMode) {
          return [];
        }
        if (liveFallbackExportCues.length) {
          return liveFallbackExportCues.map((cue, idx) => {
            const nextCue = liveFallbackExportCues[idx + 1];
            const end = nextCue && nextCue.start > cue.start ? nextCue.start : cue.start + 3;
            return {
              start: cue.start,
              end,
              source: cue.text,
              translation: preloadedTranslations.get(cue.text) || '',
              translationSource: translationSources.get(cue.text) || ''
            };
          });
        }
        const src = String(lastText || '').trim() ||
          (wrapper.querySelector('.custom-source-text')?.textContent?.replace(/\u00a0/g, ' ').trim() || '');
        if (!src) return [];
        const trans = preloadedTranslations.get(src) ||
          (wrapper.querySelector('.custom-translated-text')?.textContent?.replace(/\u00a0/g, ' ').trim() || '');
        const video = getPlayerVideoElement() || document.querySelector('video');
        const t = video ? video.currentTime : 0;
        return [{
          start: t,
          end: t + 3,
          source: src,
          translation: trans,
          translationSource: translationSources.get(src) || ''
        }];
      }
    });
  }

  updateTrackBanner(wrapper);

  if (layoutMode === 'fullscreen') {
    if (wrapper.parentNode !== moviePlayer) {
      moviePlayer.appendChild(wrapper);
    }
  } else if (layoutMode === 'theater') {
    const columns = document.querySelector('#columns');
    if (columns && columns.parentNode === watchFlexy) {
      if (columns.previousSibling !== wrapper) {
        watchFlexy.insertBefore(wrapper, columns);
      }
    }
  } else {
    const playerContainer = document.querySelector('#primary-inner #player');
    if (playerContainer && playerContainer.parentNode) {
      if (playerContainer.nextSibling !== wrapper) {
        playerContainer.parentNode.insertBefore(wrapper, playerContainer.nextSibling);
      }
    }
  }

  wrapper.setAttribute('dir', isRtlLanguage(currentSourceLang) ? 'rtl' : 'ltr');
  wrapper.setAttribute('data-layout-mode', layoutMode);
  wrapper.setAttribute('data-caption-flow', usesRollingAsrFlow() ? 'rolling' : 'stable');
  if (!currentSettings.aiEnabled) {
    setWrapperAiDisplayState(wrapper, 'off');
  } else {
    setWrapperAiDisplayState(
      wrapper,
      wrapper.getAttribute('data-ai-state') || getIdleAiDisplayState(wrapper) || 'standby'
    );
  }
  updateCopyButtonLanguage(wrapper);
  updateCopyAvailability(wrapper);
  updateLiveAsrIndicator(wrapper);
  globalThis.LasDoscasShared.syncLearningToolsState(wrapper, {
    enabled: Boolean(currentSettings.learningToolsEnabled),
    uiLang: currentSettings.uiLang,
    showTrans: Boolean(currentSettings.showTrans),
    tempHidden: isTransTemporarilyHidden
  });
  return wrapper;
}

function executeLayoutRefresh() {
  if (isOrphaned || !currentSettings.enabled) return;
  ensureSubtitleContainer();
  applyStylesToDOM();
  updateWrapperVisibility();
  updateWrapperDimensions();
}

function triggerLayoutUpdate() {
  executeLayoutRefresh();
  setTimeout(executeLayoutRefresh, 150);
  setTimeout(executeLayoutRefresh, 400);
}

document.addEventListener('fullscreenchange', () => {
  if (!checkContext() || isOrphaned) return;
  removeFullscreenSettings();
  triggerLayoutUpdate();
});

function initLayoutObserver() {
  if (flexyObserver) flexyObserver.disconnect();
  const watchFlexy = document.querySelector('ytd-watch-flexy');
  if (!watchFlexy) return;

  flexyObserver = new MutationObserver((mutations) => {
    if (isOrphaned) return;
    let needsUpdate = false;
    for (let mutation of mutations) {
      if (mutation.type === 'attributes' && (mutation.attributeName === 'theater' || mutation.attributeName === 'fullscreen')) {
        needsUpdate = true;
        break;
      }
    }
    if (needsUpdate) triggerLayoutUpdate();
  });
  flexyObserver.observe(watchFlexy, { attributes: true, attributeFilter: ['theater', 'fullscreen'] });
}

function usesRollingAsrFlow() {
  return trackMode === TRACK_MODE.LIVE_ASR ||
    (isAutoGenerated && trackMode !== TRACK_MODE.FILE_READY);
}

function getRollingCaptionLane(playerWidth) {
  if (playerWidth < 640) return { start: '12%', end: '3%' };
  if (playerWidth < 900) return { start: '18%', end: '4%' };
  return { start: '25%', end: '4%' };
}

function updateWrapperDimensions() {
  const wrapper = document.querySelector('.custom-subtitle-wrapper');
  const actualPlayer = getMoviePlayerElement();
  if (!wrapper || !actualPlayer || isOrphaned) return;

  const layoutMode = getLayoutMode(); 
  wrapper.setAttribute('data-layout-mode', layoutMode);

  const targetWidth = actualPlayer.getBoundingClientRect().width;
  const rollingLane = getRollingCaptionLane(targetWidth);
  
  const playerScale = calculatePlayerScale(targetWidth);
  
  wrapper.style.setProperty('--player-scale', playerScale, 'important');
  wrapper.style.setProperty('--rolling-caption-start', rollingLane.start, 'important');
  wrapper.style.setProperty('--rolling-caption-end', rollingLane.end, 'important');

  if (layoutMode === 'theater') {
    if (targetWidth > MIN_MEASURABLE_PLAYER_WIDTH_PX) {
      wrapper.style.setProperty('width', `${targetWidth}px`, 'important');
      wrapper.style.setProperty('max-width', `${targetWidth}px`, 'important');
    }
    wrapper.style.setProperty('margin', '8px auto 12px', 'important');
    wrapper.style.setProperty('border-radius', '8px', 'important');
  } else if (layoutMode === 'fullscreen') {
    if (usesRollingAsrFlow() && targetWidth > MIN_MEASURABLE_PLAYER_WIDTH_PX) {
      wrapper.style.setProperty('width', `${targetWidth * FULLSCREEN_WRAPPER_WIDTH_RATIO}px`, 'important');
      wrapper.style.setProperty('max-width', '85%', 'important');
      wrapper.style.removeProperty('inset-inline-start');
      wrapper.style.setProperty('left', '0', 'important');
      wrapper.style.setProperty('right', '0', 'important');
      wrapper.style.setProperty('margin', '0 auto', 'important');
    } else if (currentSettings.fsBgStyle === 'fit' || currentSettings.fsBgStyle === 'none') {
      wrapper.style.setProperty('width', 'fit-content', 'important');
      wrapper.style.setProperty('max-width', '85%', 'important');
      wrapper.style.removeProperty('inset-inline-start');
      wrapper.style.setProperty('left', '0', 'important');
      wrapper.style.setProperty('right', '0', 'important');
      wrapper.style.setProperty('margin', '0 auto', 'important');
    } else if (targetWidth > MIN_MEASURABLE_PLAYER_WIDTH_PX) {
      wrapper.style.setProperty('width', `${targetWidth * FULLSCREEN_WRAPPER_WIDTH_RATIO}px`, 'important');
      wrapper.style.setProperty('max-width', '100%', 'important');
      wrapper.style.removeProperty('inset-inline-start');
      wrapper.style.setProperty('left', '0', 'important');
      wrapper.style.setProperty('right', '0', 'important');
      wrapper.style.setProperty('margin', '0 auto', 'important');
    }
    wrapper.style.setProperty('border-radius', '8px', 'important');
  } else {
    wrapper.style.setProperty('width', '100%', 'important');
    wrapper.style.setProperty('max-width', '100%', 'important');
    wrapper.style.removeProperty('margin');
    wrapper.style.setProperty('border-radius', '8px', 'important'); 
  }
}

function initPlayerResizeObserver() {
  if (playerResizeObserver) playerResizeObserver.disconnect();

  const playerTarget = getMoviePlayerElement() || document.querySelector('ytd-watch-flexy');
  if (!playerTarget) {
    if (!isOrphaned) setTimeout(initPlayerResizeObserver, 500);
    return;
  }

  playerResizeObserver = new ResizeObserver(() => {
    if (isOrphaned) return;
    window.requestAnimationFrame(() => {
      if (isOrphaned) return;
      updateWrapperDimensions();
    });
  });

  playerResizeObserver.observe(playerTarget);
  const moviePlayer = getMoviePlayerElement();
  if (moviePlayer && moviePlayer !== playerTarget) {
    playerResizeObserver.observe(moviePlayer);
  }
}

function findPlayerSubtitleButton() {
  return document.querySelector(
    '.ytp-subtitles-button, ' +
    '#movie_player button[data-tooltip-target-id="ytp-subtitles-button"], ' +
    '#movie_player button[aria-label*="Subtitles"], ' +
    '#movie_player button[aria-label*="字幕"]'
  );
}

function getYouTubeCCEnabledFromButton() {
  const ccBtn = findPlayerSubtitleButton();
  if (!ccBtn) return null;
  const ariaPressed = ccBtn.getAttribute('aria-pressed');
  if (ariaPressed === 'true') return true;
  if (ariaPressed === 'false') return false;
  return null;
}

function setYouTubeCCEnabled(nextEnabled, reason = 'state changed') {
  if (typeof nextEnabled !== 'boolean' || nextEnabled === isYouTubeCCEnabled) return false;
  isYouTubeCCEnabled = nextEnabled;

  if (!currentSettings.enabled || !isCCAvailable || !isYouTubeWatchPage() || isOrphaned) {
    return true;
  }

  if (isYouTubeCCEnabled) beginTrackLoad(`YouTube captions enabled: ${reason}`);
  else showYouTubeCaptionsDisabledMessage();
  return true;
}

function cacheYouTubeCCEnabled(snapshot) {
  if (!snapshot?.videoId || snapshot.videoId !== getCurrentVideoId()) return false;
  return setYouTubeCCEnabled(snapshot.captionsEnabled, 'player snapshot');
}

function getCCAvailability() {
  if (!isYouTubeWatchPage()) return false;

  const ccBtn = findPlayerSubtitleButton();
  const isExplicitlyDisabled = Boolean(ccBtn && (
    ccBtn.disabled ||
    ccBtn.hasAttribute('disabled') ||
    ccBtn.getAttribute('aria-disabled') === 'true' ||
    ccBtn.classList.contains('ytp-button-disabled')
  ));
  if (isExplicitlyDisabled) return false;

  const currentVideoId = getCurrentVideoId();
  if (
    captionTrackAvailabilityVideoId === currentVideoId &&
    captionTrackAvailability !== null
  ) {
    return captionTrackAvailability;
  }

  // Until the player response identifies the current video's caption tracks,
  // keep both switches disabled instead of treating a visually present CC
  // button as proof that captions exist.
  return false;
}

function hasKnownCCAvailability() {
  return Boolean(
    getCurrentVideoId() &&
    captionTrackAvailabilityVideoId === getCurrentVideoId() &&
    captionTrackAvailability !== null
  );
}

function cacheCCAvailability(snapshot) {
  const currentVideoId = getCurrentVideoId();
  if (
    !snapshot?.captionTracksKnown ||
    !snapshot.videoId ||
    snapshot.videoId !== currentVideoId
  ) {
    return false;
  }

  captionTrackAvailabilityVideoId = snapshot.videoId;
  captionTrackAvailability = Number(snapshot.trackCount) > 0;
  updateCCAvailability();
  return true;
}

function resetCCAvailability() {
  captionTrackAvailabilityVideoId = getCurrentVideoId();
  captionTrackAvailability = null;
  isYouTubeCCEnabled = null;
  updateCCAvailability();
}

async function refreshCCAvailability() {
  const requestedVideoId = getCurrentVideoId();
  if (!requestedVideoId || !isYouTubeWatchPage()) {
    resetCCAvailability();
    return false;
  }

  const snapshot = await requestPlayerSnapshot();
  if (requestedVideoId !== getCurrentVideoId()) return false;
  cacheCCAvailability(snapshot);
  return getCCAvailability();
}

function updateCCAvailability() {
  const nextAvailability = getCCAvailability();
  const availabilityChanged = nextAvailability !== isCCAvailable;
  isCCAvailable = nextAvailability;

  if (playerPluginSwitch) {
    playerPluginSwitch.disabled = !isCCAvailable;
    const switchLabel = playerPluginSwitch.closest('.lasdoscas-player-switch');
    if (switchLabel) {
      switchLabel.classList.toggle('is-disabled', !isCCAvailable);
      switchLabel.setAttribute('aria-disabled', String(!isCCAvailable));
    }
  }

  if (availabilityChanged) {
    chrome.runtime.sendMessage({
      action: 'cc_availability_changed',
      ccAvailable: isCCAvailable
    }, () => {
      const suppressMessageError = chrome.runtime.lastError;
    });

    syncPluginState();
    if (isCCAvailable && currentSettings.enabled) {
      beginTrackLoad('caption availability changed');
    }
  }

  return isCCAvailable;
}

function getPlayerControlsContext() {
  const ccBtn = findPlayerSubtitleButton();
  const controls =
    ccBtn?.closest('.ytp-right-controls') ||
    document.querySelector('#movie_player .ytp-right-controls') ||
    ccBtn?.closest('.ytp-chrome-controls') ||
    ccBtn?.parentElement;
  return { ccBtn, controls };
}

function ensurePlayerPluginControl() {
  const { ccBtn, controls } = getPlayerControlsContext();
  if (!controls) return false;

  const targetContainer =
    ccBtn && ccBtn.parentElement && controls.contains(ccBtn.parentElement)
      ? ccBtn.parentElement
      : controls;

  let control = controls.querySelector('.lasdoscas-player-control');
  if (!control) {
    control = document.createElement('div');
    control.className = 'lasdoscas-player-control';
    control.setAttribute('role', 'group');
    control.setAttribute('aria-label', 'lasDoscas controls');
    control.innerHTML = `
      <button type="button" class="lasdoscas-player-icon ytp-button" aria-label="lasDoscas settings" title="lasDoscas settings">
        <img alt="" width="24" height="24" src="${safeGetRuntimeUrl('icon48.png')}">
      </button>
      <label class="lasdoscas-player-switch" title="Toggle lasDoscas subtitles">
        <input type="checkbox" aria-label="Toggle lasDoscas subtitles">
        <span></span>
      </label>
    `;
    ['pointerdown', 'mousedown', 'click', 'dblclick'].forEach((eventName) => {
      control.addEventListener(eventName, (event) => event.stopPropagation());
    });
    const iconButton = control.querySelector('.lasdoscas-player-icon');
    iconButton.addEventListener('click', () => {
      if (typeof toggleFullscreenSettings === 'function') toggleFullscreenSettings();
    });
    const input = control.querySelector('input');
    input.addEventListener('change', () => {
      if (isOrphaned) return;
      chrome.storage.local.set({ enabled: input.checked });
    });
    if (ccBtn && ccBtn.parentNode === targetContainer) {
      targetContainer.insertBefore(control, ccBtn.nextSibling);
    } else {
      targetContainer.appendChild(control);
    }
  } else if (ccBtn && ccBtn.parentNode === targetContainer && control.parentNode !== targetContainer) {
    targetContainer.insertBefore(control, ccBtn.nextSibling);
  }

  playerPluginControl = control;
  playerPluginSwitch = control.querySelector('input');
  if (playerPluginSwitch) playerPluginSwitch.checked = Boolean(currentSettings.enabled);
  updateCCAvailability();
  return true;
}

function initCCButtonObserver() {
  if (ccButtonObserver) ccButtonObserver.disconnect();
  if (playerControlMonitor) clearInterval(playerControlMonitor);
  playerControlMonitor = null;
  if (!isYouTubeWatchPage()) {
    updateCCAvailability();
    return;
  }

  // YouTube can replace the entire chrome control tree without emitting a
  // navigation event. Keep a lightweight reconciliation pass so the plugin
  // switch is reattached after those player state changes as well.
  playerControlMonitor = setInterval(() => {
    if (document.hidden || !checkContext() || isOrphaned || !isYouTubeWatchPage()) return;
    if (!ensurePlayerPluginControl()) updateCCAvailability();
    const ccEnabled = getYouTubeCCEnabledFromButton();
    if (ccEnabled !== null) setYouTubeCCEnabled(ccEnabled, 'player control');
    if (!hasKnownCCAvailability()) refreshCCAvailability();
  }, 1000);

  refreshCCAvailability();

  if (!ensurePlayerPluginControl()) {
    updateCCAvailability();
    return;
  }

  const controls = playerPluginControl?.parentElement;
  if (!controls) return;
  ccButtonObserver = new MutationObserver((mutations) => {
    if (!checkContext() || isOrphaned) return;
    const ccBtn = findPlayerSubtitleButton();
    const shouldReconcile = mutations.some((mutation) =>
      mutation.type === 'childList' || mutation.target === ccBtn
    );
    if (!shouldReconcile) return;
    ensurePlayerPluginControl();
    const ccEnabled = getYouTubeCCEnabledFromButton();
    if (ccEnabled !== null) setYouTubeCCEnabled(ccEnabled, 'caption button');
  });
  ccButtonObserver.observe(controls, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled', 'aria-disabled', 'aria-pressed', 'class']
  });
}

function updateSubtitleContent(source, translated, isHtmlFlag = false, translationSource = '', aiState = '') {
  if (isOrphaned) return;
  const wrapper = ensureSubtitleContainer();
  if (!wrapper) return;

  if (trackMode !== TRACK_MODE.YOUTUBE_AUTO_TRANSLATE && trackMode !== TRACK_MODE.WAITING_FOR_YOUTUBE_CAPTIONS) {
    clearInlineStatus(wrapper);
  }
  const sourceText = wrapper.querySelector('.custom-source-text');
  const transText = wrapper.querySelector('.custom-translated-text');

  if (sourceText) sourceText.textContent = source;
  if (transText) {
    if (isHtmlFlag && translated) {
        transText.innerHTML = translated;
    } else {
        transText.textContent = translated || "";
        if (!translated) transText.innerHTML = "&nbsp;";
    }
  }

  wrapper.setAttribute('data-translation-source', translationSource || '');
  if (String(source || '').trim()) {
    lastAiIndicatorSource = lastMatchedSource || source;
  }
  const resolvedAiState = aiState ||
    getAiDisplayState(source, translationSource) ||
    getIdleAiDisplayState(wrapper);
  setWrapperAiDisplayState(wrapper, resolvedAiState);

  updateCopyAvailability(wrapper);
  updateWrapperVisibility(); 
}

function clearSubtitleContent() {
  const wrapper = document.querySelector('.custom-subtitle-wrapper');
  if (!wrapper) return;
  
  const statusMessage = loadingMessageVisible
    ? getLoadingMessage()
    : getPersistentTrackStatusMessage();
  lastText = statusMessage;
  lastMatchedSource = "";

  const srcNode = wrapper.querySelector('.custom-source-text');
  const transNode = wrapper.querySelector('.custom-translated-text');
  
  if (srcNode) srcNode.innerHTML = "&nbsp;";
  if (transNode) {
    transNode.innerHTML = statusMessage
      ? getSecondSubtitleStatusHtml(statusMessage)
      : "&nbsp;";
  }
  wrapper.setAttribute('data-translation-source', '');
  const idleAiState = getIdleAiDisplayState(wrapper);
  const retainedAiState = lastAiIndicatorSource
    ? getAiDisplayState(
        lastAiIndicatorSource,
        translationSources.get(lastAiIndicatorSource) || ''
      )
    : '';
  if (!idleAiState) {
    setWrapperAiDisplayState(wrapper, '');
  } else if (loadingMessageVisible) {
    setWrapperAiDisplayState(wrapper, idleAiState);
  } else {
    setWrapperAiDisplayState(wrapper, retainedAiState || idleAiState);
  }

  updateCopyAvailability(wrapper);
  updateWrapperVisibility();
}

function startContainerMonitor() {
  if (containerMonitor) clearInterval(containerMonitor);
  
  containerMonitor = setInterval(() => {
    if (!checkContext() || isOrphaned) {
      clearInterval(containerMonitor);
      return;
    }
    if (document.hidden) return;
    if (!currentSettings.enabled) return;
    
    const actualContainer = document.querySelector('.ytp-caption-window-container');
    
    if (actualContainer && actualContainer !== currentCaptionContainer) {
      currentCaptionContainer = actualContainer;
      bindMutationObserver(actualContainer);
    } else if (!actualContainer && currentCaptionContainer) {
      currentCaptionContainer = null;
      if (observer) observer.disconnect();
    }
  }, 1000);
}

let translateDebounceTimer = null;
let liveAsrPrefetchTimer = null;
let liveAsrCommitTimer = null;
let liveAsrClearTimer = null;
let liveAsrPendingText = '';
let liveAsrCommittedText = '';
let liveAsrRenderSequence = 0;

function normalizeCaptionText(text) {
  return (text || '')
    .replace(/>{2,}/g, ' ')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getNativeCaptionText(containerTarget) {
  const captionWindows = Array.from(containerTarget.querySelectorAll('.caption-window'));
  return normalizeCaptionText(captionWindows.map((captionWindow) => {
    const segments = Array.from(captionWindow.querySelectorAll('.ytp-caption-segment'));
    const joinChar = isSpaceDelimitedLang(currentSourceLang) ? ' ' : '';
    return segments.map((segment) => segment.textContent.trim()).join(joinChar);
  }).join(' '));
}

function getSecondSubtitleStatusHtml(message) {
  return `<span class="lasdoscas-status-message">${message}</span>`;
}

function getPersistentTrackStatusMessage() {
  if (trackMode === TRACK_MODE.YOUTUBE_AUTO_TRANSLATE) {
    return getAutoTranslateSelectionMessage();
  }
  if (trackMode === TRACK_MODE.WAITING_FOR_YOUTUBE_CAPTIONS) {
    return getYouTubeCaptionsDisabledMessage();
  }
  return '';
}

function getAutoGeneratedHintHtml() {
  if (!currentSettings.showTrans) return '';
  const promptMsg = getHintMessage(currentSettings.lang);
  return getSecondSubtitleStatusHtml(promptMsg);
}

function hasTerminalCaptionPunctuation(text) {
  return /[.!?。！？…؟۔।॥]+["'”’」』）)\]}】]*$/.test((text || '').trim());
}

const CAPTION_PERIOD_ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc',
  'e.g', 'i.e', 'a.m', 'p.m', 'cf', 'fig', 'no', 'vol', 'pp', 'inc',
  'ltd', 'co', 'dept', 'est', 'z.b', 'd.h', 'u.a', 'bzw', 'ca', 'nr',
  'abb', 'usw', 'u.s', 'mme', 'mlle', 'p.ex', 'sra', 'srta', 'dra',
  'ud', 'uds', 'p.ej'
]);
const sentenceSegmenters = new Map();

function getSentenceSegmenter(languageCode) {
  const locale = languageCode || 'en';
  const cacheKey = locale.toLowerCase();
  let segmenter = sentenceSegmenters.get(cacheKey);
  if (!segmenter) {
    segmenter = new Intl.Segmenter(locale, { granularity: 'sentence' });
    sentenceSegmenters.set(cacheKey, segmenter);
  }

  return segmenter;
}

function isLikelyFalsePeriodBoundary(sentenceText, fullText, boundaryEndIndex) {
  const sentence = normalizeCaptionText(sentenceText);
  const terminalMatch = sentence.match(/([.!?。！？…؟۔।॥]+)["'”’」』）)\]}】]*$/);
  if (!terminalMatch || terminalMatch[1] !== '.') return false;

  const nextText = fullText.slice(boundaryEndIndex)
    .replace(/^(?:\s*\[[^\]]+\]\s*)+/u, '').trimStart();
  if (!nextText) return false;
  const periodIndex = sentence.lastIndexOf('.');
  const beforePeriod = sentence.slice(0, periodIndex);
  const previousChar = beforePeriod.slice(-1);
  const nextChar = nextText[0];
  if (/\d/.test(previousChar) && /\d/.test(nextChar)) return true;

  const token = beforePeriod.split(/\s+/).pop()?.toLowerCase() || '';
  if (CAPTION_PERIOD_ABBREVIATIONS.has(token)) return true;
  if (/^[a-z]$/i.test(token) && /[\p{Lu}\p{Lt}]/u.test(nextChar)) return true;
  return /(?:[a-z]\.){2,}$/i.test(`${token}.`);
}

function splitCompletedCaptionSentences(text, languageCode = currentSourceLang) {
  const normalized = normalizeCaptionText(text);
  if (!normalized) return { completed: [], remainder: '' };

  let segments = [];
  try {
    if (typeof Intl?.Segmenter === 'function') {
      const segmenter = getSentenceSegmenter(languageCode);
      segments = Array.from(segmenter.segment(normalized), (entry) => ({
        text: entry.segment,
        startIndex: entry.index,
        endIndex: entry.index + entry.segment.length
      }));
    }
  } catch (error) {
    segments = [];
  }

  if (!segments.length) {
    const boundaryPattern = /(?:[!?。！？…؟۔।॥]+["'”’」』）)\]}】]*|\.+["'”’」』）)\]}】]*(?=\s|$))/gu;
    let startIndex = 0;
    let match;
    while ((match = boundaryPattern.exec(normalized))) {
      segments.push({
        text: normalized.slice(startIndex, match.index + match[0].length),
        startIndex,
        endIndex: match.index + match[0].length
      });
      startIndex = match.index + match[0].length;
    }
    if (startIndex < normalized.length) {
      segments.push({
        text: normalized.slice(startIndex),
        startIndex,
        endIndex: normalized.length
      });
    }
  }

  // ICU can treat a lowercase sound label as a continuation of the previous
  // sentence ("that. [music] Realizing"). Keep the original text and offsets,
  // but explicitly consider punctuation before a label as a boundary too.
  const boundaryEnds = new Set(segments.map((segment) => segment.endIndex));
  const annotationBoundary = /[.!?。！？…؟۔।॥]+["'”’」』）)\]}】]*(?=\s*\[[^\]]+\])/gu;
  let annotationMatch;
  while ((annotationMatch = annotationBoundary.exec(normalized))) {
    boundaryEnds.add(annotationMatch.index + annotationMatch[0].length);
  }
  let segmentStart = 0;
  segments = [...boundaryEnds].sort((a, b) => a - b).map((endIndex) => {
    const segment = { text: normalized.slice(segmentStart, endIndex), endIndex };
    segmentStart = endIndex;
    return segment;
  });

  const completed = [];
  let consumedEndIndex = 0;
  let pendingSentenceText = '';
  for (const segment of segments) {
    const joinChar = pendingSentenceText && isSpaceDelimitedLang(languageCode) ? ' ' : '';
    pendingSentenceText = normalizeCaptionText(`${pendingSentenceText}${joinChar}${segment.text}`);
    const sentenceText = pendingSentenceText;
    if (!sentenceText || !hasTerminalCaptionPunctuation(sentenceText)) continue;
    if (isLikelyFalsePeriodBoundary(sentenceText, normalized, segment.endIndex)) continue;
    completed.push({ text: sentenceText, endIndex: segment.endIndex });
    consumedEndIndex = segment.endIndex;
    pendingSentenceText = '';
  }

  return {
    completed,
    remainder: normalizeCaptionText(normalized.slice(consumedEndIndex))
  };
}

function getCaptionDisplayPartCount(text, languageCode) {
  const normalized = normalizeCaptionText(text);
  if (!normalized) return 1;
  const maxChars = getCaptionDisplayMaxChars(languageCode);
  const { completed, remainder } = splitCompletedCaptionSentences(normalized, languageCode);
  const strongPartCount = completed.length + (remainder ? 1 : 0);
  return Math.min(
    DISPLAY_MAX_PARTS,
    Math.max(1, strongPartCount, Math.ceil(normalized.length / maxChars))
  );
}

function getCaptionDisplayMaxChars(languageCode) {
  return isSpaceDelimitedLang(languageCode)
    ? DISPLAY_MAX_CHARS
    : DISPLAY_MAX_COMPACT_CHARS;
}

function getCaptionDisplayPartCapacity(text, languageCode) {
  const normalized = normalizeCaptionText(text);
  if (!normalized) return 1;
  const unitCount = isSpaceDelimitedLang(languageCode)
    ? normalized.split(/\s+/).length
    : normalized.length;
  const minimumUnits = isSpaceDelimitedLang(languageCode)
    ? DISPLAY_MIN_WORDS_PER_PART
    : DISPLAY_MIN_COMPACT_CHARS_PER_PART;
  return Math.max(1, Math.floor(unitCount / minimumUnits));
}

function getCaptionDisplayBoundaries(text) {
  const boundaries = [];
  const punctuationPattern = /[.!?…。！？؟۔।॥]+["'”’」』）)\]}】]*|[,;:，；：、]+/gu;
  let match;
  while ((match = punctuationPattern.exec(text))) {
    const endIndex = match.index + match[0].length;
    if (endIndex >= text.length) continue;
    const prefix = text.slice(0, endIndex);
    const strong = hasTerminalCaptionPunctuation(prefix) &&
      !isLikelyFalsePeriodBoundary(prefix, text, endIndex);
    boundaries.push({ index: endIndex, weight: strong ? 2 : 1 });
  }

  for (let index = 1; index < text.length - 1; index += 1) {
    if (/\s/.test(text[index])) boundaries.push({ index: index + 1, weight: 0 });
  }
  return boundaries;
}

function getStrongCaptionBoundaryRatios(text, languageCode) {
  const normalized = normalizeCaptionText(text);
  if (!normalized) return [];
  const { completed, remainder } = splitCompletedCaptionSentences(normalized, languageCode);
  const boundaries = remainder ? completed : completed.slice(0, -1);
  return boundaries
    .map((sentence) => sentence.endIndex / normalized.length)
    .filter((ratio) => ratio > 0 && ratio < 1);
}

function splitCaptionIntoDisplayParts(text, languageCode, requestedPartCount, boundaryRatios = []) {
  const normalized = normalizeCaptionText(text);
  if (!normalized || requestedPartCount <= 1) return [normalized];

  const partCount = Math.min(requestedPartCount, DISPLAY_MAX_PARTS, normalized.length);
  const maxPartLength = getCaptionDisplayMaxChars(languageCode);
  const canHonorMaxPartLength = normalized.length <= maxPartLength * partCount;
  const candidates = getCaptionDisplayBoundaries(normalized);
  const averagePartLength = normalized.length / partCount;
  const minimumPartLength = Math.max(4, Math.floor(averagePartLength * 0.35));
  const selectedBoundaries = [];
  let previousBoundary = 0;

  for (let partIndex = 1; partIndex < partCount; partIndex += 1) {
    const targetRatio = boundaryRatios[partIndex - 1] || partIndex / partCount;
    const targetIndex = Math.round(normalized.length * targetRatio);
    const remainingParts = partCount - partIndex;
    const minimumBoundary = Math.max(
      previousBoundary + minimumPartLength,
      canHonorMaxPartLength ? normalized.length - maxPartLength * remainingParts : 0
    );
    const maximumBoundary = Math.min(
      normalized.length - minimumPartLength * remainingParts,
      canHonorMaxPartLength ? previousBoundary + maxPartLength : normalized.length
    );
    const available = candidates.filter((candidate) =>
      candidate.index >= minimumBoundary &&
      candidate.index <= maximumBoundary &&
      !selectedBoundaries.includes(candidate.index)
    );
    let selected = available.sort((left, right) => {
      const leftScore = Math.abs(left.index - targetIndex) +
        (1 - left.weight) * averagePartLength * 0.35;
      const rightScore = Math.abs(right.index - targetIndex) +
        (1 - right.weight) * averagePartLength * 0.35;
      return leftScore - rightScore;
    })[0];

    if (!selected) {
      selected = {
        index: Math.min(maximumBoundary, Math.max(minimumBoundary, targetIndex))
      };
    }
    selectedBoundaries.push(selected.index);
    previousBoundary = selected.index;
  }

  const parts = [];
  let startIndex = 0;
  [...selectedBoundaries, normalized.length].forEach((endIndex) => {
    const part = normalizeCaptionText(normalized.slice(startIndex, endIndex));
    if (part) parts.push(part);
    startIndex = endIndex;
  });
  return parts.length ? parts : [normalized];
}

function getCaptionTimeAtOffset(timingSpans, offset) {
  const span = timingSpans.find((entry) => entry.endIndex > offset) || timingSpans[timingSpans.length - 1];
  if (!span) return null;
  const progress = Math.max(0, Math.min(1,
    (offset - span.startIndex) / Math.max(1, span.endIndex - span.startIndex)
  ));
  return span.start + (span.end - span.start) * progress;
}

function buildBilingualDisplayParts(sourceText, translation, cueDuration = Infinity, timingSpans = []) {
  const sourcePartCount = getCaptionDisplayPartCount(sourceText, currentSourceLang);
  const sourcePartCapacity = getCaptionDisplayPartCapacity(sourceText, currentSourceLang);
  const translationPartCapacity = translation
    ? getCaptionDisplayPartCapacity(translation, currentSettings.lang)
    : sourcePartCapacity;
  const durationPartCapacity = Number.isFinite(cueDuration)
    ? Math.max(1, Math.floor(cueDuration / DISPLAY_MIN_PART_DURATION_SECONDS))
    : DISPLAY_MAX_PARTS;
  // A malformed short interval must not force an entire paragraph onto one
  // screen. Keep the length guard even when minimum dwell time is impossible.
  const readablePartCount = Math.ceil(normalizeCaptionText(sourceText).length /
    getCaptionDisplayMaxChars(currentSourceLang));
  const partCount = Math.min(
    DISPLAY_MAX_PARTS,
    sourcePartCount,
    sourcePartCapacity,
    Math.max(durationPartCapacity, readablePartCount)
  );
  const sourceStrongRatios = getStrongCaptionBoundaryRatios(sourceText, currentSourceLang);
  const translationStrongRatios = translation
    ? getStrongCaptionBoundaryRatios(translation, currentSettings.lang)
    : [];
  // Character offsets are language-local: applying one language's sentence
  // ratio to the other can expose translated content before its source words.
  const sourceBoundaryRatios = sourceStrongRatios.length === partCount - 1
    ? sourceStrongRatios
    : [];
  const translationRequestedPartCount = Math.min(partCount, translationPartCapacity);
  const translationBoundaryRatios = translationStrongRatios.length === translationRequestedPartCount - 1
    ? translationStrongRatios
    : [];
  const sourceParts = splitCaptionIntoDisplayParts(
    sourceText,
    currentSourceLang,
    partCount,
    sourceBoundaryRatios
  );
  const rawTranslationParts = translation
    ? splitCaptionIntoDisplayParts(
        translation,
        currentSettings.lang,
        translationRequestedPartCount,
        translationBoundaryRatios
      )
    : [];
  const translationParts = rawTranslationParts.length
    ? Array.from({ length: partCount }, (_, index) => {
        const mappedIndex = Math.min(
          rawTranslationParts.length - 1,
          Math.floor(index * rawTranslationParts.length / partCount)
        );
        return rawTranslationParts[mappedIndex] || '';
      })
    : Array(partCount).fill('');

  let sourceOffset = 0;
  return Array.from({ length: partCount }, (_, index) => {
    const part = { source: sourceParts[index] || '', translation: translationParts[index] || '' };
    const partOffset = sourceText.indexOf(part.source, sourceOffset);
    if (partOffset >= 0) {
      const start = getCaptionTimeAtOffset(timingSpans, partOffset);
      if (start !== null) part.start = start;
      sourceOffset = partOffset + part.source.length;
    }
    return part;
  });
}

function getDisplayPartIndex(cue, displayParts, playbackTime) {
  if (displayParts.length <= 1 || cue.end <= cue.start) return 0;
  if (displayParts.every((part) => Number.isFinite(part.start))) {
    // Recorded word times take precedence over character-length estimates and
    // minimum dwell time, including after seeking or a late translation.
    for (let index = displayParts.length - 1; index > 0; index -= 1) {
      if (playbackTime >= displayParts[index].start) return index;
    }
    return 0;
  }
  const progress = Math.max(0, Math.min(1, (playbackTime - cue.start) / (cue.end - cue.start)));
  const cueDuration = cue.end - cue.start;
  const elapsed = progress * cueDuration;
  const totalSourceLength = displayParts.reduce((total, part) => total + part.source.length, 0);
  if (!totalSourceLength) return Math.min(displayParts.length - 1, Math.floor(progress * displayParts.length));

  let consumedLength = 0;
  let previousBoundaryTime = 0;
  const minimumDwell = Math.min(DISPLAY_MIN_PART_DURATION_SECONDS, cueDuration / displayParts.length);
  for (let index = 0; index < displayParts.length - 1; index += 1) {
    consumedLength += displayParts[index].source.length;
    const proportionalTime = cueDuration * consumedLength / totalSourceLength;
    const remainingParts = displayParts.length - index - 1;
    const earliestBoundary = previousBoundaryTime + minimumDwell;
    const latestBoundary = cueDuration - remainingParts * minimumDwell;
    const boundaryTime = Math.min(latestBoundary, Math.max(earliestBoundary, proportionalTime));
    if (elapsed < boundaryTime) return index;
    previousBoundaryTime = boundaryTime;
  }
  return displayParts.length - 1;
}

function getStableDisplayPart(displayParts, partIndex) {
  const currentPart = displayParts[partIndex] || { source: '', translation: '' };
  return currentPart;
}

function getRollingAsrDelta(previousText, nextText, useSpace) {
  const previous = normalizeCaptionText(previousText);
  const next = normalizeCaptionText(nextText);
  if (!previous) return next;
  if (!next || next === previous || previous.startsWith(next)) return '';
  if (next.startsWith(previous)) return normalizeCaptionText(next.slice(previous.length));

  if (useSpace) {
    const previousWords = previous.split(' ');
    const nextWords = next.split(' ');
    const maxOverlap = Math.min(previousWords.length, nextWords.length);
    for (let size = maxOverlap; size >= 1; size -= 1) {
      if (previousWords.slice(-size).join(' ') === nextWords.slice(0, size).join(' ')) {
        return normalizeCaptionText(nextWords.slice(size).join(' '));
      }
    }
  } else {
    const maxOverlap = Math.min(previous.length, next.length);
    for (let size = maxOverlap; size >= 2; size -= 1) {
      if (previous.slice(-size) === next.slice(0, size)) {
        return normalizeCaptionText(next.slice(size));
      }
    }
  }

  return next;
}

function recordLiveFallbackCue(sourceText) {
  const text = normalizeCaptionText(sourceText);
  if (!text) return;
  const lastEntry = liveFallbackExportCues[liveFallbackExportCues.length - 1];
  if (lastEntry && lastEntry.text === text) return;
  const video = getPlayerVideoElement();
  const start = Number.isFinite(video?.currentTime) ? video.currentTime : 0;
  liveFallbackExportCues.push({ start, text });
  if (liveFallbackExportCues.length > SUBTITLE_CACHE_MAX_CUES) {
    liveFallbackExportCues.shift();
  }
}

function renderLiveAsrContent(sourceText, translation, useHint, renderSequence, generation, translationSource = '') {
  if (renderSequence !== liveAsrRenderSequence || generation !== trackLoadGeneration) return;
  hideLoadingMessage();
  lastText = sourceText;
  lastMatchedSource = '';
  recordLiveFallbackCue(sourceText);
  updateSubtitleContent(
    sourceText,
    useHint ? getAutoGeneratedHintHtml() : translation,
    useHint,
    useHint ? '' : translationSource
  );
}

function resetLiveAsrBuffer() {
  clearTimeout(liveAsrPrefetchTimer);
  clearTimeout(liveAsrCommitTimer);
  clearTimeout(liveAsrClearTimer);
  liveAsrPrefetchTimer = null;
  liveAsrCommitTimer = null;
  liveAsrClearTimer = null;
  liveAsrPendingText = '';
  liveAsrCommittedText = '';
  liveAsrRenderSequence += 1;
}

function translateLiveAsrSentence(sourceText, renderSequence, generation) {
  if (!currentSettings.showTrans) {
    renderLiveAsrContent(sourceText, '', false, renderSequence, generation);
    return;
  }

  const cachedTranslation = preloadedTranslations.get(sourceText);
  if (cachedTranslation) {
    if (currentSettings.aiEnabled && !isAiTranslationSource(translationSources.get(sourceText))) {
      startAiEnhancement(sourceText, generation);
    }
    renderLiveAsrContent(
      sourceText,
      cachedTranslation,
      false,
      renderSequence,
      generation,
      translationSources.get(sourceText) || ''
    );
    return;
  }

  // Always paint the newly committed source line immediately so slow or
  // failing AI/standard translation requests can never freeze the subtitles.
  renderLiveAsrContent(sourceText, '', false, renderSequence, generation);

  ensureCueTranslation(sourceText, generation).then((translation) => {
    if (!translation || generation !== trackLoadGeneration) return;
    if (renderSequence !== liveAsrRenderSequence && sourceText !== lastText) return;
    renderLiveAsrContent(
      sourceText,
      translation,
      false,
      liveAsrRenderSequence,
      generation,
      translationSources.get(sourceText) || ''
    );
  });
}

function commitLiveAsrSentence(text = liveAsrPendingText) {
  const finalText = normalizeCaptionText(text);
  if (!finalText || finalText === liveAsrCommittedText) return;

  clearTimeout(liveAsrPrefetchTimer);
  liveAsrPrefetchTimer = null;
  liveAsrPendingText = '';
  const generation = trackLoadGeneration;
  liveAsrCommittedText = finalText;
  const renderSequence = ++liveAsrRenderSequence;
  translateLiveAsrSentence(finalText, renderSequence, generation);
}

function feedLiveAsrSnapshot(snapshot) {
  let nextText = normalizeCaptionText(snapshot);
  if (!nextText || nextText === liveAsrPendingText || nextText === liveAsrCommittedText) return;

  if (hasTerminalCaptionPunctuation(liveAsrCommittedText) &&
      nextText.startsWith(liveAsrCommittedText)) {
    nextText = normalizeCaptionText(nextText.slice(liveAsrCommittedText.length));
    if (!nextText) return;
  }

  clearTimeout(liveAsrCommitTimer);
  clearTimeout(liveAsrClearTimer);

  if (liveAsrPendingText && !nextText.startsWith(liveAsrPendingText)) {
    commitLiveAsrSentence(liveAsrPendingText);
  }

  liveAsrPendingText = nextText;
  if (hasTerminalCaptionPunctuation(nextText)) {
    commitLiveAsrSentence(nextText);
    return;
  }

  clearTimeout(liveAsrPrefetchTimer);
  liveAsrPrefetchTimer = setTimeout(() => {
    const candidate = normalizeCaptionText(liveAsrPendingText);
    if (!candidate || candidate !== liveAsrPendingText || !currentSettings.showTrans) return;
    if (currentSettings.aiFallback) {
      // Growing ASR snapshots are unstable. Only prefetch standard
      // translation here; the committed sentence is the first AI request.
      ensureCueTranslation(candidate, trackLoadGeneration, { skipAi: true });
    }
  }, LIVE_ASR_PREFETCH_MS);

  // YouTube ASR usually appends words every 50-250 ms. Waiting for a short
  // stable window turns the rolling word stream into one phrase update.
  liveAsrCommitTimer = setTimeout(() => {
    commitLiveAsrSentence(liveAsrPendingText);
  }, LIVE_ASR_COMMIT_STABILITY_MS);
}

function scheduleLiveAsrClear(containerTarget) {
  clearTimeout(liveAsrClearTimer);
  liveAsrClearTimer = setTimeout(() => {
    if (trackMode === TRACK_MODE.FILE_READY) return;
    if (!containerTarget.querySelector('.caption-window')) {
      resetLiveAsrBuffer();
      clearSubtitleContent();
    }
  }, 1400);
}

function sendTranslationRequest(action, text, lang = currentSettings.lang, options = {}) {
  return new Promise((resolve) => {
    if (!text || isOrphaned || !currentSettings.enabled) {
      resolve({ text: '', source: '' });
      return;
    }
    const bypassPlaybackGuard = Boolean(options.bypassPlaybackGuard);
    const aiSessionId = options.aiSessionId || aiPlaybackSession;
    if (action === 'translate_ai') {
      if (bypassPlaybackGuard) {
        if (!currentSettings.aiEnabled) {
          resolve({ text: '', source: '', error: 'request_cancelled' }); return;
        }
      } else if (!canRunAiPlayback()) {
        resolve({ text: '', source: '', error: 'request_cancelled' }); return;
      }
    }

    const finish = (response) => resolve({
      text: response?.translation?.trim() || '',
      source: response?.source || '',
      error: response?.error || '',
      cached: Boolean(response?.cached)
    });

    try {
      chrome.runtime.sendMessage({
        action,
        text,
        lang,
        sourceLang: currentSourceLang,
        provider: options.provider || '',
        priority: options.priority || '',
        requestKind: options.requestKind || '',
        aiSessionId: action === 'translate_ai' ? aiSessionId : '',
        connectionFingerprint: action === 'translate_ai'
          ? LasDoscasAI.fingerprint(currentSettings.aiProvider, currentSettings) : ''
      }, (response) => {
        if (action === 'translate_ai' && !bypassPlaybackGuard && aiSessionId !== aiPlaybackSession) {
          resolve({ text: '', source: '', error: 'request_cancelled' }); return;
        }
        if (chrome.runtime.lastError) {
          if (chrome.runtime.lastError.message?.includes('Extension context invalidated')) dieQuietly();
          resolve({ text: '', source: '' });
          return;
        }
        finish(response);
      });
    } catch (error) {
      if (error.message?.includes('Extension context invalidated')) dieQuietly();
      resolve({ text: '', source: '' });
    }
  });
}

function canRunAiPlayback() {
  const video = getPlayerVideoElement();
  return Boolean(video) && !isOrphaned && currentSettings.enabled && currentSettings.aiEnabled && currentSettings.showTrans &&
    !isAiPausedForManualTrackChoice() && !document.hidden && !video?.paused && !video?.seeking;
}

function cancelAiPlaybackRequests() {
  const oldSession = aiPlaybackSession;
  aiPlaybackSession = `${Date.now()}-${++aiPlaybackSequence}`;
  visibleFileAiWindowAnchorCueIndex = -1;
  autoTranslationAiAnchorCueIndex = -1;
  autoTranslationWindowAnchor = -1;
  try {
    chrome.runtime.sendMessage({ action: 'cancel_ai_requests', aiSessionId: oldSession }, () => {
      void chrome.runtime.lastError;
    });
  } catch { /* Extension context may already be gone on navigation. */ }
}

// Capture media events because pause/seeking do not bubble. This also covers
// YouTube replacing its video element without adding listeners to old players.
['pause', 'seeking'].forEach(type => document.addEventListener(type, event => {
  if (event.target?.tagName === 'VIDEO' && event.target.closest('#movie_player')) resetAiTranslationScheduling();
}, true));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) resetAiTranslationScheduling();
  else if (canRunAiPlayback()) {
    if (trackMode === TRACK_MODE.FILE_READY) renderFileCue();
    else flushRealtimeAiBatch();
  }
});
window.addEventListener('pagehide', () => resetAiTranslationScheduling());

function requestTranslation(text, lang = currentSettings.lang) {
  return sendTranslationRequest('translate', text, lang);
}

function requestAiTranslation(
  text,
  lang = currentSettings.lang,
  priority = 'visible',
  allowShortBatch = false,
  extraOptions = null
) {
  return sendTranslationRequest('translate_ai', text, lang, {
    priority,
    requestKind: allowShortBatch ? 'subtitle_visible' : 'subtitle',
    ...(extraOptions || {})
  });
}

function renderDomTranslationFallback(currentText) {
  if (currentText === lastText) return;

  clearTimeout(translateDebounceTimer);
  clearTimeout(liveAsrClearTimer);
  liveAsrClearTimer = null;
  const cachedTranslation = preloadedTranslations.get(currentText);
  const allowAiEnhancement = currentSettings.aiEnabled &&
    trackMode !== TRACK_MODE.DISCOVERING &&
    trackMode !== TRACK_MODE.FILE_WARMING;
  recordLiveFallbackCue(currentText);
  if (cachedTranslation) {
    if (allowAiEnhancement) startAiEnhancement(currentText, trackLoadGeneration);
    hideLoadingMessage();
    lastText = currentText;
    lastMatchedSource = '';
    updateSubtitleContent(
      currentText,
      cachedTranslation,
      false,
      translationSources.get(currentText) || ''
    );
    return;
  }

  lastText = currentText;
  lastMatchedSource = '';
  hideLoadingMessage();
  const waitingForAi = allowAiEnhancement && currentSettings.showTrans;
  updateSubtitleContent(currentText, '', false, '', waitingForAi ? 'standby' : '');

  if (!currentSettings.showTrans) return;

  translateDebounceTimer = setTimeout(async () => {
    const generation = trackLoadGeneration;
    const targetLang = currentSettings.lang;
    const aiRequest = allowAiEnhancement
      ? startAiEnhancement(currentText, generation)
      : null;
    if (aiRequest && !currentSettings.aiFallback) return;
    const result = await requestTranslation(currentText, targetLang);
    if (!result.text || generation !== trackLoadGeneration) return;

    if (!isAiTranslationSource(translationSources.get(currentText))) {
      preloadedTranslations.set(currentText, result.text);
      translationSources.set(currentText, result.source || 'standard');
      if (currentText === lastText) {
        hideLoadingMessage();
        updateSubtitleContent(currentText, result.text, false, result.source || 'standard');
      }
    }
  }, DOM_TRANSLATION_DEBOUNCE_MS);
}

function bindMutationObserver(containerTarget) {
  if (observer) observer.disconnect();
  if (!containerTarget) return;

  observer = new MutationObserver(() => {
    if (!checkContext() || isOrphaned) {
      observer.disconnect();
      return;
    }
    if (!currentSettings.enabled) return;

    if (trackMode === TRACK_MODE.YOUTUBE_AUTO_TRANSLATE) return;
    // Do not treat the native line as source text until the player snapshot has
    // established whether it is an original or YouTube auto-translated track.
    if (trackMode === TRACK_MODE.DISCOVERING || trackMode === TRACK_MODE.FILE_WARMING) return;

    if (trackMode === TRACK_MODE.FILE_READY) {
      renderFileCue();
      return;
    }

    const captionWindow = containerTarget.querySelector('.caption-window');
    if (!captionWindow) {
      if (liveAsrPendingText) commitLiveAsrSentence();
      scheduleLiveAsrClear(containerTarget);
      return;
    }

    const currentText = getNativeCaptionText(containerTarget);

    if (!currentText) {
      scheduleLiveAsrClear(containerTarget);
      return;
    }

    if (isAutoGenerated || trackMode === TRACK_MODE.LIVE_ASR) {
      feedLiveAsrSnapshot(currentText);
      return;
    }

    renderDomTranslationFallback(currentText);
  });

  observer.observe(containerTarget, { childList: true, subtree: true, characterData: true });
}

function handlePlayerBridgeMessage(event) {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const message = event.data;
  if (!message || message.source !== PLAYER_BRIDGE_SOURCE) return;

  if (message.type === 'SNAPSHOT_RESPONSE') {
    const pendingRequest = bridgeRequests.get(message.requestId);
    if (!pendingRequest) return;
    clearTimeout(pendingRequest.timeoutId);
    bridgeRequests.delete(message.requestId);
    cachePlayerSnapshotMetadata(message.snapshot);
    cacheYouTubeCCEnabled(message.snapshot);
    cacheCCAvailability(message.snapshot);
    pendingRequest.resolve(message.snapshot || null);
    return;
  }

  if (message.type === 'SWITCH_CAPTION_TRACK_RESPONSE') {
    const pendingRequest = bridgeRequests.get(message.requestId);
    if (!pendingRequest) return;
    clearTimeout(pendingRequest.timeoutId);
    bridgeRequests.delete(message.requestId);
    if (message.snapshot) {
      cachePlayerSnapshotMetadata(message.snapshot);
      cacheYouTubeCCEnabled(message.snapshot);
      cacheCCAvailability(message.snapshot);
    }
    pendingRequest.resolve({ ok: Boolean(message.ok), snapshot: message.snapshot || null });
    return;
  }

  if (message.type === 'CAPTURED_CAPTION_RESPONSE') {
    const pendingRequest = bridgeRequests.get(message.requestId);
    if (!pendingRequest) return;
    clearTimeout(pendingRequest.timeoutId);
    bridgeRequests.delete(message.requestId);
    pendingRequest.resolve({
      data: message.data || null,
      url: message.url || ''
    });
    return;
  }

  if (message.type === 'CAPTION_PAYLOAD_CAPTURED') {
    if (!currentSettings.enabled || isOrphaned || message.tlang) return;
    if (message.videoId && message.videoId !== getCurrentVideoId()) return;
    if (trackMode === TRACK_MODE.RETRYABLE_ERROR || trackMode === TRACK_MODE.LIVE_ASR) {
      beginTrackLoad('captured native caption payload');
    }
    return;
  }

  if (message.type === 'TRACK_CHANGED') {
    cachePlayerSnapshotMetadata(message.snapshot);
    cacheCCAvailability(message.snapshot);
    cacheYouTubeCCEnabled(message.snapshot);
    if (!currentSettings.enabled || isOrphaned) return;
    // A track selection can briefly toggle YouTube's CC button while the
    // player swaps caption tracks. Do not discard the track change just
    // because that transient button state changed; only stop when CC is
    // actually off.
    if (message.snapshot?.captionsEnabled === false) return;
    const nextTrackKey = message.snapshot?.trackKey || '';
    if (nextTrackKey && nextTrackKey !== currentTrackKey) {
      beginTrackLoad('YouTube caption track changed');
    }
  }
}

window.addEventListener('message', handlePlayerBridgeMessage);

function requestPlayerSnapshot() {
  return new Promise((resolve) => {
    const requestId = `${Date.now()}-${++bridgeRequestSequence}`;
    const timeoutId = setTimeout(() => {
      bridgeRequests.delete(requestId);
      resolve(null);
    }, PLAYER_SNAPSHOT_TIMEOUT_MS);

    bridgeRequests.set(requestId, { resolve, timeoutId });
    window.postMessage({
      source: PLAYER_BRIDGE_SOURCE,
      type: 'REQUEST_SNAPSHOT',
      requestId
    }, window.location.origin);
  });
}

function requestCapturedCaption({ videoId = '', lang = '', kind = '', tlang = '' } = {}) {
  return new Promise((resolve) => {
    if (!videoId) {
      resolve({ data: null, url: '' });
      return;
    }
    const requestId = `${Date.now()}-${++bridgeRequestSequence}`;
    const timeoutId = setTimeout(() => {
      bridgeRequests.delete(requestId);
      resolve({ data: null, url: '' });
    }, PLAYER_SNAPSHOT_TIMEOUT_MS);

    bridgeRequests.set(requestId, { resolve, timeoutId });
    window.postMessage({
      source: PLAYER_BRIDGE_SOURCE,
      type: 'REQUEST_CAPTURED_CAPTION',
      requestId,
      videoId,
      lang,
      kind,
      tlang
    }, window.location.origin);
  });
}

function requestSwitchCaptionTrack(track) {
  return new Promise((resolve) => {
    if (!track) {
      resolve({ ok: false, snapshot: null });
      return;
    }
    const requestId = `${Date.now()}-${++bridgeRequestSequence}`;
    const timeoutId = setTimeout(() => {
      bridgeRequests.delete(requestId);
      resolve({ ok: false, snapshot: null });
    }, PLAYER_SNAPSHOT_TIMEOUT_MS);

    bridgeRequests.set(requestId, { resolve, timeoutId });
    window.postMessage({
      source: PLAYER_BRIDGE_SOURCE,
      type: 'SWITCH_CAPTION_TRACK',
      requestId,
      track
    }, window.location.origin);
  });
}

function cancelTrackLoad() {
  stopFullTrackAiTranslation();
  trackLoadGeneration += 1;
  autoTranslationWindowSequence += 1;
  autoTranslationWindowAnchor = -1;
  autoTranslationAiAnchorCueIndex = -1;
  clearTimeout(trackRetryTimer);
  clearTimeout(translateDebounceTimer);
  trackRetryTimer = null;
  translateDebounceTimer = null;
  if (trackAbortController) trackAbortController.abort();
  trackAbortController = null;
  inflightTranslations.clear();
  resetAiTranslationScheduling();
  aiTranslationAttempts.clear();
  subtitleCacheLoadPromise = null;
  clearTimeout(subtitleCacheSaveTimer);
  subtitleCacheSaveTimer = null;
}

function beginTrackLoad(reason = 'refresh') {
  exportAllowedAiProviders = null;
  if (isOrphaned || !currentSettings.enabled || !isCCAvailable || !isYouTubeWatchPage()) return;

  setLiveAsrConfirmed(false);
  clearTrackBanner();

  const buttonState = getYouTubeCCEnabledFromButton();
  if (buttonState !== null) isYouTubeCCEnabled = buttonState;
  if (isYouTubeCCEnabled !== true) {
    showYouTubeCaptionsDisabledMessage();
    return;
  }

  cancelTrackLoad();
  stopFileRenderer();
  resetLiveAsrBuffer();

  const generation = trackLoadGeneration;
  trackMode = TRACK_MODE.DISCOVERING;
  isAutoGenerated = false;
  currentTrackKey = '';
  currentCueIndex = -1;
  preloadedTranslations.clear();
  translationSources.clear();
  aiTranslationOrigins.clear();
  settledAiTranslations.clear();
  resetAiTranslationScheduling();
  aiTranslationStates.clear();
  lastAiIndicatorSource = '';
  preloadedSentencesList = [];
  liveFallbackExportCues = [];
  showLoadingMessage();

  console.log(`lasDoscas: 开始识别字幕轨道 (${reason})...`);
  preloadFullTrack(generation, 0);
}

function showYouTubeAutoTranslateWarning() {
  stopFileRenderer();
  resetLiveAsrBuffer();
  hideLoadingMessage();
  clearTrackBanner();
  const message = getAutoTranslateSelectionMessage();
  lastText = message;
  lastMatchedSource = '';
  const wrapper = ensureSubtitleContainer();
  if (!wrapper) {
    setTimeout(() => {
      if (trackMode === TRACK_MODE.YOUTUBE_AUTO_TRANSLATE && currentSettings.enabled &&
          isCCAvailable && isYouTubeWatchPage() && !isOrphaned) {
        showYouTubeAutoTranslateWarning();
      }
    }, 150);
    return;
  }
  updateSubtitleContent('\u00A0', '\u00A0', false);
  renderInlineStatus(wrapper, 'auto-translate');
  applyStylesToDOM();
  updateWrapperVisibility();
}

function scheduleTrackRetry(generation, attempt, terminalMode, reason) {
  if (generation !== trackLoadGeneration || isOrphaned || !currentSettings.enabled) return;

    if (attempt >= TRACK_RETRY_DELAYS_MS.length) {
      trackMode = terminalMode;
      if (terminalMode === TRACK_MODE.YOUTUBE_AUTO_TRANSLATE) {
        setLiveAsrConfirmed(false);
        showYouTubeAutoTranslateWarning();
        return;
      }
      if (terminalMode === TRACK_MODE.LIVE_ASR) confirmLiveAsrFallback();
    else setLiveAsrConfirmed(false);
    console.info(`lasDoscas: 字幕轨道预加载未完成，进入 ${terminalMode} 模式：${reason}`);
    // A failed track load must not leave the permanent loading banner up.
    // The native-caption observer can still provide the source line while
    // the retryable state is visible.
    hideLoadingMessage();
    updateWrapperVisibility();
    return;
  }

  const delay = TRACK_RETRY_DELAYS_MS[attempt];
  trackRetryTimer = setTimeout(() => preloadFullTrack(generation, attempt + 1), delay);
}

function buildJson3CandidateUrl(rawUrl, targetLang = '') {
  if (!rawUrl) return '';
  try {
    const url = new URL(rawUrl);
    url.searchParams.set('fmt', 'json3');
    if (targetLang) url.searchParams.set('tlang', targetLang);
    else url.searchParams.delete('tlang');
    return url.toString();
  } catch {
    return '';
  }
}

async function fetchJson3Url(candidateUrl, signal) {
  const timeoutController = new AbortController();
  const abortFromParent = () => timeoutController.abort();
  if (signal?.aborted) timeoutController.abort();
  else signal?.addEventListener('abort', abortFromParent, { once: true });
  const timeoutId = setTimeout(() => timeoutController.abort(), CAPTION_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(candidateUrl, {
      signal: timeoutController.signal,
      credentials: 'include'
    });
    if (!response.ok) throw new Error(`字幕服务器返回 ${response.status}`);

    const text = await response.text();
    if (!text.trim()) throw new Error('字幕文件为空');

    let data;
    try {
      data = JSON.parse(text);
    } catch (error) {
      throw new Error('字幕文件不是有效的 JSON3');
    }

    if (!Array.isArray(data.events)) throw new Error('字幕文件不包含 events');
    return data;
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('字幕文件请求超时');
    throw error;
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', abortFromParent);
  }
}

async function downloadCaptionJson3(trackUrl, signal, targetLang = '', options = {}) {
  const parsedTrackUrl = new URL(trackUrl);
  const captureQuery = {
    videoId: options.capturedTrack?.videoId || parsedTrackUrl.searchParams.get('v') || '',
    lang: options.capturedTrack?.lang || parsedTrackUrl.searchParams.get('lang') || '',
    kind: options.capturedTrack?.kind ?? (parsedTrackUrl.searchParams.get('kind') || ''),
    tlang: targetLang || ''
  };
  const canUseCaptured = options.useCaptured !== false &&
    Boolean(captureQuery.videoId) &&
    typeof requestCapturedCaption === 'function';

  let captured = null;
  if (canUseCaptured) {
    captured = await requestCapturedCaption(captureQuery);
    if (signal?.aborted) throw new Error('字幕文件请求超时');
    if (captured?.data && Array.isArray(captured.data.events) && captured.data.events.length) {
      return captured.data;
    }
  }

  const candidates = [];
  const addCandidate = (rawUrl) => {
    const built = buildJson3CandidateUrl(rawUrl, targetLang);
    if (built && !candidates.includes(built)) candidates.push(built);
  };
  // Prefer a pot-authenticated URL observed from YouTube's native player first.
  addCandidate(captured?.url);
  addCandidate(options.observedCaptionUrl);
  addCandidate(trackUrl);

  let lastError = null;
  for (const candidateUrl of candidates) {
    if (signal?.aborted) throw new Error('字幕文件请求超时');
    try {
      return await fetchJson3Url(candidateUrl, signal);
    } catch (error) {
      lastError = error;
    }
  }

  if (canUseCaptured && !signal?.aborted) {
    const lateCaptured = await requestCapturedCaption(captureQuery);
    if (lateCaptured?.data && Array.isArray(lateCaptured.data.events) && lateCaptured.data.events.length) {
      return lateCaptured.data;
    }
  }

  throw lastError || new Error('字幕文件为空');
}

async function downloadAndParseSubtitles(trackUrl, signal, options = {}) {
  const data = await downloadCaptionJson3(trackUrl, signal, '', options);

  const cues = [];
  const useSpace = isSpaceDelimitedLang(currentSourceLang);
  const mergeRolling = options.mergeRolling === true;

  // Manually authored tracks already carry deliberate cue boundaries. Keeping
  // those events intact prevents a translated track with different sentence
  // segmentation from shifting the visible source line onto the next cue.
  if (!mergeRolling) {
    data.events.forEach((event, eventIndex) => {
      if (!Array.isArray(event.segs)) return;
      const text = normalizeCaptionText(
        event.segs.map((segment) => segment.utf8 || '').join('').replace(/\n/g, ' ')
      );
      if (!text) return;
      const start = Number(event.tStartMs || 0) / 1000;
      const duration = Number(event.dDurationMs || 0) / 1000;
      const end = start + Math.max(duration, 0.6);
      cues.push({
        text,
        start,
        end,
        // Rendering trims overlapping cues below; translation matching needs
        // the authored boundary rather than that shortened display interval.
        originalEnd: end,
        eventStartIndex: eventIndex,
        eventEndIndex: eventIndex
      });
    });

    cues.sort((a, b) => a.start - b.start);
    cues.forEach((cue, index) => {
      const nextCue = cues[index + 1];
      if (nextCue && cue.end >= nextCue.start) {
        cue.end = Math.max(cue.start + 0.5, nextCue.start - 0.04);
      }
    });

    if (!cues.length) throw new Error('字幕文件没有可显示文本');
    return cues;
  }

  // Display durations in rolling tracks overlap: they describe how long a
  // row stays on screen, not when its words were spoken. Retain a character
  // map to word times through deduplication, sentence splitting and paging.
  const sourceEvents = data.events.map((event, eventIndex) => ({
    event,
    eventIndex,
    start: Number(event.tStartMs || 0) / 1000,
    text: Array.isArray(event.segs)
      ? normalizeCaptionText(event.segs.map((segment) => segment.utf8 || '').join(''))
      : ''
  })).filter((entry) => entry.text).sort((a, b) => a.start - b.start);

  let buffer = '';
  let bufferSpans = [];
  let previousEventText = '';
  let previousEventEnd = -1;
  let lastWordStart = -1;

  const sliceSpan = (span, from, to, shift = 0) => {
    const startIndex = Math.max(from, span.startIndex);
    const endIndex = Math.min(to, span.endIndex);
    const length = Math.max(1, span.endIndex - span.startIndex);
    return {
      ...span,
      startIndex: startIndex - shift,
      endIndex: endIndex - shift,
      start: span.start + (span.end - span.start) * (startIndex - span.startIndex) / length,
      end: span.start + (span.end - span.start) * (endIndex - span.startIndex) / length,
      eventTextStart: span.eventTextStart + startIndex - span.startIndex,
      eventTextEnd: span.eventTextEnd - (span.endIndex - endIndex)
    };
  };

  const emitPrefix = (endIndex = buffer.length) => {
    const text = normalizeCaptionText(buffer.slice(0, endIndex));
    const timingSpans = bufferSpans.filter((span) => span.startIndex < text.length)
      .map((span) => sliceSpan(span, 0, text.length));
    if (text && timingSpans.length) {
      const first = timingSpans[0];
      const last = timingSpans[timingSpans.length - 1];
      const cue = {
        text,
        start: first.start,
        end: Math.max(last.end, first.start + 0.001),
        timingSpans,
        eventStartIndex: first.eventIndex,
        eventEndIndex: last.eventIndex,
        translationRangeComplete: first.eventTextStart === 0 && last.eventTextEnd === last.eventTextLength
      };
      const previousCue = cues[cues.length - 1];
      if (previousCue && cue.start <= previousCue.start) {
        // Coarse/equal timestamps cannot describe two sequential intervals.
        // Keep both texts together rather than sorting one behind the other.
        const join = useSpace ? ' ' : '';
        const shift = previousCue.text.length + join.length;
        previousCue.text += join + cue.text;
        previousCue.end = Math.max(previousCue.end, cue.end);
        previousCue.timingSpans.push(...timingSpans.map((span) => ({
          ...span, startIndex: span.startIndex + shift, endIndex: span.endIndex + shift
        })));
        previousCue.eventEndIndex = cue.eventEndIndex;
        previousCue.translationRangeComplete = false;
      } else {
        cues.push(cue);
      }
    }
    const remainder = normalizeCaptionText(buffer.slice(endIndex));
    const consumed = buffer.length - remainder.length;
    bufferSpans = bufferSpans.filter((span) => span.endIndex > consumed)
      .map((span) => sliceSpan(span, consumed, buffer.length, consumed));
    buffer = remainder;
    return consumed;
  };

  const flushCompletedSentences = () => {
    const { completed } = splitCompletedCaptionSentences(buffer, currentSourceLang);
    let consumed = 0;
    completed.forEach((sentence) => {
      consumed += emitPrefix(sentence.endIndex - consumed);
    });
  };

  sourceEvents.forEach(({ event, eventIndex, start, text: segmentText }, sourceIndex) => {
    const end = start + Math.max(Number(event.dDurationMs || 0) / 1000, 0.6);
    const nextEventStart = sourceEvents[sourceIndex + 1]?.start ?? end;
    const gap = bufferSpans.length ? start - bufferSpans[bufferSpans.length - 1].end : 0;
    const startsNewSpeaker = event.segs.some((segment) =>
      segment.isSpeakerChange === 1 || /^>>/.test(segment.utf8 || '')
    );

    if (buffer && (gap > ASR_STRUCTURAL_GAP_SECONDS || startsNewSpeaker)) {
      emitPrefix();
      previousEventText = '';
      previousEventEnd = -1;
    }

    const overlapsPreviousEvent = previousEventEnd >= 0 && start <= previousEventEnd + 0.1;
    const textToAppend = overlapsPreviousEvent
      ? getRollingAsrDelta(previousEventText, segmentText, useSpace)
      : segmentText;
    previousEventText = segmentText;
    previousEventEnd = end;
    if (!textToAppend) return;

    let rawText = '';
    const entries = [];
    event.segs.forEach((segment) => {
      rawText += segment.utf8 || '';
      const text = normalizeCaptionText(segment.utf8 || '');
      if (!text) return;
      const endIndex = normalizeCaptionText(rawText).length;
      entries.push({
        text, startIndex: endIndex - text.length, endIndex,
        time: Number.isFinite(segment.tOffsetMs) && segment.tOffsetMs >= 0
          ? start + segment.tOffsetMs / 1000 : null
      });
    });

    // Use the next original row as the fallback boundary. Explicit word
    // offsets are authoritative even when rolling snapshots overlap that row.
    const latestWordStart = Math.max(start, ...entries.map((entry) => entry.time ?? start));
    const rowEnd = nextEventStart > latestWordStart
      ? Math.min(end, nextEventStart) : Math.max(end, latestWordStart + 0.001);
    const anchors = new Map([[0, start], [segmentText.length, rowEnd]]);
    entries.forEach((entry) => {
      if (entry.time !== null) anchors.set(entry.startIndex, entry.time);
    });
    let anchorTime = start;
    const sortedAnchors = [...anchors].sort((a, b) => a[0] - b[0]).map(([offset, time]) => {
      anchorTime = Math.max(anchorTime, time);
      return { offset, time: anchorTime };
    });
    const timeAtOffset = (offset) => {
      const index = sortedAnchors.findIndex((anchor) => anchor.offset > offset);
      if (index < 0) return sortedAnchors[sortedAnchors.length - 1].time;
      const left = sortedAnchors[Math.max(0, index - 1)];
      const right = sortedAnchors[index];
      return left.time + (right.time - left.time) *
        (offset - left.offset) / Math.max(1, right.offset - left.offset);
    };

    const deltaStart = segmentText.length - textToAppend.length;
    const join = buffer && useSpace ? ' ' : '';
    const shift = buffer.length + join.length - deltaStart;
    entries.forEach((entry) => {
      const words = entry.text.matchAll(useSpace ? /\S+/gu : /\S/gu);
      for (const word of words) {
        const startIndex = entry.startIndex + word.index;
        const endIndex = startIndex + word[0].length;
        if (endIndex <= deltaStart) continue;
        const keptStart = Math.max(startIndex, deltaStart);
        const wordStart = Math.max(lastWordStart, timeAtOffset(keptStart));
        bufferSpans.push({
          startIndex: keptStart + shift,
          endIndex: endIndex + shift,
          start: wordStart,
          end: Math.max(wordStart, timeAtOffset(endIndex)),
          eventIndex,
          eventTextStart: keptStart,
          eventTextEnd: endIndex,
          eventTextLength: segmentText.length
        });
        lastWordStart = wordStart;
      }
    });
    buffer += join + textToAppend;
    flushCompletedSentences();

    const emergencyCharLimit = useSpace
      ? ASR_EMERGENCY_MAX_CHARS
      : ASR_EMERGENCY_MAX_COMPACT_CHARS;
    while (bufferSpans.length && (buffer.length >= emergencyCharLimit ||
        bufferSpans[bufferSpans.length - 1].end - bufferSpans[0].start >= ASR_EMERGENCY_MAX_DURATION_SECONDS)) {
      const eligible = bufferSpans.filter((span) => span.endIndex <= emergencyCharLimit &&
        span.start < bufferSpans[0].start + ASR_EMERGENCY_MAX_DURATION_SECONDS);
      emitPrefix(eligible.length
        ? eligible[eligible.length - 1].endIndex
        : Math.min(bufferSpans[0].endIndex, emergencyCharLimit));
    }
  });
  emitPrefix();

  cues.forEach((cue, index) => {
    const nextCue = cues[index + 1];
    if (nextCue && cue.end >= nextCue.start) {
      // Starts already follow word order. Trim only the display tail, without
      // imposing a minimum duration that would overlap the following cue.
      cue.end = nextCue.start - Math.min(0.04, (nextCue.start - cue.start) / 2);
    }
  });

  if (!cues.length) throw new Error('字幕文件没有可显示文本');
  return cues;
}

function isSameCaptionLanguage(sourceLang, targetLang) {
  const normSource = String(sourceLang || '').trim().toLowerCase().replace(/_/g, '-');
  const normTarget = String(targetLang || '').trim().toLowerCase().replace(/_/g, '-');
  if (!normSource || !normTarget) return false;
  if (normSource === normTarget) return true;
  const sourceBase = normSource.split('-')[0];
  const targetBase = normTarget.split('-')[0];
  if (sourceBase !== targetBase) return false;
  if (sourceBase === 'zh') {
    const isTrad = (code) => /-(tw|hk|mo|hant)/.test(code);
    return isTrad(normSource) === isTrad(normTarget);
  }
  return true;
}

function isSuspiciouslyOversizedTranslation(sourceText, translatedText) {
  const src = String(sourceText || '').trim();
  const trans = String(translatedText || '').trim();
  const srcLen = src.length;
  const transLen = trans.length;
  if (!srcLen || !transLen) return false;
  const hasCjkTrans = /[一-鿿぀-ヿ가-힯]/.test(trans);
  const isLatinSource = !/[一-鿿぀-ヿ가-힯]/.test(src);
  if (hasCjkTrans && isLatinSource && transLen >= 45 && transLen > Math.max(srcLen * 1.8, srcLen + 25)) {
    return true;
  }
  return transLen > 240 && transLen > Math.max(srcLen * 6, srcLen + 200);
}

function getVerifiedManualTranslationMatches(sourceCues, translatedEvents) {
  const candidatesByCue = new Map();
  const candidateUseCounts = new Map();
  // Allow small timestamp rounding differences only when BOTH boundaries
  // agree. Mere overlap (or a nearby start) cannot establish text ownership.
  const boundaryTolerance = 0.12;
  sourceCues.forEach((cue) => {
    const originalEnd = cue.originalEnd ?? cue.end;
    const candidates = translatedEvents.filter(({ start, end, text }) =>
      text && Math.abs(start - cue.start) <= boundaryTolerance &&
      Math.abs(end - originalEnd) <= boundaryTolerance
    );
    candidatesByCue.set(cue, candidates);
    candidates.forEach((candidate) => {
      candidateUseCounts.set(candidate, (candidateUseCounts.get(candidate) || 0) + 1);
    });
  });

  const matches = new Map();
  candidatesByCue.forEach((candidates, cue) => {
    if (candidates.length !== 1 || candidateUseCounts.get(candidates[0]) !== 1) return;
    matches.set(cue, candidates[0]);
  });
  return matches;
}

function seedTranslationsFromYouTubeTrack(sourceCues, translatedData, targetLang, rolling = isAutoGenerated) {
  if (!Array.isArray(translatedData?.events)) return 0;

  const useSpace = isSpaceDelimitedLang(targetLang);
  const mappedPairs = [];
  const sourceEventRangeCounts = new Map();
  if (rolling) {
    sourceCues.forEach((cue) => {
      const rangeKey = `${cue.eventStartIndex}:${cue.eventEndIndex}`;
      sourceEventRangeCounts.set(rangeKey, (sourceEventRangeCounts.get(rangeKey) || 0) + 1);
    });
  }
  const translatedEvents = translatedData.events.map((event, index) => {
    const start = Number(event?.tStartMs || 0) / 1000;
    const duration = Number(event?.dDurationMs || 0) / 1000;
    const text = Array.isArray(event?.segs)
      ? normalizeCaptionText(event.segs.map((segment) => segment.utf8 || '').join('').replace(/\n/g, ' '))
      : '';
    return { event, index, start, end: start + Math.max(duration, 0.6), text };
  });
  const manualMatches = rolling
    ? null
    : getVerifiedManualTranslationMatches(sourceCues, translatedEvents);

  sourceCues.forEach((cue) => {
    if (cue.eventStartIndex < 0 || cue.eventEndIndex < cue.eventStartIndex) return;
    let candidates;
    if (rolling) {
      // A sentence may start/end inside a source event. Translating the full
      // event range would then import words from an adjacent sentence.
      if (cue.translationRangeComplete === false) return;
      const rangeKey = `${cue.eventStartIndex}:${cue.eventEndIndex}`;
      if (sourceEventRangeCounts.get(rangeKey) !== 1) return;
      const translatedAnchor = translatedData.events[cue.eventStartIndex];
      const translatedAnchorStart = Number(translatedAnchor?.tStartMs || 0) / 1000;
      if (!translatedAnchor || Math.abs(translatedAnchorStart - cue.start) > 2.5) return;
      candidates = translatedEvents.filter(({ index }) =>
        index >= cue.eventStartIndex && index <= cue.eventEndIndex
      );
    } else {
      // YouTube can merge or split translated events. Leave ambiguous cues
      // unmapped so the normal per-cue translation path handles them safely.
      const match = manualMatches.get(cue);
      if (!match) return;
      candidates = [match];
    }

    let translatedText = '';
    for (const candidate of candidates) {
      const eventText = candidate.text;
      if (!eventText) continue;

      // Translated ASR tracks can also contain rolling snapshots. Keep the
      // expanded snapshot rather than appending the same words twice.
      if (translatedText && eventText.startsWith(translatedText)) {
        translatedText = eventText;
      } else if (!translatedText.endsWith(eventText)) {
        translatedText += `${translatedText && useSpace ? ' ' : ''}${eventText}`;
      }
    }

    translatedText = normalizeCaptionText(translatedText);
    if (rolling && translatedText) {
      const { completed, remainder } = splitCompletedCaptionSentences(translatedText, targetLang);
      if (completed.length !== 1 || remainder) return;
      translatedText = completed[0].text;
    }
    if (translatedText && !isSuspiciouslyOversizedTranslation(cue.text, translatedText)) {
      mappedPairs.push([cue.text, translatedText]);
    }
  });

  const sourcePrefix = (currentSourceLang || '').toLowerCase().split('-')[0];
  const targetPrefix = (targetLang || '').toLowerCase().split('-')[0];
  if (sourcePrefix !== targetPrefix && mappedPairs.length >= 3) {
    const identicalCount = mappedPairs.filter(([source, translation]) => source === translation).length;
    if (identicalCount / mappedPairs.length > 0.8) return 0;
  }

  mappedPairs.forEach(([source, translation]) => {
    if (isAiTranslationSource(translationSources.get(source))) return;
    preloadedTranslations.set(source, translation);
    translationSources.set(source, 'standard');
  });
  scheduleSubtitleTranslationCacheSave();
  return mappedPairs.length;
}

function waitForTranslationWarmup(translationPromise) {
  return Promise.race([
    translationPromise,
    new Promise((resolve) => setTimeout(() => resolve(null), YOUTUBE_TRANSLATION_WARMUP_MS))
  ]);
}

function getCueVisibleEnd(cueIndex) {
  const cue = preloadedSentencesList[cueIndex];
  if (!cue) return -1;
  const nextCue = preloadedSentencesList[cueIndex + 1];
  const extendedEnd = cue.end + 0.45;
  return nextCue
    ? Math.min(extendedEnd, nextCue.start - 0.01)
    : extendedEnd;
}

function findCueIndexAtTime(time) {
  if (!preloadedSentencesList.length || time < 0) return -1;

  const currentCue = preloadedSentencesList[currentCueIndex];
  if (currentCue && time >= currentCue.start && time <= getCueVisibleEnd(currentCueIndex)) {
    return currentCueIndex;
  }

  let low = 0;
  let high = preloadedSentencesList.length - 1;
  let candidate = -1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (preloadedSentencesList[middle].start <= time) {
      candidate = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  if (candidate < 0) return -1;
  const cue = preloadedSentencesList[candidate];
  return time <= getCueVisibleEnd(candidate) ? candidate : -1;
}

function findNextCueIndexAtTime(time) {
  const activeIndex = findCueIndexAtTime(time);
  if (activeIndex >= 0) return activeIndex;

  let low = 0;
  let high = preloadedSentencesList.length - 1;
  let candidate = -1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (preloadedSentencesList[middle].start >= time) {
      candidate = middle;
      high = middle - 1;
    } else {
      low = middle + 1;
    }
  }
  return candidate;
}

function getTranslationRequestKey(sourceText, generation, lang = currentSettings.lang) {
  return `${generation}|${lang}|${sourceText}`;
}

function getAiRequestKey(sourceText, generation, lang = currentSettings.lang) {
  return `ai|${getTranslationRequestKey(sourceText, generation, lang)}`;
}

function getAiBatchContext(texts) {
  if (!texts.length || !preloadedSentencesList.length) return [];
  const firstIndex = preloadedSentencesList.findIndex((cue) => cue.text === texts[0]);
  if (firstIndex <= 0) return [];
  return Array.from(new Set(
    preloadedSentencesList
      .slice(Math.max(0, firstIndex - AI_TRANSLATION_CONTEXT_CUE_LIMIT), firstIndex)
      .map((cue) => cue.text)
      .filter(Boolean)
  ));
}

function buildAiBatchPayload(texts, contextTexts = getAiBatchContext(texts)) {
  const context = Array.from(new Set(contextTexts.filter(Boolean)))
    .slice(-AI_TRANSLATION_CONTEXT_CUE_LIMIT);
  return `${AI_BATCH_PAYLOAD_PREFIX}${JSON.stringify({
    c: context,
    i: texts.map((text, index) => [index, text])
  })}`;
}

function getAiBatchTextWeight(texts) {
  return texts.reduce((total, text) => total + Array.from(text).reduce(
    (weight, character) => weight + (character.charCodeAt(0) > 0x7f ? 3 : 1),
    0
  ), 0);
}

function isAiBatchLargeEnough(texts, allowShortBatch = false) {
  return texts.length >= AI_TRANSLATION_MIN_BATCH_CUES &&
    (allowShortBatch || texts.length >= AI_TRANSLATION_FORCE_BATCH_CUES ||
      getAiBatchTextWeight(texts) >= AI_TRANSLATION_MIN_BATCH_TEXT_WEIGHT);
}

function parseAiBatchResponse(responseText, texts) {
  return globalThis.LasDoscasShared.parseAiBatchResponseByIndex(responseText, texts);
}

function getAppliedAiResult(sourceText) {
  const source = translationSources.get(sourceText);
  const text = preloadedTranslations.get(sourceText) || '';
  return text && isAiTranslationSource(source) ? { text, source, cached: false } : null;
}

function isAiRetryCoolingDown(requestKey) {
  const retryAt = failedAiTranslations.get(requestKey) || 0;
  if (retryAt > Date.now()) return true;
  failedAiTranslations.delete(requestKey);
  return false;
}

function markAiRetryFailure(sourceText, generation) {
  failedAiTranslations.set(
    getAiRequestKey(sourceText, generation),
    Date.now() + AI_TRANSLATION_RETRY_COOLDOWN_MS
  );
}

function applyAiTranslation(sourceText, result, generation) {
  if (!result?.text || !isAiTranslationSource(result.source) || generation !== trackLoadGeneration ||
      !currentSettings.enabled || !currentSettings.aiEnabled ||
      isSuspiciouslyOversizedTranslation(sourceText, result.text)) return false;
  const origin = result.cached ? 'cache' : 'live';
  aiTranslationOrigins.set(sourceText, origin);
  failedAiTranslations.delete(getAiRequestKey(sourceText, generation));
  setAiIndicatorSessionState('enhanced', origin);
  preloadedTranslations.set(sourceText, result.text);
  translationSources.set(sourceText, result.source);
  aiTranslationStates.set(sourceText, 'enhanced');
  scheduleSubtitleTranslationCacheSave();
  if (trackMode === TRACK_MODE.FILE_READY && sourceText === lastMatchedSource) {
    renderFileCue();
  } else if (sourceText === lastText) {
    hideLoadingMessage();
    updateSubtitleContent(sourceText, result.text, false, result.source, 'enhanced');
  } else {
    setAiTranslationState(sourceText, 'enhanced');
  }
  return true;
}

function discardPendingAiPrefetch() {
  if (!pendingAiPrefetchJob) return;
  pendingAiPrefetchJob.texts.forEach((sourceText) => {
    queuedAiTranslations.delete(getAiRequestKey(sourceText, pendingAiPrefetchJob.generation));
  });
  pendingAiPrefetchJob.resolve([]);
  pendingAiPrefetchJob = null;
}

function resetAiTranslationScheduling() {
  cancelAiPlaybackRequests();
  discardPendingAiPrefetch();
  if (pendingVisibleAiJob) pendingVisibleAiJob.resolve({ text: '', source: '' });
  activeAiPrefetchJob = null;
  activeVisibleAiJob = null;
  pendingVisibleAiJob = null;
  queuedAiTranslations.clear();
  pendingRealtimeAiTranslations.clear();
  failedAiTranslations.clear();
  inflightAiTranslations.clear();
  aiIndicatorSessionState = 'standby';
  aiIndicatorSessionOrigin = '';
}

function removeFromPendingAiPrefetch(sourceText, generation) {
  const job = pendingAiPrefetchJob;
  if (!job || job.generation !== generation || !job.texts.includes(sourceText)) return false;
  job.texts = job.texts.filter((text) => text !== sourceText);
  queuedAiTranslations.delete(getAiRequestKey(sourceText, generation));
  if (!job.texts.length) {
    pendingAiPrefetchJob = null;
    job.resolve([]);
  }
  return true;
}

function maybeStartNextAiJob() {
  if (!activeVisibleAiJob && pendingVisibleAiJob) {
    const nextVisibleJob = pendingVisibleAiJob;
    pendingVisibleAiJob = null;
    runVisibleAiJob(nextVisibleJob);
    return;
  }
  if (!activeVisibleAiJob && !activeAiPrefetchJob && pendingAiPrefetchJob) {
    const nextPrefetchJob = pendingAiPrefetchJob;
    pendingAiPrefetchJob = null;
    runAiPrefetchJob(nextPrefetchJob);
    return;
  }
  if (!activeVisibleAiJob && !activeAiPrefetchJob) flushRealtimeAiBatch();
}

function refreshAiIndicatorSessionState() {
  if (aiIndicatorSessionState === 'enhanced') return;
  setAiIndicatorSessionState(
    activeVisibleAiJob || activeAiPrefetchJob ? 'processing' : 'standby'
  );
}

function runVisibleAiJob(job) {
  if (job.generation !== trackLoadGeneration || isOrphaned || !currentSettings.enabled) {
    job.resolve({ text: '', source: '' });
    return job.promise;
  }

  activeVisibleAiJob = job;
  setAiIndicatorSessionState('processing');
  setAiTranslationState(job.sourceText, 'processing');
  requestAiTranslation(
    job.sourceText,
    currentSettings.lang,
    'visible'
  ).then((result) => {
    if (applyAiTranslation(job.sourceText, result, job.generation)) {
      settledAiTranslations.add(job.requestKey);
    } else if (job.generation === trackLoadGeneration) {
      markAiRetryFailure(job.sourceText, job.generation);
      setAiTranslationState(job.sourceText, 'standby');
    }
    return result;
  }).catch(() => {
    if (job.generation === trackLoadGeneration) {
      markAiRetryFailure(job.sourceText, job.generation);
      setAiTranslationState(job.sourceText, 'standby');
    }
    return { text: '', source: '' };
  }).then((result) => {
    inflightAiTranslations.delete(job.requestKey);
    job.resolve(result);
    if (activeVisibleAiJob === job) {
      activeVisibleAiJob = null;
      maybeStartNextAiJob();
      refreshAiIndicatorSessionState();
    }
    return result;
  });
  inflightAiTranslations.set(job.requestKey, job.promise);
  return job.promise;
}

function flushRealtimeAiBatch(generation = trackLoadGeneration) {
  if (generation !== trackLoadGeneration || pendingAiPrefetchJob) return null;
  const texts = Array.from(pendingRealtimeAiTranslations.values())
    .filter((entry) => entry.generation === generation)
    .map((entry) => entry.sourceText)
    .slice(0, AI_TRANSLATION_BATCH_CUE_LIMIT);
  const allowShortBatch = aiIndicatorSessionState !== 'enhanced' || texts.length >= AI_TRANSLATION_VISIBLE_BATCH_CUE_LIMIT;
  if (!isAiBatchLargeEnough(texts, allowShortBatch)) return null;

  const request = startAiBatchEnhancement(texts, generation, {
    priority: 'visible',
    allowShortBatch,
    contextTexts: []
  });
  if (!request) return null;
  texts.forEach((text) => pendingRealtimeAiTranslations.delete(getAiRequestKey(text, generation)));
  Promise.resolve(request).finally(() => {
    if (generation === trackLoadGeneration) flushRealtimeAiBatch(generation);
  });
  return request;
}

function startAiEnhancement(sourceText, generation = trackLoadGeneration) {
  if (!canRunAiPlayback() || !sourceText || !currentSettings.aiEnabled || !currentSettings.showTrans ||
      generation !== trackLoadGeneration) return null;
  // Downloaded subtitle tracks always have neighboring cues available. They
  // must use startAiBatchEnhancement() so an on-demand miss cannot create a
  // one-cue provider request during warmup or playback.
  if (trackMode === TRACK_MODE.FILE_WARMING || trackMode === TRACK_MODE.FILE_READY) return null;
  if (isAiTranslationSource(translationSources.get(sourceText))) return null;
  if (sourceText.length > AI_TRANSLATION_MAX_CHARS) return null;
  const requestKey = getAiRequestKey(sourceText, generation);
  if (inflightAiTranslations.has(requestKey)) return inflightAiTranslations.get(requestKey);
  if (activeAiPrefetchJob?.generation === generation &&
      activeAiPrefetchJob.texts.includes(sourceText)) {
    return activeAiPrefetchJob.promise.then(() => getAppliedAiResult(sourceText) || { text: '', source: '' });
  }
  if (pendingVisibleAiJob?.requestKey === requestKey) return pendingVisibleAiJob.promise;
  if (settledAiTranslations.has(requestKey)) return null;
  if ((aiTranslationAttempts.get(requestKey) || 0) >= AI_MAX_ATTEMPTS_PER_CUE) return null;
  if (isAiRetryCoolingDown(requestKey)) return null;

  if (pendingAiPrefetchJob?.generation === generation &&
      pendingAiPrefetchJob.texts.includes(sourceText)) {
    // The visible cue is already included in a batch. Elevate that batch
    // instead of extracting the cue into another one-line provider request.
    pendingAiPrefetchJob.priority = 'visible';
    return pendingAiPrefetchJob.promise.then(() =>
      getAppliedAiResult(sourceText) || { text: '', source: '' }
    );
  }

  pendingRealtimeAiTranslations.set(requestKey, { sourceText, generation });
  setAiTranslationState(sourceText, 'standby');
  return flushRealtimeAiBatch(generation);
}

async function ensureCueTranslation(sourceText, generation = trackLoadGeneration, options = {}) {
  if (!sourceText) return '';
  if (preloadedTranslations.has(sourceText)) {
    const cachedTranslation = preloadedTranslations.get(sourceText);
    if (currentSettings.aiEnabled && !isAiTranslationSource(translationSources.get(sourceText))) {
      const canUseAi = !options.skipAi && sourceText.length <= AI_TRANSLATION_MAX_CHARS;
      const aiRequest = canUseAi ? startAiEnhancement(sourceText, generation) : null;
      if (!currentSettings.aiFallback && canUseAi && aiRequest) {
        return aiRequest.then(() => preloadedTranslations.get(sourceText) || '').catch(() => '');
      }
    }
    return cachedTranslation;
  }
  const requestKey = getTranslationRequestKey(sourceText, generation);
  if (inflightTranslations.has(requestKey)) return inflightTranslations.get(requestKey);

  const aiRequest = currentSettings.aiEnabled && !options.skipAi
    ? startAiEnhancement(sourceText, generation)
    : null;
  if (currentSettings.aiEnabled && !currentSettings.aiFallback && !options.skipAi && aiRequest) {
    return aiRequest.then(() => preloadedTranslations.get(sourceText) || '').catch(() => '');
  }

  const request = requestTranslation(sourceText).then((result) => {
    inflightTranslations.delete(requestKey);
    if (!result.text || generation !== trackLoadGeneration) return result.text || '';
    if (!isAiTranslationSource(translationSources.get(sourceText))) {
      preloadedTranslations.set(sourceText, result.text);
      translationSources.set(sourceText, result.source || 'standard');
      scheduleSubtitleTranslationCacheSave();
      if (sourceText === lastMatchedSource && trackMode === TRACK_MODE.FILE_READY) renderFileCue();
      else if (sourceText === lastText) {
        hideLoadingMessage();
        updateSubtitleContent(sourceText, result.text, false, result.source || 'standard');
      }
    }
    return preloadedTranslations.get(sourceText) || result.text;
  });
  inflightTranslations.set(requestKey, request);
  return request;
}

function displayFileCue(cueIndex, translation = '', playbackTime = null, options = {}) {
  const cue = preloadedSentencesList[cueIndex];
  if (!cue || cueIndex !== currentCueIndex || trackMode !== TRACK_MODE.FILE_READY) return;

  const translationSource = translationSources.get(cue.text) || '';
  const aiState = getAiDisplayState(cue.text, translationSource);
  const cacheKey = `${currentSourceLang}|${currentSettings.lang}|${translationSource}|${aiState}|${translation}`;
  const displayPartsChanged = cue.displayPartsCacheKey !== cacheKey;
  if (displayPartsChanged) {
    cue.displayPartsCacheKey = cacheKey;
    cue.displayParts = buildBilingualDisplayParts(cue.text, translation, cue.end - cue.start, cue.timingSpans);
  }
  const effectivePlaybackTime = Number.isFinite(playbackTime)
    ? playbackTime
    : getPlayerVideoElement()?.currentTime ?? cue.start;
  const partIndex = getDisplayPartIndex(cue, cue.displayParts, effectivePlaybackTime);
  if (!displayPartsChanged && cueIndex === renderedFileCueIndex && partIndex === renderedFileCuePartIndex) {
    if (!options.keepPending) pendingFileCueIndex = -1;
    return;
  }
  const displayPart = getStableDisplayPart(cue.displayParts, partIndex);
  renderedFileCueIndex = cueIndex;
  renderedFileCuePartIndex = partIndex;
  if (!options.keepPending) pendingFileCueIndex = -1;
  hideLoadingMessage();
  lastMatchedSource = cue.text;
  lastText = displayPart.source;
  const waitingForAi = !displayPart.translation && currentSettings.aiEnabled && currentSettings.showTrans;
  updateSubtitleContent(
    displayPart.source,
    waitingForAi ? '' : displayPart.translation,
    false,
    translationSource,
    aiState
  );
}

function shouldRefreshVisibleFileAiLookahead(cueIndex, anchorCueIndex) {
  const refreshStride = Math.max(1, Math.floor(AI_TRANSLATION_BATCH_CUE_LIMIT / 2));
  return anchorCueIndex < 0 ||
    cueIndex < anchorCueIndex ||
    cueIndex >= anchorCueIndex + refreshStride;
}

function startVisibleFileAiWindow(cueIndex, generation = trackLoadGeneration) {
  if (!canRunAiPlayback() || !currentSettings.aiEnabled || !currentSettings.showTrans ||
      generation !== trackLoadGeneration || cueIndex < 0) return null;
  const visibleText = preloadedSentencesList[cueIndex]?.text;
  const visibleRequestKey = visibleText ? getAiRequestKey(visibleText, generation) : '';
  const visibleNeedsBatch = Boolean(
    visibleText &&
    !isAiTranslationSource(translationSources.get(visibleText)) &&
    !settledAiTranslations.has(visibleRequestKey) &&
    (aiTranslationAttempts.get(visibleRequestKey) || 0) < AI_MAX_ATTEMPTS_PER_CUE &&
    !isAiTranslationScheduled(visibleText, generation) &&
    !isAiRetryCoolingDown(visibleRequestKey)
  );

  const shouldRefreshLookahead = shouldRefreshVisibleFileAiLookahead(
    cueIndex,
    visibleFileAiWindowAnchorCueIndex
  );
  if (!visibleNeedsBatch && (!shouldRefreshLookahead || isAutoGenerated)) return null;
  visibleFileAiWindowAnchorCueIndex = cueIndex;

  // Put the visible cue at the front of a small high-priority batch. Larger
  // background batches take over after the first screen has been covered.
  const texts = [];
  const lookaheadEnd = preloadedSentencesList[cueIndex]?.start + AI_TRANSLATION_LOOKAHEAD_SECONDS;
  for (let index = cueIndex;
       index < Math.min(cueIndex + AI_TRANSLATION_BATCH_CUE_LIMIT, preloadedSentencesList.length);
       index += 1) {
    if (preloadedSentencesList[index]?.start > lookaheadEnd) break;
    const text = preloadedSentencesList[index]?.text;
    if (!text || texts.includes(text) || isAiTranslationSource(translationSources.get(text)) ||
        settledAiTranslations.has(getAiRequestKey(text, generation)) ||
        queuedAiTranslations.has(getAiRequestKey(text, generation))) continue;
    texts.push(text);
  }
  return startResponsiveAiBatches(texts, generation);
}

function renderFileCue() {
  if (trackMode !== TRACK_MODE.FILE_READY || isOrphaned || !currentSettings.enabled) return;
  const video = getPlayerVideoElement();
  if (!video) return;

  const playbackTime = video.currentTime;
  if (isAutoGenerated && pendingFileCueIndex >= 0 && renderedFileCueIndex >= 0 &&
      pendingFileCueIndex !== renderedFileCueIndex) {
    const displayedCue = preloadedSentencesList[renderedFileCueIndex];
    if (displayedCue && playbackTime > getCueVisibleEnd(renderedFileCueIndex)) {
      renderedFileCueIndex = -1;
      renderedFileCuePartIndex = -1;
      clearSubtitleContent();
    }
  }

  const nextCueIndex = findCueIndexAtTime(playbackTime);
  if (nextCueIndex < 0) {
    if (isAutoGenerated) refreshAutoTranslationWindow(playbackTime);
    clearTimeout(fileCueTranslationGraceTimer);
    fileCueTranslationGraceTimer = null;
    clearTimeout(fileCueTranslationRetryTimer);
    fileCueTranslationRetryTimer = null;
    pendingFileCueIndex = -1;
    renderedFileCueIndex = -1;
    renderedFileCuePartIndex = -1;
    if (lastMatchedSource || lastText) clearSubtitleContent();
    currentCueIndex = -1;
    return;
  }

  currentCueIndex = nextCueIndex;
  const cue = preloadedSentencesList[nextCueIndex];
  if (isAutoGenerated) refreshAutoTranslationWindow(playbackTime);
  if (currentSettings.aiEnabled) startVisibleFileAiWindow(nextCueIndex);
  const translation = preloadedTranslations.get(cue.text);
  if (nextCueIndex === renderedFileCueIndex) {
    if (pendingFileCueIndex === nextCueIndex && !translation) return;
    displayFileCue(nextCueIndex, translation || '', playbackTime);
    return;
  }
  if (nextCueIndex === pendingFileCueIndex) return;

  clearTimeout(fileCueTranslationGraceTimer);
  fileCueTranslationGraceTimer = null;
  clearTimeout(fileCueTranslationRetryTimer);
  fileCueTranslationRetryTimer = null;
  pendingFileCueIndex = nextCueIndex;
  if (!currentSettings.showTrans) {
    displayFileCue(nextCueIndex, '', playbackTime);
    return;
  }

  if (translation) {
    displayFileCue(nextCueIndex, translation, playbackTime);
    return;
  }

  // Nearby cues are normally warm before playback reaches them. On a seek or
  // cache miss, allow the fast standard provider one short grace period so the
  // two rows can still paint together. The source is never held indefinitely.
  if (renderedFileCueIndex >= 0 && renderedFileCueIndex !== nextCueIndex) {
    clearSubtitleContent();
  }
  // FILE_READY always has neighboring cue context available through
  // startVisibleFileAiWindow(). Keep this immediate miss path on the standard
  // provider so it cannot regress into a one-cue AI request.
  const translationRequest = ensureCueTranslation(cue.text, trackLoadGeneration, { skipAi: true });
  const finishPendingCue = () => {
    if (nextCueIndex !== currentCueIndex || pendingFileCueIndex !== nextCueIndex) return;
    const readyTranslation = preloadedTranslations.get(cue.text);
    if (readyTranslation) {
      clearTimeout(fileCueTranslationGraceTimer);
      fileCueTranslationGraceTimer = null;
      clearTimeout(fileCueTranslationRetryTimer);
      fileCueTranslationRetryTimer = null;
      displayFileCue(nextCueIndex, readyTranslation, getPlayerVideoElement()?.currentTime);
      return;
    }

    displayFileCue(nextCueIndex, '', getPlayerVideoElement()?.currentTime, { keepPending: true });
    clearTimeout(fileCueTranslationRetryTimer);
    fileCueTranslationRetryTimer = setTimeout(() => {
      if (nextCueIndex !== currentCueIndex || pendingFileCueIndex !== nextCueIndex) return;
      fileCueTranslationRetryTimer = null;
      pendingFileCueIndex = -1;
      renderFileCue();
    }, AUTO_FILE_TRANSLATION_RETRY_MS);
  };
  translationRequest.then(finishPendingCue);
  fileCueTranslationGraceTimer = setTimeout(() => {
    fileCueTranslationGraceTimer = null;
    finishPendingCue();
  }, FILE_CUE_TRANSLATION_GRACE_MS);
}

function startFileRenderer() {
  stopFileRenderer();
  renderFileCue();
  const renderInterval = isAutoGenerated ? AUTO_FILE_RENDER_INTERVAL_MS : FILE_RENDER_INTERVAL_MS;
  fileRendererTimer = setInterval(() => {
    if (document.hidden) return;
    renderFileCue();
  }, renderInterval);
}

function stopFileRenderer() {
  if (fileRendererTimer) clearInterval(fileRendererTimer);
  clearTimeout(fileCueTranslationGraceTimer);
  fileCueTranslationGraceTimer = null;
  clearTimeout(fileCueTranslationRetryTimer);
  fileCueTranslationRetryTimer = null;
  fileRendererTimer = null;
  currentCueIndex = -1;
  pendingFileCueIndex = -1;
  renderedFileCueIndex = -1;
  renderedFileCuePartIndex = -1;
  visibleFileAiWindowAnchorCueIndex = -1;
}

async function translateBatch(batch, generation, options = {}) {
  if (!batch.length || generation !== trackLoadGeneration) return;
  const delimiter = '\n\n[[[LASDOSCAS_BREAK_9F2D]]]\n\n';
  let standardBatch = batch;
  // Start the enhancement request immediately. Google remains the first
  // visible provider, while Gemini can finish independently and take over.
  if (currentSettings.aiEnabled && options.enableAi !== false) {
    const aiRequest = startAiBatchEnhancement(batch, generation);
    if (!currentSettings.aiFallback && aiRequest) {
      // Oversized single cues cannot safely enter an AI request. They retain
      // standard translation even in AI-only mode so subtitles never vanish.
      standardBatch = batch.filter((sourceText) => sourceText.length > AI_TRANSLATION_MAX_CHARS);
      if (!standardBatch.length) return;
    }
  }
  const result = await requestTranslation(standardBatch.join(delimiter));
  const translated = result.text;
  if (generation !== trackLoadGeneration) return;

  // An empty response is a failed request (commonly a 429). Splitting that
  // batch into individual cues would multiply the same failure many times.
  if (!translated && currentSettings.aiEnabled) return;

  const parts = translated
    ? translated.split(/\s*\[\[\[\s*LASDOSCAS_BREAK_9F2D\s*\]\]\]\s*/i)
    : [];

  if (parts.length === standardBatch.length) {
    standardBatch.forEach((sourceText, index) => {
      const translation = parts[index]?.trim();
      if (translation && !isAiTranslationSource(translationSources.get(sourceText))) {
        preloadedTranslations.set(sourceText, translation);
        translationSources.set(sourceText, result.source || 'standard');
        scheduleSubtitleTranslationCacheSave();
      }
    });
  } else {
    // Google occasionally translates or removes the delimiter. Retry this
    // batch in small groups so cue-to-translation mapping cannot shift.
    for (let i = 0; i < standardBatch.length; i += 3) {
      const group = standardBatch.slice(i, i + 3);
      await Promise.all(group.map((sourceText) => ensureCueTranslation(sourceText, generation, { skipAi: true })));
      if (generation !== trackLoadGeneration) return;
    }
  }

  const visibleTranslation = preloadedTranslations.get(lastMatchedSource);
  if (visibleTranslation && generation === trackLoadGeneration) {
    renderFileCue();
  }

}

function getAutoTranslationWindowTexts(playhead) {
  const nearestIndex = Math.max(0, findNextCueIndexAtTime(playhead));
  const windowEnd = playhead + AUTO_TRANSLATION_LOOKAHEAD_SECONDS;
  const windowTexts = [];

  for (let index = nearestIndex;
       index < preloadedSentencesList.length && windowTexts.length < AUTO_TRANSLATION_WINDOW_MAX_CUES;
       index += 1) {
    const cue = preloadedSentencesList[index];
    if (windowTexts.length && cue.start > windowEnd) break;
    if (!windowTexts.includes(cue.text)) windowTexts.push(cue.text);
  }

  return windowTexts;
}

async function translateAiBatchItems(
  texts,
  contextTexts,
  generation,
  allowRetry = true,
  priority = 'prefetch',
  allowShortBatch = false
) {
  texts = texts.filter(text => (aiTranslationAttempts.get(getAiRequestKey(text, generation)) || 0) < AI_MAX_ATTEMPTS_PER_CUE);
  if (!canRunAiPlayback() || !isAiBatchLargeEnough(texts, allowShortBatch) || generation !== trackLoadGeneration) return [];
  const session = aiPlaybackSession;
  texts.forEach(text => {
    const key = getAiRequestKey(text, generation);
    aiTranslationAttempts.set(key, (aiTranslationAttempts.get(key) || 0) + 1);
  });
  texts.forEach((sourceText) => setAiTranslationState(sourceText, 'processing'));

  const result = await requestAiTranslation(
    buildAiBatchPayload(texts, contextTexts),
    currentSettings.lang,
    priority,
    allowShortBatch
  ).catch((error) => ({ text: '', source: '', error: error?.message || 'request_failed' }));
  if (session !== aiPlaybackSession || result?.error === 'request_cancelled') return [];
  if (!result?.text || generation !== trackLoadGeneration || !isAiTranslationSource(result.source)) {
    if (generation === trackLoadGeneration) {
      console.info('lasDoscas: AI subtitle batch did not produce a usable result', {
        trackMode,
        cueCount: texts.length,
        textWeight: getAiBatchTextWeight(texts),
        error: result?.error || 'empty_or_invalid_response'
      });
      texts.forEach((sourceText) => {
        markAiRetryFailure(sourceText, generation);
        setAiTranslationState(sourceText, 'standby');
      });
    }
    return [];
  }

  const translations = parseAiBatchResponse(result.text, texts);
  const successfulTexts = [];
  texts.forEach((sourceText, index) => {
    const translation = translations.get(index);
    if (!translation) {
      setAiTranslationState(sourceText, 'standby');
      return;
    }
    if (applyAiTranslation(
      sourceText,
      { text: translation, source: result.source, cached: result.cached },
      generation
    )) {
      settledAiTranslations.add(getAiRequestKey(sourceText, generation));
      successfulTexts.push(sourceText);
    }
  });

  const missingTexts = texts.filter((sourceText) => !successfulTexts.includes(sourceText));
  if (allowRetry && isAiBatchLargeEnough(missingTexts, allowShortBatch) &&
      generation === trackLoadGeneration) {
    const retryTexts = missingTexts.slice(0, AI_BATCH_RETRY_CUE_LIMIT);
    const retrySuccesses = await translateAiBatchItems(
      retryTexts,
      getAiBatchContext(retryTexts),
      generation,
      false,
      priority,
      allowShortBatch
    );
    successfulTexts.push(...retrySuccesses);
  }
  if (generation === trackLoadGeneration) {
    missingTexts
      .filter((sourceText) => !successfulTexts.includes(sourceText))
      .forEach((sourceText) => markAiRetryFailure(sourceText, generation));
  }
  console.debug('lasDoscas: AI batch mapping', {
    requested: texts.length,
    mapped: successfulTexts.length,
    retried: allowRetry && isAiBatchLargeEnough(missingTexts, allowShortBatch)
      ? Math.min(missingTexts.length, AI_BATCH_RETRY_CUE_LIMIT)
      : 0
  });
  return successfulTexts;
}

function runAiPrefetchJob(job) {
  if (job.session !== aiPlaybackSession || job.generation !== trackLoadGeneration || !canRunAiPlayback()) {
    job.resolve([]);
    return job.promise;
  }

  activeAiPrefetchJob = job;
  setAiIndicatorSessionState('processing');
  job.texts.forEach((sourceText) => {
    queuedAiTranslations.delete(getAiRequestKey(sourceText, job.generation));
    setAiTranslationState(sourceText, 'processing');
  });
  const payload = buildAiBatchPayload(job.texts, job.contextTexts);
  const requestKey = `${getAiRequestKey(payload, job.generation)}|batch`;
  const request = translateAiBatchItems(
    job.texts,
    job.contextTexts,
    job.generation,
    true,
    job.priority,
    job.allowShortBatch
  ).catch(() => {
    if (job.generation === trackLoadGeneration) {
      job.texts.forEach((sourceText) => {
        markAiRetryFailure(sourceText, job.generation);
        setAiTranslationState(sourceText, 'standby');
      });
    }
    return [];
  }).then((successfulTexts) => {
    inflightAiTranslations.delete(requestKey);
    job.resolve(successfulTexts);
    if (activeAiPrefetchJob === job) {
      activeAiPrefetchJob = null;
      maybeStartNextAiJob();
      refreshAiIndicatorSessionState();
    }
    return successfulTexts;
  });
  inflightAiTranslations.set(requestKey, request);
  return job.promise;
}

function startAiBatchEnhancement(
  batch,
  generation,
  options = {}
) {
  if (!canRunAiPlayback() || !batch.length || !currentSettings.aiEnabled || generation !== trackLoadGeneration) return null;

  const activeTexts = activeAiPrefetchJob?.generation === generation
    ? new Set(activeAiPrefetchJob.texts)
    : new Set();
  const texts = [];
  const contextTexts = options.contextTexts || getAiBatchContext(batch);
  for (const sourceText of batch) {
    if (!sourceText) continue;
    const requestKey = getAiRequestKey(sourceText, generation);
    const nextTexts = [...texts, sourceText];
    const nextLength = buildAiBatchPayload(nextTexts, contextTexts).length;
    if (texts.includes(sourceText) || sourceText.length > AI_TRANSLATION_MAX_CHARS ||
        texts.length >= AI_TRANSLATION_BATCH_CUE_LIMIT || nextLength > AI_TRANSLATION_MAX_CHARS ||
        isAiTranslationSource(translationSources.get(sourceText)) ||
        settledAiTranslations.has(requestKey) || isAiRetryCoolingDown(requestKey) ||
        (aiTranslationAttempts.get(requestKey) || 0) >= AI_MAX_ATTEMPTS_PER_CUE ||
        inflightAiTranslations.has(requestKey) ||
        pendingVisibleAiJob?.requestKey === requestKey ||
        activeTexts.has(sourceText)) continue;
    texts.push(sourceText);
  }
  if (!isAiBatchLargeEnough(texts, options.allowShortBatch)) {
    console.debug('lasDoscas: AI batch waiting for more subtitle context', {
      trackMode,
      cueCount: texts.length,
      textWeight: getAiBatchTextWeight(texts)
    });
    texts.forEach((sourceText) => setAiTranslationState(sourceText, 'standby'));
    return null;
  }
  if ((activeAiPrefetchJob || activeVisibleAiJob) && pendingAiPrefetchJob &&
      options.preservePending) {
    if (options.priority === 'visible') pendingAiPrefetchJob.priority = 'visible';
    return pendingAiPrefetchJob.promise;
  }

  let resolveJob;
  const job = {
    texts,
    generation,
    session: aiPlaybackSession,
    contextTexts,
    priority: options.priority === 'visible' ? 'visible' : 'prefetch',
    allowShortBatch: Boolean(options.allowShortBatch),
    promise: new Promise((resolve) => { resolveJob = resolve; }),
    resolve: (result) => resolveJob(result)
  };
  console.debug('lasDoscas: AI subtitle batch scheduled', {
    trackMode,
    cueCount: texts.length,
    textWeight: getAiBatchTextWeight(texts),
    priority: job.priority
  });
  if (!activeAiPrefetchJob && !activeVisibleAiJob) return runAiPrefetchJob(job);

  // Keep only one not-yet-started lookahead job. Callers may preserve the
  // nearest pending window; explicit seeks discard stale future work first.
  discardPendingAiPrefetch();
  texts.forEach((sourceText) => queuedAiTranslations.add(getAiRequestKey(sourceText, generation)));
  pendingAiPrefetchJob = job;
  return job.promise;
}

function isAiTranslationScheduled(sourceText, generation) {
  const requestKey = getAiRequestKey(sourceText, generation);
  return inflightAiTranslations.has(requestKey) ||
    queuedAiTranslations.has(requestKey) ||
    activeVisibleAiJob?.requestKey === requestKey ||
    pendingVisibleAiJob?.requestKey === requestKey ||
    (activeAiPrefetchJob?.generation === generation &&
      activeAiPrefetchJob.texts.includes(sourceText)) ||
    (pendingAiPrefetchJob?.generation === generation &&
      pendingAiPrefetchJob.texts.includes(sourceText));
}

async function fillAutoTranslationWindow(generation, playhead, windowSequence) {
  const windowTexts = getAutoTranslationWindowTexts(playhead).filter((text) =>
    (currentSettings.aiEnabled
      ? !isAiTranslationSource(translationSources.get(text)) &&
        !settledAiTranslations.has(getAiRequestKey(text, generation)) &&
        !isAiTranslationScheduled(text, generation)
      : !preloadedTranslations.has(text) &&
        !inflightTranslations.has(getTranslationRequestKey(text, generation)))
  );

  if (currentSettings.aiEnabled) {
    // Resolve the first screen with a small visible batch, then use the
    // remaining window as a larger background request for throughput.
    startResponsiveAiBatches(windowTexts, generation, { preservePending: true });
    for (let index = 0; index < windowTexts.length; index += AI_TRANSLATION_BATCH_CUE_LIMIT) {
      if (generation !== trackLoadGeneration || windowSequence !== autoTranslationWindowSequence ||
          isOrphaned || !currentSettings.enabled) return;
      const batch = windowTexts.slice(index, index + AI_TRANSLATION_BATCH_CUE_LIMIT);
      const missingStandardTranslations = batch.filter((text) =>
        !preloadedTranslations.has(text) &&
        !inflightTranslations.has(getTranslationRequestKey(text, generation))
      );
      await translateBatch(missingStandardTranslations, generation, { enableAi: false });
    }
    return;
  }

  for (let index = 0; index < windowTexts.length; index += AUTO_TRANSLATION_WINDOW_CONCURRENCY) {
    if (generation !== trackLoadGeneration || windowSequence !== autoTranslationWindowSequence ||
        isOrphaned || !currentSettings.enabled) return;
    const group = windowTexts.slice(index, index + AUTO_TRANSLATION_WINDOW_CONCURRENCY);
    await Promise.all(group.map((text) => ensureCueTranslation(text, generation)));
  }
}

function refreshAutoTranslationWindow(playhead, force = false) {
  if (!isAutoGenerated || !currentSettings.showTrans) return null;
  const nearestCueIndex = Math.max(0, findNextCueIndexAtTime(playhead));
  if (!force && autoTranslationWindowAnchor >= 0) {
    const anchorDistance = Math.abs(playhead - autoTranslationWindowAnchor);
    if (currentSettings.aiEnabled && autoTranslationAiAnchorCueIndex >= 0) {
      const cueProgress = nearestCueIndex - autoTranslationAiAnchorCueIndex;
      const refillStride = Math.max(1, Math.floor(AI_TRANSLATION_BATCH_CUE_LIMIT / 2));
      if (cueProgress >= 0 && cueProgress < refillStride &&
          anchorDistance < AUTO_TRANSLATION_LOOKAHEAD_SECONDS / 2) {
        return null;
      }
    } else if (anchorDistance < AUTO_TRANSLATION_WINDOW_REFRESH_SECONDS) {
      return null;
    }
  }

  const movedBeyondCurrentWindow = autoTranslationWindowAnchor >= 0 &&
    Math.abs(playhead - autoTranslationWindowAnchor) > AUTO_TRANSLATION_LOOKAHEAD_SECONDS;
  if (movedBeyondCurrentWindow) discardPendingAiPrefetch();
  autoTranslationWindowAnchor = playhead;
  autoTranslationAiAnchorCueIndex = currentSettings.aiEnabled ? nearestCueIndex : -1;
  const generation = trackLoadGeneration;
  const windowSequence = ++autoTranslationWindowSequence;
  const refillPromise = fillAutoTranslationWindow(generation, playhead, windowSequence);
  refillPromise.catch((error) => {
    if (generation === trackLoadGeneration) {
      console.info(`lasDoscas: 自动字幕滚动预翻译未完成：${error.message}`);
    }
  });
  return refillPromise;
}

async function warmAutoFileTranslations(generation) {
  if (!isAutoGenerated || !currentSettings.showTrans || generation !== trackLoadGeneration) return;
  const video = getPlayerVideoElement();
  const playhead = video?.currentTime || 0;
  const refillPromise = refreshAutoTranslationWindow(playhead, true);

  if (!refillPromise) return;
  await Promise.race([
    refillPromise,
    new Promise((resolve) => setTimeout(resolve, AUTO_FILE_WARMUP_TIMEOUT_MS))
  ]);
}

async function warmInitialFileTranslations(generation) {
  if (!currentSettings.showTrans || generation !== trackLoadGeneration) return;
  const video = getPlayerVideoElement();
  const nearestIndex = Math.max(0, findNextCueIndexAtTime(video?.currentTime || 0));
  const texts = Array.from(new Set(
    preloadedSentencesList
      .slice(nearestIndex, nearestIndex + INITIAL_TRANSLATION_LOOKAHEAD)
      .map((cue) => cue.text)
  )).filter((text) => !preloadedTranslations.has(text));
  if (!texts.length) return;

  const warmup = translateBatch(texts, generation, { enableAi: false });
  await Promise.race([
    warmup,
    new Promise((resolve) => setTimeout(resolve, AUTO_FILE_WARMUP_TIMEOUT_MS))
  ]);
}

function getPriorityFileTranslationTexts(playhead = getPlayerVideoElement()?.currentTime || 0) {
  const nearestIndex = Math.max(0, findNextCueIndexAtTime(playhead));
  const priorityCues = [
    ...preloadedSentencesList.slice(nearestIndex, nearestIndex + 24),
    ...preloadedSentencesList.slice(0, nearestIndex),
    ...preloadedSentencesList.slice(nearestIndex + 24)
  ];
  return Array.from(new Set(priorityCues.map((cue) => cue.text)));
}

function startResponsiveAiBatches(texts, generation, options = {}) {
  const session = aiPlaybackSession;
  const visibleCues = texts.slice(0, AI_TRANSLATION_VISIBLE_BATCH_CUE_LIMIT);
  const backgroundCues = texts.slice(
    AI_TRANSLATION_VISIBLE_BATCH_CUE_LIMIT,
    AI_TRANSLATION_VISIBLE_BATCH_CUE_LIMIT + AI_TRANSLATION_BATCH_CUE_LIMIT
  );
  const visibleRequest = startAiBatchEnhancement(visibleCues, generation, {
    priority: 'visible',
    allowShortBatch: true,
    preservePending: Boolean(options.preservePending)
  });
  const startBackground = () => {
    if (session !== aiPlaybackSession || generation !== trackLoadGeneration || !canRunAiPlayback()) return null;
    return startAiBatchEnhancement(backgroundCues, generation, { priority: 'prefetch' });
  };
  if (!visibleRequest) return startBackground();
  Promise.resolve(visibleRequest).finally(startBackground);
  return visibleRequest;
}

function startInitialFileAiWarmup(generation) {
  if (!canRunAiPlayback() || !currentSettings.enabled || !currentSettings.aiEnabled ||
      !currentSettings.showTrans || generation !== trackLoadGeneration) return null;
  const nearestIndex = Math.max(0, findNextCueIndexAtTime(getPlayerVideoElement()?.currentTime || 0));
  const playhead = getPlayerVideoElement()?.currentTime || 0;
  const windowTexts = new Set(preloadedSentencesList
    .slice(nearestIndex, nearestIndex + AI_TRANSLATION_BATCH_CUE_LIMIT)
    .filter(cue => cue.start <= playhead + AI_TRANSLATION_LOOKAHEAD_SECONDS).map(cue => cue.text));
  const priorityTexts = getPriorityFileTranslationTexts().filter(text => windowTexts.has(text));
  visibleFileAiWindowAnchorCueIndex = nearestIndex;
  return startResponsiveAiBatches(priorityTexts, generation);
}

async function preloadTranslations(generation) {
  const video = getPlayerVideoElement();
  const playhead = video?.currentTime || 0;
  const sourceSentences = getPriorityFileTranslationTexts(playhead);
  const batchSize = STANDARD_TRANSLATION_BATCH_SIZE;

  // Keep the first visible cues in one batch as well. Sending six individual
  // requests before the normal batches needlessly consumes RPM and can create
  // a burst when a new track is selected.
  const initialCues = sourceSentences.slice(
    0,
    currentSettings.aiEnabled ? AI_TRANSLATION_BATCH_CUE_LIMIT : INITIAL_TRANSLATION_LOOKAHEAD
  );
  if (currentSettings.aiEnabled) {
    // The AI batch started as soon as the source JSON3 and local cache were
    // ready. Keep warming any missing standard translations without awaiting AI.
    const missingStandardTranslations = initialCues.filter((text) =>
      !preloadedTranslations.has(text) &&
      !inflightTranslations.has(getTranslationRequestKey(text, generation))
    );
    await translateBatch(missingStandardTranslations, generation, { enableAi: false });
  } else {
    const missingInitialCues = initialCues.filter((text) =>
      !preloadedTranslations.has(text) &&
      !inflightTranslations.has(getTranslationRequestKey(text, generation))
    );
    await Promise.all(missingInitialCues.map((text) => ensureCueTranslation(text, generation)));
  }

  // AI enhancement remains windowed, but the inexpensive standard provider
  // keeps warming the rest of an authored track so future cues can paint both
  // rows together instead of waiting at the playhead.
  const preloadStartIndex = currentSettings.aiEnabled ? initialCues.length : 0;
  for (let index = preloadStartIndex; index < sourceSentences.length; index += batchSize) {
    if (generation !== trackLoadGeneration || isOrphaned || !currentSettings.enabled) return;
    const batch = sourceSentences
      .slice(index, index + batchSize)
      .filter((text) =>
        !preloadedTranslations.has(text) &&
        !inflightTranslations.has(getTranslationRequestKey(text, generation))
    );
    await translateBatch(batch, generation, {
      enableAi: false
    });
    if (index + batchSize < sourceSentences.length) {
      await new Promise((resolve) => setTimeout(resolve, PRELOAD_BATCH_DELAY_MS));
    }
  }

  if (generation === trackLoadGeneration) {
    console.log('lasDoscas: 全片字幕翻译预加载完成。');
  }
}

async function preloadFullTrack(generation, attempt) {
  if (generation !== trackLoadGeneration || isOrphaned || !currentSettings.enabled) return;

  const snapshot = await requestPlayerSnapshot();
  if (generation !== trackLoadGeneration) return;

  if (snapshot?.captionsEnabled === false) {
    showYouTubeCaptionsDisabledMessage();
    return;
  }

  const selectedTrack = snapshot?.selectedTrack;
  currentTrackKey = snapshot?.trackKey || '';

  if (snapshot?.isAutoTranslated) {
    setLiveAsrConfirmed(false);
    trackMode = TRACK_MODE.YOUTUBE_AUTO_TRANSLATE;
    isAutoGenerated = false;
    preloadedTranslations.clear();
    translationSources.clear();
    aiTranslationOrigins.clear();
    settledAiTranslations.clear();
    resetAiTranslationScheduling();
    aiTranslationStates.clear();
    lastAiIndicatorSource = '';
    preloadedSentencesList = [];
    autoTranslateRecommendedTrack = snapshot?.recommendedSourceTrack || null;
    clearTrackBanner();
    showYouTubeAutoTranslateWarning();
    console.info(
      `lasDoscas: 检测到 YouTube 自动翻译 (${snapshot.autoTranslationLanguageCode || 'unknown'})，等待用户选择原始字幕轨。`
    );
    return;
  }

  if (!selectedTrack) {
    const hasNativeCaptionDom = Boolean(document.querySelector('.ytp-caption-segment'));
    // When YouTube exposes rendered text but withholds the selected source
    // track, do not translate an unidentified line or leave an empty wrapper.
    // This is the common fallback shape for a preselected auto-translation.
    const terminalMode = hasNativeCaptionDom
      ? TRACK_MODE.YOUTUBE_AUTO_TRANSLATE
      : TRACK_MODE.NO_CAPTIONS;
    scheduleTrackRetry(generation, attempt, terminalMode, '播放器尚未提供字幕轨道');
    return;
  }

  currentSourceLang = selectedTrack.languageCode || 'en';
  isAutoGenerated = selectedTrack.kind === 'asr' || selectedTrack.vssId?.startsWith('a.');
  const currentVid = snapshot?.videoId || getCurrentVideoId() || '';
  if (!isAutoGenerated && currentVid) {
    manualTrackSeenVideos.add(currentVid);
    clearTrackBanner();
  } else if (
    isAutoGenerated &&
    snapshot?.recommendedManualTrack &&
    currentVid &&
    !manualTrackSeenVideos.has(currentVid) &&
    !allowedAsrVideos.has(currentVid) &&
    !dismissedManualSuggestionVideos.has(currentVid)
  ) {
    setTrackBanner({
      mode: 'manual-suggest',
      videoId: currentVid,
      track: snapshot.recommendedManualTrack,
      aiPaused: Boolean(currentSettings.aiEnabled)
    });
  } else {
    clearTrackBanner();
  }

  if (!selectedTrack.baseUrl) {
    scheduleTrackRetry(
      generation,
      attempt,
      isAutoGenerated ? TRACK_MODE.LIVE_ASR : TRACK_MODE.RETRYABLE_ERROR,
      '当前字幕轨道没有可下载 URL'
    );
    return;
  }

  // Suppress the DOM fallback while the source and translated files are being
  // fetched, otherwise the original line can paint before the warmup finishes.
  trackMode = TRACK_MODE.FILE_WARMING;

  try {
    trackAbortController = new AbortController();
    const isSameLanguageTarget = isSameCaptionLanguage(currentSourceLang, currentSettings.lang);
    const captionDownloadOptions = {
      observedCaptionUrl: snapshot?.observedCaptionUrl || '',
      capturedTrack: {
        videoId: currentVid,
        lang: selectedTrack.languageCode || '',
        kind: selectedTrack.kind || ''
      }
    };
    const youtubeTranslationPromise = currentSettings.showTrans && !isSameLanguageTarget
      ? downloadCaptionJson3(
          selectedTrack.baseUrl,
          trackAbortController.signal,
          currentSettings.lang,
          captionDownloadOptions
        ).catch((error) => {
          if (error.name !== 'AbortError') {
            console.info(`lasDoscas: YouTube 翻译轨不可用，已回退到逐句翻译：${error.message}`);
          }
          return null;
        })
      : Promise.resolve(null);

    const cues = await downloadAndParseSubtitles(
      selectedTrack.baseUrl,
      trackAbortController.signal,
      { mergeRolling: isAutoGenerated, ...captionDownloadOptions }
    );
    if (generation !== trackLoadGeneration) return;

    resetLiveAsrBuffer();
    preloadedSentencesList = cues;
    if (currentVid && Array.isArray(cues) && cues.length) {
      lastLoadedSubtitleSnapshot = {
        videoId: currentVid,
        entries: cues.map((cue, idx) => {
          const nextCue = cues[idx + 1];
          const end = Number.isFinite(cue.end) ? cue.end : (nextCue ? nextCue.start : (cue.start || 0) + 2);
          return {
            start: cue.start || 0,
            end,
            source: cue.text || '',
            translation: preloadedTranslations.get(cue.text) || '',
            translationSource: translationSources.get(cue.text) || ''
          };
        })
      };
    }
    await loadSubtitleTranslationCache();
    if (generation !== trackLoadGeneration) return;

    if (isSameLanguageTarget) {
      cues.forEach((cue) => {
        if (cue.text && !isAiTranslationSource(translationSources.get(cue.text))) {
          preloadedTranslations.set(cue.text, cue.text);
          translationSources.set(cue.text, 'standard');
        }
      });
    }

    // Start AI for both authored and auto-generated files while the fast
    // standard translation path warms up. This does not delay FILE_READY.
    void startInitialFileAiWarmup(generation);

    let youtubeTranslationApplied = false;
    const applyYouTubeTranslation = (translatedData) => {
      if (!translatedData || youtubeTranslationApplied || generation !== trackLoadGeneration) return 0;
      const mappedCount = seedTranslationsFromYouTubeTrack(
        cues,
        translatedData,
        currentSettings.lang,
        isAutoGenerated
      );
      youtubeTranslationApplied = mappedCount > 0;
      if (mappedCount > 0) {
        console.log(`lasDoscas: 已从 YouTube 翻译轨映射 ${mappedCount}/${cues.length} 条译文。`);
      }
      return mappedCount;
    };

    const video = getPlayerVideoElement();
    const initialCueIndex = findNextCueIndexAtTime(video?.currentTime || 0);
    const initialCueText = initialCueIndex >= 0 ? cues[initialCueIndex]?.text : '';
    const initialTranslationReady = Boolean(
      initialCueText && preloadedTranslations.has(initialCueText)
    );
    const standardTranslationWarmup = initialTranslationReady
      ? Promise.resolve()
      : warmInitialFileTranslations(generation);
    const youtubeTranslationWarmup = waitForTranslationWarmup(youtubeTranslationPromise)
      .then((translatedData) => {
        if (generation !== trackLoadGeneration) return false;
        applyYouTubeTranslation(translatedData);
        return Boolean(initialCueText && preloadedTranslations.has(initialCueText));
      });

    if (!initialTranslationReady && initialCueText) {
      await Promise.race([
        standardTranslationWarmup,
        youtubeTranslationWarmup.then((mappedInitialCue) =>
          mappedInitialCue ? undefined : standardTranslationWarmup
        )
      ]);
    }
    if (generation !== trackLoadGeneration) return;
    trackMode = TRACK_MODE.FILE_READY;
    setLiveAsrConfirmed(false);
    // Keep the startup status visible through gaps in the caption timeline.
    // displayFileCue() clears it atomically when the first real cue is painted.

    console.log(`lasDoscas: 已加载 ${cues.length} 条字幕，启用独立时间轴双语渲染。`);
    if (initialCueIndex >= 0 && !preloadedTranslations.has(cues[initialCueIndex].text)) {
      ensureCueTranslation(cues[initialCueIndex].text, generation, { skipAi: currentSettings.aiEnabled });
    }
    startFileRenderer();
    if (isAutoGenerated) {
      warmAutoFileTranslations(generation).catch((error) => {
        if (generation === trackLoadGeneration) {
          console.info(`lasDoscas: AI 自动字幕预翻译未完成：${error.message}`);
        }
      });
    }
    if (!isAutoGenerated) preloadTranslations(generation);

    youtubeTranslationPromise.then((translatedData) => {
      if (!applyYouTubeTranslation(translatedData)) return;
      pendingFileCueIndex = -1;
      renderedFileCueIndex = -1;
      renderFileCue();
    });
  } catch (error) {
    if (error.name === 'AbortError' || generation !== trackLoadGeneration) return;
    trackMode = isAutoGenerated ? TRACK_MODE.LIVE_ASR : TRACK_MODE.DISCOVERING;
    scheduleTrackRetry(
      generation,
      attempt,
      isAutoGenerated ? TRACK_MODE.LIVE_ASR : TRACK_MODE.RETRYABLE_ERROR,
      error.message
    );
  }
}

setTimeout(() => {
  if (checkContext() && !isOrphaned && currentSettings.enabled && isYouTubeWatchPage()) {
    beginTrackLoad('initial load');
  }
}, 800);

window.addEventListener('yt-navigate-finish', () => {
  if (!checkContext() || isOrphaned) return;
  setLiveAsrConfirmed(false);
  resetPlayerElementCache();
  currentCaptionContainer = null;
  resetCurrentVideoMetadata();
  resetCCAvailability();
  liveFallbackExportCues = [];

  const oldWrapper = document.querySelector('.custom-subtitle-wrapper');
  if (oldWrapper) oldWrapper.remove();
  syncPluginState();

  if (currentSettings.enabled && isYouTubeWatchPage()) {
    setTimeout(() => beginTrackLoad('YouTube navigation'), 200);
  }
});

loadAndApplySettings();

function toggleFullscreenSettings() {
  if (isOrphaned) return;

  const moviePlayer = getMoviePlayerElement();
  if (!moviePlayer) return;

  if (fullscreenSettingsIframe) {
    removeFullscreenSettings();
    return;
  }

  const iframeUrl = safeGetRuntimeUrl('popup.html?platform=youtube');
  if (!iframeUrl) return;
  fullscreenSettingsIframe = document.createElement('iframe');
  fullscreenSettingsIframe.src = iframeUrl;
  fullscreenSettingsIframe.setAttribute('id', 'lasdoscas-fullscreen-iframe');
  
  fullscreenSettingsIframe.style.setProperty('position', 'absolute', 'important');
  fullscreenSettingsIframe.style.setProperty('top', 'min(60px, max(12px, calc(100% - 592px)))', 'important');
  fullscreenSettingsIframe.style.setProperty('right', '20px', 'important');
  fullscreenSettingsIframe.style.setProperty('width', '360px', 'important');
  fullscreenSettingsIframe.style.setProperty('height', 'min(580px, calc(100% - 24px))', 'important');
  fullscreenSettingsIframe.style.setProperty('max-height', 'calc(100vh - 24px)', 'important');
  
  fullscreenSettingsIframe.style.setProperty('border', 'none', 'important');
  fullscreenSettingsIframe.style.setProperty('z-index', '2147483647', 'important'); 
  fullscreenSettingsIframe.style.setProperty('border-radius', '12px', 'important');
  fullscreenSettingsIframe.style.setProperty('box-shadow', '0 12px 40px rgba(0, 0, 0, 0.6)', 'important');
  fullscreenSettingsIframe.style.setProperty('background', 'transparent', 'important');

  moviePlayer.appendChild(fullscreenSettingsIframe);
}

function removeFullscreenSettings() {
  if (fullscreenSettingsIframe) {
    fullscreenSettingsIframe.remove();
    fullscreenSettingsIframe = null;
  }
}

window.addEventListener('message', (event) => {
  if (isOrphaned || !checkContext()) return;

  const expectedOrigin = safeGetRuntimeUrl('').replace(/\/$/, '');
  if (!expectedOrigin || event.origin !== expectedOrigin) {
    return;
  }
  
  if (event.data && event.data.action === "lasdoscas_resize") {
    if (fullscreenSettingsIframe) {
      const requestedHeight = Number(event.data.height);
      if (!Number.isFinite(requestedHeight) || requestedHeight <= 0) return;
      const moviePlayer = getMoviePlayerElement();
      let maxAllowedHeight = window.innerHeight * 0.9; 
      
      if (moviePlayer) {
        maxAllowedHeight = moviePlayer.clientHeight * 0.95;
      }
      
      const finalHeight = Math.max(120, Math.min(Math.ceil(requestedHeight), maxAllowedHeight));
      
      fullscreenSettingsIframe.style.setProperty('height', `${finalHeight}px`, 'important');
    }
  }
});

let isNativePopupActive = false;

chrome.runtime.onConnect.addListener((port) => {
  if (isOrphaned) return;
  
  if (port.name === "native_popup_active") {
    isNativePopupActive = true; 
    
    port.onDisconnect.addListener(() => {
      isNativePopupActive = false; 
    });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (isOrphaned) return;
  
  if (message.action === "get_cc_availability") {
    refreshCCAvailability().then((ccAvailable) => {
      sendResponse({ ccAvailable });
    });
    return true;
  } else if (message.action === "toggle_settings_panel") {
    if (isNativePopupActive) return;
    toggleFullscreenSettings();
  } else if (message.action === "close_settings_panel") {
    removeFullscreenSettings();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden || isOrphaned || !checkContext()) return;
  if (isYouTubeWatchPage()) {
    ensurePlayerPluginControl();
    if (fileRendererTimer) renderFileCue();
  }
});
