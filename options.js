(() => {
  'use strict';

  const X_SETTINGS_STORAGE_KEY = 'xSettings';

  const OPTIONS_I18N = {
    zh: {
      pageTitle: 'lasDoscas — 双语字幕设置',
      title: 'lasDoscas',
      subtitle: '双语字幕设置',
      langCode: 'ZH',
      langText: '中文',
      themeLight: '亮色主题',
      themeDark: '暗色主题'
    },
    en: {
      pageTitle: 'lasDoscas — Dual Subtitles Settings',
      title: 'lasDoscas',
      subtitle: 'Dual Subtitles Settings',
      langCode: 'EN',
      langText: 'English',
      themeLight: 'Light',
      themeDark: 'Dark'
    },
    es: {
      pageTitle: 'lasDoscas — Configuración de subtítulos bilingües',
      title: 'lasDoscas',
      subtitle: 'Configuración de subtítulos bilingües',
      langCode: 'ES',
      langText: 'Español',
      themeLight: 'Claro',
      themeDark: 'Oscuro'
    }
  };

  function getDefaultUiLang() {
    const prefix = (navigator.language || 'en').toLowerCase().split('-')[0];
    return prefix === 'zh' || prefix === 'es' ? prefix : 'en';
  }

  let currentUiLang = getDefaultUiLang();
  let currentTheme = 'light';
  const reportedFrameHeights = new Map();

  function updateThemeButtonLabel() {
    const dict = OPTIONS_I18N[currentUiLang] || OPTIONS_I18N.en;
    const themeText = document.getElementById('optionsThemeText');
    if (themeText) {
      themeText.textContent = currentTheme === 'dark' ? dict.themeDark : dict.themeLight;
    }
  }

  function applyOptionsTheme(theme) {
    currentTheme = theme === 'dark' ? 'dark' : 'light';
    document.body.classList.toggle('dark-theme', currentTheme === 'dark');
    updateThemeButtonLabel();
  }

  function applyOptionsI18n(lang) {
    currentUiLang = OPTIONS_I18N[lang] ? lang : 'en';
    const dict = OPTIONS_I18N[currentUiLang];
    document.title = dict.pageTitle;
    const setText = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.textContent = value;
    };
    setText('optionsTitle', dict.title);
    setText('optionsSubtitle', dict.subtitle);
    setText('optionsLangCode', dict.langCode);
    setText('optionsLangText', dict.langText);
    updateThemeButtonLabel();
  }

  function applySyncedFrameHeights() {
    const frames = Array.from(document.querySelectorAll('iframe.embed-frame'));
    const isStacked = window.innerWidth <= 890;
    if (isStacked) {
      frames.forEach((frame) => {
        const h = reportedFrameHeights.get(frame.id);
        if (h) frame.style.height = `${h}px`;
      });
      return;
    }
    const maxHeight = Math.max(0, ...Array.from(reportedFrameHeights.values()));
    if (maxHeight > 0) {
      frames.forEach((frame) => {
        frame.style.height = `${maxHeight}px`;
      });
    }
  }

  function resizeFrameBySource(sourceWindow, height) {
    const numericHeight = Number(height);
    if (!Number.isFinite(numericHeight) || numericHeight < 120) return;
    document.querySelectorAll('iframe.embed-frame').forEach((frame) => {
      if (frame.contentWindow === sourceWindow) {
        reportedFrameHeights.set(frame.id, Math.ceil(numericHeight));
      }
    });
    applySyncedFrameHeights();
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return;
    if (event.data?.action === 'lasdoscas_options_resize') {
      resizeFrameBySource(event.source, event.data.height);
    }
  });

  window.addEventListener('resize', applySyncedFrameHeights);

  document.addEventListener('DOMContentLoaded', () => {
    const ytSwitch = document.getElementById('ytEnabled');
    const xSwitch = document.getElementById('xEnabled');

    chrome.storage.local.get(['uiLang', 'popupTheme', 'enabled', X_SETTINGS_STORAGE_KEY], (data) => {
      applyOptionsI18n(data.uiLang || getDefaultUiLang());
      applyOptionsTheme(data.popupTheme || 'light');
      if (ytSwitch) ytSwitch.checked = data.enabled !== undefined ? Boolean(data.enabled) : true;
      const xStored = data[X_SETTINGS_STORAGE_KEY] || {};
      if (xSwitch) xSwitch.checked = xStored.enabled !== undefined ? Boolean(xStored.enabled) : true;
    });

    ytSwitch?.addEventListener('change', () => {
      chrome.storage.local.set({ enabled: ytSwitch.checked });
    });

    xSwitch?.addEventListener('change', () => {
      chrome.storage.local.get([X_SETTINGS_STORAGE_KEY], (data) => {
        const nextX = { ...(data[X_SETTINGS_STORAGE_KEY] || {}), enabled: xSwitch.checked };
        chrome.storage.local.set({ [X_SETTINGS_STORAGE_KEY]: nextX });
      });
    });

    document.getElementById('optionsThemeBtn')?.addEventListener('click', () => {
      const next = currentTheme === 'dark' ? 'light' : 'dark';
      applyOptionsTheme(next);
      chrome.storage.local.set({ popupTheme: next });
    });

    document.getElementById('optionsLangBtn')?.addEventListener('click', () => {
      const seq = ['zh', 'en', 'es'];
      const next = seq[(seq.indexOf(currentUiLang) + 1) % seq.length];
      applyOptionsI18n(next);
      chrome.storage.local.set({ uiLang: next });
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes.uiLang?.newValue) applyOptionsI18n(changes.uiLang.newValue);
      if (changes.popupTheme?.newValue) applyOptionsTheme(changes.popupTheme.newValue);
      if (changes.enabled && ytSwitch) {
        ytSwitch.checked = Boolean(changes.enabled.newValue);
      }
      if (changes[X_SETTINGS_STORAGE_KEY] && xSwitch) {
        const nextX = changes[X_SETTINGS_STORAGE_KEY].newValue || {};
        if (nextX.enabled !== undefined) xSwitch.checked = Boolean(nextX.enabled);
      }
    });
  });
})();
