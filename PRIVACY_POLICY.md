# Privacy Policy for lasDoscas - Dual Subtitles for YouTube & X

Last updated: 2026-12-14

## 1. Overview

lasDoscas provides synchronized bilingual subtitles on YouTube and X (`x.com` / `twitter.com`). The extension does not operate an analytics, advertising, tracking, or developer-controlled data collection service.

## 2. Data Stored in the Browser

The extension uses Chrome's storage APIs to store:

- Subtitle display, language, appearance, per-platform subtitle extras, and other extension preferences, stored independently for YouTube and X (only UI language and light/dark theme are shared globally).
- Independent YouTube and X AI provider, API base URL, model, JSON mode, enablement, fallback, and rate-limit settings.
- Sanitized connection diagnostics (such as an HTTP status and provider error message), retained for the browser session when session storage is available.
- Source captions and translation results cached locally in browser storage (`chrome.storage.local`, for both YouTube and X) and in browser session storage (for background translation caching across Manifest V3 service worker restarts), keyed by video, caption track, language, and translation mode (standard vs. AI) to reduce repeated requests.
- User-provided AI API keys, stored independently per platform (YouTube and X) and per provider.

AI API keys are stored in browser session storage by default. A key is stored persistently in local browser storage only when the user enables the “Remember key” option for that provider on that platform. Users can remove a selected provider's key through the extension settings.

The Settings page also provides local JSON configuration export and import. Exported files exclude all API keys by default; API keys are included only when the user explicitly checks “Include API keys” before exporting. Imported files are parsed and sanitized locally in the browser and are never uploaded to any developer server.

Optional subtitle export (bilingual or source-only `.srt` / `.txt` files) is generated entirely locally in the browser from the active video's loaded caption track and translations, and is never uploaded to any external server.

This locally stored data is not sent to the extension developer.

## 3. Translation Services

When standard translation is needed—such as when a translated YouTube caption track is unavailable, or when translating soft subtitles on X—the extension may send caption text and the target language to the Google Translate service.

When the user explicitly enables optional AI enhancement for YouTube or X, the extension sends the caption text, up to three nearby captions used as translation context, the source and target languages, and, when required, the user's API key directly to the selected provider for that platform:

- Anthropic - Claude
- OpenAI - ChatGPT
- Google - Gemini
- SpaceXAI - Grok
- Meta - Muse
- Deepseek
- Bilibili - Index-Translate
- Alibaba - Qwen
- Xiaomi - Mimo
- Groq
- OpenRouter
- A user-configured compatible API endpoint

The settings page does not request or cache model directories or live prices. Official model, endpoint, API key and pricing links open documentation in a new tab when clicked; the extension does not attach the API key to these links.

The connection test sends two fixed example subtitles and their context to the configured endpoint and verifies the returned translation IDs. A provider may charge for this request.

The official Bilibili - Index-Translate public API currently accepts requests without an API key. If you supply a key, the extension uses it only for the configured API base URL. Keys authenticate requests with the selected provider and are bound to that address. The extension does not follow redirects for AI requests.

To minimize install-time permissions, AI provider API origins (both built-in providers and custom endpoints) are not required upfront in `host_permissions`. Instead, the extension requests access only to the specific endpoint origin via `optional_host_permissions` when the user tests or applies that provider's configuration. Unselected domains are never granted automatically.

If you configure the official Index-Translate local proxy, the extension requests access to the loopback host when you test or apply the profile. Subtitle requests go to the proxy running on your device, which forwards them to Bilibili.

When OpenRouter is selected, submitted data may also be processed by the underlying model provider used by OpenRouter. Translation and AI providers may process or retain request data according to their own terms and privacy policies.

## 4. YouTube and X Access

The extension accesses YouTube video pages to identify available caption tracks (including detecting when a same-language manual track is available alongside an auto-generated track), download caption data, synchronize subtitles with video playback, and display the bilingual subtitle interface. When the user clicks a one-click prompt button in the subtitle bar, the extension switches YouTube's active caption track or turns on YouTube's CC button on the user's behalf.

On X (`x.com` / `twitter.com`), the extension inspects video playback metadata and accesses X's media subtitle host (`video.twimg.com`) to detect and retrieve available WebVTT or HLS soft subtitle tracks, synchronize subtitles with video playback, and render the bilingual subtitle interface and in-player controls.

The extension does not send the user's YouTube or X account information or browsing history to the extension developer.

## 5. Data Sharing and Sale

The extension does not sell user data and does not use user data for advertising, profiling, credit decisions, or purposes unrelated to subtitle translation. Caption text and authentication credentials are shared only with the translation or AI provider required to perform a user-requested translation.

## 6. Changes to This Privacy Policy

This policy may be updated when the extension's features or data practices change. The latest version will be published on this page.

## 7. Contact

Questions about this privacy policy can be submitted through the project's GitHub Issues page.
