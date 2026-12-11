// Local help and official documentation links. No model-directory requests.
const aiHelpStrings = {
  zh: {
    aiGetKey: '获取 API Key ↗', aiQueryModels: '查询模型 ID ↗', aiOfficialPricing: '查看价格 ↗',
    aiQueryBaseUrl: '查询 Base URL ↗', aiCustomBaseUrlHelp: '自定义或第三方接口的地址请向接口提供方查询，官方文档中的地址可能不适用。',
    aiApplied: '设置已应用，AI 翻译已开启', aiTestSuccess: '连接成功，字幕批量格式验证通过；点击“应用设置”保存并启用 AI',
    aiStopUsing: '停止使用', aiPanelToggleLabel: '展开或收起 AI 设置', aiStopped: 'AI 翻译已停止，可继续编辑设置',
    aiDraftChanged: '配置已更改，请测试连接并应用设置', aiInvalidModel: '请填写有效的模型 ID',
    aiResetConnection: '恢复默认配置', aiJsonMode: 'JSON 输出', aiBaseUrlLabel: 'Base URL', aiCostLabel: '费用',
    aiHelpLabel: '说明：', aiExamples: '示例：',
    aiModelHelp: '填写 API 模型 ID，需与服务商文档中的标识完全一致。选择服务商后会预填默认值，也可修改。示例不保证账户权限、额度或持续可用性。',
    aiCustomModelHelp: '向接口提供方查询支持的文本翻译模型 ID。模型名称和 ID 可能不同，请填写提供方指定的完整 ID。',
    aiKeyHelp: (typeof IS_X_PLATFORM !== 'undefined' && IS_X_PLATFORM) ? '使用当前接口对应的 API Key。聊天产品会员通常不包含 API 额度。Key 仅发送到你配置的接口，不会发送给 X 或扩展开发者。' : '使用当前接口对应的 API Key。聊天产品会员通常不包含 API 额度。Key 仅发送到你配置的接口，不会发送给 YouTube 或扩展开发者。',
    aiStorageHelp: '默认仅在当前浏览器会话保存 Key。勾选后会保存在此设备，关闭浏览器后仍保留；可用“清除”删除。',
    aiJsonHelp: '要求兼容接口返回 JSON，帮助字幕逐条对应。接口不支持时可关闭，扩展仍会校验字幕 ID。',
    aiJsonGeminiHelp: 'Gemini 的字幕请求已自动使用结构化 JSON 输出，无需单独设置，因此此开关不可更改。',
    aiJsonAnthropicHelp: 'Claude 使用原生 Messages 接口，不使用此 JSON 模式开关。扩展会通过提示要求输出 JSON，并校验字幕 ID。',
    aiCostHelp: '费用取决于模型、地域、账户和配额。有免费额度不代表当前账户免费，付费账户仍可能计费。请查看官方价格；实际费用以服务商账单为准。扩展不估算费用或提供硬预算上限。',
    aiCustomCostHelp: '费用由接口提供方决定，请向其查询价格和额度。扩展无法确认是否免费，也不提供硬预算上限。',
    aiTestHelp: '测试会向当前接口发送两条示例字幕，可能产生少量费用。测试不保存草稿，也不改变 AI 开关状态。应用设置会保存配置并启用 AI；停止使用会停止 AI 翻译，保留配置供继续编辑。标题旁开关仅展开或收起设置。失败时不会自动切换到其他模型。',
    aiCostFreeTier: '有免费额度，受账户和配额限制',
    aiCostFreePublic: '官方公开免费 API，额度以官方为准',
    aiFreePublicHelp: 'Index-Translate 提供免 Key 的公开免费 API。服务可用性和调用额度以官方说明为准。',
    aiIndexTranslateBaseHelp: '遇到 HTTP 412 时，请启动官方本地代理，将 Base URL 设为 http://127.0.0.1:8080/v1，再测试连接。',
    aiIndexTranslateBridgeKeyHelp: '官方本地代理可免 Key 使用。代理会把字幕请求转发给 Bilibili。',
    aiFreePublicTestHelp: '连接测试会向官方免费 API 发送两条示例字幕；调用额度和可用性以官方说明为准。测试不保存草稿，也不改变 AI 开关状态。',
    aiCostPaid: 'API 调用可能产生费用', aiCostUnknown: '费用由接口提供方决定',
    aiGeminiLegacy: '此 Gemini 2.5 型号可能限制账户访问。若连接失败，可查询模型 ID，或恢复默认配置后重新测试。'
  },
  en: {
    aiGetKey: 'Get API key ↗', aiQueryModels: 'Find model IDs ↗', aiOfficialPricing: 'View pricing ↗',
    aiQueryBaseUrl: 'Find Base URL ↗', aiCustomBaseUrlHelp: 'Ask your endpoint provider for a custom or third-party API URL. Official provider URLs may not apply.',
    aiApplied: 'Settings applied; AI translation is enabled', aiTestSuccess: 'Connected; subtitle batch format verified. Click Apply settings to save and enable AI.',
    aiStopUsing: 'Stop using', aiPanelToggleLabel: 'Expand or collapse AI settings', aiStopped: 'AI translation stopped. Settings can still be edited.',
    aiDraftChanged: 'Configuration changed. Test and apply the settings.', aiInvalidModel: 'Enter a valid model ID',
    aiResetConnection: 'Restore defaults', aiJsonMode: 'JSON output', aiBaseUrlLabel: 'Base URL', aiCostLabel: 'Cost',
    aiHelpLabel: 'Help: ', aiExamples: 'Examples: ',
    aiModelHelp: 'Enter the exact API model ID from the provider documentation. A default is filled when you select a provider and can be edited. Examples do not guarantee account access, quota or continued availability.',
    aiCustomModelHelp: 'Ask your endpoint provider for a text translation model ID. Display names may differ from IDs; enter the complete ID specified by your provider.',
    aiKeyHelp: (typeof IS_X_PLATFORM !== 'undefined' && IS_X_PLATFORM) ? 'Use an API key for this endpoint. Chat subscriptions usually do not include API credits. Keys go only to your configured API, never to X or the extension developer.' : 'Use an API key for this endpoint. Chat subscriptions usually do not include API credits. Keys go only to your configured API, never to YouTube or the extension developer.',
    aiStorageHelp: 'Keys stay in this browser session by default. Enabling this option keeps the key on this device after closing the browser. Use Clear to remove it.',
    aiJsonHelp: 'Ask compatible APIs for JSON to keep subtitle IDs aligned. Turn this off if unsupported; subtitle IDs are still validated.',
    aiJsonGeminiHelp: 'Gemini subtitle requests use structured JSON output automatically. This option cannot be changed separately.',
    aiJsonAnthropicHelp: 'Claude uses the native Messages API, without this JSON-mode switch. The prompt requests JSON and subtitle IDs are validated.',
    aiCostHelp: 'Billing depends on model, region, account and quota. A free tier does not guarantee free use; paid accounts may be billed. Check official pricing. Provider billing is authoritative. The extension does not estimate spending or enforce a hard budget.',
    aiCustomCostHelp: 'Pricing is determined by your endpoint provider. Ask about prices and quotas. The extension cannot establish free use or enforce a hard budget.',
    aiTestHelp: 'Testing sends two sample subtitles to this endpoint and may incur a small charge. It does not save the draft or change the AI switch. Apply settings saves the configuration and enables AI. Stop using stops AI translation and keeps settings editable. The heading switch only expands or collapses settings. Failed requests never switch models automatically.',
    aiCostFreeTier: 'Free tier available; account and quota limits apply',
    aiCostFreePublic: 'Free official public API; availability is set by Bilibili',
    aiFreePublicHelp: 'Index-Translate offers a public API without an API key. Availability and usage limits are determined by the official service.',
    aiIndexTranslateBaseHelp: 'If the direct connection returns HTTP 412, start the official local proxy, set the Base URL to http://127.0.0.1:8080/v1, and test again.',
    aiIndexTranslateBridgeKeyHelp: 'The official local proxy works without a key and forwards subtitle requests to Bilibili.',
    aiFreePublicTestHelp: 'The connection test sends two sample subtitles to the official free API. Availability and usage limits are determined by the official service. The test does not save the draft or change the AI switch.',
    aiCostPaid: 'API calls may incur charges', aiCostUnknown: 'Pricing set by your endpoint provider',
    aiGeminiLegacy: 'Access to this Gemini 2.5 model may be restricted. If testing fails, check model IDs or restore defaults and test again.'
  },
  es: {
    aiGetKey: 'Obtener clave API ↗', aiQueryModels: 'Consultar ID ↗', aiOfficialPricing: 'Ver precios ↗',
    aiQueryBaseUrl: 'Consultar Base URL ↗', aiCustomBaseUrlHelp: 'Consulta con tu proveedor la URL de una API personalizada o de terceros. La dirección oficial puede no ser válida.',
    aiApplied: 'Ajustes aplicados; traducción con IA activada', aiTestSuccess: 'Conectado; formato de subtítulos validado. Pulsa Aplicar ajustes para guardar y activar la IA.',
    aiStopUsing: 'Dejar de usar', aiPanelToggleLabel: 'Abrir o cerrar los ajustes de IA', aiStopped: 'Traducción con IA detenida. Puedes seguir editando los ajustes.',
    aiDraftChanged: 'Configuración modificada. Prueba y aplica los ajustes.', aiInvalidModel: 'Introduce un ID de modelo válido',
    aiResetConnection: 'Restaurar valores', aiJsonMode: 'Salida JSON', aiBaseUrlLabel: 'Base URL', aiCostLabel: 'Coste',
    aiHelpLabel: 'Ayuda: ', aiExamples: 'Ejemplos: ',
    aiModelHelp: 'Introduce el ID exacto de la documentación de la API. Al elegir proveedor se rellena un valor que puedes editar. Los ejemplos no garantizan permisos, cuota ni disponibilidad futura.',
    aiCustomModelHelp: 'Consulta con tu proveedor el ID de un modelo de traducción de texto. El nombre puede diferir del ID; introduce el ID completo indicado por el proveedor.',
    aiKeyHelp: (typeof IS_X_PLATFORM !== 'undefined' && IS_X_PLATFORM) ? 'Usa una clave API de este servicio. Las suscripciones de chat normalmente no incluyen crédito API. La clave solo se envía a la API configurada, nunca a X ni al desarrollador de la extensión.' : 'Usa una clave API de este servicio. Las suscripciones de chat normalmente no incluyen crédito API. La clave solo se envía a la API configurada, nunca a YouTube ni al desarrollador de la extensión.',
    aiStorageHelp: 'La clave se guarda en la sesión por defecto. Esta opción la conserva en el dispositivo después de cerrar el navegador. Usa Borrar para eliminarla.',
    aiJsonHelp: 'Solicita JSON para mantener la correspondencia entre subtítulos. Desactívalo si no es compatible; se siguen validando los ID.',
    aiJsonGeminiHelp: 'Las solicitudes Gemini usan salida JSON estructurada automáticamente. Esta opción no se puede cambiar por separado.',
    aiJsonAnthropicHelp: 'Claude usa Messages de forma nativa, sin este interruptor JSON. El prompt solicita JSON y se validan los ID de subtítulos.',
    aiCostHelp: 'El coste depende del modelo, región, cuenta y cuota. Una cuota gratuita no garantiza uso gratuito; las cuentas de pago pueden generar cargos. Consulta los precios oficiales. Prevalece la factura del proveedor. La extensión no estima gastos ni impone un presupuesto estricto.',
    aiCustomCostHelp: 'El proveedor del servicio determina los precios. Consulta sus precios y cuotas. La extensión no puede garantizar uso gratuito ni imponer un presupuesto estricto.',
    aiTestHelp: 'La prueba envía dos subtítulos de ejemplo y puede generar un pequeño cargo. No guarda el borrador ni cambia el interruptor de IA. Aplicar ajustes guarda y activa la IA. Dejar de usar detiene la traducción y conserva los ajustes para editarlos. El interruptor del título solo abre o cierra los ajustes. Los errores no cambian el modelo automáticamente.',
    aiCostFreeTier: 'Cuota gratuita sujeta a cuenta y límites',
    aiCostFreePublic: 'API pública oficial gratuita; Bilibili determina su disponibilidad',
    aiFreePublicHelp: 'Index-Translate ofrece una API pública sin clave. La disponibilidad y los límites dependen del servicio oficial.',
    aiIndexTranslateBaseHelp: 'Si la conexión directa devuelve HTTP 412, inicia el proxy local oficial, usa http://127.0.0.1:8080/v1 como Base URL y vuelve a probar.',
    aiIndexTranslateBridgeKeyHelp: 'El proxy local oficial funciona sin clave y reenvía las solicitudes de subtítulos a Bilibili.',
    aiFreePublicTestHelp: 'La prueba envía dos subtítulos de ejemplo a la API oficial gratuita. La disponibilidad y los límites dependen del servicio oficial. No guarda el borrador ni cambia el interruptor de IA.',
    aiCostPaid: 'Las llamadas API pueden generar cargos', aiCostUnknown: 'Precios determinados por tu proveedor',
    aiGeminiLegacy: 'El acceso a este modelo Gemini 2.5 puede estar restringido. Si la prueba falla, consulta los ID o restaura los valores y vuelve a probar.'
  }
};
Object.entries(aiHelpStrings).forEach(([lang, strings]) => Object.assign(i18nDict[lang], strings));

