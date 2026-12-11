// Shared pure utilities and UI helpers for YouTube content script, X content script, popup, and options.
(() => {
  'use strict';

  const AI_BATCH_PAYLOAD_PREFIX = 'LASDOSCAS_BATCH_V2\n';

  const SUPPORTED_TRANSLATION_LANG_PREFIXES = Object.freeze([
    'en', 'es', 'fr', 'de', 'ja', 'ko', 'pt', 'id', 'ms', 'ru',
    'ar', 'hi', 'ta', 'th', 'vi', 'tr', 'pl', 'nl', 'sv', 'da',
    'no', 'fi', 'it', 'ro', 'hu', 'cs', 'hr', 'el', 'tl', 'uk',
    'eu', 'ca', 'gl', 'is',
    'sw', 'et', 'lv', 'lt', 'sk', 'sl', 'bg', 'sr', 'ur', 'fa',
    'mr', 'bn', 'gu', 'te', 'kn', 'ml', 'am'
  ]);

  const RTL_LANG_PREFIXES = Object.freeze(['ar', 'he', 'iw', 'fa', 'ur']);

  const LEARNING_TOOLS_I18N = Object.freeze({
    zh: Object.freeze({
      hideTrans: '隐藏译文',
      showTrans: '显示译文',
      exportTitle: '导出双语字幕',
      exportSrt: 'SRT',
      exportTxt: 'TXT',
      exportEmpty: '暂无可导出的字幕',
      exportDone: '已导出'
    }),
    en: Object.freeze({
      hideTrans: 'Hide translation',
      showTrans: 'Show translation',
      exportTitle: 'Export bilingual subtitles',
      exportSrt: 'SRT',
      exportTxt: 'TXT',
      exportEmpty: 'No subtitles available to export',
      exportDone: 'Exported'
    }),
    es: Object.freeze({
      hideTrans: 'Ocultar traducción',
      showTrans: 'Mostrar traducción',
      exportTitle: 'Exportar subtítulos bilingües',
      exportSrt: 'SRT',
      exportTxt: 'TXT',
      exportEmpty: 'No hay subtítulos disponibles para exportar',
      exportDone: 'Exportado'
    })
  });

  function getSmartDefaultLang(browserLangInput) {
    const browserLang = browserLangInput || (typeof navigator !== 'undefined' && navigator.language) || 'en';
    const lowerLang = String(browserLang).toLowerCase();
    const prefix = lowerLang.split('-')[0];

    if (lowerLang === 'zh-tw' || lowerLang === 'zh-hk' || lowerLang === 'zh-mo') return 'zh-TW';
    if (lowerLang === 'fr-ca') return 'fr-CA';
    if (prefix === 'zh') return 'zh-CN';
    if (prefix === 'he' || prefix === 'iw') return 'iw';

    if (SUPPORTED_TRANSLATION_LANG_PREFIXES.includes(prefix)) return prefix;
    return 'en';
  }

  function getDefaultUiLang(browserLangInput) {
    const browserLang = browserLangInput || (typeof navigator !== 'undefined' && navigator.language) || 'en';
    const prefix = String(browserLang).toLowerCase().split('-')[0];
    return prefix === 'zh' || prefix === 'es' ? prefix : 'en';
  }

  function isRtlLanguage(lang) {
    if (!lang) return false;
    const prefix = String(lang).toLowerCase().split('-')[0];
    return RTL_LANG_PREFIXES.includes(prefix);
  }

  function isAiTranslationSource(source) {
    return Boolean(source && globalThis.LasDoscasAI?.providers && Object.hasOwn(globalThis.LasDoscasAI.providers, source));
  }

  function formatPlaybackTimestamp(seconds) {
    const totalSeconds = Math.max(0, Math.floor(Number(seconds) || 0));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const remainingSeconds = totalSeconds % 60;
    const pad = (v) => String(v).padStart(2, '0');
    if (hours > 0) {
      return `${hours}:${pad(minutes)}:${pad(remainingSeconds)}`;
    }
    return `${minutes}:${pad(remainingSeconds)}`;
  }

  function formatSrtTimestamp(seconds) {
    const totalMs = Math.max(0, Math.round((Number(seconds) || 0) * 1000));
    const hours = Math.floor(totalMs / 3600000);
    const minutes = Math.floor((totalMs % 3600000) / 60000);
    const secs = Math.floor((totalMs % 60000) / 1000);
    const ms = totalMs % 1000;
    const pad2 = (v) => String(v).padStart(2, '0');
    const pad3 = (v) => String(v).padStart(3, '0');
    return `${pad2(hours)}:${pad2(minutes)}:${pad2(secs)},${pad3(ms)}`;
  }

  function buildBilingualSrt(entries) {
    if (!Array.isArray(entries) || !entries.length) return '';
    const blocks = [];
    let seq = 1;
    for (const item of entries) {
      const src = String(item?.source || '').trim();
      const trans = String(item?.translation || '').trim();
      if (!src && !trans) continue;
      const start = Math.max(0, Number(item?.start) || 0);
      const rawEnd = Number(item?.end);
      const end = Number.isFinite(rawEnd) && rawEnd > start ? rawEnd : start + 2;
      const lines = [String(seq++), `${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}`];
      if (src) lines.push(src);
      if (trans && trans !== src) lines.push(trans);
      blocks.push(lines.join('\n'));
    }
    return blocks.join('\n\n') + (blocks.length ? '\n' : '');
  }

  function buildBilingualTxt(entries) {
    if (!Array.isArray(entries) || !entries.length) return '';
    const blocks = [];
    for (const item of entries) {
      const src = String(item?.source || '').trim();
      const trans = String(item?.translation || '').trim();
      if (!src && !trans) continue;
      const ts = `[${formatPlaybackTimestamp(item?.start || 0)}]`;
      const lines = [];
      if (src) lines.push(`${ts} ${src}`);
      if (trans && trans !== src) lines.push(src ? trans : `${ts} ${trans}`);
      blocks.push(lines.join('\n'));
    }
    return blocks.join('\n\n') + (blocks.length ? '\n' : '');
  }

  function sanitizeDownloadFilename(rawName, fallback = 'lasDoscas-subtitles') {
    const cleaned = String(rawName || '')
      .replace(/[<>:"/\\|?*\u0000-\u001F]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    return cleaned || fallback;
  }

  function getLearningToolsUiText(uiLang) {
    const lang = String(uiLang || 'en').toLowerCase().split('-')[0];
    return LEARNING_TOOLS_I18N[lang] || LEARNING_TOOLS_I18N.en;
  }

  function triggerTextFileDownload(filename, content, mimeType = 'text/plain;charset=utf-8') {
    if (typeof document === 'undefined' || !document.body) return false;
    try {
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    } catch {
      return false;
    }
  }

  function syncLearningToolsState(wrapper, { enabled, uiLang, showTrans } = {}) {
    if (!wrapper) return;
    if (typeof enabled === 'boolean') {
      wrapper.setAttribute('data-learning-tools', enabled ? 'true' : 'false');
      if (!enabled) {
        wrapper.setAttribute('data-export-menu-open', 'false');
      }
    }
    if (typeof showTrans === 'boolean') {
      wrapper.setAttribute('data-trans-hidden', showTrans ? 'false' : 'true');
    }
    const text = getLearningToolsUiText(uiLang);
    const hideBtn = wrapper.querySelector('.lasdoscas-hide-trans-btn');
    if (hideBtn) {
      const hidden = wrapper.getAttribute('data-trans-hidden') === 'true';
      const label = hidden ? text.showTrans : text.hideTrans;
      hideBtn.setAttribute('title', label);
      hideBtn.setAttribute('aria-label', label);
      hideBtn.setAttribute('aria-pressed', hidden ? 'true' : 'false');
    }
    const exportBtn = wrapper.querySelector('.lasdoscas-export-btn');
    if (exportBtn) {
      exportBtn.setAttribute('title', text.exportTitle);
      exportBtn.setAttribute('aria-label', text.exportTitle);
    }
  }

  function mountLearningTools(wrapper, { getUiLang, getShowTrans, onToggleTranslation, getExportEntries, getFilenameBase } = {}) {
    if (!wrapper || wrapper.querySelector('.lasdoscas-learning-tools')) return;

    const container = document.createElement('div');
    container.className = 'lasdoscas-learning-tools';
    container.innerHTML = `
      <button type="button" class="lasdoscas-learning-btn lasdoscas-hide-trans-btn" aria-pressed="false" tabindex="-1">
        <svg class="lasdoscas-eye-open-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/>
          <circle cx="12" cy="12" r="3"/>
        </svg>
        <svg class="lasdoscas-eye-off-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/>
          <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.4 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/>
          <path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3.6 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/>
          <line x1="2" y1="2" x2="22" y2="22"/>
        </svg>
      </button>
      <div class="lasdoscas-export-wrap">
        <button type="button" class="lasdoscas-learning-btn lasdoscas-export-btn" aria-haspopup="menu" aria-expanded="false" tabindex="-1">
          <svg class="lasdoscas-export-main-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7 10 12 15 17 10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
          <svg class="lasdoscas-export-done-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
        </button>
        <div class="lasdoscas-export-menu" role="menu">
          <button type="button" class="lasdoscas-export-option" data-export-format="srt" role="menuitem">SRT</button>
          <button type="button" class="lasdoscas-export-option" data-export-format="txt" role="menuitem">TXT</button>
        </div>
      </div>
      <span class="lasdoscas-learning-divider" aria-hidden="true"></span>
    `;

    const copyBtn = wrapper.querySelector('.lasdoscas-copy-button');
    if (copyBtn && copyBtn.parentNode === wrapper) {
      wrapper.insertBefore(container, copyBtn);
    } else {
      wrapper.appendChild(container);
    }

    const hideBtn = container.querySelector('.lasdoscas-hide-trans-btn');
    const exportBtn = container.querySelector('.lasdoscas-export-btn');
    const exportMenu = container.querySelector('.lasdoscas-export-menu');
    let exportFeedbackTimer = null;

    const setMenuOpen = (open) => {
      wrapper.setAttribute('data-export-menu-open', open ? 'true' : 'false');
      exportBtn?.setAttribute('aria-expanded', open ? 'true' : 'false');
    };

    hideBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof onToggleTranslation === 'function') {
        onToggleTranslation();
      } else {
        const nextHidden = wrapper.getAttribute('data-trans-hidden') !== 'true';
        syncLearningToolsState(wrapper, { uiLang: getUiLang?.(), showTrans: !nextHidden });
      }
    });

    exportBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const isOpen = wrapper.getAttribute('data-export-menu-open') === 'true';
      setMenuOpen(!isOpen);
    });

    exportMenu?.addEventListener('click', (e) => {
      const option = e.target?.closest?.('.lasdoscas-export-option');
      if (!option) return;
      e.preventDefault();
      e.stopPropagation();
      const format = option.getAttribute('data-export-format');
      setMenuOpen(false);

      const entries = typeof getExportEntries === 'function' ? getExportEntries() : [];
      const content = format === 'srt' ? buildBilingualSrt(entries) : buildBilingualTxt(entries);
      const text = getLearningToolsUiText(getUiLang?.());
      if (!content) {
        exportBtn?.setAttribute('title', text.exportEmpty);
        return;
      }

      const baseName = sanitizeDownloadFilename(
        typeof getFilenameBase === 'function' ? getFilenameBase() : 'lasDoscas-subtitles'
      );
      const ext = format === 'srt' ? 'srt' : 'txt';
      const ok = triggerTextFileDownload(`${baseName}-bilingual.${ext}`, content, 'text/plain;charset=utf-8');
      if (ok && exportBtn) {
        clearTimeout(exportFeedbackTimer);
        exportBtn.classList.add('is-exported');
        exportBtn.setAttribute('title', text.exportDone);
        exportFeedbackTimer = setTimeout(() => {
          exportBtn.classList.remove('is-exported');
          syncLearningToolsState(wrapper, { uiLang: getUiLang?.() });
        }, 1600);
      }
    });

    document.addEventListener('click', (e) => {
      if (wrapper.getAttribute('data-export-menu-open') !== 'true') return;
      if (!container.contains(e.target)) {
        setMenuOpen(false);
      }
    }, true);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && wrapper.getAttribute('data-export-menu-open') === 'true') {
        setMenuOpen(false);
      }
    });

    syncLearningToolsState(wrapper, {
      uiLang: getUiLang?.(),
      showTrans: typeof getShowTrans === 'function' ? Boolean(getShowTrans()) : undefined
    });
  }

  function buildAiBatchPayload(texts, contextTexts = [], prefix = AI_BATCH_PAYLOAD_PREFIX) {
    const items = Array.isArray(texts) ? texts.map((text, index) => [index, text]) : [];
    const context = Array.isArray(contextTexts) ? contextTexts : [];
    return `${prefix}${JSON.stringify({ c: context, i: items })}`;
  }

  function parseAiBatchResponseByIndex(responseText, texts) {
    const translations = new Map();
    if (!responseText || typeof responseText !== 'string' || !Array.isArray(texts) || !texts.length) {
      return translations;
    }
    const trimmed = responseText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    let candidate = trimmed;
    const objectStart = trimmed.indexOf('{');
    const objectEnd = trimmed.lastIndexOf('}');
    if (objectStart >= 0 && objectEnd > objectStart) {
      candidate = trimmed.slice(objectStart, objectEnd + 1);
    }
    try {
      const parsed = JSON.parse(candidate);
      const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.i) ? parsed.i : null;
      if (!items) return translations;
      for (const item of items) {
        if (!Array.isArray(item) || item.length < 2) continue;
        const idx = Number(item[0]);
        if (!Number.isInteger(idx) || idx < 0 || idx >= texts.length || typeof item[1] !== 'string') continue;
        const translation = item[1].trim();
        if (translation && !translations.has(idx)) {
          translations.set(idx, translation);
        }
      }
      return translations;
    } catch {
      return translations;
    }
  }

  function parseAiBatchResponseByText(responseText, texts) {
    const byIndex = parseAiBatchResponseByIndex(responseText, texts);
    if (!byIndex.size) return null;
    const byText = new Map();
    byIndex.forEach((translation, idx) => {
      byText.set(texts[idx], translation);
    });
    return byText.size > 0 ? byText : null;
  }

  async function writeTextToClipboard(text, options = {}) {
    const throwOnFailure = Boolean(options?.throwOnFailure);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall through to execCommand fallback.
      }
    }
    if (typeof document === 'undefined' || !document.body) {
      if (throwOnFailure) throw new Error('Clipboard write was rejected');
      return false;
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.setProperty('position', 'fixed', 'important');
    textarea.style.setProperty('left', '-9999px', 'important');
    textarea.style.setProperty('top', '0', 'important');
    textarea.style.setProperty('opacity', '0', 'important');
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    textarea.remove();
    if (!copied && throwOnFailure) {
      throw new Error('Clipboard write was rejected');
    }
    return copied;
  }

  globalThis.LasDoscasShared = Object.freeze({
    AI_BATCH_PAYLOAD_PREFIX,
    SUPPORTED_TRANSLATION_LANG_PREFIXES,
    RTL_LANG_PREFIXES,
    getSmartDefaultLang,
    getDefaultUiLang,
    isRtlLanguage,
    isAiTranslationSource,
    formatPlaybackTimestamp,
    formatSrtTimestamp,
    buildBilingualSrt,
    buildBilingualTxt,
    sanitizeDownloadFilename,
    getLearningToolsUiText,
    triggerTextFileDownload,
    syncLearningToolsState,
    mountLearningTools,
    buildAiBatchPayload,
    parseAiBatchResponseByIndex,
    parseAiBatchResponseByText,
    writeTextToClipboard
  });
})();
