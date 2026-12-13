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
      hideTrans: '临时隐藏',
      showTrans: '显示译文',
      hideTransDisabled: '已在设置中关闭译文',
      exportTitle: '导出字幕',
      exportSrt: 'SRT',
      exportTxt: 'TXT',
      exportBilingual: '双语',
      exportSourceOnly: '仅原文',
      exportStatusCount: '{translated}/{total} 已译',
      exportBadgeAi: 'AI',
      exportBadgeStandard: '标准',
      exportTranslateAllAi: 'AI 译完全片',
      exportStopAi: '停止 AI 翻译',
      exportEmpty: '暂无可导出的字幕',
      exportDone: '已导出'
    }),
    en: Object.freeze({
      hideTrans: 'Temporarily hide',
      showTrans: 'Show translation',
      hideTransDisabled: 'Translation is off in settings',
      exportTitle: 'Export subtitles',
      exportSrt: 'SRT',
      exportTxt: 'TXT',
      exportBilingual: 'Dual',
      exportSourceOnly: 'Original',
      exportStatusCount: '{translated}/{total} translated',
      exportBadgeAi: 'AI',
      exportBadgeStandard: 'Standard',
      exportTranslateAllAi: 'Translate all with AI',
      exportStopAi: 'Stop AI',
      exportEmpty: 'No subtitles available to export',
      exportDone: 'Exported'
    }),
    es: Object.freeze({
      hideTrans: 'Ocultar temporalmente',
      showTrans: 'Mostrar traducción',
      hideTransDisabled: 'Traducción desactivada en ajustes',
      exportTitle: 'Exportar subtítulos',
      exportSrt: 'SRT',
      exportTxt: 'TXT',
      exportBilingual: 'Dual',
      exportSourceOnly: 'Original',
      exportStatusCount: '{translated}/{total} traducidos',
      exportBadgeAi: 'IA',
      exportBadgeStandard: 'Estándar',
      exportTranslateAllAi: 'Traducir todo con IA',
      exportStopAi: 'Detener IA',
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

  function buildSourceSrt(entries) {
    if (!Array.isArray(entries) || !entries.length) return '';
    const blocks = [];
    let seq = 1;
    for (const item of entries) {
      const src = String(item?.source || '').trim();
      if (!src) continue;
      const start = Math.max(0, Number(item?.start) || 0);
      const rawEnd = Number(item?.end);
      const end = Number.isFinite(rawEnd) && rawEnd > start ? rawEnd : start + 2;
      blocks.push([String(seq++), `${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}`, src].join('\n'));
    }
    return blocks.join('\n\n') + (blocks.length ? '\n' : '');
  }

  function buildSourceTxt(entries) {
    if (!Array.isArray(entries) || !entries.length) return '';
    const blocks = [];
    for (const item of entries) {
      const src = String(item?.source || '').trim();
      if (!src) continue;
      const ts = `[${formatPlaybackTimestamp(item?.start || 0)}]`;
      blocks.push(`${ts} ${src}`);
    }
    return blocks.join('\n\n') + (blocks.length ? '\n' : '');
  }

  function getExportTranslationStats(entries, options = {}) {
    if (!Array.isArray(entries) || !entries.length) return { total: 0, translated: 0 };
    const providerList = Array.isArray(options?.aiProviders)
      ? options.aiProviders.map((p) => String(p || '').trim().toLowerCase()).filter(Boolean)
      : [];
    const singleProvider = String(options?.aiProvider || '').trim().toLowerCase();
    const allowedProviders = providerList.length
      ? new Set(providerList)
      : (singleProvider ? new Set([singleProvider]) : null);
    const requireAiProvider = Boolean(options?.aiEnabled && allowedProviders && allowedProviders.size > 0);
    let total = 0;
    let translated = 0;
    for (const item of entries) {
      const src = String(item?.source || '').trim();
      const trans = String(item?.translation || '').trim();
      if (!src && !trans) continue;
      total += 1;
      if (!trans) continue;
      if (requireAiProvider) {
        const itemSource = String(item?.translationSource || '').trim().toLowerCase();
        if (allowedProviders.has(itemSource)) translated += 1;
      } else {
        translated += 1;
      }
    }
    return { total, translated };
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

  function syncLearningToolsState(wrapper, { enabled, uiLang, showTrans, tempHidden } = {}) {
    if (!wrapper) return;
    if (typeof enabled === 'boolean') {
      wrapper.setAttribute('data-learning-tools', enabled ? 'true' : 'false');
      if (!enabled) {
        wrapper.setAttribute('data-export-menu-open', 'false');
      }
    }
    const transEnabled = typeof showTrans === 'boolean' ? showTrans : true;
    const isTempHidden = transEnabled
      ? (typeof tempHidden === 'boolean' ? tempHidden : wrapper.getAttribute('data-trans-hidden') === 'true')
      : false;
    wrapper.setAttribute('data-trans-hidden', isTempHidden ? 'true' : 'false');

    const text = getLearningToolsUiText(uiLang);
    const hideBtn = wrapper.querySelector('.lasdoscas-hide-trans-btn');
    if (hideBtn) {
      hideBtn.disabled = !transEnabled;
      hideBtn.setAttribute('aria-disabled', transEnabled ? 'false' : 'true');
      const label = !transEnabled
        ? text.hideTransDisabled
        : (isTempHidden ? text.showTrans : text.hideTrans);
      hideBtn.setAttribute('title', label);
      hideBtn.setAttribute('aria-label', label);
      hideBtn.setAttribute('aria-pressed', isTempHidden ? 'true' : 'false');
    }
    const exportBtn = wrapper.querySelector('.lasdoscas-export-btn');
    if (exportBtn) {
      exportBtn.setAttribute('title', text.exportTitle);
      exportBtn.setAttribute('aria-label', text.exportTitle);
    }
  }

  function mountLearningTools(wrapper, { getUiLang, getShowTrans, getTempHidden, onToggleTranslation, getExportEntries, getExportModeInfo, onToggleFullAiTranslate, getFilenameBase } = {}) {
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
          <div class="lasdoscas-export-status" data-status-tone="none">
            <span class="lasdoscas-export-mode-badge" data-mode="standard" hidden></span>
            <span class="lasdoscas-export-status-text"></span>
            <svg class="lasdoscas-export-status-check" viewBox="0 0 1024 1024" aria-hidden="true">
              <path d="M544.234145 146.178267c-202.342428 0-366.335433 163.993005-366.335433 366.335433 0 202.343451 163.993005 366.332363 366.335433 366.332363 202.366987 0 366.331339-163.988912 366.331339-366.332363C910.565485 310.171272 746.577596 146.178267 544.234145 146.178267L544.234145 146.178267zM475.964272 690.441065 312.25984 526.736633l37.042661-37.042661L475.964272 616.355743l263.221983-263.225053 37.042661 37.042661L475.964272 690.441065 475.964272 690.441065z" fill="#63e6be"></path>
            </svg>
          </div>
          <button type="button" class="lasdoscas-export-ai-all-btn" hidden></button>
          <div class="lasdoscas-export-row" data-export-group="bilingual">
            <span class="lasdoscas-export-row-label"></span>
            <div class="lasdoscas-export-row-btns">
              <button type="button" class="lasdoscas-export-option" data-export-mode="bilingual" data-export-format="srt" role="menuitem">SRT</button>
              <button type="button" class="lasdoscas-export-option" data-export-mode="bilingual" data-export-format="txt" role="menuitem">TXT</button>
            </div>
          </div>
          <div class="lasdoscas-export-row" data-export-group="source">
            <span class="lasdoscas-export-row-label"></span>
            <div class="lasdoscas-export-row-btns">
              <button type="button" class="lasdoscas-export-option" data-export-mode="source" data-export-format="srt" role="menuitem">SRT</button>
              <button type="button" class="lasdoscas-export-option" data-export-mode="source" data-export-format="txt" role="menuitem">TXT</button>
            </div>
          </div>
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
    const aiAllBtn = container.querySelector('.lasdoscas-export-ai-all-btn');
    let exportFeedbackTimer = null;
    let exportRefreshTimer = null;

    const refreshExportMenu = () => {
      if (!exportMenu) return;
      const text = getLearningToolsUiText(getUiLang?.());
      const entries = typeof getExportEntries === 'function' ? getExportEntries() : [];
      const modeInfo = typeof getExportModeInfo === 'function' ? (getExportModeInfo() || {}) : {};
      const aiEnabled = Boolean(modeInfo.aiEnabled);
      const aiProvider = String(modeInfo.aiProvider || '').trim();
      const aiProviders = Array.isArray(modeInfo.aiProviders) ? modeInfo.aiProviders : null;
      const fullAiRunning = Boolean(modeInfo.fullAiRunning);
      const { total, translated } = getExportTranslationStats(entries, { aiEnabled, aiProvider, aiProviders });
      const statusEl = exportMenu.querySelector('.lasdoscas-export-status');
      const badgeEl = exportMenu.querySelector('.lasdoscas-export-mode-badge');
      const biLabel = exportMenu.querySelector('[data-export-group="bilingual"] .lasdoscas-export-row-label');
      const srcLabel = exportMenu.querySelector('[data-export-group="source"] .lasdoscas-export-row-label');
      if (biLabel) biLabel.textContent = text.exportBilingual;
      if (srcLabel) srcLabel.textContent = text.exportSourceOnly;

      const isFullyTranslated = total > 0 && translated >= total;
      if (badgeEl) {
        if (total === 0) {
          badgeEl.hidden = true;
        } else {
          badgeEl.hidden = false;
          badgeEl.setAttribute('data-mode', aiEnabled ? 'ai' : 'standard');
          badgeEl.textContent = aiEnabled ? text.exportBadgeAi : text.exportBadgeStandard;
        }
      }
      if (statusEl) {
        const statusTextEl = statusEl.querySelector('.lasdoscas-export-status-text');
        const nextText = total === 0
          ? text.exportEmpty
          : text.exportStatusCount
              .replace('{translated}', String(translated))
              .replace('{total}', String(total));
        if (statusTextEl) statusTextEl.textContent = nextText;
        else statusEl.textContent = nextText;
        statusEl.setAttribute('data-status-tone', isFullyTranslated ? 'all' : (total > 0 ? 'partial' : 'none'));
      }

      if (aiAllBtn) {
        const showAiAll = aiEnabled && total > 0 && !isFullyTranslated && typeof onToggleFullAiTranslate === 'function';
        aiAllBtn.hidden = !showAiAll;
        aiAllBtn.classList.toggle('is-running', fullAiRunning);
        aiAllBtn.textContent = fullAiRunning ? text.exportStopAi : text.exportTranslateAllAi;
      }

      exportMenu.querySelectorAll('.lasdoscas-export-option').forEach((btn) => {
        const mode = btn.getAttribute('data-export-mode');
        const disabled = total === 0 || (mode === 'bilingual' && !isFullyTranslated);
        btn.disabled = disabled;
        btn.setAttribute('aria-disabled', disabled ? 'true' : 'false');
      });
    };

    wrapper.__lasDoscasRefreshExportMenu = refreshExportMenu;

    aiAllBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof onToggleFullAiTranslate === 'function') {
        onToggleFullAiTranslate();
        refreshExportMenu();
      }
    });

    const setMenuOpen = (open) => {
      clearInterval(exportRefreshTimer);
      exportRefreshTimer = null;
      if (open) {
        refreshExportMenu();
        exportRefreshTimer = setInterval(() => {
          if (!wrapper.isConnected || wrapper.getAttribute('data-export-menu-open') !== 'true') {
            clearInterval(exportRefreshTimer);
            exportRefreshTimer = null;
            return;
          }
          refreshExportMenu();
        }, 600);
      }
      wrapper.setAttribute('data-export-menu-open', open ? 'true' : 'false');
      exportBtn?.setAttribute('aria-expanded', open ? 'true' : 'false');
    };

    hideBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (hideBtn.disabled) return;
      if (typeof onToggleTranslation === 'function') {
        onToggleTranslation();
      } else {
        const nextHidden = wrapper.getAttribute('data-trans-hidden') !== 'true';
        syncLearningToolsState(wrapper, { uiLang: getUiLang?.(), showTrans: true, tempHidden: nextHidden });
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
      if (!option || option.disabled) return;
      e.preventDefault();
      e.stopPropagation();
      const mode = option.getAttribute('data-export-mode') || 'bilingual';
      const format = option.getAttribute('data-export-format');
      setMenuOpen(false);

      const entries = typeof getExportEntries === 'function' ? getExportEntries() : [];
      let content = '';
      if (mode === 'source') {
        content = format === 'srt' ? buildSourceSrt(entries) : buildSourceTxt(entries);
      } else {
        content = format === 'srt' ? buildBilingualSrt(entries) : buildBilingualTxt(entries);
      }
      const text = getLearningToolsUiText(getUiLang?.());
      if (!content) {
        exportBtn?.setAttribute('title', text.exportEmpty);
        return;
      }

      const baseName = sanitizeDownloadFilename(
        typeof getFilenameBase === 'function' ? getFilenameBase() : 'lasDoscas-subtitles'
      );
      const ext = format === 'srt' ? 'srt' : 'txt';
      const suffix = mode === 'source' ? 'source' : 'bilingual';
      const ok = triggerTextFileDownload(`${baseName}-${suffix}.${ext}`, content, 'text/plain;charset=utf-8');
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
      showTrans: typeof getShowTrans === 'function' ? Boolean(getShowTrans()) : true,
      tempHidden: typeof getTempHidden === 'function' ? Boolean(getTempHidden()) : false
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

  const AI_POPOVER_I18N = Object.freeze({
    zh: {
      toggleLabel: 'AI 翻译',
      on: 'ON',
      off: 'OFF',
      statusOff: '已关闭',
      statusStandby: '待机中',
      statusProcessing: '翻译中...',
      statusEnhancedLive: '已生效 · 实时',
      statusEnhancedCache: '已生效 · 缓存',
      statusEnhanced: '已生效'
    },
    en: {
      toggleLabel: 'AI Translation',
      on: 'ON',
      off: 'OFF',
      statusOff: 'Off',
      statusStandby: 'Standby',
      statusProcessing: 'Translating...',
      statusEnhancedLive: 'Active · Live',
      statusEnhancedCache: 'Active · Cached',
      statusEnhanced: 'Active'
    },
    es: {
      toggleLabel: 'Traducción IA',
      on: 'ON',
      off: 'OFF',
      statusOff: 'Desactivado',
      statusStandby: 'En espera',
      statusProcessing: 'Traduciendo...',
      statusEnhancedLive: 'Activo · En vivo',
      statusEnhancedCache: 'Activo · Caché',
      statusEnhanced: 'Activo'
    }
  });

  function getAiPopoverUiText(uiLang = 'en') {
    const lang = String(uiLang || 'en').toLowerCase().split('-')[0];
    return AI_POPOVER_I18N[lang] || AI_POPOVER_I18N.en;
  }

  function getAiStatusCompactText(state = 'standby', origin = '', uiLang = 'en') {
    const ui = getAiPopoverUiText(uiLang);
    if (state === 'off') return ui.statusOff;
    if (state === 'processing') return ui.statusProcessing;
    if (state === 'enhanced') {
      if (origin === 'live') return ui.statusEnhancedLive;
      if (origin === 'cache') return ui.statusEnhancedCache;
      return ui.statusEnhanced;
    }
    return ui.statusStandby;
  }

  function syncAiStatusPopover(wrapper, options = {}) {
    if (!wrapper) return;
    const enabled = Boolean(options.enabled);
    const displayState = enabled ? String(options.state || 'standby') : 'off';
    const origin = displayState === 'enhanced' ? String(options.origin || '') : '';
    const uiLang = options.uiLang || 'en';
    const busy = Boolean(options.busy);
    const ui = getAiPopoverUiText(uiLang);
    const statusText = getAiStatusCompactText(displayState, origin, uiLang);

    const indicator = wrapper.querySelector('.lasdoscas-ai-indicator');
    if (indicator) {
      indicator.setAttribute('aria-pressed', String(enabled));
      indicator.setAttribute('aria-label', `${ui.toggleLabel}: ${statusText}`);
    }

    const popover = wrapper.querySelector('.lasdoscas-ai-popover');
    if (!popover) return;
    popover.setAttribute('data-ai-state', displayState);

    const statusEl = popover.querySelector('.lasdoscas-ai-status-text');
    if (statusEl) statusEl.textContent = statusText;

    const labelEl = popover.querySelector('.lasdoscas-ai-toggle-label');
    if (labelEl) labelEl.textContent = ui.toggleLabel;

    const switchBtn = popover.querySelector('.lasdoscas-ai-switch-control');
    if (switchBtn) {
      switchBtn.setAttribute('aria-checked', String(enabled));
      switchBtn.setAttribute('aria-label', ui.toggleLabel);
      switchBtn.disabled = busy;
      switchBtn.classList.toggle('is-on', enabled);
    }

    const stateEl = popover.querySelector('.lasdoscas-ai-switch-state');
    if (stateEl) stateEl.textContent = enabled ? ui.on : ui.off;
  }

  function mountAiStatusPopover(wrapper, handlers = {}) {
    if (!wrapper || wrapper.querySelector('.lasdoscas-ai-popover')) return null;
    const indicator = wrapper.querySelector('.lasdoscas-ai-indicator');
    if (!indicator) return null;

    const popover = document.createElement('div');
    popover.className = 'lasdoscas-ai-popover';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('data-open', 'false');
    popover.setAttribute('data-ai-state', 'off');
    popover.innerHTML = `
      <div class="lasdoscas-ai-popover-status">
        <span class="lasdoscas-ai-status-dot" aria-hidden="true"></span>
        <span class="lasdoscas-ai-status-text"></span>
      </div>
      <div class="lasdoscas-ai-popover-row">
        <span class="lasdoscas-ai-toggle-label"></span>
        <button type="button" class="lasdoscas-ai-switch-control" role="switch" aria-checked="false">
          <span class="lasdoscas-ai-switch-track" aria-hidden="true">
            <span class="lasdoscas-ai-switch-thumb"></span>
          </span>
          <span class="lasdoscas-ai-switch-state">OFF</span>
        </button>
      </div>
    `;

    wrapper.appendChild(popover);
    indicator.setAttribute('aria-haspopup', 'dialog');
    indicator.setAttribute('aria-expanded', 'false');

    const setPopoverOpen = (open) => {
      const next = Boolean(open);
      popover.setAttribute('data-open', next ? 'true' : 'false');
      indicator.setAttribute('aria-expanded', next ? 'true' : 'false');
      if (next) {
        const exportWrap = wrapper.querySelector('.lasdoscas-export-wrap[data-export-open="true"]');
        if (exportWrap) {
          exportWrap.setAttribute('data-export-open', 'false');
          const exportBtn = exportWrap.querySelector('.lasdoscas-export-button');
          if (exportBtn) exportBtn.setAttribute('aria-expanded', 'false');
        }
      }
    };

    const stopBubble = (event) => event.stopPropagation();
    indicator.addEventListener('pointerdown', stopBubble);
    indicator.addEventListener('dblclick', stopBubble);
    popover.addEventListener('pointerdown', stopBubble);
    popover.addEventListener('click', stopBubble);
    popover.addEventListener('dblclick', stopBubble);

    indicator.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const isOpen = popover.getAttribute('data-open') === 'true';
      setPopoverOpen(!isOpen);
    });

    const switchBtn = popover.querySelector('.lasdoscas-ai-switch-control');
    switchBtn?.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (switchBtn.disabled) return;
      if (typeof handlers.onToggleAi === 'function') {
        handlers.onToggleAi();
      }
    });

    const handleDocClick = (event) => {
      if (!wrapper.isConnected) {
        document.removeEventListener('click', handleDocClick, true);
        document.removeEventListener('keydown', handleKeyDown, true);
        return;
      }
      if (popover.getAttribute('data-open') !== 'true') return;
      if (popover.contains(event.target) || indicator.contains(event.target)) return;
      setPopoverOpen(false);
    };

    const handleKeyDown = (event) => {
      if (!wrapper.isConnected) {
        document.removeEventListener('click', handleDocClick, true);
        document.removeEventListener('keydown', handleKeyDown, true);
        return;
      }
      if (event.key === 'Escape' && popover.getAttribute('data-open') === 'true') {
        setPopoverOpen(false);
      }
    };

    document.addEventListener('click', handleDocClick, true);
    document.addEventListener('keydown', handleKeyDown, true);

    return { popover, setPopoverOpen };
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
    buildSourceSrt,
    buildSourceTxt,
    getExportTranslationStats,
    sanitizeDownloadFilename,
    getLearningToolsUiText,
    triggerTextFileDownload,
    syncLearningToolsState,
    mountLearningTools,
    buildAiBatchPayload,
    parseAiBatchResponseByIndex,
    parseAiBatchResponseByText,
    writeTextToClipboard,
    AI_POPOVER_I18N,
    getAiPopoverUiText,
    getAiStatusCompactText,
    syncAiStatusPopover,
    mountAiStatusPopover
  });
})();