let aiHelpAnchor = null;
let aiHelpPinned = false;

function aiHelpText(kind) {
  const dict = i18nDict[currentUiLang] || i18nDict.en;
  const preset = LasDoscasAI.providers[aiSettings.aiProvider];
  const provider = aiSettings.aiProvider;
  const baseUrl = document.getElementById('aiBaseUrl').value;
  if (kind === 'model') return preset.examples.length
    ? `${dict.aiModelHelp}\n${dict.aiExamples}${preset.examples.join(' / ')}` : dict.aiCustomModelHelp;
  if (kind === 'key' && !LasDoscasAI.requiresApiKey(provider, baseUrl)) {
    return LasDoscasAI.isOfficial(provider, baseUrl) ? dict.aiNoKeyRequired : dict.aiIndexTranslateBridgeKeyHelp;
  }
  if (kind === 'base' && provider === 'bilibiliindextranslate') return dict.aiIndexTranslateBaseHelp;
  if (kind === 'base') return [dict.aiBaseUrlHint, provider === 'qwen' ? dict.aiRegionHint : '',
    !LasDoscasAI.isOfficial(provider, baseUrl) ? dict.aiCustomBaseUrlHelp : ''].filter(Boolean).join('\n');
  if (kind === 'json') return dict[preset.protocol === 'gemini' ? 'aiJsonGeminiHelp' : preset.protocol === 'anthropic' ? 'aiJsonAnthropicHelp' : 'aiJsonHelp'];
  const official = LasDoscasAI.isOfficial(provider, baseUrl);
  if (kind === 'cost' && official && provider === 'bilibiliindextranslate') return dict.aiFreePublicHelp;
  if (kind === 'test' && official && provider === 'bilibiliindextranslate') return dict.aiFreePublicTestHelp;
  return dict[{ key: 'aiKeyHelp', storage: 'aiStorageHelp', json: 'aiJsonHelp',
    cost: official ? 'aiCostHelp' : 'aiCustomCostHelp', test: 'aiTestHelp' }[kind]] || '';
}

