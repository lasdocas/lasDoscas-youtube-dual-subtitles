// Pure configuration export/import serialization and validation helpers for options.html.
(() => {
  'use strict';

  const BACKUP_FORMAT = 'lasDoscas-settings';
  const BACKUP_SCHEMA_VERSION = 1;

  const SHARED_KEYS = Object.freeze(['uiLang', 'popupTheme']);
  const PLATFORM_KEYS = Object.freeze([
    'enabled', 'showSrc', 'showTrans', 'lang', 'font', 'learningToolsEnabled',
    'srcSize', 'fsSrcSize', 'srcColor',
    'transSize', 'fsTransSize', 'transColor',
    'fsBgStyle', 'fsBgOpacity',
    'srcNormalBold', 'srcFsBold', 'transNormalBold', 'transFsBold',
    'aiEnabled', 'aiPanelExpanded', 'aiProvider', 'aiConnections',
    'aiRememberKey', 'aiFallback'
  ]);

  function getAllowedApiKeyFields(providers = globalThis.LasDoscasAI?.providers || {}) {
    const fields = new Set();
    Object.values(providers).forEach((preset) => {
      if (!preset?.keyField) return;
      fields.add(preset.keyField);
      fields.add(`${preset.keyField}BaseUrl`);
      fields.add(`x_${preset.keyField}`);
      fields.add(`x_${preset.keyField}BaseUrl`);
    });
    return fields;
  }

  function sanitizeAiConnections(raw, providers) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const clean = {};
    Object.entries(raw).forEach(([providerId, conn]) => {
      if (!Object.hasOwn(providers, providerId)) return;
      if (!conn || typeof conn !== 'object' || Array.isArray(conn)) return;
      const entry = {};
      if (typeof conn.baseUrl === 'string') entry.baseUrl = conn.baseUrl.trim();
      if (typeof conn.model === 'string') entry.model = conn.model.trim();
      if (typeof conn.jsonMode === 'boolean') entry.jsonMode = conn.jsonMode;
      if (typeof conn.rememberKey === 'boolean') entry.rememberKey = conn.rememberKey;
      if (Object.keys(entry).length > 0) clean[providerId] = entry;
    });
    return clean;
  }

  function sanitizePlatformSettings(source, providers) {
    if (!source || typeof source !== 'object' || Array.isArray(source)) return {};
    const out = {};
    for (const key of PLATFORM_KEYS) {
      if (!Object.hasOwn(source, key) || source[key] === undefined) continue;
      const val = source[key];
      if (key === 'aiConnections') {
        const cleanConns = sanitizeAiConnections(val, providers);
        if (cleanConns !== undefined) out.aiConnections = cleanConns;
      } else if (key === 'aiProvider') {
        if (typeof val === 'string' && Object.hasOwn(providers, val)) out.aiProvider = val;
      } else if (key === 'aiPanelExpanded') {
        if (val === null || typeof val === 'boolean') out.aiPanelExpanded = val;
      } else if (
        key === 'enabled' || key === 'showSrc' || key === 'showTrans' ||
        key === 'srcNormalBold' || key === 'srcFsBold' ||
        key === 'transNormalBold' || key === 'transFsBold' ||
        key === 'aiEnabled' || key === 'aiRememberKey' || key === 'aiFallback' ||
        key === 'learningToolsEnabled'
      ) {
        if (typeof val === 'boolean') out[key] = val;
      } else if (typeof val === 'string' || typeof val === 'number') {
        out[key] = String(val);
      }
    }
    return out;
  }

  function sanitizeSharedSettings(source) {
    if (!source || typeof source !== 'object' || Array.isArray(source)) return {};
    const out = {};
    if (source.uiLang === 'zh' || source.uiLang === 'en' || source.uiLang === 'es') {
      out.uiLang = source.uiLang;
    }
    if (source.popupTheme === 'light' || source.popupTheme === 'dark') {
      out.popupTheme = source.popupTheme;
    }
    return out;
  }

  function sanitizeApiKeyBucket(source, allowedFields) {
    if (!source || typeof source !== 'object' || Array.isArray(source)) return {};
    const out = {};
    for (const [k, v] of Object.entries(source)) {
      if (!allowedFields.has(k)) continue;
      if (typeof v !== 'string') continue;
      const trimmed = v.trim();
      if (trimmed) out[k] = trimmed;
    }
    return out;
  }

  function countActualKeys(bucket) {
    return Object.keys(bucket).filter((k) => !k.endsWith('BaseUrl')).length;
  }

  function buildExportPayload({
    localData = {},
    sessionData = {},
    providers = globalThis.LasDoscasAI?.providers || {},
    includeApiKeys = false,
    now = new Date()
  } = {}) {
    const shared = sanitizeSharedSettings(localData);
    const youtube = sanitizePlatformSettings(localData, providers);
    const x = sanitizePlatformSettings(localData.xSettings || {}, providers);

    const payload = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: now instanceof Date ? now.toISOString() : String(now),
      includesApiKeys: Boolean(includeApiKeys),
      shared,
      youtube,
      x
    };

    let exportedApiKeyCount = 0;
    if (includeApiKeys) {
      const allowedFields = getAllowedApiKeyFields(providers);
      const localKeys = sanitizeApiKeyBucket(localData, allowedFields);
      const sessionKeys = sanitizeApiKeyBucket(sessionData, allowedFields);
      payload.apiKeys = { local: localKeys, session: sessionKeys };
      exportedApiKeyCount = countActualKeys(localKeys) + countActualKeys(sessionKeys);
    }

    return { payload, exportedApiKeyCount };
  }

  function parseAndSanitizeImport(rawText, providers = globalThis.LasDoscasAI?.providers || {}) {
    if (typeof rawText !== 'string' || !rawText.trim()) {
      return { ok: false, errorCode: 'invalid_json' };
    }
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return { ok: false, errorCode: 'invalid_json' };
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, errorCode: 'invalid_format' };
    }
    if (parsed.format && parsed.format !== BACKUP_FORMAT) {
      return { ok: false, errorCode: 'invalid_format' };
    }

    const shared = sanitizeSharedSettings(parsed.shared || {});
    const youtube = sanitizePlatformSettings(parsed.youtube || {}, providers);
    const x = sanitizePlatformSettings(parsed.x || {}, providers);
    if (typeof parsed.shared?.learningToolsEnabled === 'boolean') {
      if (youtube.learningToolsEnabled === undefined) youtube.learningToolsEnabled = parsed.shared.learningToolsEnabled;
      if (x.learningToolsEnabled === undefined) x.learningToolsEnabled = parsed.shared.learningToolsEnabled;
    }

    const allowedFields = getAllowedApiKeyFields(providers);
    const apiKeysLocalPatch = sanitizeApiKeyBucket(parsed.apiKeys?.local || {}, allowedFields);
    const apiKeysSessionPatch = sanitizeApiKeyBucket(parsed.apiKeys?.session || {}, allowedFields);
    const importedApiKeyCount = countActualKeys(apiKeysLocalPatch) + countActualKeys(apiKeysSessionPatch);

    const hasShared = Object.keys(shared).length > 0;
    const hasYoutube = Object.keys(youtube).length > 0;
    const hasX = Object.keys(x).length > 0;

    if (!hasShared && !hasYoutube && !hasX && importedApiKeyCount === 0) {
      return { ok: false, errorCode: 'empty_config' };
    }

    return {
      ok: true,
      localPatch: { ...shared, ...youtube },
      xSettingsPatch: x,
      apiKeysLocalPatch,
      apiKeysSessionPatch,
      stats: { hasShared, hasYoutube, hasX, importedApiKeyCount }
    };
  }

  globalThis.LasDoscasBackup = Object.freeze({
    BACKUP_FORMAT,
    BACKUP_SCHEMA_VERSION,
    SHARED_KEYS,
    PLATFORM_KEYS,
    getAllowedApiKeyFields,
    buildExportPayload,
    parseAndSanitizeImport
  });
})();
