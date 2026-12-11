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
      themeLight: '浅色',
      themeDark: '深色',
      learningToolsTitle: '语言学习工具',
      learningToolsDesc: '开启后，在字幕背景板复制按钮左侧显示语言学习按钮组，支持一键隐藏/显示译文与导出双语 SRT / TXT 字幕。',
      ytLearningToolsLabel: '在 YouTube 启用',
      xLearningToolsLabel: '在 X 启用',
      learningToolsToggleHint: '默认关闭，可按平台独立开启。',
      backupTitle: '配置备份',
      backupDesc: '导出或导入 YouTube 与 X 的字幕样式、开关及 AI 接口配置（JSON）。',
      includeApiKeys: '包含 API Key',
      includeApiKeysHint: '默认不包含 API Key。勾选导出后请妥善保管文件，避免泄露。',
      exportBtn: '导出配置',
      importBtn: '导入配置',
      exportSuccessNoKeys: '配置已导出（未包含 API Key）。',
      exportSuccessWithKeys: '配置已导出（包含 {count} 个 API Key，请妥善保管）。',
      exportSuccessNoSavedKeys: '配置已导出（当前未检测到已保存的 API Key）。',
      importSuccess: '配置导入成功，已应用到设置面板。',
      importSuccessWithKeys: '配置导入成功（含 {count} 个 API Key），已应用到设置面板。',
      importErrorInvalidJson: '导入失败：文件不是有效的 JSON 格式。',
      importErrorInvalidFormat: '导入失败：不是有效的 lasDoscas 配置文件。',
      importErrorEmpty: '导入失败：配置文件中未找到可导入的设置项。',
      importErrorRead: '导入失败：无法读取所选文件。',
      footerCrafted: 'Crafted with love by lasdocas'
    },
    en: {
      pageTitle: 'lasDoscas — Dual Subtitles Settings',
      title: 'lasDoscas',
      subtitle: 'Dual Subtitles Settings',
      langCode: 'EN',
      langText: 'English',
      themeLight: 'Light',
      themeDark: 'Dark',
      learningToolsTitle: 'Language Learning',
      learningToolsDesc: 'Show learning controls to the left of the subtitle copy button to quickly hide/show translations and export bilingual SRT / TXT files.',
      ytLearningToolsLabel: 'Enable on YouTube',
      xLearningToolsLabel: 'Enable on X',
      learningToolsToggleHint: 'Off by default. Configure independently per platform.',
      backupTitle: 'Backup & Restore',
      backupDesc: 'Export or import YouTube and X subtitle styles, switches, and AI settings (JSON).',
      includeApiKeys: 'Include API keys',
      includeApiKeysHint: 'Excluded by default. Keep the file private if you export with API keys.',
      exportBtn: 'Export settings',
      importBtn: 'Import settings',
      exportSuccessNoKeys: 'Settings exported (without API keys).',
      exportSuccessWithKeys: 'Settings exported (includes {count} API key(s); keep this file private).',
      exportSuccessNoSavedKeys: 'Settings exported (no saved API keys were found).',
      importSuccess: 'Settings imported and applied.',
      importSuccessWithKeys: 'Settings imported (including {count} API key(s)) and applied.',
      importErrorInvalidJson: 'Import failed: file is not valid JSON.',
      importErrorInvalidFormat: 'Import failed: unrecognized lasDoscas settings file.',
      importErrorEmpty: 'Import failed: no valid settings found in this file.',
      importErrorRead: 'Import failed: could not read the selected file.',
      footerCrafted: 'Crafted with love by lasdocas'
    },
    es: {
      pageTitle: 'lasDoscas — Configuración de subtítulos bilingües',
      title: 'lasDoscas',
      subtitle: 'Configuración de subtítulos bilingües',
      langCode: 'ES',
      langText: 'Español',
      themeLight: 'Claro',
      themeDark: 'Oscuro',
      learningToolsTitle: 'Aprendizaje de idiomas',
      learningToolsDesc: 'Muestra controles a la izquierda del botón de copia para ocultar/mostrar la traducción y exportar subtítulos bilingües en SRT / TXT.',
      ytLearningToolsLabel: 'Activar en YouTube',
      xLearningToolsLabel: 'Activar en X',
      learningToolsToggleHint: 'Desactivado por defecto. Se configura por separado en cada plataforma.',
      backupTitle: 'Copia de seguridad',
      backupDesc: 'Exporta o importa los estilos, interruptores y ajustes de IA de YouTube y X (JSON).',
      includeApiKeys: 'Incluir claves API',
      includeApiKeysHint: 'Excluidas por defecto. Guarda el archivo en un lugar seguro si las incluyes.',
      exportBtn: 'Exportar ajustes',
      importBtn: 'Importar ajustes',
      exportSuccessNoKeys: 'Ajustes exportados (sin claves API).',
      exportSuccessWithKeys: 'Ajustes exportados (incluye {count} clave(s) API; mantenlo en privado).',
      exportSuccessNoSavedKeys: 'Ajustes exportados (no se encontraron claves API guardadas).',
      importSuccess: 'Ajustes importados y aplicados.',
      importSuccessWithKeys: 'Ajustes importados (con {count} clave(s) API) y aplicados.',
      importErrorInvalidJson: 'Error al importar: el archivo no es un JSON válido.',
      importErrorInvalidFormat: 'Error al importar: archivo de configuración de lasDoscas no válido.',
      importErrorEmpty: 'Error al importar: no se encontraron ajustes válidos en el archivo.',
      importErrorRead: 'Error al importar: no se pudo leer el archivo seleccionado.',
      footerCrafted: 'Hecho con cariño por lasdocas'
    }
  };

  function getDefaultUiLang() {
    return globalThis.LasDoscasShared.getDefaultUiLang();
  }

  let currentUiLang = getDefaultUiLang();
  let currentTheme = 'light';
  let lastBackupStatus = null; // { key, type, params }
  const reportedFrameHeights = new Map();

  function formatTemplate(str, params = {}) {
    return String(str || '').replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? String(params[k]) : ''));
  }

  function renderBackupStatus() {
    const el = document.getElementById('backupStatus');
    if (!el) return;
    if (!lastBackupStatus) {
      el.textContent = '';
      el.className = 'backup-status';
      return;
    }
    const dict = OPTIONS_I18N[currentUiLang] || OPTIONS_I18N.en;
    el.textContent = formatTemplate(dict[lastBackupStatus.key] || '', lastBackupStatus.params);
    el.className = `backup-status is-visible ${lastBackupStatus.type === 'error' ? 'is-error' : 'is-success'}`;
  }

  function setBackupStatus(key, type = 'success', params = {}) {
    lastBackupStatus = { key, type, params };
    renderBackupStatus();
  }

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
    setText('learningToolsTitle', dict.learningToolsTitle);
    setText('learningToolsDesc', dict.learningToolsDesc);
    setText('ytLearningToolsLabel', dict.ytLearningToolsLabel);
    setText('xLearningToolsLabel', dict.xLearningToolsLabel);
    setText('learningToolsToggleHint', dict.learningToolsToggleHint);
    setText('backupTitle', dict.backupTitle);
    setText('backupDesc', dict.backupDesc);
    setText('exportIncludeKeysLabel', dict.includeApiKeys);
    setText('exportIncludeKeysHint', dict.includeApiKeysHint);
    setText('exportConfigBtnText', dict.exportBtn);
    setText('importConfigBtnText', dict.importBtn);
    const extVersion = chrome?.runtime?.getManifest?.()?.version || '4.7.11';
    setText('optionsFooterText', `v${extVersion} | ${dict.footerCrafted} | 2026`);
    updateThemeButtonLabel();
    renderBackupStatus();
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

  function readStorageArea(area) {
    return new Promise((resolve) => {
      if (!area?.get) {
        resolve({});
        return;
      }
      area.get(null, (data) => {
        if (chrome.runtime.lastError) resolve({});
        else resolve(data || {});
      });
    });
  }

  function writeStorageArea(area, patch) {
    return new Promise((resolve) => {
      if (!area?.set || !patch || Object.keys(patch).length === 0) {
        resolve();
        return;
      }
      area.set(patch, () => {
        const _ignore = chrome.runtime.lastError;
        resolve();
      });
    });
  }

  function triggerJsonDownload(filename, payload) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function reloadEmbeddedFrames() {
    document.querySelectorAll('iframe.embed-frame').forEach((frame) => {
      try {
        frame.contentWindow?.location.reload();
      } catch {
        frame.src = frame.src;
      }
    });
  }

  async function handleExportConfig() {
    const includeApiKeys = Boolean(document.getElementById('exportIncludeApiKeys')?.checked);
    const [localData, sessionData] = await Promise.all([
      readStorageArea(chrome.storage.local),
      includeApiKeys ? readStorageArea(chrome.storage.session) : Promise.resolve({})
    ]);

    const { payload, exportedApiKeyCount } = globalThis.LasDoscasBackup.buildExportPayload({
      localData,
      sessionData,
      providers: globalThis.LasDoscasAI?.providers || {},
      includeApiKeys
    });

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = includeApiKeys
      ? `lasDoscas-settings-with-keys-${dateTag}.json`
      : `lasDoscas-settings-${dateTag}.json`;
    triggerJsonDownload(filename, payload);

    if (!includeApiKeys) {
      setBackupStatus('exportSuccessNoKeys', 'success');
    } else if (exportedApiKeyCount > 0) {
      setBackupStatus('exportSuccessWithKeys', 'success', { count: exportedApiKeyCount });
    } else {
      setBackupStatus('exportSuccessNoSavedKeys', 'success');
    }
  }

  async function handleImportFile(file, ytSwitch, xSwitch) {
    if (!file) return;
    let rawText;
    try {
      rawText = await file.text();
    } catch {
      setBackupStatus('importErrorRead', 'error');
      return;
    }

    const result = globalThis.LasDoscasBackup.parseAndSanitizeImport(
      rawText,
      globalThis.LasDoscasAI?.providers || {}
    );
    if (!result.ok) {
      const errorKeyMap = {
        invalid_json: 'importErrorInvalidJson',
        invalid_format: 'importErrorInvalidFormat',
        empty_config: 'importErrorEmpty'
      };
      setBackupStatus(errorKeyMap[result.errorCode] || 'importErrorInvalidFormat', 'error');
      return;
    }

    const currentLocal = await readStorageArea(chrome.storage.local);
    const nextLocalPatch = { ...result.localPatch, ...result.apiKeysLocalPatch };
    if (Object.keys(result.xSettingsPatch).length > 0) {
      nextLocalPatch[X_SETTINGS_STORAGE_KEY] = {
        ...(currentLocal[X_SETTINGS_STORAGE_KEY] || {}),
        ...result.xSettingsPatch
      };
    }

    const writes = [writeStorageArea(chrome.storage.local, nextLocalPatch)];
    if (Object.keys(result.apiKeysSessionPatch).length > 0) {
      const sessionArea = chrome.storage.session || chrome.storage.local;
      writes.push(writeStorageArea(sessionArea, result.apiKeysSessionPatch));
    }
    await Promise.all(writes);

    if (result.localPatch.uiLang) applyOptionsI18n(result.localPatch.uiLang);
    if (result.localPatch.popupTheme) applyOptionsTheme(result.localPatch.popupTheme);
    if (ytSwitch && result.localPatch.enabled !== undefined) {
      ytSwitch.checked = Boolean(result.localPatch.enabled);
    }
    if (xSwitch && result.xSettingsPatch.enabled !== undefined) {
      xSwitch.checked = Boolean(result.xSettingsPatch.enabled);
    }
    const ytLearningCb = document.getElementById('ytLearningToolsEnabled');
    if (ytLearningCb && result.localPatch.learningToolsEnabled !== undefined) {
      ytLearningCb.checked = Boolean(result.localPatch.learningToolsEnabled);
    }
    const xLearningCb = document.getElementById('xLearningToolsEnabled');
    if (xLearningCb && result.xSettingsPatch.learningToolsEnabled !== undefined) {
      xLearningCb.checked = Boolean(result.xSettingsPatch.learningToolsEnabled);
    }

    reloadEmbeddedFrames();

    if (result.stats.importedApiKeyCount > 0) {
      setBackupStatus('importSuccessWithKeys', 'success', { count: result.stats.importedApiKeyCount });
    } else {
      setBackupStatus('importSuccess', 'success');
    }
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
    const ytLearningSwitch = document.getElementById('ytLearningToolsEnabled');
    const xLearningSwitch = document.getElementById('xLearningToolsEnabled');
    const exportBtn = document.getElementById('exportConfigBtn');
    const importBtn = document.getElementById('importConfigBtn');
    const importInput = document.getElementById('importConfigFile');

    chrome.storage.local.get(['uiLang', 'popupTheme', 'enabled', 'learningToolsEnabled', X_SETTINGS_STORAGE_KEY], (data) => {
      applyOptionsI18n(data.uiLang || getDefaultUiLang());
      applyOptionsTheme(data.popupTheme || 'light');
      if (ytSwitch) ytSwitch.checked = data.enabled !== undefined ? Boolean(data.enabled) : true;
      const xStored = data[X_SETTINGS_STORAGE_KEY] || {};
      if (xSwitch) xSwitch.checked = xStored.enabled !== undefined ? Boolean(xStored.enabled) : true;
      if (ytLearningSwitch) ytLearningSwitch.checked = Boolean(data.learningToolsEnabled);
      if (xLearningSwitch) xLearningSwitch.checked = Boolean(xStored.learningToolsEnabled);
    });

    ytSwitch?.addEventListener('change', () => {
      chrome.storage.local.set({ enabled: ytSwitch.checked });
    });

    ytLearningSwitch?.addEventListener('change', () => {
      chrome.storage.local.set({ learningToolsEnabled: ytLearningSwitch.checked });
    });

    xLearningSwitch?.addEventListener('change', () => {
      chrome.storage.local.get([X_SETTINGS_STORAGE_KEY], (data) => {
        const nextX = { ...(data[X_SETTINGS_STORAGE_KEY] || {}), learningToolsEnabled: xLearningSwitch.checked };
        chrome.storage.local.set({ [X_SETTINGS_STORAGE_KEY]: nextX });
      });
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

    exportBtn?.addEventListener('click', () => {
      handleExportConfig();
    });

    importBtn?.addEventListener('click', () => {
      if (!importInput) return;
      importInput.value = '';
      importInput.click();
    });

    importInput?.addEventListener('change', () => {
      const file = importInput.files?.[0];
      handleImportFile(file, ytSwitch, xSwitch);
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes.uiLang?.newValue) applyOptionsI18n(changes.uiLang.newValue);
      if (changes.popupTheme?.newValue) applyOptionsTheme(changes.popupTheme.newValue);
      if (changes.enabled && ytSwitch) {
        ytSwitch.checked = Boolean(changes.enabled.newValue);
      }
      if (changes.learningToolsEnabled && ytLearningSwitch) {
        ytLearningSwitch.checked = Boolean(changes.learningToolsEnabled.newValue);
      }
      if (changes[X_SETTINGS_STORAGE_KEY]) {
        const nextX = changes[X_SETTINGS_STORAGE_KEY].newValue || {};
        if (xSwitch && nextX.enabled !== undefined) xSwitch.checked = Boolean(nextX.enabled);
        if (xLearningSwitch && nextX.learningToolsEnabled !== undefined) {
          xLearningSwitch.checked = Boolean(nextX.learningToolsEnabled);
        }
      }
    });
  });
})();