function renderAiConnectionHelp() {
  const dict = i18nDict[currentUiLang] || i18nDict.en;
  const provider = aiSettings.aiProvider;
  const preset = LasDoscasAI.providers[provider];
  const base = document.getElementById('aiBaseUrl').value;
  const official = LasDoscasAI.isOfficial(provider, base);
  const model = document.getElementById('aiModel').value.trim();
  for (const [id, url] of [['aiModelsLink', preset.modelsUrl], ['aiBaseUrlLink', preset.baseUrlDocsUrl], ['aiPricingLink', preset.pricingUrl], ['aiGetKey', preset.keyUrl]]) {
    const link = document.getElementById(id);
    // Documentation remains available when editing an endpoint or using a proxy.
    const documentation = id === 'aiModelsLink' || id === 'aiBaseUrlLink';
    link.hidden = !url || (!documentation && !official);
    link.href = url || '';
  }
  const freeTier = official && ((provider === 'gemini' && model === 'gemini-3.5-flash-lite') ||
    (provider === 'groq' && /^openai\/gpt-oss-(?:120b|20b)$/.test(model)));
  const freePublicApi = official && provider === 'bilibiliindextranslate';
  document.getElementById('aiCostBadge').textContent = freePublicApi
    ? dict.aiCostFreePublic
    : !official ? dict.aiCostUnknown : freeTier ? dict.aiCostFreeTier : dict.aiCostPaid;
  const warning = document.getElementById('aiModelWarning');
  warning.hidden = !(official && provider === 'gemini' && /^gemini-2\.5-/.test(model));
  warning.textContent = warning.hidden ? '' : dict.aiGeminiLegacy;
  document.querySelectorAll('.ai-help').forEach(button => {
    button.setAttribute('aria-label', dict.aiHelpLabel + (dict[button.dataset.helpLabel] || button.dataset.helpLabel));
  });
  if (aiHelpAnchor) showAiHelp(aiHelpAnchor);
}

