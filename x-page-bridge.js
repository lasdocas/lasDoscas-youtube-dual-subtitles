(() => {
  const BRIDGE_SOURCE = 'lasdoscas-x-bridge-v1';

  if (window.__lasDoscasXBridgeInstalled) return;
  window.__lasDoscasXBridgeInstalled = true;

  const seenUrls = new Set();

  function isXSubtitleHost(url) {
    return /(?:^|\.)twimg\.com$/i.test(url.hostname);
  }

  function isVttUrl(rawUrl) {
    try {
      const url = new URL(rawUrl, window.location.href);
      if (!isXSubtitleHost(url)) return false;
      return /\.vtt(?:$|\?)/i.test(url.pathname + url.search) || /\/subtitles\//i.test(url.pathname);
    } catch {
      return false;
    }
  }

  function isM3u8Url(rawUrl) {
    try {
      const url = new URL(rawUrl, window.location.href);
      if (!isXSubtitleHost(url)) return false;
      return /\.m3u8(?:$|\?)/i.test(url.pathname + url.search);
    } catch {
      return false;
    }
  }

  function extractMediaId(rawUrl) {
    const str = String(rawUrl || '');
    const patterns = [
      /\/(?:amplify_video|ext_tw_video|tweet_video|pl)\/(\d{10,22})/i,
      /\/subtitles\/[^/]+\/(\d{10,22})/i,
      /\/(\d{15,22})\//
    ];
    for (const pattern of patterns) {
      const match = str.match(pattern);
      if (match) return match[1];
    }
    return '';
  }

  const recentBridgeMessages = [];
  const MAX_BUFFERED_BRIDGE_MESSAGES = 80;

  function bufferBridgeMessage(msg) {
    const dedupeKey = `${msg.type}|${msg.url || ''}|${msg.mediaId || ''}`;
    const existingIdx = recentBridgeMessages.findIndex((item) => item.dedupeKey === dedupeKey);
    if (existingIdx !== -1) {
      recentBridgeMessages.splice(existingIdx, 1);
    }
    recentBridgeMessages.push({ dedupeKey, msg });
    if (recentBridgeMessages.length > MAX_BUFFERED_BRIDGE_MESSAGES) {
      recentBridgeMessages.shift();
    }
  }

  function postBridgeMessage(type, payload, { buffer = true } = {}) {
    const msg = {
      source: BRIDGE_SOURCE,
      type,
      ...payload
    };
    if (buffer) {
      bufferBridgeMessage(msg);
    }
    try {
      window.postMessage(msg, '*');
    } catch {
      // Ignore postMessage failures in restricted contexts.
    }
  }

  function replayBufferedMessages() {
    for (const entry of recentBridgeMessages) {
      try {
        window.postMessage(entry.msg, '*');
      } catch {
        // Ignore postMessage failures in restricted contexts.
      }
    }
  }

  function parseHlsSubtitleTracks(playlistText, baseUrl) {
    if (!playlistText || !playlistText.includes('#EXTM3U')) return [];
    const tracks = [];
    const lines = playlistText.split(/\r?\n/);

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('#EXT-X-MEDIA:')) continue;
      if (!/TYPE=SUBTITLES/i.test(line)) continue;

      const uriMatch = line.match(/URI="([^"]+)"/i);
      if (!uriMatch) continue;
      const langMatch = line.match(/LANGUAGE="([^"]*)"/i);
      const nameMatch = line.match(/NAME="([^"]*)"/i);
      const autoMatch = line.match(/AUTOSELECT=(YES|NO)/i);
      const defaultMatch = line.match(/DEFAULT=(YES|NO)/i);

      let resolvedUrl = '';
      try {
        resolvedUrl = new URL(uriMatch[1], baseUrl).href;
      } catch {
        continue;
      }

      tracks.push({
        url: resolvedUrl,
        languageCode: (langMatch && langMatch[1]) || '',
        name: (nameMatch && nameMatch[1]) || '',
        isDefault: Boolean(defaultMatch && defaultMatch[1].toUpperCase() === 'YES'),
        isAutoSelect: Boolean(autoMatch && autoMatch[1].toUpperCase() === 'YES')
      });
    }

    return tracks;
  }

  function parseHlsVttSegments(playlistText, baseUrl) {
    if (!playlistText || !playlistText.includes('#EXTM3U')) return [];
    const segments = [];
    const lines = playlistText.split(/\r?\n/);

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      if (!/\.vtt(?:$|\?)/i.test(line)) continue;
      try {
        segments.push(new URL(line, baseUrl).href);
      } catch {
        // Ignore malformed segment URI.
      }
    }

    return segments;
  }

  function inspectTextResponse(url, text) {
    if (!text) return;
    const mediaId = extractMediaId(url);

    if (isVttUrl(url) || text.trimStart().startsWith('WEBVTT')) {
      postBridgeMessage('X_SUBTITLE_VTT_BODY', {
        url,
        mediaId,
        vttText: text,
        observedAt: Date.now()
      });
      return;
    }

    if (isM3u8Url(url) && text.includes('#EXTM3U')) {
      const tracks = parseHlsSubtitleTracks(text, url);
      if (tracks.length > 0) {
        postBridgeMessage('X_SUBTITLE_PLAYLIST_TRACKS', {
          url,
          mediaId,
          tracks,
          observedAt: Date.now()
        });
        return;
      }

      const vttSegments = parseHlsVttSegments(text, url);
      if (vttSegments.length > 0) {
        postBridgeMessage('X_SUBTITLE_VTT_SEGMENTS', {
          url,
          mediaId,
          segments: vttSegments,
          observedAt: Date.now()
        });
        return;
      }

      // Master playlist observed with video variants but zero subtitle tracks
      if (mediaId && text.includes('#EXT-X-STREAM-INF')) {
        postBridgeMessage('X_SUBTITLE_PLAYLIST_NO_CAPTIONS', {
          url,
          mediaId,
          observedAt: Date.now()
        });
      }
    }
  }

  function notifyObservedResource(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return;
    if (!isVttUrl(rawUrl) && !isM3u8Url(rawUrl)) return;
    let normalizedUrl;
    try {
      normalizedUrl = new URL(rawUrl, window.location.href).href;
    } catch {
      return;
    }
    if (seenUrls.has(normalizedUrl)) return;
    seenUrls.add(normalizedUrl);
    if (seenUrls.size > 300) {
      seenUrls.delete(seenUrls.values().next().value);
    }

    if (isVttUrl(normalizedUrl)) {
      postBridgeMessage('X_SUBTITLE_RESOURCE_URL', {
        url: normalizedUrl,
        mediaId: extractMediaId(normalizedUrl),
        kind: 'vtt',
        observedAt: Date.now()
      });
    }
  }

  function recoverResourcesFromPerformance() {
    replayBufferedMessages();
    let entries = [];
    try {
      entries = window.performance?.getEntriesByType?.('resource') || [];
    } catch {
      return;
    }

    const recent = entries.slice(-150);
    for (const entry of recent) {
      const name = entry?.name;
      if (!name) continue;
      if (isVttUrl(name)) {
        postBridgeMessage('X_SUBTITLE_RESOURCE_URL', {
          url: name,
          mediaId: extractMediaId(name),
          kind: 'vtt',
          observedAt: Date.now()
        }, { buffer: false });
      } else if (isM3u8Url(name)) {
        postBridgeMessage('X_SUBTITLE_RESOURCE_URL', {
          url: name,
          mediaId: extractMediaId(name),
          kind: 'm3u8',
          observedAt: Date.now()
        }, { buffer: false });
      }
    }
  }

  function installNetworkHooks() {
    if (typeof window.fetch === 'function') {
      const nativeFetch = window.fetch;
      window.fetch = function (...args) {
        const input = args[0];
        const rawUrl = typeof input === 'string' ? input : input?.url;
        const shouldInspect = Boolean(rawUrl && (isVttUrl(rawUrl) || isM3u8Url(rawUrl)));
        if (shouldInspect) notifyObservedResource(rawUrl);

        const promise = nativeFetch.apply(this, args);
        if (!shouldInspect) return promise;

        return promise.then((response) => {
          try {
            if (response && response.ok) {
              const finalUrl = response.url || rawUrl;
              response.clone().text().then((text) => {
                inspectTextResponse(finalUrl, text);
              }).catch(() => {});
            }
          } catch {
            // Never interfere with the page's native fetch response.
          }
          return response;
        });
      };
    }

    const xhrPrototype = window.XMLHttpRequest?.prototype;
    if (xhrPrototype && typeof xhrPrototype.open === 'function' && typeof xhrPrototype.send === 'function') {
      const nativeOpen = xhrPrototype.open;
      const nativeSend = xhrPrototype.send;

      xhrPrototype.open = function (method, url, ...rest) {
        this.__lasDoscasUrl = typeof url === 'string' ? url : String(url || '');
        return nativeOpen.call(this, method, url, ...rest);
      };

      xhrPrototype.send = function (...args) {
        const rawUrl = this.__lasDoscasUrl || '';
        const shouldInspect = Boolean(rawUrl && (isVttUrl(rawUrl) || isM3u8Url(rawUrl)));
        if (shouldInspect) {
          notifyObservedResource(rawUrl);
          this.addEventListener('load', () => {
            try {
              if (this.status >= 200 && this.status < 300) {
                const text = typeof this.responseText === 'string' ? this.responseText : '';
                if (text) inspectTextResponse(this.responseURL || rawUrl, text);
              }
            } catch {
              // Ignore non-text XHR responses.
            }
          });
        }
        return nativeSend.apply(this, args);
      };
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== BRIDGE_SOURCE) return;
    if (event.data.type === 'REQUEST_X_SUBTITLE_RECOVERY') {
      recoverResourcesFromPerformance();
    }
  });

  installNetworkHooks();
})();
