(() => {
  const BRIDGE_SOURCE = 'lasdoscas-player-bridge-v1';

  if (window.__lasDoscasPlayerBridgeInstalled) return;
  window.__lasDoscasPlayerBridgeInstalled = true;

  let lastVideoId = '';
  let lastActiveTrack = null;
  let performanceCaptionRecoveryComplete = false;
  let observedCaptionRequestVideoId = '';
  let observedTranslationLanguageCode = '';
  let cachedMoviePlayer = null;
  let cachedSubtitleButton = null;
  const MAX_CAPTURED_CAPTIONS = 24;
  const capturedCaptionPayloads = new Map();
  const capturedCaptionUrls = new Map();

  function buildCapturedCaptionKey(videoId, lang = '', kind = '', tlang = '') {
    return [
      String(videoId || '').trim(),
      String(lang || '').trim().toLowerCase(),
      String(kind || '').trim().toLowerCase(),
      String(tlang || '').trim().toLowerCase()
    ].join('|');
  }

  function setBoundedMapEntry(map, key, value, maxSize = MAX_CAPTURED_CAPTIONS) {
    map.delete(key);
    map.set(key, value);
    while (map.size > maxSize) {
      map.delete(map.keys().next().value);
    }
  }

  function recordObservedCaptionUrl(meta) {
    if (!meta?.videoId || !meta?.url) return;
    const key = buildCapturedCaptionKey(meta.videoId, meta.lang, meta.kind, meta.tlang);
    const existing = capturedCaptionUrls.get(key);
    // Keep a pot-authenticated URL over a pot-less URL for the same track.
    if (existing?.hasPot && !meta.hasPot) return;
    setBoundedMapEntry(capturedCaptionUrls, key, {
      url: meta.url,
      hasPot: Boolean(meta.hasPot),
      observedAt: Date.now()
    });
  }

  function parseJson3Payload(raw) {
    if (!raw) return null;
    let data = raw;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed || trimmed[0] !== '{') return null;
      try {
        data = JSON.parse(trimmed);
      } catch {
        return null;
      }
    }
    if (!data || typeof data !== 'object' || !Array.isArray(data.events) || !data.events.length) {
      return null;
    }
    return data;
  }

  function cacheObservedCaptionPayload(meta, raw) {
    if (!meta?.videoId) return false;
    const data = parseJson3Payload(raw);
    if (!data) return false;
    const key = buildCapturedCaptionKey(meta.videoId, meta.lang, meta.kind, meta.tlang);
    const hadPrevious = capturedCaptionPayloads.has(key);
    setBoundedMapEntry(capturedCaptionPayloads, key, {
      url: meta.url,
      data,
      observedAt: Date.now()
    });
    if (!hadPrevious) {
      try {
        window.postMessage({
          source: BRIDGE_SOURCE,
          type: 'CAPTION_PAYLOAD_CAPTURED',
          videoId: meta.videoId,
          lang: meta.lang,
          kind: meta.kind,
          tlang: meta.tlang
        }, window.location.origin);
      } catch {
        // Ignore postMessage failures in restricted contexts.
      }
    }
    return true;
  }

  function findCapturedEntry(map, videoId, lang = '', kind = '', tlang = '') {
    const vid = String(videoId || '').trim();
    if (!vid) return null;
    const normLang = String(lang || '').trim().toLowerCase();
    const normKind = String(kind || '').trim().toLowerCase();
    const normTlang = String(tlang || '').trim().toLowerCase();

    const exactKey = buildCapturedCaptionKey(vid, normLang, normKind, normTlang);
    if (map.has(exactKey)) return map.get(exactKey);

    if (normKind !== 'asr') {
      const manualKey = buildCapturedCaptionKey(vid, normLang, '', normTlang);
      if (map.has(manualKey)) return map.get(manualKey);
    }

    const baseLang = normLang.split('-')[0];
    if (baseLang) {
      for (const [key, entry] of map.entries()) {
        const [eVid, eLang, eKind, eTlang] = key.split('|');
        if (eVid !== vid || eTlang !== normTlang) continue;
        if ((normKind === 'asr') !== (eKind === 'asr')) continue;
        if (eLang === normLang || eLang.split('-')[0] === baseLang) return entry;
      }
    }
    return null;
  }

  function observeNativeCaptionRequest(input) {
    const rawUrl = typeof input === 'string' ? input : input?.url;
    if (!rawUrl) return null;

    let url;
    try {
      url = new URL(rawUrl, window.location.href);
    } catch (error) {
      return null;
    }
    if (!/\/api\/timedtext\/?$/i.test(url.pathname)) return null;

    const videoId = url.searchParams.get('v') || '';
    const pageVideoId = new URL(window.location.href).searchParams.get('v') || '';
    if (videoId && pageVideoId && videoId !== pageVideoId) return null;

    const resolvedVideoId = videoId || pageVideoId;
    const lang = url.searchParams.get('lang') || '';
    const kind = url.searchParams.get('kind') || '';
    const tlang = url.searchParams.get('tlang') || '';
    const hasPot = Boolean(url.searchParams.get('pot'));

    observedCaptionRequestVideoId = resolvedVideoId;
    observedTranslationLanguageCode = tlang;

    const meta = {
      videoId: resolvedVideoId,
      lang,
      kind,
      tlang,
      hasPot,
      url: url.href
    };
    recordObservedCaptionUrl(meta);
    return meta;
  }

  function syncObservedCaptionRequestFromPerformance() {
    if (performanceCaptionRecoveryComplete) return;
    performanceCaptionRecoveryComplete = true;
    let entries = [];
    try {
      entries = window.performance?.getEntriesByType?.('resource') || [];
    } catch (error) {
      return;
    }

    let latestObserved = null;
    for (let index = 0; index < entries.length; index += 1) {
      const meta = observeNativeCaptionRequest(entries[index]?.name);
      if (meta) latestObserved = meta;
    }
    if (latestObserved) {
      observedCaptionRequestVideoId = latestObserved.videoId;
      observedTranslationLanguageCode = latestObserved.tlang;
    }
  }

  function installNativeCaptionRequestObserver() {
    if (typeof window.fetch === 'function') {
      const nativeFetch = window.fetch;
      window.fetch = function (...args) {
        const meta = observeNativeCaptionRequest(args[0]);
        const promise = nativeFetch.apply(this, args);
        if (meta && promise && typeof promise.then === 'function') {
          promise.then((response) => {
            if (!response || !response.ok || typeof response.clone !== 'function') return;
            const finalMeta = response.url ? (observeNativeCaptionRequest(response.url) || meta) : meta;
            response.clone().text().then((text) => {
              cacheObservedCaptionPayload(finalMeta, text);
            }).catch(() => {});
          }).catch(() => {});
        }
        return promise;
      };
    }

    const xhrPrototype = window.XMLHttpRequest?.prototype;
    if (xhrPrototype && typeof xhrPrototype.open === 'function') {
      const nativeOpen = xhrPrototype.open;
      xhrPrototype.open = function (method, url, ...rest) {
        this.__lasDoscasCaptionMeta = observeNativeCaptionRequest(url);
        return nativeOpen.call(this, method, url, ...rest);
      };
      if (typeof xhrPrototype.send === 'function') {
        const nativeSend = xhrPrototype.send;
        xhrPrototype.send = function (...args) {
          const meta = this.__lasDoscasCaptionMeta;
          if (meta && typeof this.addEventListener === 'function') {
            this.addEventListener('load', () => {
              try {
                if (this.status < 200 || this.status >= 300) return;
                const finalMeta = this.responseURL
                  ? (observeNativeCaptionRequest(this.responseURL) || meta)
                  : meta;
                if (!this.responseType || this.responseType === 'text') {
                  cacheObservedCaptionPayload(finalMeta, this.responseText);
                } else if (this.responseType === 'json') {
                  cacheObservedCaptionPayload(finalMeta, this.response);
                }
              } catch {
                // Ignore unreadable XHR response bodies.
              }
            }, { once: true });
          }
          return nativeSend.apply(this, args);
        };
      }
    }
  }

  installNativeCaptionRequestObserver();

  function getMoviePlayerElement() {
    if (!cachedMoviePlayer?.isConnected) {
      cachedMoviePlayer = document.querySelector('#movie_player');
    }
    return cachedMoviePlayer;
  }

  function getSubtitleButtonElement() {
    if (!cachedSubtitleButton?.isConnected) {
      cachedSubtitleButton = document.querySelector('.ytp-subtitles-button');
    }
    return cachedSubtitleButton;
  }

  function safeVssId(track) {
    return track?.vssId || track?.vss_id || track?.captionTrackId || track?.id || '';
  }

  function getTrackLanguageCode(track) {
    return getLanguageCode(track?.language) ||
      track?.languageCode ||
      track?.language_code ||
      track?.lang ||
      '';
  }

  function normalizeTrack(track) {
    if (!track) return null;
    return {
      baseUrl: track.baseUrl || '',
      kind: track.kind || '',
      languageCode: getTrackLanguageCode(track),
      name: track.name?.simpleText || track.name || '',
      vssId: safeVssId(track)
    };
  }

  function getLanguageCode(value) {
    if (typeof value === 'string') return value;
    return value?.languageCode ||
      value?.language_code ||
      value?.id ||
      value?.code ||
      value?.value ||
      '';
  }

  function hasTrackIdentity(track) {
    return Boolean(
      track && (
        safeVssId(track) ||
        getTrackLanguageCode(track) ||
        track.baseUrl ||
        getLanguageCode(track.translationLanguage) ||
        getLanguageCode(track.translation_language) ||
        track.tlang
      )
    );
  }

  function getAutoTranslationState(
    activeTrack,
    selectedTrack,
    captionTracks = [],
    translationLanguage = null,
    captionRequestState = null
  ) {
    const optionLanguageCode = getLanguageCode(translationLanguage);
    const requestObserved = captionRequestState?.observed === true;
    const requestLanguageCode = requestObserved
      ? getLanguageCode(captionRequestState.languageCode)
      : '';
    if (!activeTrack && !optionLanguageCode && !requestLanguageCode) {
      return { isAutoTranslated: false, languageCode: '' };
    }

    const embeddedLanguageCode =
      getLanguageCode(activeTrack?.translationLanguage) ||
      getLanguageCode(activeTrack?.translation_language) ||
      getLanguageCode(activeTrack?.translatedLanguage) ||
      activeTrack?.translationLanguageCode ||
      activeTrack?.translatedLanguageCode ||
      activeTrack?.tlang ||
      '';
    let languageCode = requestObserved
      ? requestLanguageCode
      : optionLanguageCode || embeddedLanguageCode;

    if (!languageCode && activeTrack?.baseUrl) {
      try {
        languageCode = new URL(activeTrack.baseUrl).searchParams.get('tlang') || '';
      } catch (error) {
        languageCode = '';
      }
    }

    const activeVssId = safeVssId(activeTrack);
    const selectedVssId = safeVssId(selectedTrack);
    const activeLanguageCode = getTrackLanguageCode(activeTrack);
    const selectedLanguageCode = getTrackLanguageCode(selectedTrack);
    const sourceLanguageCode =
      activeTrack?.sourceLanguageCode ||
      activeTrack?.source_language_code ||
      activeTrack?.originalLanguageCode ||
      activeTrack?.original_language_code ||
      getTrackLanguageCode(activeTrack?.sourceTrack) ||
      getTrackLanguageCode(activeTrack?.captionTrack) ||
      '';
    const languageChangedOnSameTrack = Boolean(
      selectedTrack &&
      activeVssId &&
      activeVssId === selectedVssId &&
      activeLanguageCode &&
      selectedLanguageCode &&
      activeLanguageCode !== selectedLanguageCode
    );
    const languageChangedFromSource = Boolean(
      sourceLanguageCode &&
      activeLanguageCode &&
      sourceLanguageCode !== activeLanguageCode
    );
    const availableLanguages = new Set(
      captionTracks.map((track) => getTrackLanguageCode(track)).filter(Boolean)
    );
    const activeLanguageIsUnavailable = Boolean(
      captionTracks.length &&
      activeLanguageCode &&
      !availableLanguages.has(activeLanguageCode)
    );
    const explicitlyTranslated =
      Boolean(requestLanguageCode) ||
      (!requestObserved && Boolean(optionLanguageCode || embeddedLanguageCode)) ||
      activeTrack?.isTranslated === true ||
      activeTrack?.is_translated === true ||
      activeTrack?.isAutoTranslated === true ||
      activeTrack?.is_auto_translated === true ||
      activeTrack?.kind === 'translate';

    // YouTube can leave translationLanguage/tlang on the player option for a
    // moment after switching back to an authored track. If the active and
    // selected tracks agree on language, treat that stale metadata as source
    // subtitles instead of parking the extension in the auto-translate state.
    const selectedTrackIsManual = Boolean(
      selectedTrack &&
      selectedTrack.kind !== 'asr' &&
      !safeVssId(selectedTrack).startsWith('a.')
    );
    const staleTranslationMetadata = Boolean(
      requestObserved &&
      !requestLanguageCode &&
      selectedTrack &&
      activeLanguageCode &&
      selectedLanguageCode &&
      activeLanguageCode === selectedLanguageCode &&
      selectedTrackIsManual &&
      !explicitlyTranslated &&
      !languageChangedOnSameTrack &&
      !languageChangedFromSource &&
      !activeLanguageIsUnavailable
    );

    if (!languageCode && languageChangedOnSameTrack) {
      languageCode = activeLanguageCode;
    }
    if (!languageCode && (languageChangedFromSource || activeLanguageIsUnavailable)) {
      languageCode = activeLanguageCode;
    }

    return {
      isAutoTranslated: Boolean(
        explicitlyTranslated ||
        languageChangedOnSameTrack ||
        languageChangedFromSource ||
        activeLanguageIsUnavailable ||
        (languageCode && !staleTranslationMetadata)
      ),
      languageCode
    };
  }

  function selectTrack(captionTracks, activeTrack) {
    if (!captionTracks.length) return null;

    const activeVssId = safeVssId(activeTrack);
    const activeLanguage = getTrackLanguageCode(activeTrack);
    const activeKind = activeTrack?.kind || '';

    if (activeVssId) {
      const exact = captionTracks.find((track) => safeVssId(track) === activeVssId);
      if (exact) return exact;
    }

    if (activeLanguage) {
      const sameLanguageAndKind = captionTracks.find((track) =>
        getTrackLanguageCode(track) === activeLanguage && (!activeKind || track.kind === activeKind)
      );
      if (sameLanguageAndKind) return sameLanguageAndKind;

      const sameLanguage = captionTracks.find((track) => getTrackLanguageCode(track) === activeLanguage);
      if (sameLanguage) return sameLanguage;
    }

    const manualTrack = captionTracks.find((track) => {
      const vssId = safeVssId(track);
      return track.kind !== 'asr' && !vssId.startsWith('a.');
    });
    return manualTrack || captionTracks[0];
  }

  function getSnapshot(pageUrl = new URL(window.location.href)) {
    syncObservedCaptionRequestFromPerformance();
    const moviePlayer = getMoviePlayerElement();
    const pageVideoId = pageUrl.searchParams.get('v') || '';
    let playerResponse = null;

    try {
      if (moviePlayer && typeof moviePlayer.getPlayerResponse === 'function') {
        playerResponse = moviePlayer.getPlayerResponse();
      }
    } catch (error) {
      // The player can replace its API object during SPA navigation.
    }

    const initialPlayerResponse = window.ytInitialPlayerResponse;
    const initialResponseVideoId = initialPlayerResponse?.videoDetails?.videoId || '';
    if (
      !playerResponse?.captions &&
      initialPlayerResponse?.captions &&
      initialResponseVideoId === pageVideoId
    ) {
      playerResponse = window.ytInitialPlayerResponse;
    }

    const captionTracks =
      playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];

    const videoId =
      playerResponse?.videoDetails?.videoId ||
      pageVideoId ||
      '';
    const captionTracksKnown = Boolean(
      playerResponse?.videoDetails?.videoId &&
      playerResponse.videoDetails.videoId === videoId
    );
    const playerMicroformat = playerResponse?.microformat?.playerMicroformatRenderer;
    const videoTitle =
      playerResponse?.videoDetails?.title ||
      playerMicroformat?.title?.simpleText ||
      '';
    const publishDate = playerMicroformat?.publishDate || playerMicroformat?.uploadDate || '';
    if (videoId !== lastVideoId) {
      lastVideoId = videoId;
      lastActiveTrack = null;
      if (observedCaptionRequestVideoId !== videoId) {
        observedCaptionRequestVideoId = '';
        observedTranslationLanguageCode = '';
      }
    }

    let activeTrack = null;
    let translationLanguage = null;
    try {
      if (moviePlayer && typeof moviePlayer.getOption === 'function') {
        activeTrack = moviePlayer.getOption('captions', 'track');
      }
    } catch (error) {
      activeTrack = null;
    }
    try {
      if (moviePlayer && typeof moviePlayer.getOption === 'function') {
        translationLanguage = moviePlayer.getOption('captions', 'translationLanguage');
      }
    } catch (error) {
      translationLanguage = null;
    }

    // YouTube clears the active caption track when its native CC button is
    // switched off. Keep its identity for track selection, but report the
    // enabled state separately so the extension can ask the user to turn CC on.
    const ccButton = getSubtitleButtonElement();
    const ariaPressed = ccButton?.getAttribute('aria-pressed');
    const captionsEnabled = ariaPressed === 'true' ||
      (ariaPressed !== 'false' && hasTrackIdentity(activeTrack));
    if (captionsEnabled) lastActiveTrack = activeTrack;
    const effectiveActiveTrack = captionsEnabled ? activeTrack : lastActiveTrack;
    const selectedTrack =
      selectTrack(captionTracks, effectiveActiveTrack) ||
      (hasTrackIdentity(lastActiveTrack) ? lastActiveTrack : null);
    const normalizedTrack = normalizeTrack(selectedTrack);
    const autoTranslation = getAutoTranslationState(
      effectiveActiveTrack,
      selectedTrack,
      captionTracks,
      translationLanguage,
      {
        observed: observedCaptionRequestVideoId === videoId,
        languageCode: observedCaptionRequestVideoId === videoId
          ? observedTranslationLanguageCode
          : ''
      }
    );
    const autoTranslationKey = autoTranslation.isAutoTranslated
      ? `auto-translate:${autoTranslation.languageCode || 'on'}`
      : 'source';
    const trackKey = normalizedTrack
      ? [
          videoId,
          normalizedTrack.languageCode,
          normalizedTrack.kind,
          normalizedTrack.vssId,
          captionsEnabled ? 'captions:on' : 'captions:off',
          autoTranslationKey
        ].join('|')
      : `${videoId}|none|${captionsEnabled ? 'captions:on' : 'captions:off'}|${autoTranslationKey}`;

    const isTrackManual = (track) => Boolean(
      track && track.kind !== 'asr' && !safeVssId(track).startsWith('a.')
    );
    const baseLang = (code) => String(code || '').toLowerCase().split('-')[0];
    const selectedIsAsr = Boolean(
      normalizedTrack && (normalizedTrack.kind === 'asr' || String(normalizedTrack.vssId || '').startsWith('a.'))
    );

    let recommendedManualTrack = null;
    if (selectedIsAsr && normalizedTrack?.languageCode && captionTracks.length) {
      const targetBase = baseLang(normalizedTrack.languageCode);
      const exactManual = captionTracks.find(
        (t) => isTrackManual(t) && getTrackLanguageCode(t).toLowerCase() === normalizedTrack.languageCode.toLowerCase()
      );
      const sameBaseManual = exactManual || captionTracks.find(
        (t) => isTrackManual(t) && baseLang(getTrackLanguageCode(t)) === targetBase
      );
      if (sameBaseManual) recommendedManualTrack = normalizeTrack(sameBaseManual);
    }

    let recommendedSourceTrack = null;
    if (captionTracks.length) {
      const preferredLang = normalizedTrack?.languageCode || '';
      const preferredBase = baseLang(preferredLang);
      const manualTracks = captionTracks.filter(isTrackManual);
      const bestManual =
        (preferredLang && manualTracks.find((t) => getTrackLanguageCode(t).toLowerCase() === preferredLang.toLowerCase())) ||
        (preferredBase && manualTracks.find((t) => baseLang(getTrackLanguageCode(t)) === preferredBase)) ||
        manualTracks[0] ||
        null;
      const bestAsr =
        (preferredLang && captionTracks.find((t) => !isTrackManual(t) && getTrackLanguageCode(t).toLowerCase() === preferredLang.toLowerCase())) ||
        (preferredBase && captionTracks.find((t) => !isTrackManual(t) && baseLang(getTrackLanguageCode(t)) === preferredBase)) ||
        captionTracks[0] ||
        null;
      recommendedSourceTrack = normalizeTrack(bestManual || bestAsr);
    }

    const capturedUrlEntry = normalizedTrack
      ? findCapturedEntry(
          capturedCaptionUrls,
          videoId,
          normalizedTrack.languageCode,
          normalizedTrack.kind,
          ''
        )
      : null;

    return {
      videoId,
      videoTitle,
      publishDate,
      trackKey,
      selectedTrack: normalizedTrack,
      observedCaptionUrl: capturedUrlEntry?.url || '',
      recommendedManualTrack,
      recommendedSourceTrack,
      captionsEnabled,
      captionTracksKnown,
      trackCount: captionTracks.length,
      isAutoTranslated: autoTranslation.isAutoTranslated,
      autoTranslationLanguageCode: autoTranslation.languageCode
    };
  }

  function switchCaptionTrack(requestedTrack) {
    const moviePlayer = getMoviePlayerElement();
    if (!moviePlayer || typeof moviePlayer.setOption !== 'function' || !requestedTrack) return false;
    try {
      const liveTracklist = moviePlayer.getOption?.('captions', 'tracklist');
      const tracks = Array.isArray(liveTracklist) && liveTracklist.length ? liveTracklist : [];
      const reqVssId = String(requestedTrack.vssId || '').trim();
      const reqLang = String(requestedTrack.languageCode || '').trim().toLowerCase();
      const reqKind = String(requestedTrack.kind || '').trim();

      const matched =
        (reqVssId && tracks.find((t) => safeVssId(t) === reqVssId)) ||
        (reqLang && tracks.find((t) =>
          getTrackLanguageCode(t).toLowerCase() === reqLang &&
          (reqKind ? String(t.kind || '') === reqKind : (t.kind !== 'asr' && !safeVssId(t).startsWith('a.')))
        )) ||
        (reqLang && tracks.find((t) => getTrackLanguageCode(t).toLowerCase() === reqLang)) ||
        null;

      const nextTrack = matched ? { ...matched } : {
        languageCode: requestedTrack.languageCode || 'en',
        vssId: requestedTrack.vssId || '',
        kind: requestedTrack.kind || ''
      };
      delete nextTrack.translationLanguage;
      delete nextTrack.translation_language;
      delete nextTrack.isTranslated;
      delete nextTrack.is_translated;
      delete nextTrack.tlang;

      moviePlayer.setOption('captions', 'track', nextTrack);
      try {
        moviePlayer.setOption('captions', 'translationLanguage', null);
      } catch {
        // Ignore if player rejects null translationLanguage.
      }
      observedTranslationLanguageCode = '';
      lastActiveTrack = nextTrack;
      return true;
    } catch {
      return false;
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const message = event.data;
    if (!message || message.source !== BRIDGE_SOURCE) return;

    if (message.type === 'REQUEST_SNAPSHOT') {
      window.postMessage({
        source: BRIDGE_SOURCE,
        type: 'SNAPSHOT_RESPONSE',
        requestId: message.requestId,
        snapshot: getSnapshot()
      }, window.location.origin);
      return;
    }

    if (message.type === 'REQUEST_CAPTURED_CAPTION') {
      const payloadEntry = findCapturedEntry(
        capturedCaptionPayloads,
        message.videoId,
        message.lang,
        message.kind,
        message.tlang
      );
      const urlEntry = findCapturedEntry(
        capturedCaptionUrls,
        message.videoId,
        message.lang,
        message.kind,
        message.tlang
      );
      window.postMessage({
        source: BRIDGE_SOURCE,
        type: 'CAPTURED_CAPTION_RESPONSE',
        requestId: message.requestId,
        data: payloadEntry?.data || null,
        url: payloadEntry?.url || urlEntry?.url || ''
      }, window.location.origin);
      return;
    }

    if (message.type === 'SWITCH_CAPTION_TRACK') {
      const ok = switchCaptionTrack(message.track);
      const snapshot = getSnapshot();
      lastTrackKey = snapshot.trackKey;
      window.postMessage({
        source: BRIDGE_SOURCE,
        type: 'SWITCH_CAPTION_TRACK_RESPONSE',
        requestId: message.requestId,
        ok,
        snapshot
      }, window.location.origin);
    }
  });

  let lastTrackKey = '';
  function pollTrackChanges() {
    if (document.hidden) return;
    const pageUrl = new URL(window.location.href);
    if (pageUrl.pathname !== '/watch' || !pageUrl.searchParams.has('v')) {
      lastTrackKey = '';
      return;
    }

    const snapshot = getSnapshot(pageUrl);
    if (!snapshot.videoId) return;

    if (lastTrackKey && snapshot.trackKey !== lastTrackKey) {
      window.postMessage({
        source: BRIDGE_SOURCE,
        type: 'TRACK_CHANGED',
        snapshot
      }, window.location.origin);
    }
    lastTrackKey = snapshot.trackKey;
  }

  setInterval(pollTrackChanges, 1000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pollTrackChanges();
  });

  window.addEventListener('yt-navigate-finish', () => {
    cachedMoviePlayer = null;
    cachedSubtitleButton = null;
  });
})();