function hideAiHelp() {
  document.getElementById('aiHelpTooltip').hidden = true;
  aiHelpAnchor?.removeAttribute('aria-describedby');
  aiHelpAnchor = null;
  aiHelpPinned = false;
}

function showAiHelp(anchor) {
  const tip = document.getElementById('aiHelpTooltip');
  if (aiHelpAnchor !== anchor) aiHelpAnchor?.removeAttribute('aria-describedby');
  aiHelpAnchor = anchor;
  tip.textContent = aiHelpText(anchor.dataset.help);
  anchor.setAttribute('aria-describedby', tip.id);
  tip.hidden = false;
  const rect = anchor.getBoundingClientRect();
  const height = tip.getBoundingClientRect().height;
  const width = tip.getBoundingClientRect().width;
  tip.style.left = `${Math.max(8, Math.min(rect.left - 12, window.innerWidth - width - 8))}px`;
  tip.style.top = `${Math.max(8, rect.bottom + height + 12 <= window.innerHeight ? rect.bottom + 6 : rect.top - height - 6)}px`;
}

function bindAiHelpEvents() {
  document.querySelectorAll('.ai-help').forEach(button => {
    button.addEventListener('mouseenter', () => { if (!aiHelpPinned) showAiHelp(button); });
    button.addEventListener('mouseleave', event => {
      if (!aiHelpPinned && document.activeElement !== button &&
          !event.relatedTarget?.closest('#aiHelpTooltip')) hideAiHelp();
    });
    button.addEventListener('focus', () => { aiHelpPinned = false; showAiHelp(button); });
    button.addEventListener('blur', hideAiHelp);
    button.addEventListener('click', () => {
      if (aiHelpPinned && aiHelpAnchor === button) hideAiHelp();
      else { aiHelpPinned = true; showAiHelp(button); }
    });
  });
  document.getElementById('aiHelpTooltip').addEventListener('mouseleave', () => {
    if (!aiHelpPinned && document.activeElement !== aiHelpAnchor) hideAiHelp();
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hideAiHelp(); });
  document.addEventListener('pointerdown', event => {
    if (aiHelpAnchor && !event.target.closest('.ai-help, #aiHelpTooltip')) hideAiHelp();
  });
  document.getElementById('settingsScrollArea').addEventListener('scroll', hideAiHelp);
  window.addEventListener('resize', hideAiHelp);
}
