(() => {
  'use strict';

  const X_BRIDGE_SOURCE = 'lasdoscas-x-bridge-v1';
  const X_SETTINGS_STORAGE_KEY = 'xSettings';
  const X_SUBTITLE_CACHE_VERSION = 1;
  const X_SUBTITLE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const X_SUBTITLE_CACHE_MAX_CUES = 1500;
  const X_SUBTITLE_CACHE_SAVE_DEBOUNCE_MS = 1000;
  const AI_BATCH_PAYLOAD_PREFIX = 'LASDOSCAS_BATCH_V2\n';
  const AI_TRANSLATION_BATCH_CUE_LIMIT = 24;
  const AI_TRANSLATION_VISIBLE_BATCH_CUE_LIMIT = 4;
  const AI_TRANSLATION_CONTEXT_CUE_LIMIT = 3;
  const AI_TRANSLATION_MAX_CHARS = 2400;
  const AI_TRANSLATION_RETRY_COOLDOWN_MS = 30 * 1000;
  const STANDARD_TRANSLATION_LOOKAHEAD = 8;
  const RENDER_INTERVAL_MS = 50;
  const CONTROL_MONITOR_INTERVAL_MS = 350;
  const BASE_PLAYER_WIDTH_PX = 850;
  const PLAYER_SCALE_EXPONENT = 0.5;
  const MIN_PLAYER_SCALE = 0.72;
  const MAX_PLAYER_SCALE = 1.4;
  const MIN_MEASURABLE_PLAYER_WIDTH_PX = 180;
  const COPY_FEEDBACK_DURATION_MS = 500;
  const RECENT_UNMAPPED_VTT_WINDOW_MS = 12000;

  let isOrphaned = false;
  let fullscreenSettingsIframe = null;
  let isShiftPressed = false;
  let isTransTemporarilyHidden = false;
  let copyFeedbackTimer = null;

  const {
    loadingMessageDict,
    aiLoadingMessageDict,
    copyUiText,
    resolveLocalizedMessage
  } = globalThis.lasDoscasMessages || {
    loadingMessageDict: { en: 'Loading subtitles...', zh: '字幕加载中...' },
    aiLoadingMessageDict: { en: 'AI translating...', zh: 'AI 翻译中...' },
    copyUiText: {
      en: { subtitle: 'Copy subtitle', timestamped: 'Copy with timestamp', copied: 'Copied', failed: 'Copy failed' },
      zh: { subtitle: '复制当前字幕', timestamped: '复制带时间戳字幕', copied: '已复制', failed: '复制失败' }
    },
    resolveLocalizedMessage: (dict, lang) => dict?.[lang] || dict?.en || ''
  };

  function getSmartDefaultLang() {
    return globalThis.LasDoscasShared.getSmartDefaultLang();
  }

  function getDefaultUiLang() {
    return globalThis.LasDoscasShared.getDefaultUiLang();
  }

  function isRtlLanguage(lang) {
    return globalThis.LasDoscasShared.isRtlLanguage(lang);
  }

  function isAiTranslationSource(source) {
    return globalThis.LasDoscasShared.isAiTranslationSource(source);
  }

  const X_PLATFORM_DEFAULT_SETTINGS = {
    enabled: false,
    lang: getSmartDefaultLang(),
    showSrc: true,
    showTrans: true,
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
    aiFallback: true,
    aiConnections: {},
    learningToolsEnabled: false
  };

  // Effective runtime settings = completely independent X settings + global uiLang
  const currentSettings = {
    ...X_PLATFORM_DEFAULT_SETTINGS,
    uiLang: getDefaultUiLang()
  };

  const LAYOUT_SETTING_KEYS = new Set([
    'showSrc', 'showTrans', 'font',
    'srcSize', 'fsSrcSize', 'srcColor', 'srcNormalBold', 'srcFsBold',
    'transSize', 'fsTransSize', 'transColor', 'transNormalBold', 'transFsBold',
    'fsBgStyle', 'fsBgOpacity'
  ]);

  function saveXPlatformSettings(patch) {
    if (!checkContext() || isOrphaned) return;
    chrome.storage.local.get([X_SETTINGS_STORAGE_KEY], (data) => {
      if (isOrphaned) return;
      const merged = {
        ...X_PLATFORM_DEFAULT_SETTINGS,
        ...(data?.[X_SETTINGS_STORAGE_KEY] || {}),
        ...patch
      };
      chrome.storage.local.set({ [X_SETTINGS_STORAGE_KEY]: merged });
    });
  }

  // Discovered subtitle records indexed by mediaId and URL
  const mediaSubtitleStore = new Map();
  const confirmedNoCaptionMediaIds = new Set();
  const recentUnmappedTracks = [];
  const fetchedTextUrlCache = new Map();

  // Per-video session state (multi-video timeline safe)
  const videoSessions = new WeakMap();
  const trackedVideos = new Set();

  let activeVideo = null;
  let activeSession = null;
  let activeRenderTimer = null;
  let controlMonitorTimer = null;
  let activeResizeObserver = null;
  let domObserver = null;
  let lastPublishedCcAvailable = null;

  function checkContext() {
    try {
      if (!chrome.runtime || !chrome.runtime.id) {
        dieQuietly();
        return false;
      }
      return true;
    } catch {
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

  function dieQuietly() {
    if (isOrphaned) return;
    isOrphaned = true;
    stopRenderLoop();
    if (controlMonitorTimer) {
      clearInterval(controlMonitorTimer);
      controlMonitorTimer = null;
    }
    if (domObserver) domObserver.disconnect();
    if (activeResizeObserver) activeResizeObserver.disconnect();
    clearTimeout(copyFeedbackTimer);
    cancelActiveAiSession();
    removeAllWrappers();
    document.querySelectorAll('.lasdoscas-player-control[data-platform="x"]').forEach((el) => el.remove());
    removeFullscreenSettings();
  }

  function removeAllWrappers() {
    document.querySelectorAll('.custom-subtitle-wrapper[data-platform="x"]').forEach((el) => el.remove());
    document.querySelectorAll('[data-lasdoscas-x-active="true"]').forEach((el) => {
      el.removeAttribute('data-lasdoscas-x-active');
    });
  }

  // ==========================================
  // WebVTT Parser & Cue Normalization
  // ==========================================
  function decodeHtmlEntities(input) {
    if (!input || !input.includes('&')) return input;
    return input
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_, code) => {
        const n = Number(code);
        return Number.isFinite(n) ? String.fromCodePoint(n) : '';
      });
  }

  function cleanVttCueText(rawText) {
    const withoutTags = String(rawText || '')
      .replace(/<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}>/g, '')
      .replace(/<\/?(?:c|i|b|u|v|lang|ruby|rt)(?:\.[^>\s]+)?(?:\s+[^>]*)?>/gi, '')
      .replace(/<[^>]+>/g, '');
    return decodeHtmlEntities(withoutTags)
      .replace(/\r/g, '')
      .replace(/\n+/g, ' ')
      .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function parseVttTimestamp(raw) {
    const match = String(raw || '').trim().match(/^(?:(\d{1,3}):)?(\d{2}):(\d{2})[.,](\d{3})$/);
    if (!match) return NaN;
    const hours = match[1] ? Number(match[1]) : 0;
    const minutes = Number(match[2]);
    const seconds = Number(match[3]);
    const ms = Number(match[4]);
    return hours * 3600 + minutes * 60 + seconds + ms / 1000;
  }

  function normalizeCues(rawCues) {
    if (!Array.isArray(rawCues) || !rawCues.length) return [];
    const sorted = rawCues
      .filter((cue) => cue && cue.text && Number.isFinite(cue.start) && Number.isFinite(cue.end))
      .sort((a, b) => (a.start - b.start) || (a.end - b.end));

    const deduped = [];
    for (const cue of sorted) {
      const prev = deduped[deduped.length - 1];
      if (prev && prev.text === cue.text && Math.abs(prev.start - cue.start) < 0.25) {
        prev.end = Math.max(prev.end, cue.end);
        prev.originalEnd = Math.max(prev.originalEnd, cue.originalEnd);
        continue;
      }
      deduped.push({ ...cue });
    }

    deduped.forEach((cue, index) => {
      const next = deduped[index + 1];
      if (next && cue.end >= next.start) {
        cue.end = Math.max(cue.start + 0.35, next.start - 0.04);
      }
    });

    return deduped;
  }

  function parseWebVtt(vttText) {
    if (!vttText || typeof vttText !== 'string') return [];
    const text = vttText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const blocks = text.split(/\n{2,}/);
    const rawCues = [];

    for (const block of blocks) {
      const lines = block.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim().length > 0);
      if (!lines.length) continue;

      const first = lines[0].trim();
      if (
        first.startsWith('WEBVTT') ||
        first.startsWith('NOTE') ||
        first.startsWith('STYLE') ||
        first.startsWith('REGION')
      ) {
        continue;
      }

      let timeLineIndex = -1;
      for (let i = 0; i < Math.min(lines.length, 2); i += 1) {
        if (lines[i].includes('-->')) {
          timeLineIndex = i;
          break;
        }
      }
      if (timeLineIndex === -1) continue;

      const timeLine = lines[timeLineIndex];
      const arrowParts = timeLine.split('-->');
      if (arrowParts.length < 2) continue;

      const start = parseVttTimestamp(arrowParts[0].trim());
      const endToken = arrowParts[1].trim().split(/\s+/)[0];
      const end = parseVttTimestamp(endToken);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;

      const cueText = cleanVttCueText(lines.slice(timeLineIndex + 1).join('\n'));
      if (!cueText) continue;

      const safeEnd = Math.max(end, start + 0.5);
      rawCues.push({
        text: cueText,
        start,
        end: safeEnd,
        originalEnd: safeEnd
      });
    }

    return normalizeCues(rawCues);
  }

  function extractLanguageFromVttUrl(url) {
    const str = String(url || '');
    const match = str.match(/[._/-]([a-z]{2}(?:-[A-Za-z]{2})?)\.(?:vtt|srt|m3u8)/i);
    return match ? match[1].toLowerCase() : '';
  }

  // ==========================================
  // Background Fetch & HLS Subtitle Loading
  // ==========================================
  function fetchSubtitleTextViaBackground(url) {
    if (!url || !checkContext()) return Promise.resolve('');
    if (fetchedTextUrlCache.has(url)) return fetchedTextUrlCache.get(url);

    const promise = new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ action: 'fetch_x_subtitle_text', url }, (response) => {
          if (chrome.runtime.lastError || !response?.ok) {
            fetchedTextUrlCache.delete(url);
            resolve('');
            return;
          }
          const text = String(response.text || '');
          if (!text) fetchedTextUrlCache.delete(url);
          resolve(text);
        });
      } catch {
        fetchedTextUrlCache.delete(url);
        resolve('');
      }
    });

    fetchedTextUrlCache.set(url, promise);
    if (fetchedTextUrlCache.size > 120) {
      fetchedTextUrlCache.delete(fetchedTextUrlCache.keys().next().value);
    }
    return promise;
  }

  function parseHlsSubtitleTracksFromPlaylist(playlistText, baseUrl) {
    if (!playlistText || !playlistText.includes('#EXTM3U')) return [];
    const tracks = [];
    for (const rawLine of playlistText.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line.startsWith('#EXT-X-MEDIA:')) continue;
      if (!/TYPE=SUBTITLES/i.test(line)) continue;
      const uriMatch = line.match(/URI="([^"]+)"/i);
      if (!uriMatch) continue;
      const langMatch = line.match(/LANGUAGE="([^"]*)"/i);
      const nameMatch = line.match(/NAME="([^"]*)"/i);
      const autoMatch = line.match(/AUTOSELECT=(YES|NO)/i);
      const defaultMatch = line.match(/DEFAULT=(YES|NO)/i);
      try {
        tracks.push({
          url: new URL(uriMatch[1], baseUrl).href,
          languageCode: (langMatch && langMatch[1]) || '',
          name: (nameMatch && nameMatch[1]) || '',
          isDefault: Boolean(defaultMatch && defaultMatch[1].toUpperCase() === 'YES'),
          isAutoSelect: Boolean(autoMatch && autoMatch[1].toUpperCase() === 'YES')
        });
      } catch {
        // Skip invalid URI.
      }
    }
    return tracks;
  }

  function parseHlsVttSegmentUrls(playlistText, baseUrl) {
    if (!playlistText || !playlistText.includes('#EXTM3U')) return [];
    const urls = [];
    for (const rawLine of playlistText.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      if (!/\.vtt(?:$|\?)/i.test(line)) continue;
      try {
        urls.push(new URL(line, baseUrl).href);
      } catch {
        // Skip invalid URI.
      }
    }
    return urls;
  }

  async function loadM3u8UrlIntoStore(url, mediaId = '') {
    const playlistText = await fetchSubtitleTextViaBackground(url);
    if (!playlistText || !playlistText.includes('#EXTM3U')) return;
    const tracks = parseHlsSubtitleTracksFromPlaylist(playlistText, url);
    if (tracks.length > 0) {
      const preferred =
        tracks.find((t) => t.isDefault) ||
        tracks.find((t) => t.isAutoSelect) ||
        tracks[0];
      if (preferred) {
        await loadHlsSubtitleTrackIntoStore(preferred, mediaId);
      }
      return;
    }
    const segmentUrls = parseHlsVttSegmentUrls(playlistText, url);
    if (segmentUrls.length > 0) {
      const allCues = [];
      const batchSize = 4;
      for (let i = 0; i < segmentUrls.length; i += batchSize) {
        const batch = segmentUrls.slice(i, i + batchSize);
        const texts = await Promise.all(batch.map((segUrl) => fetchSubtitleTextViaBackground(segUrl)));
        for (const segText of texts) {
          if (segText) allCues.push(...parseWebVtt(segText));
        }
      }
      if (allCues.length) {
        mergeCuesIntoMediaStore(mediaId, allCues, {
          url,
          languageCode: extractLanguageFromVttUrl(url)
        });
      }
    }
  }

  function mergeCuesIntoMediaStore(mediaId, newCues, meta = {}) {
    if (!newCues || !newCues.length) return;
    const now = Date.now();
    if (mediaId) {
      confirmedNoCaptionMediaIds.delete(mediaId);
      const existing = mediaSubtitleStore.get(mediaId) || {
        cues: [],
        languageCode: '',
        vttUrls: new Set(),
        updatedAt: now
      };
      if (meta.url) existing.vttUrls.add(meta.url);
      if (meta.languageCode && !existing.languageCode) {
        existing.languageCode = meta.languageCode;
      }
      existing.cues = normalizeCues([...existing.cues, ...newCues]);
      existing.updatedAt = now;
      mediaSubtitleStore.set(mediaId, existing);
      if (mediaSubtitleStore.size > 80) {
        mediaSubtitleStore.delete(mediaSubtitleStore.keys().next().value);
      }
    } else {
      recentUnmappedTracks.push({
        url: meta.url || '',
        mediaId: '',
        cues: newCues,
        languageCode: meta.languageCode || '',
        observedAt: now
      });
      if (recentUnmappedTracks.length > 20) recentUnmappedTracks.shift();
    }

    onSubtitleCatalogUpdated(mediaId);
  }

  async function loadVttUrlIntoStore(url, mediaId, languageCode = '') {
    const text = await fetchSubtitleTextViaBackground(url);
    if (!text) return;
    const cues = parseWebVtt(text);
    if (!cues.length) return;
    mergeCuesIntoMediaStore(mediaId, cues, {
      url,
      languageCode: languageCode || extractLanguageFromVttUrl(url)
    });
  }

  async function loadHlsSubtitleTrackIntoStore(track, mediaId) {
    if (!track?.url) return;
    if (/\.vtt(?:$|\?)/i.test(track.url)) {
      await loadVttUrlIntoStore(track.url, mediaId, track.languageCode);
      return;
    }

    const playlistText = await fetchSubtitleTextViaBackground(track.url);
    if (!playlistText) return;
    const segmentUrls = parseHlsVttSegmentUrls(playlistText, track.url);
    if (!segmentUrls.length) return;

    const allCues = [];
    const batchSize = 4;
    for (let i = 0; i < segmentUrls.length; i += batchSize) {
      const batch = segmentUrls.slice(i, i + batchSize);
      const texts = await Promise.all(batch.map((segUrl) => fetchSubtitleTextViaBackground(segUrl)));
      for (const segText of texts) {
        if (segText) allCues.push(...parseWebVtt(segText));
      }
    }
    if (allCues.length) {
      mergeCuesIntoMediaStore(mediaId, allCues, {
        url: track.url,
        languageCode: track.languageCode
      });
    }
  }

  // ==========================================
  // Video <-> Media ID, Below-Player Anchor & Control Bar
  // ==========================================
  function extractMediaIdFromString(str) {
    const text = String(str || '');
    const patterns = [
      /\/(?:amplify_video|ext_tw_video|tweet_video|pl|amplify_video_thumb|ext_tw_video_thumb|tweet_video_thumb)\/(\d{10,22})/i,
      /\/subtitles\/[^/]+\/(\d{10,22})/i,
      /\/(\d{15,22})\//
    ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match) return match[1];
    }
    return '';
  }

  function getVideoPlayerContainer(video) {
    if (!video) return null;
    return (
      video.closest('[data-testid="videoPlayer"]') ||
      video.closest('[data-testid="videoComponent"]') ||
      video.parentElement
    );
  }

  function isVerticallyClippingStyle(style) {
    if (!style) return false;
    return (
      style.overflow === 'hidden' ||
      style.overflowY === 'hidden' ||
      style.overflow === 'clip' ||
      style.overflowY === 'clip'
    );
  }

  function isHorizontalFlexStyle(style) {
    if (!style) return false;
    return (
      (style.display === 'flex' || style.display === 'inline-flex') &&
      (style.flexDirection === 'row' || style.flexDirection === 'row-reverse')
    );
  }

  function parentHasTweetContentSiblings(parent, currentChild) {
    if (!parent || !parent.children) return false;
    const siblingSelector = '[data-testid="tweetText"], [role="group"], time, [data-testid="tweetTextarea_0"]';
    for (const child of parent.children) {
      if (child === currentChild) continue;
      if (child.classList?.contains?.('custom-subtitle-wrapper')) continue;
      if (typeof child.matches === 'function' && child.matches(siblingSelector)) {
        return true;
      }
      if (typeof child.querySelector === 'function' && child.querySelector(siblingSelector)) {
        return true;
      }
    }
    return false;
  }

  function hasClippingMediaAncestor(node, stopAt, videoRect) {
    let cur = node?.parentElement || null;
    let prev = node;
    let hops = 0;
    while (cur && cur !== stopAt && cur !== document.body && cur !== document.documentElement && hops < 16) {
      if (parentHasTweetContentSiblings(cur, prev)) {
        return false;
      }
      const style = window.getComputedStyle(cur);
      const rect = cur.getBoundingClientRect();
      if (style.position === 'absolute' || style.position === 'fixed') {
        return true;
      }
      if (
        isVerticallyClippingStyle(style) &&
        videoRect.height > 0 &&
        rect.height > 0 &&
        rect.height <= videoRect.height + 40
      ) {
        return true;
      }
      prev = cur;
      cur = cur.parentElement;
      hops += 1;
    }
    return false;
  }

  function getBelowPlayerAnchorElement(video) {
    if (!video) return null;
    const article = video.closest('article[data-testid="tweet"]');
    let el =
      video.closest('[data-testid="videoComponent"]') ||
      video.closest('[data-testid="videoPlayer"]') ||
      video.parentElement;

    if (!el) return null;

    const videoRect = el.getBoundingClientRect();
    let depth = 0;

    while (el.parentElement && depth < 24) {
      const parent = el.parentElement;
      if (parent === document.body || parent === document.documentElement || parent === article) {
        break;
      }

      const elStyle = window.getComputedStyle(el);
      const parentStyle = window.getComputedStyle(parent);
      const parentRect = parent.getBoundingClientRect();

      const elIsAbsoluteOrFixed = elStyle.position === 'absolute' || elStyle.position === 'fixed';
      const parentIsHorizontalFlex = isHorizontalFlexStyle(parentStyle);

      // Must escape absolute/fixed positioning and horizontal flex rows
      if (elIsAbsoluteOrFixed || parentIsHorizontalFlex) {
        el = parent;
        depth += 1;
        continue;
      }

      // Stop right before the tweet content column that holds text / timestamp / action bar / reply box
      if (parentHasTweetContentSiblings(parent, el)) {
        break;
      }

      // Only treat overflow:hidden/clip as a media-card boundary when parent is still sized to the video box
      const parentClipsVideoBox =
        isVerticallyClippingStyle(parentStyle) &&
        (videoRect.height <= 0 || parentRect.height <= videoRect.height + 40);
      const parentMatchesVideoBox =
        videoRect.height > 0 &&
        Math.abs(parentRect.height - videoRect.height) <= 16 &&
        Math.abs(parentRect.width - videoRect.width) <= 24;

      if (parentClipsVideoBox || parentMatchesVideoBox) {
        el = parent;
        depth += 1;
        continue;
      }

      if (hasClippingMediaAncestor(parent, article || document.body, videoRect)) {
        el = parent;
        depth += 1;
        continue;
      }

      if (parentRect.height > videoRect.height + 16) {
        break;
      }

      el = parent;
      depth += 1;
    }

    // Validate that the resolved anchor can host a visible below-player sibling
    if (!el || !el.parentElement) return null;
    const finalElStyle = window.getComputedStyle(el);
    const finalParentStyle = window.getComputedStyle(el.parentElement);
    if (
      finalElStyle.position === 'absolute' ||
      finalElStyle.position === 'fixed' ||
      isHorizontalFlexStyle(finalParentStyle)
    ) {
      return null;
    }
    if (isVerticallyClippingStyle(finalParentStyle)) {
      const parentRect = el.parentElement.getBoundingClientRect();
      if (videoRect.height > 0 && parentRect.height > 0 && parentRect.height <= videoRect.height + 40) {
        return null;
      }
    }

    return el;
  }

  function isWrapperVisiblyRenderedBelowPlayer(wrapper, video) {
    if (!wrapper || !wrapper.isConnected || !video) return false;
    const playerContainer = getVideoPlayerContainer(video) || video;
    const vRect = playerContainer.getBoundingClientRect();
    const wRect = wrapper.getBoundingClientRect();

    // If the player itself isn't laid out yet, don't falsely reject
    if (vRect.width < 80 || vRect.height < 60) return true;

    // Must have meaningful rendered size and sit directly below the player (not sideways or below reply box)
    if (wRect.width < Math.min(120, vRect.width * 0.5) || wRect.height < 24) {
      return false;
    }
    if (wRect.top < vRect.bottom - 20 || wRect.top > vRect.bottom + 80) {
      return false;
    }

    // Ensure no clipping ancestor cuts off the wrapper vertically or horizontally
    let anc = wrapper.parentElement;
    let hops = 0;
    while (anc && anc !== document.body && anc !== document.documentElement && hops < 24) {
      const style = window.getComputedStyle(anc);
      const clipY =
        style.overflow === 'hidden' ||
        style.overflowY === 'hidden' ||
        style.overflow === 'clip' ||
        style.overflowY === 'clip';
      const clipX =
        style.overflow === 'hidden' ||
        style.overflowX === 'hidden' ||
        style.overflow === 'clip' ||
        style.overflowX === 'clip';
      if (clipY || clipX) {
        const aRect = anc.getBoundingClientRect();
        if (clipY && aRect.height > 0 && aRect.bottom < wRect.top + Math.min(24, wRect.height * 0.5)) {
          return false;
        }
        if (clipX && aRect.width > 0 && aRect.right < wRect.left + Math.min(80, wRect.width * 0.5)) {
          return false;
        }
      }
      anc = anc.parentElement;
      hops += 1;
    }

    // Also guard against full-viewport modals where below-player sits completely below the viewport
    if (vRect.height >= window.innerHeight * 0.85 && wRect.top >= window.innerHeight - 16) {
      return false;
    }

    return true;
  }

  function getVideoMediaId(video) {
    if (!video) return '';
    const candidates = [video.poster, video.currentSrc, video.src];
    const containers = new Set();
    const primaryContainer = getVideoPlayerContainer(video);
    if (primaryContainer) containers.add(primaryContainer);
    const videoComponent = video.closest('[data-testid="videoComponent"]');
    if (videoComponent) containers.add(videoComponent);

    for (const container of containers) {
      container.querySelectorAll('img[src]').forEach((img) => {
        candidates.push(img.getAttribute('src'));
      });
      container.querySelectorAll('[style*="background-image"]').forEach((el) => {
        candidates.push(el.getAttribute('style') || '');
      });
    }
    for (const candidate of candidates) {
      const id = extractMediaIdFromString(candidate);
      if (id) return id;
    }
    return '';
  }

  function getVideoTweetUrl(video) {
    const article = video?.closest?.('article[data-testid="tweet"]');
    if (article) {
      const timeLink = article.querySelector('a[href*="/status/"] time')?.closest('a');
      if (timeLink?.href) return timeLink.href;
      const statusLink = article.querySelector('a[href*="/status/"]');
      if (statusLink?.href) return statusLink.href;
    }
    return window.location.href;
  }

  function isTweetDetailPage() {
    return /\/status\/\d+/.test(window.location.pathname);
  }

  function isVideoInFullscreen(video) {
    const fsEl = document.fullscreenElement;
    if (!fsEl || !video) return false;
    return fsEl === video || fsEl.contains(video);
  }

  function shouldActivateVideo(video) {
    if (!video || !video.isConnected || video.paused || video.ended) return false;
    if (isVideoInFullscreen(video)) return true;
    if (!video.muted && video.volume > 0) return true;
    if (isTweetDetailPage()) return true;
    return false;
  }

  // ==========================================
  // Caption Availability Check per Video
  // ==========================================
  const X_CC_BUTTON_LABEL_RE = /(caption|subtitle|closed\s*caption|字幕|subt[ií]tulo)/i;

  function hasNativeXCCButton(video) {
    const container = getVideoPlayerContainer(video);
    if (!container) return false;
    const buttons = container.querySelectorAll('button, [role="button"]');
    for (const btn of buttons) {
      if (btn.closest('.lasdoscas-player-control')) continue;
      const label = `${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('data-testid') || ''}`;
      if (X_CC_BUTTON_LABEL_RE.test(label)) return true;
    }
    return false;
  }

  function hasSubtitlesForVideo(video) {
    if (!video?.isConnected) return false;
    const session = getOrCreateSession(video);
    if (resolveSessionCues(session)) return true;
    if (session.mediaId && confirmedNoCaptionMediaIds.has(session.mediaId)) return false;
    if (hasNativeXCCButton(video)) return true;
    return false;
  }

  // ==========================================
  // X Player Control Bar Icon + Switch Injection
  // ==========================================
  const X_CONTROL_BUTTON_LABEL_RE =
    /(caption|subtitle|closed\s*caption|settings|playback|full\s*screen|picture|mute|unmute|volume|字幕|设置|設定|全屏|全螢幕|静音|靜音|画中画|subt[ií]tulo|configuraci[oó]n|pantalla\s*completa|silenciar)/i;

  function getEffectiveControlRoot(video) {
    const fsEl = document.fullscreenElement;
    if (fsEl && fsEl !== video && fsEl.contains(video)) {
      return fsEl;
    }
    return getVideoPlayerContainer(video);
  }

  const X_CONTROL_CC_LABEL_RE = /\b(cc|closed captions?|captions?|subtitles?)\b|字幕|subt[íi]tulos|untertitel|sous-titres|자막|legendas|субтитры|sottotitoli|الترجمة/i;

  function findXCCButton(candidates) {
    for (const btn of candidates) {
      const testId = String(btn.getAttribute('data-testid') || '').toLowerCase();
      if (testId.includes('caption') || testId.includes('subtitle')) {
        return btn;
      }
      const label = [
        btn.getAttribute('aria-label') || '',
        btn.getAttribute('title') || '',
        btn.textContent || ''
      ].join(' ').trim();
      if (label && X_CONTROL_CC_LABEL_RE.test(label)) {
        return btn;
      }
    }
    return null;
  }

  function findXControlBarContext(video) {
    const playerContainer = getEffectiveControlRoot(video);
    if (!playerContainer) return null;

    const playerRect = playerContainer.getBoundingClientRect();
    if (playerRect.width < 120 || playerRect.height < 80) return null;

    const candidates = Array.from(playerContainer.querySelectorAll('button, [role="button"]')).filter((btn) => {
      if (btn.closest('.lasdoscas-player-control') || btn.closest('.custom-subtitle-wrapper')) return false;
      const rect = btn.getBoundingClientRect();
      if (rect.width < 14 || rect.height < 14 || rect.width > 64 || rect.height > 64) return false;
      if (rect.bottom < playerRect.bottom - 120 || rect.top > playerRect.bottom + 16) return false;
      return true;
    });

    if (!candidates.length) return { playerContainer, barContainer: null, ccAnchor: null };

    const ccBtn = findXCCButton(candidates);
    if (!ccBtn) return { playerContainer, barContainer: null, ccAnchor: null };

    let barContainer = ccBtn.parentElement;
    let ccAnchor = ccBtn;
    while (barContainer && barContainer !== playerContainer) {
      const style = window.getComputedStyle(barContainer);
      const isHorizontalFlex =
        (style.display === 'flex' || style.display === 'inline-flex') &&
        style.flexDirection !== 'column';
      if (isHorizontalFlex && barContainer.children.length >= 2) {
        break;
      }
      ccAnchor = barContainer;
      barContainer = barContainer.parentElement;
    }

    if (!barContainer || barContainer === playerContainer) {
      barContainer = ccBtn.parentElement;
      ccAnchor = ccBtn;
    }
    if (!barContainer) return { playerContainer, barContainer: null, ccAnchor: null };

    return { playerContainer, barContainer, ccAnchor };
  }

  function updateXControlSwitchState(control, video) {
    if (!control) return;
    const hasSubs = hasSubtitlesForVideo(video);
    const switchLabel = control.querySelector('.lasdoscas-player-switch');
    const input = control.querySelector('input[type="checkbox"]');
    if (input) {
      input.disabled = !hasSubs;
      input.checked = Boolean(currentSettings.enabled) && hasSubs;
    }
    if (switchLabel) {
      switchLabel.classList.toggle('is-disabled', !hasSubs);
      switchLabel.setAttribute('aria-disabled', String(!hasSubs));
      switchLabel.title = hasSubs ? 'Toggle lasDoscas subtitles' : 'No subtitles available for this video';
    }
  }

  function syncAllXPlayerSwitches() {
    for (const video of trackedVideos) {
      if (!video.isConnected) continue;
      const container = getEffectiveControlRoot(video);
      const control = container?.querySelector('.lasdoscas-player-control[data-platform="x"]');
      if (control) updateXControlSwitchState(control, video);
    }
  }

  function ensureXPlayerPluginControl(video) {
    if (isOrphaned || !video?.isConnected) return false;
    const ctx = findXControlBarContext(video);
    if (!ctx) return false;

    const { playerContainer, barContainer, ccAnchor } = ctx;
    let control = playerContainer.querySelector('.lasdoscas-player-control[data-platform="x"]');

    // Hide plugin control on X videos without a native CC button
    if (!barContainer || !ccAnchor) {
      if (control) control.remove();
      return false;
    }

    if (!control) {
      control = document.createElement('div');
      control.className = 'lasdoscas-player-control';
      control.setAttribute('data-platform', 'x');
      control.setAttribute('role', 'group');
      control.setAttribute('aria-label', 'lasDoscas controls');
      control.innerHTML = `
        <button type="button" class="lasdoscas-player-icon" aria-label="lasDoscas settings" title="lasDoscas settings">
          <img alt="" width="20" height="20" src="${safeGetRuntimeUrl('icon48.png')}">
        </button>
        <label class="lasdoscas-player-switch" title="Toggle lasDoscas subtitles">
          <input type="checkbox" aria-label="Toggle lasDoscas subtitles">
          <span></span>
        </label>
      `;

      ['pointerdown', 'mousedown', 'click', 'dblclick'].forEach((eventName) => {
        control.addEventListener(eventName, (event) => event.stopPropagation());
      });

      // Left icon button is ALWAYS clickable to open X's floating settings panel
      const iconButton = control.querySelector('.lasdoscas-player-icon');
      iconButton?.addEventListener('click', (event) => {
        event.preventDefault();
        toggleFullscreenSettings();
      });

      const input = control.querySelector('input');
      if (input) {
        input.addEventListener('change', () => {
          if (isOrphaned || !checkContext() || input.disabled) return;
          const nextEnabled = input.checked;
          currentSettings.enabled = nextEnabled;
          saveXPlatformSettings({ enabled: nextEnabled });
          syncAllXPlayerSwitches();
          if (nextEnabled) {
            activateVideoSession(video);
          } else {
            deactivateCurrentSession();
          }
        });
      }
    }

    if (control.parentElement !== barContainer || control.previousElementSibling !== ccAnchor) {
      barContainer.insertBefore(control, ccAnchor.nextSibling);
    }

    updateXControlSwitchState(control, video);
    return true;
  }

  function activateBestVisibleVideo() {
    if (isOrphaned || !currentSettings.enabled) return false;
    let bestVideo = null;
    let bestScore = -1;
    for (const video of trackedVideos) {
      if (!video.isConnected || !shouldActivateVideo(video)) continue;
      const rect = video.getBoundingClientRect();
      const inViewport = rect.bottom > 0 && rect.top < window.innerHeight && rect.width >= 120;
      let score = 0;
      if (isVideoInFullscreen(video)) score += 100;
      if (!video.muted && video.volume > 0) score += 20;
      if (inViewport) score += 10;
      if (isTweetDetailPage()) score += 5;
      if (score > bestScore) {
        bestScore = score;
        bestVideo = video;
      }
    }
    if (bestVideo) {
      activateVideoSession(bestVideo);
      return true;
    }
    return false;
  }

  function reconcileXPlayerControls() {
    if (document.hidden || isOrphaned || !checkContext()) return;
    if (activeVideo?.isConnected) {
      ensureXPlayerPluginControl(activeVideo);
    }
    for (const video of trackedVideos) {
      if (!video.isConnected) continue;
      const rect = video.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < window.innerHeight && rect.width >= 160) {
        ensureXPlayerPluginControl(video);
      }
    }
    if (currentSettings.enabled && (!activeSession || !activeVideo?.isConnected)) {
      activateBestVisibleVideo();
    }
  }

  // ==========================================
  // Native HTML5 textTracks Extraction
  // ==========================================
  const listenedNativeTracks = new WeakSet();

  function attachNativeTrackCueListener(video, track) {
    if (!track || listenedNativeTracks.has(track) || typeof track.addEventListener !== 'function') return;
    listenedNativeTracks.add(track);
    track.addEventListener('cuechange', () => {
      if (isOrphaned || !currentSettings.enabled) return;
      if (video === activeVideo) {
        renderActiveCue(true);
      }
    });
  }

  function extractCuesFromNativeTextTracks(video, { allowActivateDisabled = false } = {}) {
    if (!video?.textTracks || !video.textTracks.length) return null;
    for (let i = 0; i < video.textTracks.length; i += 1) {
      const track = video.textTracks[i];
      if (!track) continue;
      if (track.kind !== 'subtitles' && track.kind !== 'captions') continue;
      // Never flip a 'showing' track to 'hidden': doing so turns off X's official
      // captions and can cause X's player to stop feeding cues. Visual suppression
      // while our dual-subtitle wrapper is active is handled cleanly via CSS
      // ([data-lasdoscas-x-active="true"] video::-webkit-media-text-track-container).
      // Only move a 'disabled' track to 'hidden' when actively loading cues for
      // an active session (e.g. right after unmuting when X disables auto-CC).
      if (allowActivateDisabled && track.mode === 'disabled' && currentSettings.enabled) {
        track.mode = 'hidden';
        attachNativeTrackCueListener(video, track);
      }
      if (track.cues && track.cues.length > 0) {
        const rawCues = [];
        for (let j = 0; j < track.cues.length; j += 1) {
          const cue = track.cues[j];
          const text = cleanVttCueText(cue.text || '');
          if (!text) continue;
          const start = Number(cue.startTime);
          const end = Math.max(Number(cue.endTime), start + 0.5);
          if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
          rawCues.push({ text, start, end, originalEnd: end });
        }
        if (rawCues.length > 0) {
          return {
            cues: normalizeCues(rawCues),
            languageCode: track.language || ''
          };
        }
      }
    }
    return null;
  }

  function suppressNativeTextTracks() {
    // Visual hiding of native captions is controlled purely by the
    // [data-lasdoscas-x-active="true"] attribute + CSS rule so X's official
    // caption state (track.mode) is never turned off or corrupted.
  }

  // ==========================================
  // Per-Video Session Management
  // ==========================================
  function getOrCreateSession(video) {
    let session = videoSessions.get(video);
    if (!session) {
      session = {
        video,
        mediaId: getVideoMediaId(video),
        sessionId: `x_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        cues: [],
        sourceLang: 'en',
        translations: new Map(),
        translationSources: new Map(),
        inflightStandard: new Set(),
        inflightAi: new Set(),
        aiFailedAt: new Map(),
        aiSessionState: 'standby',
        aiSessionOrigin: '',
        renderedCueIndex: -1,
        renderedTranslation: '',
        renderedAiState: '',
        loadedCacheKey: '',
        cacheLoadPromise: null,
        cacheSaveTimer: null,
        wrapper: null
      };
      videoSessions.set(video, session);
    } else if (!session.mediaId) {
      session.mediaId = getVideoMediaId(video);
    }
    return session;
  }

  function resolveSessionCues(session, { allowActivateDisabled = false } = {}) {
    if (!session?.video) return false;
    if (!session.mediaId) {
      session.mediaId = getVideoMediaId(session.video);
    }

    if (session.mediaId && mediaSubtitleStore.has(session.mediaId)) {
      const entry = mediaSubtitleStore.get(session.mediaId);
      if (entry.cues.length > session.cues.length) {
        session.cues = entry.cues;
        if (entry.languageCode) session.sourceLang = entry.languageCode;
        return true;
      }
      if (session.cues.length > 0) return true;
    }

    const nativeResult = extractCuesFromNativeTextTracks(session.video, { allowActivateDisabled });
    if (nativeResult && nativeResult.cues.length > session.cues.length) {
      session.cues = nativeResult.cues;
      if (nativeResult.languageCode) session.sourceLang = nativeResult.languageCode;
      return true;
    }

    if (!session.cues.length && session.video === activeVideo) {
      const now = Date.now();
      if (recentUnmappedTracks.length > 0) {
        for (let i = recentUnmappedTracks.length - 1; i >= 0; i -= 1) {
          const candidate = recentUnmappedTracks[i];
          if (now - candidate.observedAt <= RECENT_UNMAPPED_VTT_WINDOW_MS && candidate.cues.length) {
            session.cues = candidate.cues;
            if (candidate.languageCode) session.sourceLang = candidate.languageCode;
            return true;
          }
        }
      }
      // Fallback when X strips poster/img so session.mediaId is empty, but a
      // single unambiguous subtitle track exists in mediaSubtitleStore.
      if (!session.mediaId && mediaSubtitleStore.size === 1) {
        const [onlyMediaId, onlyEntry] = mediaSubtitleStore.entries().next().value;
        if (onlyEntry?.cues?.length && (isTweetDetailPage() || now - onlyEntry.updatedAt <= RECENT_UNMAPPED_VTT_WINDOW_MS)) {
          session.mediaId = onlyMediaId;
          session.cues = onlyEntry.cues;
          if (onlyEntry.languageCode) session.sourceLang = onlyEntry.languageCode;
          return true;
        }
      }
    }

    return session.cues.length > 0;
  }

  // ==========================================
  // Persistent Subtitle Translation Cache (X)
  // ==========================================
  function getXSubtitleCacheKey(session) {
    if (!session?.cues?.length) return '';
    const lang = currentSettings.lang || 'en';
    const modeBucket = currentSettings.aiEnabled ? 'ai' : 'standard';
    const trackSample = session.cues.slice(0, 5).map((c) => c.text || '').join('|');
    const identity = `${session.mediaId || 'nomedia'}::${session.cues.length}::${trackSample}`;
    let hash = 5381;
    for (let i = 0; i < identity.length; i += 1) {
      hash = ((hash * 33) ^ identity.charCodeAt(i)) >>> 0;
    }
    return `lasdoscasXSubtitleCache:${hash.toString(16)}:${lang}:${modeBucket}`;
  }

  function hasSessionAiTranslations(session) {
    if (!session?.translationSources) return false;
    for (const src of session.translationSources.values()) {
      if (isAiTranslationSource(src)) return true;
    }
    return false;
  }

  function getXRetranslateBannerCopy() {
    const lang = String(currentSettings.uiLang || 'en').toLowerCase().split('-')[0];
    const dicts = {
      zh: { text: '已切换 AI 服务商，重新翻译？', yes: '是', no: '否' },
      es: { text: 'Proveedor de IA cambiado. ¿Retraducir?', yes: 'Sí', no: 'No' },
      en: { text: 'AI provider changed. Retranslate?', yes: 'Yes', no: 'No' }
    };
    return dicts[lang] || dicts.en;
  }

  function updateXRetranslateBanner(session, show) {
    if (!session?.wrapper) return;
    if (typeof show === 'boolean') session.retranslatePromptOpen = show;
    const wrapper = session.wrapper;
    let banner = wrapper.querySelector('.lasdoscas-track-banner');
    if (!session.retranslatePromptOpen) {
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
    const copy = getXRetranslateBannerCopy();
    banner.hidden = false;
    banner.textContent = '';
    wrapper.setAttribute('data-track-banner-open', 'true');

    const textEl = document.createElement('span');
    textEl.className = 'lasdoscas-track-banner-text';
    textEl.textContent = copy.text;
    banner.appendChild(textEl);

    const actionsEl = document.createElement('div');
    actionsEl.className = 'lasdoscas-track-banner-actions';

    const yesBtn = document.createElement('button');
    yesBtn.type = 'button';
    yesBtn.className = 'lasdoscas-track-banner-btn is-primary';
    yesBtn.textContent = copy.yes;
    yesBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      session.exportAllowedAiProviders = null;
      updateXRetranslateBanner(session, false);
      const cacheKey = getXSubtitleCacheKey(session);
      if (cacheKey) {
        try { chrome.storage.local.remove(cacheKey); } catch { /* ignore */ }
      }
      cancelActiveAiSession();
      session.sessionId = `x_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      session.translations.clear();
      session.translationSources.clear();
      session.inflightStandard.clear();
      session.inflightAi.clear();
      session.aiFailedAt.clear();
      session.aiSessionState = currentSettings.aiEnabled ? 'standby' : 'off';
      session.aiSessionOrigin = '';
      updateWrapperAiState(session);
      session.wrapper?.__lasDoscasRefreshExportMenu?.();
      renderActiveCue(true);
    });

    const noBtn = document.createElement('button');
    noBtn.type = 'button';
    noBtn.className = 'lasdoscas-track-banner-btn is-secondary';
    noBtn.textContent = copy.no;
    noBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const nextProvider = String(currentSettings.aiProvider || 'gemini').trim().toLowerCase();
      const kept = Array.isArray(session.exportAllowedAiProviders) && session.exportAllowedAiProviders.length
        ? session.exportAllowedAiProviders
        : collectSessionAiProviders(session, nextProvider);
      session.exportAllowedAiProviders = Array.from(new Set([...kept, nextProvider].filter(Boolean)));
      updateXRetranslateBanner(session, false);
      session.wrapper?.__lasDoscasRefreshExportMenu?.();
      renderActiveCue(true);
    });

    actionsEl.append(yesBtn, noBtn);
    banner.appendChild(actionsEl);
  }

  function collectSessionAiProviders(session, fallbackProvider = '') {
    const found = new Set();
    if (session?.translationSources) {
      for (const src of session.translationSources.values()) {
        const normalized = String(src || '').trim().toLowerCase();
        if (normalized && globalThis.LasDoscasShared?.isAiTranslationSource?.(normalized)) {
          found.add(normalized);
        }
      }
    }
    if (!found.size && fallbackProvider) {
      found.add(String(fallbackProvider).trim().toLowerCase());
    }
    return Array.from(found);
  }

  function getSessionExportAllowedAiProviders(session) {
    if (Array.isArray(session?.exportAllowedAiProviders) && session.exportAllowedAiProviders.length) {
      return session.exportAllowedAiProviders;
    }
    const current = String(currentSettings.aiProvider || 'gemini').trim().toLowerCase();
    return current ? [current] : [];
  }

  function stopXFullAiTranslation(session) {
    if (!session) return;
    session.fullAiRunId = (session.fullAiRunId || 0) + 1;
    const oldSessionId = session.fullAiSessionId || '';
    session.fullAiSessionId = '';
    if (oldSessionId) {
      try {
        chrome.runtime.sendMessage({ action: 'cancel_ai_requests', aiSessionId: oldSessionId }, () => {
          void chrome.runtime.lastError;
        });
      } catch { /* ignore */ }
    }
    if (session.fullAiRunning) {
      session.fullAiRunning = false;
      if (typeof session.wrapper?.__lasDoscasRefreshExportMenu === 'function') {
        session.wrapper.__lasDoscasRefreshExportMenu();
      }
    }
  }

  async function startXFullAiTranslation(session) {
    if (!session?.cues?.length || isOrphaned || !currentSettings.enabled || !currentSettings.aiEnabled) return;
    if (session.fullAiRunning) {
      stopXFullAiTranslation(session);
      return;
    }
    const runId = (session.fullAiRunId || 0) + 1;
    session.fullAiRunId = runId;
    const fullAiSessionId = `x-fulltrack-${Date.now()}-${runId}`;
    session.fullAiSessionId = fullAiSessionId;
    session.fullAiRunning = true;
    const targetProvider = String(currentSettings.aiProvider || 'gemini').toLowerCase();
    const expectedSessionId = session.sessionId;
    const connectionFingerprint = globalThis.LasDoscasAI
      ? LasDoscasAI.fingerprint(targetProvider, currentSettings)
      : '';
    session.wrapper?.__lasDoscasRefreshExportMenu?.();

    let consecutiveFailures = 0;
    const cueAttempts = new Map();
    try {
      while (
        session.fullAiRunId === runId &&
        session.sessionId === expectedSessionId &&
        !isOrphaned &&
        currentSettings.enabled &&
        currentSettings.aiEnabled &&
        String(currentSettings.aiProvider || 'gemini').toLowerCase() === targetProvider
      ) {
        const batchTexts = [];
        const seen = new Set();
        let firstIdx = -1;
        for (let i = 0; i < session.cues.length; i += 1) {
          const text = String(session.cues[i]?.text || '').trim();
          if (!text || seen.has(text)) continue;
          seen.add(text);
          if ((cueAttempts.get(text) || 0) >= 2) continue;
          const existingSrc = String(session.translationSources?.get?.(text) || '').toLowerCase();
          const allowedSet = new Set(getSessionExportAllowedAiProviders(session));
          if ((existingSrc === targetProvider || allowedSet.has(existingSrc)) && session.translations?.get?.(text)) continue;
          if (firstIdx < 0) firstIdx = i;
          if (batchTexts.length > 0 && buildAiBatchPayload([...batchTexts, text], []).length > AI_TRANSLATION_MAX_CHARS) break;
          batchTexts.push(text);
          if (batchTexts.length >= AI_TRANSLATION_BATCH_CUE_LIMIT) break;
        }
        if (!batchTexts.length) break;

        const contextTexts = firstIdx > 0
          ? Array.from(new Set(
              session.cues
                .slice(Math.max(0, firstIdx - 3), firstIdx)
                .map((c) => c.text)
                .filter(Boolean)
            ))
          : [];

        const response = await new Promise((resolve) => {
          try {
            chrome.runtime.sendMessage(
              {
                action: 'translate_ai',
                platform: 'x',
                text: buildAiBatchPayload(batchTexts, contextTexts),
                sourceLang: session.sourceLang || 'en',
                lang: currentSettings.lang,
                provider: targetProvider,
                priority: 'prefetch',
                requestKind: 'subtitle_fulltrack',
                connectionFingerprint,
                aiSessionId: fullAiSessionId
              },
              (resp) => {
                if (chrome.runtime.lastError) resolve(null);
                else resolve(resp || null);
              }
            );
          } catch {
            resolve(null);
          }
        });

        if (session.fullAiRunId !== runId || session.sessionId !== expectedSessionId) break;
        const mapped = parseAiBatchResponse(response?.translation || '', batchTexts);
        if (mapped && mapped.size > 0) {
          const resultSource = response?.source || targetProvider;
          for (const [src, trans] of mapped.entries()) {
            session.translations.set(src, trans);
            session.translationSources.set(src, resultSource);
          }
          batchTexts.forEach((src) => {
            if (!mapped.has(src)) cueAttempts.set(src, (cueAttempts.get(src) || 0) + 1);
          });
          session.aiSessionState = 'enhanced';
          session.aiSessionOrigin = 'live';
          scheduleXSubtitleCacheSave(session);
          if (session === activeSession) {
            updateWrapperAiState(session);
            renderActiveCue(true);
          }
          session.wrapper?.__lasDoscasRefreshExportMenu?.();
          consecutiveFailures = 0;
        } else {
          consecutiveFailures += 1;
          if (consecutiveFailures >= 3) break;
          await new Promise((r) => setTimeout(r, 1200));
        }
      }
    } finally {
      if (session.fullAiRunId === runId) {
        session.fullAiRunning = false;
        session.wrapper?.__lasDoscasRefreshExportMenu?.();
      }
    }
  }

  function loadXSubtitleCache(session) {
    if (!session || !checkContext() || isOrphaned) return Promise.resolve(false);
    const cacheKey = getXSubtitleCacheKey(session);
    if (!cacheKey) return Promise.resolve(false);
    if (session.loadedCacheKey === cacheKey && session.cacheLoadPromise) {
      return session.cacheLoadPromise;
    }
    session.loadedCacheKey = cacheKey;
    session.cacheLoadPromise = new Promise((resolve) => {
      try {
        chrome.storage.local.get(cacheKey, (data) => {
          if (chrome.runtime.lastError || isOrphaned) {
            resolve(false);
            return;
          }
          const entry = data?.[cacheKey];
          if (
            !entry ||
            entry.version !== X_SUBTITLE_CACHE_VERSION ||
            Number(entry.expiresAt) <= Date.now() ||
            !entry.translations ||
            typeof entry.translations !== 'object'
          ) {
            resolve(false);
            return;
          }
          let loadedAi = false;
          let loadedAny = false;
          Object.entries(entry.translations).forEach(([src, trans]) => {
            if (!src || typeof trans !== 'string' || !trans.trim()) return;
            const srcTag = entry.sources?.[src] || 'standard';
            const existingSource = session.translationSources.get(src);
            if (!session.translations.has(src) || (isAiTranslationSource(srcTag) && !isAiTranslationSource(existingSource))) {
              session.translations.set(src, trans.trim());
              session.translationSources.set(src, srcTag);
              loadedAny = true;
            }
            if (isAiTranslationSource(srcTag)) loadedAi = true;
          });
          if (loadedAi && currentSettings.aiEnabled) {
            session.aiSessionState = 'enhanced';
            session.aiSessionOrigin = 'cache';
          }
          if (loadedAny && session === activeSession) {
            updateWrapperAiState(session);
            renderActiveCue(true);
          }
          resolve(loadedAny);
        });
      } catch {
        resolve(false);
      }
    });
    return session.cacheLoadPromise;
  }

  function scheduleXSubtitleCacheSave(session) {
    if (!session || !checkContext() || isOrphaned || !session.translations.size) return;
    const cacheKey = getXSubtitleCacheKey(session);
    if (!cacheKey) return;
    clearTimeout(session.cacheSaveTimer);
    session.cacheSaveTimer = setTimeout(() => {
      if (!checkContext() || isOrphaned) return;
      const translations = {};
      const sources = {};
      let count = 0;
      session.translations.forEach((trans, src) => {
        if (count >= X_SUBTITLE_CACHE_MAX_CUES || !src || !trans) return;
        translations[src] = trans;
        sources[src] = session.translationSources.get(src) || 'standard';
        count += 1;
      });
      if (!count) return;
      try {
        chrome.storage.local.set({
          [cacheKey]: {
            version: X_SUBTITLE_CACHE_VERSION,
            expiresAt: Date.now() + X_SUBTITLE_CACHE_TTL_MS,
            translations,
            sources
          }
        });
      } catch {
        // Ignore storage quota or context unload errors.
      }
    }, X_SUBTITLE_CACHE_SAVE_DEBOUNCE_MS);
  }

  // ==========================================
  // Translation Pipeline (Reusing background.js)
  // ==========================================
  function cancelActiveAiSession() {
    if (!activeSession || !checkContext()) return;
    try {
      chrome.runtime.sendMessage({
        action: 'cancel_ai_requests',
        aiSessionId: activeSession.sessionId
      });
    } catch {
      // Ignore if context is unloading.
    }
  }

  function requestStandardTranslation(session, sourceText) {
    if (!sourceText || !currentSettings.showTrans || !checkContext()) return;
    if (session.translations.has(sourceText) || session.inflightStandard.has(sourceText)) return;

    session.inflightStandard.add(sourceText);
    const targetLang = currentSettings.lang;
    const expectedSessionId = session.sessionId;

    chrome.runtime.sendMessage(
      {
        action: 'translate',
        text: sourceText,
        lang: targetLang
      },
      (response) => {
        session.inflightStandard.delete(sourceText);
        if (chrome.runtime.lastError || isOrphaned) return;
        if (session.sessionId !== expectedSessionId) return;

        const translated = String(response?.translation || '').trim();
        if (translated && !isAiTranslationSource(session.translationSources.get(sourceText))) {
          session.translations.set(sourceText, translated);
          session.translationSources.set(sourceText, response?.source || 'standard');
          scheduleXSubtitleCacheSave(session);
          if (session === activeSession) {
            renderActiveCue(true);
          }
        }
      }
    );
  }

  function buildAiBatchPayload(texts, contextTexts) {
    return globalThis.LasDoscasShared.buildAiBatchPayload(texts, contextTexts, AI_BATCH_PAYLOAD_PREFIX);
  }

  function parseAiBatchResponse(responseText, texts) {
    return globalThis.LasDoscasShared.parseAiBatchResponseByText(responseText, texts);
  }

  function scheduleAiBatchForWindow(session, centerIndex, priority = 'visible') {
    if (!currentSettings.aiEnabled || !currentSettings.showTrans || !checkContext()) return;
    if (!session?.cues?.length) return;

    const now = Date.now();
    const limit = priority === 'visible' ? AI_TRANSLATION_VISIBLE_BATCH_CUE_LIMIT : AI_TRANSLATION_BATCH_CUE_LIMIT;
    const startIdx = Math.max(0, centerIndex);
    const endIdx = Math.min(session.cues.length, startIdx + Math.max(limit * 2, 12));

    const batchTexts = [];
    const seen = new Set();
    let totalChars = 0;

    for (let i = startIdx; i < endIdx; i += 1) {
      const text = session.cues[i]?.text;
      if (!text || seen.has(text)) continue;
      if (isAiTranslationSource(session.translationSources.get(text))) continue;
      if (session.inflightAi.has(text)) continue;
      const failedAt = session.aiFailedAt.get(text) || 0;
      if (failedAt && now - failedAt < AI_TRANSLATION_RETRY_COOLDOWN_MS) continue;

      if (batchTexts.length > 0 && totalChars + text.length > AI_TRANSLATION_MAX_CHARS) break;
      seen.add(text);
      batchTexts.push(text);
      totalChars += text.length;
      if (batchTexts.length >= limit) break;
    }

    if (batchTexts.length < 2 && session.cues.length >= 2) {
      for (let i = Math.max(0, startIdx - 2); i < Math.min(session.cues.length, startIdx + 6); i += 1) {
        const text = session.cues[i]?.text;
        if (!text || seen.has(text) || session.inflightAi.has(text)) continue;
        seen.add(text);
        batchTexts.push(text);
        if (batchTexts.length >= 2) break;
      }
    }
    if (batchTexts.length < 2) return;

    const contextTexts = [];
    for (let i = Math.max(0, startIdx - AI_TRANSLATION_CONTEXT_CUE_LIMIT); i < startIdx; i += 1) {
      const t = session.cues[i]?.text;
      if (t) contextTexts.push(t);
    }

    batchTexts.forEach((t) => session.inflightAi.add(t));
    if (session.aiSessionState !== 'enhanced') {
      session.aiSessionState = 'processing';
      if (session === activeSession) updateWrapperAiState(session);
    }

    const provider = currentSettings.aiProvider || 'gemini';
    const connectionFingerprint = globalThis.LasDoscasAI
      ? LasDoscasAI.fingerprint(provider, currentSettings)
      : '';
    const expectedSessionId = session.sessionId;

    chrome.runtime.sendMessage(
      {
        action: 'translate_ai',
        platform: 'x',
        text: buildAiBatchPayload(batchTexts, contextTexts),
        sourceLang: session.sourceLang || 'en',
        lang: currentSettings.lang,
        provider,
        priority,
        requestKind: priority === 'visible' ? 'subtitle_visible' : 'subtitle',
        connectionFingerprint,
        aiSessionId: session.sessionId
      },
      (response) => {
        batchTexts.forEach((t) => session.inflightAi.delete(t));
        if (chrome.runtime.lastError || isOrphaned) return;
        if (session.sessionId !== expectedSessionId) return;

        const mapped = parseAiBatchResponse(response?.translation || '', batchTexts);
        if (mapped && mapped.size > 0) {
          const resultSource = response?.source || provider;
          for (const [src, trans] of mapped.entries()) {
            session.translations.set(src, trans);
            session.translationSources.set(src, resultSource);
          }
          session.aiSessionState = 'enhanced';
          session.aiSessionOrigin = 'live';
          scheduleXSubtitleCacheSave(session);
          if (session === activeSession) {
            updateWrapperAiState(session);
            renderActiveCue(true);
          }
        } else {
          const failTime = Date.now();
          batchTexts.forEach((t) => session.aiFailedAt.set(t, failTime));
          if (session.aiSessionState === 'processing') {
            session.aiSessionState = 'standby';
            if (session === activeSession) updateWrapperAiState(session);
          }
        }
      }
    );
  }

  function warmTranslationsAround(session, cueIndex) {
    if (!session?.cues?.length || !currentSettings.showTrans) return;
    const cacheKey = getXSubtitleCacheKey(session);
    if (cacheKey && session.loadedCacheKey !== cacheKey) {
      loadXSubtitleCache(session).then(() => {
        if (!isOrphaned && session === activeSession) {
          warmTranslationsAround(session, cueIndex);
        }
      });
      return;
    }
    const start = Math.max(0, cueIndex);
    const end = Math.min(session.cues.length, start + STANDARD_TRANSLATION_LOOKAHEAD);

    for (let i = start; i < end; i += 1) {
      const text = session.cues[i]?.text;
      if (text) requestStandardTranslation(session, text);
    }

    if (currentSettings.aiEnabled) {
      scheduleAiBatchForWindow(session, start, 'visible');
      if (start + AI_TRANSLATION_VISIBLE_BATCH_CUE_LIMIT < session.cues.length) {
        scheduleAiBatchForWindow(session, start + AI_TRANSLATION_VISIBLE_BATCH_CUE_LIMIT, 'prefetch');
      }
    }
  }

  // ==========================================
  // UI Construction & Styling (Consistent with YouTube)
  // ==========================================
  function getAiIndicatorTitle(state, origin) {
    const language = String(currentSettings.uiLang || 'en').toLowerCase().split('-')[0];
    const messages = {
      zh: {
        off: 'AI 增强已关闭，点击开启',
        standby: 'AI 增强已开启，当前处于待命状态；点击关闭',
        processing: '正在等待第一条 AI 增强结果；点击关闭',
        live: 'AI 已在本次播放中实时增强字幕；点击关闭',
        enhanced: 'AI 已增强当前字幕轨；点击关闭'
      },
      en: {
        off: 'AI enhancement is off; click to enable',
        standby: 'AI enhancement is enabled and standing by; click to disable',
        processing: 'Waiting for the first AI-enhanced result; click to disable',
        live: 'AI enhanced subtitles through a live request in this playback; click to disable',
        enhanced: 'AI has enhanced this subtitle track; click to disable'
      },
      es: {
        off: 'La mejora con IA está desactivada; haz clic para activarla',
        standby: 'La mejora con IA está activada y en espera; haz clic para desactivarla',
        processing: 'Esperando el primer resultado mejorado por IA; haz clic para desactivarla',
        live: 'La IA mejoró los subtítulos mediante una solicitud en esta reproducción; haz clic para desactivarla',
        enhanced: 'La IA ha mejorado esta pista de subtítulos; haz clic para desactivarla'
      }
    };
    const dict = messages[language] || messages.en;
    if (state === 'enhanced') return dict[origin] || dict.enhanced;
    return dict[state] || dict.standby;
  }

  function getCopyUiText() {
    const language = String(currentSettings.uiLang || 'en').toLowerCase().split('-')[0];
    return copyUiText[language] || copyUiText.en;
  }

  function formatPlaybackTimestamp(seconds) {
    return globalThis.LasDoscasShared.formatPlaybackTimestamp(seconds);
  }

  function calculatePlayerScale(playerWidth) {
    if (!Number.isFinite(playerWidth) || playerWidth < MIN_MEASURABLE_PLAYER_WIDTH_PX) return 0.82;
    const ratio = playerWidth / BASE_PLAYER_WIDTH_PX;
    const scaled = Math.pow(ratio, PLAYER_SCALE_EXPONENT);
    return Math.max(MIN_PLAYER_SCALE, Math.min(MAX_PLAYER_SCALE, Number(scaled.toFixed(3))));
  }

  function updateWrapperAiState(session) {
    const wrapper = session?.wrapper;
    if (!wrapper) return;
    const displayState = currentSettings.aiEnabled ? (session.aiSessionState || 'standby') : 'off';
    wrapper.setAttribute('data-ai-state', displayState);
    const origin = displayState === 'enhanced' ? (session.aiSessionOrigin || '') : '';
    const title = getAiIndicatorTitle(displayState, origin);
    const btn = wrapper.querySelector('.lasdoscas-ai-indicator');
    const tooltip = wrapper.querySelector('.lasdoscas-ai-tooltip');
    if (btn) {
      btn.setAttribute('aria-pressed', currentSettings.aiEnabled ? 'true' : 'false');
      btn.setAttribute('aria-label', title);
    }
    if (tooltip) tooltip.textContent = title;
    globalThis.LasDoscasShared?.syncAiStatusPopover?.(wrapper, {
      enabled: Boolean(currentSettings.aiEnabled),
      state: displayState,
      origin,
      uiLang: currentSettings.uiLang
    });
  }

  function updateCopyButtonState(wrapper) {
    if (!wrapper || isOrphaned || !checkContext()) return;
    const sourceText = wrapper.querySelector('.custom-source-text')?.textContent?.trim() || '';
    const available = Boolean(sourceText && sourceText !== '\u00a0');
    wrapper.setAttribute('data-copy-available', available ? 'true' : 'false');

    const btn = wrapper.querySelector('.lasdoscas-copy-button');
    if (!btn) return;
    const ui = getCopyUiText();
    const lang = String(currentSettings.uiLang || 'en').toLowerCase().split('-')[0];
    const emptyLabel = lang === 'zh' ? '当前无字幕' : lang === 'es' ? 'Sin subtítulo ahora' : 'No caption right now';
    const mode = isShiftPressed ? 'full' : 'subtitle';
    btn.setAttribute('data-copy-mode', mode);
    btn.setAttribute('title', available ? (isShiftPressed ? ui.timestamped : ui.subtitle) : emptyLabel);
    btn.setAttribute('aria-disabled', available ? 'false' : 'true');
    const mainIcon = btn.querySelector('.lasdoscas-copy-main-icon');
    if (mainIcon) {
      const iconUrl = safeGetRuntimeUrl(isShiftPressed ? 'copyfull48.svg' : 'copy48.svg');
      if (iconUrl) mainIcon.src = iconUrl;
    }
  }

  async function writeTextToClipboard(text) {
    return globalThis.LasDoscasShared.writeTextToClipboard(text);
  }

  function removeWrapperForSession(session) {
    if (!session) return;
    if (session.wrapper) {
      session.wrapper.remove();
      session.wrapper = null;
    }
    session.renderedCueIndex = -1;
    session.renderedTranslation = '';
    const playerContainer = session.video ? getVideoPlayerContainer(session.video) : null;
    if (playerContainer) {
      playerContainer.removeAttribute('data-lasdoscas-x-active');
    }
  }

  function ensureWrapperForSession(session) {
    if (isOrphaned || !currentSettings.enabled || !session?.video || !session.cues?.length) return null;
    const playerContainer = getVideoPlayerContainer(session.video);
    if (!playerContainer) return null;

    playerContainer.setAttribute('data-lasdoscas-x-active', 'true');

    let wrapper = session.wrapper;
    if (!wrapper || !wrapper.isConnected) {
      wrapper = document.createElement('div');
      wrapper.className = 'custom-subtitle-wrapper';
      wrapper.setAttribute('data-platform', 'x');
      wrapper.setAttribute('role', 'status');
      wrapper.setAttribute('aria-live', 'polite');
      wrapper.setAttribute('aria-atomic', 'true');
      wrapper.style.setProperty('color-scheme', 'only light', 'important');

      wrapper.innerHTML = `
        <button type="button" class="lasdoscas-ai-indicator" aria-pressed="false">
          <img class="lasdoscas-ai-off-icon" alt="" src="${safeGetRuntimeUrl('ai_off.svg')}">
          <img class="lasdoscas-ai-loading-icon" alt="" src="${safeGetRuntimeUrl('ai_loading.svg')}">
          <img class="lasdoscas-ai-standby-icon" alt="" src="${safeGetRuntimeUrl('ai_standby.svg')}">
          <img class="lasdoscas-ai-ready-icon" alt="" src="${safeGetRuntimeUrl('ai.svg')}">
          <span class="lasdoscas-ai-tooltip" role="tooltip"></span>
        </button>
        <div class="custom-source-text" dir="auto">&nbsp;</div>
        <div class="custom-translated-text" dir="auto">&nbsp;</div>
        <button type="button" class="lasdoscas-copy-button" data-copy-mode="subtitle" tabindex="-1">
          <span class="lasdoscas-copy-icon" aria-hidden="true">
            <img class="lasdoscas-copy-main-icon" alt="" src="${safeGetRuntimeUrl('copy48.svg')}">
            <img class="lasdoscas-copy-check-icon" alt="" src="${safeGetRuntimeUrl('check48.svg')}">
          </span>
        </button>
      `;

      wrapper.addEventListener('click', (e) => e.stopPropagation());
      wrapper.addEventListener('pointerdown', (e) => e.stopPropagation());

      globalThis.LasDoscasShared?.mountAiStatusPopover?.(wrapper, {
        onToggleAi: () => {
          if (!checkContext()) return;
          const next = !currentSettings.aiEnabled;
          currentSettings.aiEnabled = next;
          saveXPlatformSettings({ aiEnabled: next });
          updateWrapperAiState(session);
        }
      });

      const copyBtn = wrapper.querySelector('.lasdoscas-copy-button');
      copyBtn?.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const src = wrapper.querySelector('.custom-source-text')?.textContent?.trim() || '';
        if (!src) return;
        const textToCopy = e.shiftKey
          ? `[${formatPlaybackTimestamp(session.video.currentTime)}] ${src}\n${getVideoTweetUrl(session.video)}`
          : src;
        const ok = await writeTextToClipboard(textToCopy);
        clearTimeout(copyFeedbackTimer);
        copyBtn.classList.remove('is-copied', 'is-copy-error');
        copyBtn.classList.add(ok ? 'is-copied' : 'is-copy-error');
        copyFeedbackTimer = setTimeout(() => {
          copyBtn.classList.remove('is-copied', 'is-copy-error');
        }, COPY_FEEDBACK_DURATION_MS);
      });

      globalThis.LasDoscasShared.mountLearningTools(wrapper, {
        getUiLang: () => currentSettings.uiLang,
        getShowTrans: () => Boolean(currentSettings.showTrans),
        getTempHidden: () => isTransTemporarilyHidden,
        onToggleTranslation: () => {
          if (!checkContext() || !currentSettings.showTrans) return;
          isTransTemporarilyHidden = !isTransTemporarilyHidden;
          applyStylesToSession(session);
          globalThis.LasDoscasShared.syncLearningToolsState(wrapper, {
            enabled: Boolean(currentSettings.learningToolsEnabled),
            uiLang: currentSettings.uiLang,
            showTrans: Boolean(currentSettings.showTrans),
            tempHidden: isTransTemporarilyHidden
          });
        },
        getFilenameBase: () => {
          const url = getVideoTweetUrl(session.video) || '';
          const match = url.match(/status\/(\d+)/);
          return match ? `x-video-${match[1]}` : 'x-subtitles';
        },
        getExportModeInfo: () => ({
          aiEnabled: Boolean(currentSettings.aiEnabled),
          aiProvider: String(currentSettings.aiProvider || 'gemini').toLowerCase(),
          aiProviders: getSessionExportAllowedAiProviders(session),
          fullAiRunning: Boolean(session.fullAiRunning)
        }),
        onToggleFullAiTranslate: () => {
          if (session.fullAiRunning) stopXFullAiTranslation(session);
          else void startXFullAiTranslation(session);
        },
        getExportEntries: () => {
          if (Array.isArray(session.cues) && session.cues.length) {
            return session.cues.map((cue) => ({
              start: cue.start || 0,
              end: cue.end || (cue.start || 0) + 2,
              source: cue.text || '',
              translation: session.translations?.get?.(cue.text) || '',
              translationSource: session.translationSources?.get?.(cue.text) || ''
            }));
          }
          const src = wrapper.querySelector('.custom-source-text')?.textContent?.trim() || '';
          const trans = wrapper.querySelector('.custom-translated-text')?.textContent?.trim() || '';
          if (!src && !trans) return [];
          const t = session.video ? session.video.currentTime : 0;
          return [{ start: t, end: t + 3, source: src, translation: trans }];
        }
      });
      globalThis.LasDoscasShared.syncLearningToolsState(wrapper, {
        enabled: Boolean(currentSettings.learningToolsEnabled),
        uiLang: currentSettings.uiLang,
        showTrans: Boolean(currentSettings.showTrans),
        tempHidden: isTransTemporarilyHidden
      });
      session.wrapper = wrapper;
    }
    globalThis.LasDoscasShared.syncLearningToolsState(wrapper, {
      enabled: Boolean(currentSettings.learningToolsEnabled),
      uiLang: currentSettings.uiLang,
      showTrans: Boolean(currentSettings.showTrans),
      tempHidden: isTransTemporarilyHidden
    });

    const isFullscreen = isVideoInFullscreen(session.video);
    if (isFullscreen) {
      session.nonFullscreenLayoutMode = 'default';
      session.failedBelowAnchor = null;
      const fsHost = document.fullscreenElement || playerContainer;
      if (wrapper.parentNode !== fsHost) {
        fsHost.appendChild(wrapper);
      }
    } else {
      const anchor = getBelowPlayerAnchorElement(session.video);
      let mountedBelow = false;
      if (anchor && anchor.parentNode && anchor !== session.failedBelowAnchor) {
        wrapper.setAttribute('data-layout-mode', 'default');
        if (anchor.nextSibling !== wrapper) {
          anchor.parentNode.insertBefore(wrapper, anchor.nextSibling);
        }
        if (isWrapperVisiblyRenderedBelowPlayer(wrapper, session.video)) {
          mountedBelow = true;
          session.nonFullscreenLayoutMode = 'default';
          session.failedBelowAnchor = null;
        } else {
          session.failedBelowAnchor = anchor;
        }
      }

      if (!mountedBelow) {
        session.nonFullscreenLayoutMode = 'overlay';
        if (wrapper.parentNode !== playerContainer) {
          playerContainer.appendChild(wrapper);
        }
      }
    }

    applyStylesToSession(session);
    updateWrapperAiState(session);
    updateCopyButtonState(wrapper);
    return wrapper;
  }

  function applyStylesToSession(session) {
    const wrapper = session?.wrapper;
    if (!wrapper || !session?.video) return;

    const isFullscreen = isVideoInFullscreen(session.video);
    const layoutMode = isFullscreen
      ? 'fullscreen'
      : (session.nonFullscreenLayoutMode === 'overlay' ? 'overlay' : 'default');
    wrapper.setAttribute('data-layout-mode', layoutMode);
    wrapper.setAttribute('dir', isRtlLanguage(session.sourceLang) ? 'rtl' : 'ltr');
    wrapper.setAttribute('data-fs-bg-style', currentSettings.fsBgStyle);

    const container = getVideoPlayerContainer(session.video);
    const playerWidth = isFullscreen
      ? Math.max(container?.clientWidth || 0, session.video.clientWidth || 0, window.innerWidth || 0)
      : (container?.clientWidth || session.video.clientWidth || 600);
    const playerScale = calculatePlayerScale(playerWidth);
    wrapper.style.setProperty('--player-scale', String(playerScale), 'important');

    const sourceText = wrapper.querySelector('.custom-source-text');
    const transText = wrapper.querySelector('.custom-translated-text');

    let srcScale = parseFloat(isFullscreen ? currentSettings.fsSrcSize : currentSettings.srcSize);
    if (Number.isNaN(srcScale)) srcScale = isFullscreen ? 1.15 : 0.75;
    let transScale = parseFloat(isFullscreen ? currentSettings.fsTransSize : currentSettings.transSize);
    if (Number.isNaN(transScale)) transScale = isFullscreen ? 1.15 : 0.75;

    const isSrcBold = isFullscreen ? currentSettings.srcFsBold : currentSettings.srcNormalBold;
    const isTransBold = isFullscreen ? currentSettings.transFsBold : currentSettings.transNormalBold;

    const needsAutoShadow = isFullscreen && currentSettings.fsBgStyle === 'none';
    const autoShadowStyle = '0 2px 6px rgba(0,0,0,0.9), 0 0 2px rgba(0,0,0,1)';
    const autoStrokeStyle = '1.5px #0a192f';

    if (sourceText) {
      sourceText.style.setProperty('font-family', currentSettings.font, 'important');
      sourceText.style.setProperty('color', currentSettings.srcColor, 'important');
      sourceText.style.setProperty('font-weight', isSrcBold ? '800' : '400', 'important');
      sourceText.style.setProperty('--user-scale', String(srcScale), 'important');
      sourceText.style.setProperty('display', currentSettings.showSrc ? 'block' : 'none', 'important');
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
      transText.style.setProperty('--user-scale', String(transScale), 'important');
      transText.style.setProperty('display', currentSettings.showTrans && !isTransTemporarilyHidden ? 'block' : 'none', 'important');
      if (needsAutoShadow) {
        transText.style.setProperty('text-shadow', autoShadowStyle, 'important');
        transText.style.setProperty('-webkit-text-stroke', autoStrokeStyle, 'important');
        transText.style.setProperty('paint-order', 'stroke fill', 'important');
      } else {
        transText.style.setProperty('text-shadow', 'none', 'important');
        transText.style.setProperty('-webkit-text-stroke', '0px', 'important');
      }
    }

    if (isFullscreen) {
      if (currentSettings.fsBgStyle === 'none') {
        wrapper.style.setProperty('background', 'transparent', 'important');
        wrapper.style.setProperty('box-shadow', 'none', 'important');
      } else {
        const opacityVal = (parseInt(currentSettings.fsBgOpacity, 10) || 75) / 100;
        wrapper.style.setProperty('background', `rgba(31, 31, 31, ${opacityVal})`, 'important');
        wrapper.style.setProperty(
          'box-shadow',
          currentSettings.fsBgStyle === 'fit'
            ? '0 4px 15px rgba(0, 0, 0, 0.4)'
            : '0 10px 30px rgba(0, 0, 0, 0.6)',
          'important'
        );
      }
    } else if (layoutMode === 'overlay') {
      wrapper.style.setProperty('background', 'rgba(24, 24, 27, 0.88)', 'important');
      wrapper.style.setProperty('box-shadow', '0 6px 20px rgba(0, 0, 0, 0.45)', 'important');
    } else {
      wrapper.style.setProperty('background', '#1f1f1f', 'important');
      wrapper.style.setProperty('box-shadow', '0 4px 15px rgba(0, 0, 0, 0.3)', 'important');
    }
  }

  // ==========================================
  // Cue Lookup & Render Loop
  // ==========================================
  function findCueIndexAtTime(cues, time) {
    if (!cues || !cues.length) return -1;
    let lo = 0;
    let hi = cues.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const cue = cues[mid];
      if (time < cue.start) {
        hi = mid - 1;
      } else if (time > cue.end) {
        lo = mid + 1;
      } else {
        return mid;
      }
    }
    return -1;
  }

  function renderActiveCue(force = false) {
    if (isOrphaned || !currentSettings.enabled || !activeSession || !activeVideo) return;
    if (!activeVideo.isConnected) {
      deactivateCurrentSession();
      return;
    }

    ensureXPlayerPluginControl(activeVideo);

    const hasCues = resolveSessionCues(activeSession, { allowActivateDisabled: true });
    publishCcAvailability(hasCues);
    if (!hasCues) {
      removeWrapperForSession(activeSession);
      return;
    }

    suppressNativeTextTracks(activeVideo, true);
    const wrapper = ensureWrapperForSession(activeSession);
    if (!wrapper) return;

    const currentTime = activeVideo.currentTime || 0;
    const cueIndex = findCueIndexAtTime(activeSession.cues, currentTime);
    const isFullscreen = isVideoInFullscreen(activeVideo);

    if (cueIndex === -1) {
      if (force || activeSession.renderedCueIndex !== -1) {
        activeSession.renderedCueIndex = -1;
        activeSession.renderedTranslation = '';
        const srcEl = wrapper.querySelector('.custom-source-text');
        const transEl = wrapper.querySelector('.custom-translated-text');
        if (srcEl) srcEl.textContent = '\u00a0';
        if (transEl) transEl.textContent = '\u00a0';
        const isOverlay = !isFullscreen && activeSession.nonFullscreenLayoutMode === 'overlay';
        if (isOverlay || (isFullscreen && (currentSettings.fsBgStyle === 'none' || currentSettings.fsBgStyle === 'fit'))) {
          wrapper.style.setProperty('display', 'none', 'important');
        } else {
          wrapper.style.removeProperty('display');
        }
        updateCopyButtonState(wrapper);
      }
      return;
    }

    const cue = activeSession.cues[cueIndex];
    const translation = currentSettings.showTrans ? (activeSession.translations.get(cue.text) || '') : '';
    const aiState = currentSettings.aiEnabled
      ? (isAiTranslationSource(activeSession.translationSources.get(cue.text)) ? 'enhanced' : activeSession.aiSessionState)
      : 'off';

    if (
      !force &&
      cueIndex === activeSession.renderedCueIndex &&
      translation === activeSession.renderedTranslation &&
      aiState === activeSession.renderedAiState
    ) {
      return;
    }

    activeSession.renderedCueIndex = cueIndex;
    activeSession.renderedTranslation = translation;
    activeSession.renderedAiState = aiState;

    const srcEl = wrapper.querySelector('.custom-source-text');
    const transEl = wrapper.querySelector('.custom-translated-text');
    if (srcEl) srcEl.textContent = cue.text;
    if (transEl) {
      if (!currentSettings.showTrans) {
        transEl.textContent = '\u00a0';
      } else if (translation) {
        transEl.textContent = translation;
      } else {
        const loadingText = resolveLocalizedMessage(
          currentSettings.aiEnabled ? aiLoadingMessageDict : loadingMessageDict,
          currentSettings.uiLang
        );
        transEl.innerHTML = `<span class="lasdoscas-status-message">${loadingText}</span>`;
      }
    }

    wrapper.style.removeProperty('display');
    wrapper.setAttribute('data-ai-state', aiState);
    updateCopyButtonState(wrapper);

    warmTranslationsAround(activeSession, cueIndex);
  }

  function startRenderLoop() {
    if (activeRenderTimer) return;
    activeRenderTimer = setInterval(() => {
      if (isOrphaned) {
        stopRenderLoop();
        return;
      }
      if (document.hidden) return;
      renderActiveCue(false);
    }, RENDER_INTERVAL_MS);
  }

  function stopRenderLoop() {
    if (activeRenderTimer) {
      clearInterval(activeRenderTimer);
      activeRenderTimer = null;
    }
  }

  function publishCcAvailability(available) {
    const normalized = Boolean(available);
    if (normalized === lastPublishedCcAvailable) return;
    lastPublishedCcAvailable = normalized;
    if (!checkContext()) return;
    try {
      chrome.runtime.sendMessage({
        action: 'cc_availability_changed',
        ccAvailable: normalized
      });
    } catch {
      // Ignore if popup is closed.
    }
  }

  function activateVideoSession(video) {
    if (!currentSettings.enabled || !video) return;
    if (activeVideo === video && activeSession) {
      ensureXPlayerPluginControl(video);
      renderActiveCue(true);
      startRenderLoop();
      return;
    }

    deactivateCurrentSession();

    activeVideo = video;
    activeSession = getOrCreateSession(video);
    ensureXPlayerPluginControl(video);

    window.postMessage({ source: X_BRIDGE_SOURCE, type: 'REQUEST_X_SUBTITLE_RECOVERY' }, '*');

    const container = getVideoPlayerContainer(video);
    if (container && typeof ResizeObserver === 'function') {
      if (activeResizeObserver) activeResizeObserver.disconnect();
      activeResizeObserver = new ResizeObserver(() => {
        if (activeSession) applyStylesToSession(activeSession);
      });
      activeResizeObserver.observe(container);
    }

    const hasCues = resolveSessionCues(activeSession, { allowActivateDisabled: true });
    publishCcAvailability(hasCues);
    syncAllXPlayerSwitches();
    if (hasCues) {
      renderActiveCue(true);
    }
    startRenderLoop();
  }

  function deactivateCurrentSession() {
    stopRenderLoop();
    if (activeResizeObserver) {
      activeResizeObserver.disconnect();
      activeResizeObserver = null;
    }
    cancelActiveAiSession();
    if (activeSession?.wrapper) {
      activeSession.wrapper.remove();
      activeSession.wrapper = null;
    }
    if (activeVideo) {
      const container = getVideoPlayerContainer(activeVideo);
      container?.removeAttribute('data-lasdoscas-x-active');
    }
    activeVideo = null;
    activeSession = null;
  }

  function onSubtitleCatalogUpdated(mediaId) {
    syncAllXPlayerSwitches();
    if (!currentSettings.enabled) return;
    if (activeSession) {
      if (!mediaId || !activeSession.mediaId || activeSession.mediaId === mediaId) {
        if (resolveSessionCues(activeSession)) {
          publishCcAvailability(true);
          renderActiveCue(true);
        }
      }
      return;
    }

    for (const video of trackedVideos) {
      if (!video.isConnected) continue;
      if (shouldActivateVideo(video)) {
        activateVideoSession(video);
        break;
      }
    }
  }

  // ==========================================
  // Video Discovery & Listeners
  // ==========================================
  function evaluateVideoCandidate(video) {
    if (isOrphaned) return;
    ensureXPlayerPluginControl(video);
    if (!currentSettings.enabled) return;
    if (shouldActivateVideo(video)) {
      activateVideoSession(video);
    } else if (video === activeVideo && video.muted && !isTweetDetailPage() && !isVideoInFullscreen(video)) {
      deactivateCurrentSession();
    }
  }

  function trackVideoElement(video) {
    if (!video || trackedVideos.has(video)) return;
    trackedVideos.add(video);

    const onPlayOrUnmute = () => evaluateVideoCandidate(video);
    video.addEventListener('play', onPlayOrUnmute);
    video.addEventListener('playing', onPlayOrUnmute);
    video.addEventListener('volumechange', onPlayOrUnmute);
    video.addEventListener('loadedmetadata', () => {
      const session = getOrCreateSession(video);
      session.mediaId = getVideoMediaId(video) || session.mediaId;
      ensureXPlayerPluginControl(video);
      if (video === activeVideo) renderActiveCue(true);
    });

    const container = getVideoPlayerContainer(video);
    if (container) {
      container.addEventListener('mouseenter', () => scheduleControlReconcile(true), { passive: true });
      container.addEventListener('mousemove', () => scheduleControlReconcile(true), { passive: true });
    }

    if (video.textTracks && typeof video.textTracks.addEventListener === 'function') {
      video.textTracks.addEventListener('addtrack', () => {
        syncAllXPlayerSwitches();
        if (video === activeVideo) renderActiveCue(true);
      });
    }

    ensureXPlayerPluginControl(video);
    if (shouldActivateVideo(video)) {
      activateVideoSession(video);
    }
  }

  function scanForVideos() {
    document.querySelectorAll('video').forEach((video) => trackVideoElement(video));
    for (const video of Array.from(trackedVideos)) {
      if (!video.isConnected) {
        trackedVideos.delete(video);
        if (video === activeVideo) deactivateCurrentSession();
      }
    }
  }

  let controlReconcileRaf = null;
  let controlReconcileFollowupTimer = null;
  function scheduleControlReconcile(withFollowup = false) {
    if (controlReconcileRaf === null) {
      controlReconcileRaf = requestAnimationFrame(() => {
        controlReconcileRaf = null;
        reconcileXPlayerControls();
      });
    }
    if (withFollowup) {
      if (controlReconcileFollowupTimer) clearTimeout(controlReconcileFollowupTimer);
      controlReconcileFollowupTimer = setTimeout(() => {
        controlReconcileFollowupTimer = null;
        reconcileXPlayerControls();
      }, 120);
    }
  }

  // Re-attach controls promptly when mouse/pointer wakes up auto-hidden fullscreen controls
  const onUserActivityReconcile = () => {
    if (isOrphaned || document.hidden) return;
    if (document.fullscreenElement) {
      scheduleControlReconcile(true);
    }
  };
  document.addEventListener('mousemove', onUserActivityReconcile, { passive: true });
  document.addEventListener('pointermove', onUserActivityReconcile, { passive: true });

  let videoScanThrottleTimer = null;
  const VIDEO_SCAN_THROTTLE_MS = 200;

  function nodeMayContainVideoOrPlayer(node) {
    if (!node || node.nodeType !== 1) return false;
    const tag = node.tagName;
    if (tag === 'VIDEO') return true;
    if (typeof node.matches === 'function' && node.matches('[data-testid="videoPlayer"], [data-testid="videoComponent"]')) return true;
    if (typeof node.querySelector === 'function' && node.querySelector('video, [data-testid="videoPlayer"], [data-testid="videoComponent"]')) return true;
    return false;
  }

  function mutationsAffectVideoOrControls(mutations) {
    for (const m of mutations) {
      if (m.target && m.target.nodeType === 1 && typeof m.target.closest === 'function' && m.target.closest('[data-testid="videoPlayer"], [data-testid="videoComponent"]')) {
        return true;
      }
      for (const node of m.addedNodes) {
        if (nodeMayContainVideoOrPlayer(node)) return true;
      }
      for (const node of m.removedNodes) {
        if (nodeMayContainVideoOrPlayer(node)) return true;
      }
    }
    return false;
  }

  function scheduleVideoScan(immediate = false) {
    if (isOrphaned || document.hidden) return;
    if (immediate) {
      if (videoScanThrottleTimer) {
        clearTimeout(videoScanThrottleTimer);
        videoScanThrottleTimer = null;
      }
      scanForVideos();
      return;
    }
    if (videoScanThrottleTimer) return;
    videoScanThrottleTimer = setTimeout(() => {
      videoScanThrottleTimer = null;
      if (isOrphaned || document.hidden) return;
      scanForVideos();
    }, VIDEO_SCAN_THROTTLE_MS);
  }

  function startDomObserver() {
    scanForVideos();
    if (domObserver) domObserver.disconnect();
    domObserver = new MutationObserver((mutations) => {
      if (isOrphaned || document.hidden) return;
      if (!mutationsAffectVideoOrControls(mutations)) return;
      scheduleVideoScan(false);
      scheduleControlReconcile();
    });
    domObserver.observe(document.documentElement || document.body, {
      childList: true,
      subtree: true
    });

    if (controlMonitorTimer) clearInterval(controlMonitorTimer);
    controlMonitorTimer = setInterval(() => {
      if (isOrphaned || document.hidden) return;
      reconcileXPlayerControls();
    }, CONTROL_MONITOR_INTERVAL_MS);
  }

  document.addEventListener('visibilitychange', () => {
    if (isOrphaned || document.hidden) return;
    scheduleVideoScan(true);
    scheduleControlReconcile();
    renderActiveCue(true);
  });

  // ==========================================
  // Bridge Messages (from x-page-bridge.js)
  // ==========================================
  window.addEventListener('message', (event) => {
    if (isOrphaned || !checkContext()) return;

    const expectedOrigin = safeGetRuntimeUrl('').replace(/\/$/, '');
    if (expectedOrigin && event.origin === expectedOrigin && event.data?.action === 'lasdoscas_resize') {
      if (fullscreenSettingsIframe) {
        const requestedHeight = Number(event.data.height);
        if (Number.isFinite(requestedHeight) && requestedHeight > 0) {
          const finalHeight = Math.max(120, Math.min(Math.ceil(requestedHeight), window.innerHeight * 0.9));
          fullscreenSettingsIframe.style.setProperty('height', `${finalHeight}px`, 'important');
        }
      }
      return;
    }

    if (event.source !== window || !event.data || event.data.source !== X_BRIDGE_SOURCE) return;
    const data = event.data;

    if (data.type === 'X_SUBTITLE_VTT_BODY' && data.vttText) {
      const cues = parseWebVtt(data.vttText);
      if (cues.length) {
        mergeCuesIntoMediaStore(data.mediaId || '', cues, {
          url: data.url || '',
          languageCode: extractLanguageFromVttUrl(data.url)
        });
      }
    } else if (data.type === 'X_SUBTITLE_PLAYLIST_TRACKS' && Array.isArray(data.tracks) && data.tracks.length) {
      const preferred =
        data.tracks.find((t) => t.isDefault) ||
        data.tracks.find((t) => t.isAutoSelect) ||
        data.tracks[0];
      if (preferred) {
        void loadHlsSubtitleTrackIntoStore(preferred, data.mediaId || '');
      }
    } else if (data.type === 'X_SUBTITLE_VTT_SEGMENTS' && Array.isArray(data.segments) && data.segments.length) {
      void (async () => {
        const allCues = [];
        for (const segUrl of data.segments.slice(0, 60)) {
          const segText = await fetchSubtitleTextViaBackground(segUrl);
          if (segText) allCues.push(...parseWebVtt(segText));
        }
        if (allCues.length) {
          mergeCuesIntoMediaStore(data.mediaId || '', allCues, {
            url: data.url || '',
            languageCode: extractLanguageFromVttUrl(data.url)
          });
        }
      })();
    } else if (data.type === 'X_SUBTITLE_RESOURCE_URL' && data.url) {
      const existing = data.mediaId ? mediaSubtitleStore.get(data.mediaId) : null;
      if (data.kind === 'm3u8' || /\.m3u8(?:$|\?)/i.test(data.url)) {
        if (!existing || !existing.cues.length) {
          void loadM3u8UrlIntoStore(data.url, data.mediaId || '');
        }
      } else if (!existing || !existing.vttUrls.has(data.url)) {
        void loadVttUrlIntoStore(data.url, data.mediaId || '');
      }
    } else if (data.type === 'X_SUBTITLE_PLAYLIST_NO_CAPTIONS' && data.mediaId) {
      if (!mediaSubtitleStore.has(data.mediaId)) {
        confirmedNoCaptionMediaIds.add(data.mediaId);
        syncAllXPlayerSwitches();
      }
    }
  });

  // ==========================================
  // Settings, Fullscreen & Floating Panel
  // ==========================================
  function toggleFullscreenSettings() {
    if (isOrphaned) return;
    if (fullscreenSettingsIframe) {
      removeFullscreenSettings();
      return;
    }

    const host = document.fullscreenElement || document.body;
    if (!host) return;

    const iframeUrl = safeGetRuntimeUrl('popup.html?platform=x');
    if (!iframeUrl) return;
    fullscreenSettingsIframe = document.createElement('iframe');
    fullscreenSettingsIframe.src = iframeUrl;
    fullscreenSettingsIframe.id = 'lasdoscas-fullscreen-iframe';
    fullscreenSettingsIframe.style.setProperty('position', 'fixed', 'important');
    fullscreenSettingsIframe.style.setProperty('top', 'min(60px, max(12px, calc(100vh - 592px)))', 'important');
    fullscreenSettingsIframe.style.setProperty('right', '20px', 'important');
    fullscreenSettingsIframe.style.setProperty('width', '360px', 'important');
    fullscreenSettingsIframe.style.setProperty('height', 'min(580px, calc(100vh - 24px))', 'important');
    fullscreenSettingsIframe.style.setProperty('border', 'none', 'important');
    fullscreenSettingsIframe.style.setProperty('z-index', '2147483647', 'important');
    fullscreenSettingsIframe.style.setProperty('border-radius', '12px', 'important');
    fullscreenSettingsIframe.style.setProperty('box-shadow', '0 12px 40px rgba(0, 0, 0, 0.6)', 'important');
    fullscreenSettingsIframe.style.setProperty('background', 'transparent', 'important');

    host.appendChild(fullscreenSettingsIframe);
  }

  function removeFullscreenSettings() {
    if (fullscreenSettingsIframe) {
      fullscreenSettingsIframe.remove();
      fullscreenSettingsIframe = null;
    }
  }

  document.addEventListener('fullscreenchange', () => {
    if (isOrphaned) return;
    // Automatically close floating settings panel when entering or exiting fullscreen
    removeFullscreenSettings();
    scheduleControlReconcile();
    if (!activeSession && currentSettings.enabled) {
      const fsEl = document.fullscreenElement;
      const fsVideo = fsEl
        ? (fsEl.tagName === 'VIDEO' ? fsEl : fsEl.querySelector('video'))
        : null;
      if (fsVideo) {
        trackVideoElement(fsVideo);
        activateVideoSession(fsVideo);
      } else {
        activateBestVisibleVideo();
      }
    }
    if (activeSession) {
      activeSession.failedBelowAnchor = null;
      const hasCues = resolveSessionCues(activeSession, { allowActivateDisabled: true });
      if (hasCues) {
        ensureWrapperForSession(activeSession);
        renderActiveCue(true);
      } else {
        removeWrapperForSession(activeSession);
      }
    }
    setTimeout(() => {
      if (isOrphaned) return;
      reconcileXPlayerControls();
      if (activeSession && currentSettings.enabled) {
        activeSession.failedBelowAnchor = null;
        ensureWrapperForSession(activeSession);
        renderActiveCue(true);
      }
    }, 150);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Shift' && !isShiftPressed) {
      isShiftPressed = true;
      if (activeSession?.wrapper) updateCopyButtonState(activeSession.wrapper);
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift' && isShiftPressed) {
      isShiftPressed = false;
      if (activeSession?.wrapper) updateCopyButtonState(activeSession.wrapper);
    }
  });

  window.addEventListener('blur', () => {
    if (isShiftPressed) {
      isShiftPressed = false;
      if (activeSession?.wrapper) updateCopyButtonState(activeSession.wrapper);
    }
  });

  function applyLoadedStorage(data) {
    const xData = data?.[X_SETTINGS_STORAGE_KEY] || {};
    Object.assign(currentSettings, X_PLATFORM_DEFAULT_SETTINGS, xData);
    if (data?.uiLang !== undefined) currentSettings.uiLang = data.uiLang;
  }

  function loadAndApplySettings() {
    if (!checkContext()) return;
    chrome.storage.local.get(
      [X_SETTINGS_STORAGE_KEY, 'uiLang'],
      (data) => {
        if (isOrphaned) return;
        applyLoadedStorage(data);
        syncAllXPlayerSwitches();
        startDomObserver();
        window.postMessage({ source: X_BRIDGE_SOURCE, type: 'REQUEST_X_SUBTITLE_RECOVERY' }, '*');
      }
    );
  }

  try {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (!checkContext() || isOrphaned || areaName !== 'local') return;
      const changedKeys = Object.keys(changes);
      const prevSettings = { ...currentSettings };

      if (changes[X_SETTINGS_STORAGE_KEY]) {
        const nextX = {
          ...X_PLATFORM_DEFAULT_SETTINGS,
          ...(changes[X_SETTINGS_STORAGE_KEY].newValue || {})
        };
        Object.assign(currentSettings, nextX);
      }
      if (changes.uiLang) currentSettings.uiLang = changes.uiLang.newValue;

      const enabledChanged = prevSettings.enabled !== currentSettings.enabled;
      if (enabledChanged) {
        syncAllXPlayerSwitches();
        if (!currentSettings.enabled) {
          deactivateCurrentSession();
        } else {
          scanForVideos();
          activateBestVisibleVideo();
        }
      }

      const layoutChanged = Array.from(LAYOUT_SETTING_KEYS).some(
        (key) => prevSettings[key] !== currentSettings[key]
      );
      if (activeSession && layoutChanged) {
        applyStylesToSession(activeSession);
      }

      if (activeSession && (prevSettings.uiLang !== currentSettings.uiLang || prevSettings.learningToolsEnabled !== currentSettings.learningToolsEnabled || prevSettings.showTrans !== currentSettings.showTrans)) {
        updateWrapperAiState(activeSession);
        updateCopyButtonState(activeSession.wrapper);
        globalThis.LasDoscasShared.syncLearningToolsState(activeSession.wrapper, {
          enabled: Boolean(currentSettings.learningToolsEnabled),
          uiLang: currentSettings.uiLang,
          showTrans: Boolean(currentSettings.showTrans),
          tempHidden: isTransTemporarilyHidden
        });
      }

      if (activeSession && prevSettings.uiLang !== currentSettings.uiLang && activeSession.retranslatePromptOpen) {
        updateXRetranslateBanner(activeSession, true);
      }

      const fullConfigChanged =
        prevSettings.lang !== currentSettings.lang ||
        prevSettings.aiEnabled !== currentSettings.aiEnabled ||
        prevSettings.aiFallback !== currentSettings.aiFallback;
      const aiProviderConfigChanged =
        prevSettings.aiProvider !== currentSettings.aiProvider ||
        JSON.stringify(prevSettings.aiConnections || {}) !== JSON.stringify(currentSettings.aiConnections || {}) ||
        changedKeys.some((key) => /^x_.*ApiKey(?:BaseUrl)?$/.test(key));

      if (activeSession && fullConfigChanged) {
        activeSession.exportAllowedAiProviders = null;
        stopXFullAiTranslation(activeSession);
        updateXRetranslateBanner(activeSession, false);
        cancelActiveAiSession();
        activeSession.sessionId = `x_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        if (prevSettings.lang !== currentSettings.lang) {
          activeSession.translations.clear();
          activeSession.translationSources.clear();
        }
        activeSession.inflightStandard.clear();
        activeSession.inflightAi.clear();
        activeSession.aiFailedAt.clear();
        activeSession.aiSessionState = currentSettings.aiEnabled ? 'standby' : 'off';
        activeSession.aiSessionOrigin = '';
        updateWrapperAiState(activeSession);
        renderActiveCue(true);
      } else if (activeSession && aiProviderConfigChanged && currentSettings.aiEnabled) {
        stopXFullAiTranslation(activeSession);
        cancelActiveAiSession();
        activeSession.sessionId = `x_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        activeSession.inflightAi.clear();
        activeSession.aiFailedAt.clear();
        if (hasSessionAiTranslations(activeSession) || (Array.isArray(activeSession.cues) && activeSession.cues.length > 0)) {
          if (!Array.isArray(activeSession.exportAllowedAiProviders) || !activeSession.exportAllowedAiProviders.length) {
            const existing = collectSessionAiProviders(activeSession, prevSettings.aiProvider);
            activeSession.exportAllowedAiProviders = existing.length ? existing : [String(prevSettings.aiProvider || 'gemini').toLowerCase()];
          }
          updateXRetranslateBanner(activeSession, true);
          activeSession.wrapper?.__lasDoscasRefreshExportMenu?.();
        } else {
          activeSession.exportAllowedAiProviders = null;
          updateWrapperAiState(activeSession);
          renderActiveCue(true);
        }
      }
    });

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (isOrphaned) return;
      if (message?.action === 'get_cc_availability') {
        const hasCues = Boolean(
          (activeVideo && hasSubtitlesForVideo(activeVideo)) ||
          mediaSubtitleStore.size > 0 ||
          recentUnmappedTracks.length > 0
        );
        sendResponse({ ccAvailable: hasCues });
        return false;
      }
      if (message?.action === 'close_settings_panel') {
        removeFullscreenSettings();
      }
    });
  } catch {
    dieQuietly();
  }

  loadAndApplySettings();
})();
