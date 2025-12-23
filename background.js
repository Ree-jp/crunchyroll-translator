// background.js

// 設定を取得
async function getSettings() {
  const result = await chrome.storage.local.get([
    'translationMode', 'realtimeApiType', 'preloadApiType',
    'apiType', 'apiKey', 'gasUrl', 'gasTimeout', 'fallbackToGoogle', 'localAvailable', 'azureApiKey', 'azureRegion'
  ]);
  return {
    // 新しい設定項目
    translationMode: result.translationMode || 'realtime',
    realtimeApiType: result.realtimeApiType || result.apiType || 'gas',
    preloadApiType: result.preloadApiType || result.apiType || 'gas',
    
    // 既存の設定項目（下位互換性のため保持）
    apiType: result.apiType || result.realtimeApiType || 'gas',
    apiKey: result.apiKey || '',
    gasUrl: result.gasUrl || '',
    gasTimeout: result.gasTimeout || 8000,
    fallbackToGoogle: result.fallbackToGoogle !== undefined ? result.fallbackToGoogle : true,
    localAvailable: result.localAvailable !== undefined ? result.localAvailable : false,
    azureApiKey: result.azureApiKey || '',
    azureRegion: result.azureRegion || 'global'
  };
}

// 文字数統計を取得
async function getCharacterStats() {
  const result = await chrome.storage.local.get([
    'totalCharacters', 'sessionCharacters',
    'gasTotal', 'gasSession', 
    'googleTotal', 'googleSession',
    'localTotal', 'localSession',
    'azureTotal', 'azureSession'
  ]);
  return {
    // 従来の統計（下位互換性のため保持）
    total: result.totalCharacters || 0,
    session: result.sessionCharacters || 0,
    // API別統計
    gas: {
      total: result.gasTotal || 0,
      session: result.gasSession || 0
    },
    google: {
      total: result.googleTotal || 0,
      session: result.googleSession || 0
    },
    local: {
      total: result.localTotal || 0,
      session: result.localSession || 0
    },
    azure: {
      total: result.azureTotal || 0,
      session: result.azureSession || 0
    }
  };
}

// 文字数統計を更新（API別）
async function updateCharacterStats(characterCount, apiType) {
  const stats = await getCharacterStats();
  
  const updates = {
    // 全体統計も更新（下位互換性）
    totalCharacters: stats.total + characterCount,
    sessionCharacters: stats.session + characterCount
  };
  
  if (apiType === 'gas') {
    updates.gasTotal = stats.gas.total + characterCount;
    updates.gasSession = stats.gas.session + characterCount;
  } else if (apiType === 'local') {
    updates.localTotal = stats.local.total + characterCount;
    updates.localSession = stats.local.session + characterCount;
  } else if (apiType === 'azure') {
    updates.azureTotal = stats.azure.total + characterCount;
    updates.azureSession = stats.azure.session + characterCount;
  } else {
    updates.googleTotal = stats.google.total + characterCount;
    updates.googleSession = stats.google.session + characterCount;
  }
  
  await chrome.storage.local.set(updates);
}

// セッション統計をリセット
async function resetSessionStats() {
  await chrome.storage.local.set({ 
    sessionCharacters: 0,
    gasSession: 0,
    googleSession: 0,
    localSession: 0,
    azureSession: 0
  });
}

// Google Apps Script で翻訳（タイムアウト付き）
async function translateWithGAS(text, gasUrl, timeout = 8000) {
  const url = `${gasUrl}?text=${encodeURIComponent(text)}&source=en&target=ja`;
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Crunchyroll-Translator/1.0'
      }
    });
    
    clearTimeout(timeoutId);
    
    if (!response.ok) {
      throw new Error(`GAS API error: ${response.status} ${response.statusText}`);
    }
    
    const result = await response.text();
    if (!result || result.trim() === '') {
      throw new Error('GAS returned empty response');
    }
    
    return result.trim();
  } catch (error) {
    clearTimeout(timeoutId);
    if (error.name === 'AbortError') {
      throw new Error(`GAS timeout after ${timeout}ms`);
    }
    throw error;
  }
}

// Chrome Translator API でローカル翻訳（コンテンツスクリプトに委譲）
async function translateWithLocalAPI(text, tabId) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, {
      type: "localTranslate",
      text: text
    });
    
    if (response && response.translation) {
      return response.translation;
    } else if (response && response.error) {
      throw new Error(response.error);
    } else {
      throw new Error("ローカル翻訳の応答が無効です");
    }
  } catch (error) {
    throw new Error(`ローカル翻訳エラー: ${error.message}`);
  }
}

// Azure Translation API で翻訳
async function translateWithAzureAPI(text, apiKey, region = 'global') {
  const url = 'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=en&to=ja';
  
  const headers = {
    'Content-Type': 'application/json',
    'Ocp-Apim-Subscription-Key': apiKey
  };
  
  // リージョンが指定されている場合（globalでない場合）
  if (region && region !== 'global') {
    headers['Ocp-Apim-Subscription-Region'] = region;
  }
  
  const texts = Array.isArray(text) ? text : [text];
  const body = JSON.stringify(texts.map(value => ({ 'Text': value })));
  
  const response = await fetch(url, {
    method: 'POST',
    headers: headers,
    body: body
  });
  
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Azure Translation API error: ${response.status} ${response.statusText} - ${errorText}`);
  }
  
  const data = await response.json();
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('Azure Translation API: 翻訳結果が見つかりません');
  }
  const results = data.map(item => item?.translations?.[0]?.text).filter(Boolean);
  if (results.length === 0) {
    throw new Error('Azure Translation API: 翻訳結果が見つかりません');
  }
  return Array.isArray(text) ? results : results[0];
}

// Google Cloud Translation API で翻訳
async function translateWithGoogleAPI(text, apiKey) {
  const texts = Array.isArray(text) ? text : [text];
  const response = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${apiKey}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      q: texts,
      source: "en",
      target: "ja",
      format: "text",
    }),
  });
  
  const data = await response.json();
  if (data.data && data.data.translations && data.data.translations.length > 0) {
    const translations = data.data.translations.map(item => item.translatedText).filter(Boolean);
    return Array.isArray(text) ? translations : translations[0];
  }
  throw new Error("翻訳エラー: " + (data.error ? data.error.message : "不明"));
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === "translate") {
    const text = request.text;
    const characterCount = text.length;
    const tabId = sender.tab?.id;

    getSettings().then(async settings => {
      await ensureCacheLoaded();
      // まず事前翻訳されたキャッシュをチェック
      const preTranslated = getPreTranslatedSubtitle(text);
      if (preTranslated) {
        console.log("✅ Using pre-translated subtitle:", text.substring(0, 50) + "...");
        sendResponse({ translation: preTranslated, cached: true });
        // 統計は更新しない（事前翻訳時に既にカウント済み）
        return;
      }
      
      // ハイブリッドモードの場合、事前翻訳が利用できない旨を通知
      if (settings.translationMode === 'hybrid') {
        console.log("🔀 Hybrid mode: Pre-translation not available, falling back to realtime");
        
        // コンテンツスクリプトに通知
        sendToTopFrame(tabId, {
          type: "hybridFallback",
          message: "事前翻訳が利用できないため、リアルタイム翻訳を使用します"
        });
      }

      try {
        let translation;
        let usedApi = settings.realtimeApiType; // リアルタイム翻訳APIを使用
        
        if (settings.realtimeApiType === 'local') {
          if (!tabId) {
            throw new Error("ローカル翻訳にはタブIDが必要です");
          }
          
          try {
            // ローカル翻訳を試行
            translation = await translateWithLocalAPI(text, tabId);
          } catch (localError) {
            console.warn("Local translation failed:", localError.message);
            
            // ローカル翻訳が利用できないことを記録
            await chrome.storage.local.set({ localAvailable: false });
            
            // 自動フォールバック - GAS URLがある場合はGASを優先
            if (settings.gasUrl) {
              try {
                console.log("Falling back to Google Apps Script...");
                translation = await translateWithGAS(text, settings.gasUrl, settings.gasTimeout);
                usedApi = 'gas';
              } catch (gasError) {
                console.warn("GAS fallback also failed:", gasError.message);
                
                // GASも失敗した場合、Google APIキーがあれば使用
                if (settings.apiKey) {
                  console.log("Falling back to Google Cloud API...");
                  translation = await translateWithGoogleAPI(text, settings.apiKey);
                  usedApi = 'google';
                } else {
                  throw new Error("ローカル翻訳が利用できません。Google Apps Script URLまたはGoogle Cloud APIキーを設定してください。");
                }
              }
            } else if (settings.apiKey) {
              console.log("Falling back to Google Cloud API...");
              translation = await translateWithGoogleAPI(text, settings.apiKey);
              usedApi = 'google';
            } else {
              throw new Error("ローカル翻訳が利用できません。Google Apps Script URLまたはGoogle Cloud APIキーを設定してください。");
            }
          }
        } else if (settings.realtimeApiType === 'gas') {
          if (!settings.gasUrl) {
            throw new Error("Google Apps Script URLが設定されていません");
          }
          
          try {
            // GASで翻訳を試行
            translation = await translateWithGAS(text, settings.gasUrl, settings.gasTimeout);
          } catch (gasError) {
            console.warn("GAS translation failed:", gasError.message);
            
            // フォールバックが有効でGoogle APIキーがある場合はフォールバック
            if (settings.fallbackToGoogle && settings.apiKey) {
              console.log("Falling back to Google Cloud API...");
              translation = await translateWithGoogleAPI(text, settings.apiKey);
              usedApi = 'google'; // 統計上はGoogle APIとして記録
            } else {
              throw gasError; // フォールバックなしまたはキーなしの場合はエラーを再スロー
            }
          }
        } else if (settings.realtimeApiType === 'azure') {
          if (!settings.azureApiKey) {
            throw new Error("Azure Translation APIキーが設定されていません");
          }
          translation = await translateWithAzureAPI(text, settings.azureApiKey, settings.azureRegion);
        } else {
          if (!settings.apiKey) {
            throw new Error("Google Cloud APIキーが設定されていません");
          }
          translation = await translateWithGoogleAPI(text, settings.apiKey);
        }
        
        await updateCharacterStats(characterCount, usedApi);
        sendResponse({ translation: translation });
        
      } catch (error) {
        console.error("Translation error:", error);
        sendResponse({ error: error.message });
      }
    });

    return true;
  } else if (request.type === "getStats") {
    getCharacterStats().then(stats => {
      sendResponse(stats);
    });
    return true;
  } else if (request.type === "resetSession") {
    resetSessionStats().then(() => {
      sendResponse({ success: true });
    });
    return true;
  } else if (request.type === "getSettings") {
    getSettings().then(settings => {
      sendResponse(settings);
    });
    return true;
  } else if (request.type === "saveSettings") {
    chrome.storage.local.set({
      // 新しい設定項目
      translationMode: request.settings.translationMode,
      realtimeApiType: request.settings.realtimeApiType,
      preloadApiType: request.settings.preloadApiType,
      
      // 既存の設定項目（下位互換性のため保持）
      apiType: request.settings.apiType,
      apiKey: request.settings.apiKey,
      gasUrl: request.settings.gasUrl,
      gasTimeout: request.settings.gasTimeout,
      fallbackToGoogle: request.settings.fallbackToGoogle,
      azureApiKey: request.settings.azureApiKey,
      azureRegion: request.settings.azureRegion
    }).then(() => {
      sendResponse({ success: true });
    });
    return true;
  } else if (request.type === "checkLocalTranslation") {
    // ローカル翻訳の可用性をチェック
    checkLocalTranslationAvailability().then(available => {
      sendResponse({ available: available });
    }).catch(error => {
      console.error("Error checking local translation:", error);
      sendResponse({ available: false, error: error.message });
    });
    return true;
  } else if (request.type === "detectSubtitleUrl") {
    // コンテンツスクリプトから字幕URLが通知された
    handleSubtitleUrlDetection(request.url, sender.tab?.id, request).then(result => {
      sendResponse(result);
    });
    return true;
  } else if (request.type === "getPretranslationCache") {
    ensureCacheLoaded().then(() => {
      const entries = [];
      translationCache.forEach((translations, url) => {
        const meta = cacheMeta.get(url);
        const updatedAt = typeof meta === 'number' ? meta : meta?.updatedAt;
        const seriesTitle = typeof meta === 'object' && meta?.seriesTitle ? meta.seriesTitle : '';
        const episodeTitle = typeof meta === 'object' && meta?.episodeTitle ? meta.episodeTitle : '';
        entries.push({
          url,
          count: translations.size,
          updatedAt: updatedAt || null,
          seriesTitle,
          episodeTitle
        });
      });
      sendResponse({ entries });
    });
    return true;
  } else if (request.type === "clearPretranslationCache") {
    clearPersistedCache().then(() => {
      sendResponse({ success: true });
    });
    return true;
  } else if (request.type === "removePretranslationCache") {
    const url = request.url;
    removePersistedCache(url).then(() => {
      sendResponse({ success: true });
    });
    return true;
  }
});

// ローカル翻訳の可用性をチェック
async function checkLocalTranslationAvailability() {
  try {
    // アクティブなタブを取得
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs.length === 0) {
      return false;
    }
    
    const tabId = tabs[0].id;
    
    // テスト用の短いテキストで翻訳を試行
    const response = await chrome.tabs.sendMessage(tabId, {
      type: "testLocalTranslation"
    });
    
    if (response && response.available !== undefined) {
      // 結果を保存
      await chrome.storage.local.set({ localAvailable: response.available });
      return response.available;
    }
    
    return false;
  } catch (error) {
    console.error("Failed to check local translation:", error);
    await chrome.storage.local.set({ localAvailable: false });
    return false;
  }
}

// 字幕ファイルキャッシュ
const subtitleCache = new Map();
const translationCache = new Map();
const inFlightSubtitleUrls = new Set();
const translationTextCache = new Map();
const cacheMeta = new Map();
const translationLooseCache = new Map();
const translationLooseAmbiguous = new Set();
const BATCH_MARKER_PREFIX = "[[CR_";
const GAS_BATCH_MARKER = "@@@CRB";
const MAX_BATCH_CHARS = 8000;
const CACHE_STORAGE_KEY = 'pretranslatedCache';
let cacheLoadPromise = null;

function isSubtitleFileUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const lowerUrl = url.toLowerCase();
  return (
    lowerUrl.includes('.vtt') ||
    lowerUrl.includes('.srt') ||
    lowerUrl.includes('.ass') ||
    lowerUrl.includes('.ssa')
  );
}

function sendToTopFrame(tabId, message) {
  if (!tabId) return;
  chrome.tabs.sendMessage(tabId, message, { frameId: 0 }, () => {
    if (chrome.runtime.lastError) {
      // ignore
    }
  });
}

async function fetchEpisodeMeta(tabId) {
  if (!tabId) return { seriesTitle: '', episodeTitle: '' };
  try {
    const response = await chrome.tabs.sendMessage(tabId, { type: "getEpisodeMeta" }, { frameId: 0 });
    if (response && (response.seriesTitle || response.episodeTitle)) {
      return response;
    }
  } catch (error) {
    // ignore
  }
  return { seriesTitle: '', episodeTitle: '' };
}

function normalizeSubtitleUrl(url) {
  if (!url || typeof url !== 'string') return url;
  const hashIndex = url.indexOf('#');
  const queryIndex = url.indexOf('?');
  let endIndex = url.length;
  if (hashIndex >= 0) endIndex = Math.min(endIndex, hashIndex);
  if (queryIndex >= 0) endIndex = Math.min(endIndex, queryIndex);
  return url.slice(0, endIndex);
}

function normalizeSubtitleText(text) {
  if (!text || typeof text !== 'string') return '';
  return text.replace(/\s+/g, ' ').trim();
}

function normalizeSubtitleTextLoose(text) {
  const normalized = normalizeSubtitleText(text).toLowerCase();
  return normalized.replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
}

function addLooseCacheEntry(text, translation) {
  const key = normalizeSubtitleTextLoose(text);
  if (!key) return;
  if (translationLooseAmbiguous.has(key)) return;
  const existing = translationLooseCache.get(key);
  if (existing && existing !== translation) {
    translationLooseCache.delete(key);
    translationLooseAmbiguous.add(key);
    return;
  }
  translationLooseCache.set(key, translation);
}

async function ensureCacheLoaded() {
  if (cacheLoadPromise) return cacheLoadPromise;

  cacheLoadPromise = (async () => {
    const result = await chrome.storage.local.get(CACHE_STORAGE_KEY);
    const stored = result[CACHE_STORAGE_KEY];
    if (!stored || !Array.isArray(stored.entries)) {
      return;
    }

    stored.entries.forEach((entry) => {
      if (!entry || !entry.url || !Array.isArray(entry.translations)) return;
      const translationsMap = new Map(entry.translations);
      translationCache.set(entry.url, translationsMap);
      if (entry.updatedAt || entry.seriesTitle || entry.episodeTitle) {
        cacheMeta.set(entry.url, {
          updatedAt: entry.updatedAt || null,
          seriesTitle: entry.seriesTitle || '',
          episodeTitle: entry.episodeTitle || ''
        });
      }
      entry.translations.forEach(([text, translation]) => {
        if (text && translation) {
          const normalized = normalizeSubtitleText(text);
          translationTextCache.set(normalized, translation);
          addLooseCacheEntry(normalized, translation);
        }
      });
    });
  })();

  return cacheLoadPromise;
}

async function persistTranslationCache() {
  const entries = [];
  translationCache.forEach((translations, url) => {
    const meta = cacheMeta.get(url);
    const metaUpdatedAt = typeof meta === 'number' ? meta : meta?.updatedAt;
    const updatedAt = metaUpdatedAt || Date.now();
    const seriesTitle = typeof meta === 'object' && meta?.seriesTitle ? meta.seriesTitle : '';
    const episodeTitle = typeof meta === 'object' && meta?.episodeTitle ? meta.episodeTitle : '';
    cacheMeta.set(url, { updatedAt, seriesTitle, episodeTitle });
    entries.push({
      url,
      updatedAt,
      seriesTitle,
      episodeTitle,
      translations: Array.from(translations.entries())
    });
  });

  await chrome.storage.local.set({
    [CACHE_STORAGE_KEY]: { entries }
  });
}

async function removePersistedCache(url) {
  translationCache.delete(url);
  cacheMeta.delete(url);
  translationTextCache.clear();
  translationLooseCache.clear();
  translationLooseAmbiguous.clear();
  translationCache.forEach((translations) => {
    translations.forEach((translation, text) => {
      const normalized = normalizeSubtitleText(text);
      translationTextCache.set(normalized, translation);
      addLooseCacheEntry(normalized, translation);
    });
  });
  await persistTranslationCache();
}

async function clearPersistedCache() {
  translationCache.clear();
  translationTextCache.clear();
  cacheMeta.clear();
  translationLooseCache.clear();
  translationLooseAmbiguous.clear();
  await chrome.storage.local.set({
    [CACHE_STORAGE_KEY]: { entries: [] }
  });
}

// VTTファイルをダウンロードして解析
async function downloadAndParseVTT(url) {
  try {
    const response = await fetch(url);
    const vttText = await response.text();
    
    // VTTファイルをパース
    const subtitles = parseVTT(vttText);
    return subtitles;
  } catch (error) {
    console.error("VTT download error:", error);
    throw error;
  }
}

// VTTファイルをパースして字幕データを抽出
function parseVTT(vttText) {
  const lines = vttText.split('\n');
  const subtitles = [];
  let currentSubtitle = null;
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    
    // タイムスタンプ行を検出
    if (line.includes(' --> ')) {
      const [start, end] = line.split(' --> ');
      currentSubtitle = {
        start: timeToSeconds(start),
        end: timeToSeconds(end),
        text: ''
      };
    } 
    // テキスト行（空でない、Webフォーマットでない）
    else if (line && !line.startsWith('WEBVTT') && !line.startsWith('NOTE') && currentSubtitle) {
      if (currentSubtitle.text) {
        currentSubtitle.text += ' ';
      }
      currentSubtitle.text += line.replace(/<[^>]*>/g, ''); // HTMLタグを除去
      
      // 次の行が空か次の字幕の開始なら、現在の字幕を完了
      if (i + 1 >= lines.length || !lines[i + 1].trim() || lines[i + 1].includes(' --> ')) {
        if (currentSubtitle.text.trim()) {
          subtitles.push(currentSubtitle);
        }
        currentSubtitle = null;
      }
    }
  }
  
  return subtitles;
}

// タイムスタンプを秒に変換
function timeToSeconds(timeStr) {
  const parts = timeStr.split(':');
  const secondsParts = parts[2].split('.');
  return parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseInt(secondsParts[0]) + (parseInt(secondsParts[1] || 0) / 1000);
}

// 字幕を事前に翻訳（進捗とエラー追跡付き）
async function preTranslateSubtitles(subtitles, settings, tabId = null) {
  const translations = new Map();
  const errors = [];
  const preloadApiType = settings.preloadApiType;
  const uniqueSubtitles = [];
  
  // バッチサイズを決定（APIに応じて調整）
  const batchSize = getBatchSize(preloadApiType);
  const totalSubtitles = subtitles.filter(s => s.text.trim()).length;
  let processedCount = 0;
  
  console.log(`Starting pre-translation: ${totalSubtitles} subtitles, batch size: ${batchSize}`);
  
  // 進捗通知を送信
  const sendProgress = (progress, error = null) => {
    sendToTopFrame(tabId, {
      type: "preloadProgress",
      progress: progress,
      processed: processedCount,
      total: totalSubtitles,
      error: error
    });
  };
  
  // 初期進捗通知
  sendProgress(0);
  
  // 重複字幕を先に排除し、キャッシュ済みは即時反映
  for (const subtitle of subtitles) {
    const text = subtitle.text.trim();
    const normalizedText = normalizeSubtitleText(text);
    if (!text) continue;
    if (translations.has(normalizedText)) continue;
    if (translationTextCache.has(normalizedText)) {
      const cached = translationTextCache.get(normalizedText);
      translations.set(normalizedText, cached);
      processedCount++;
      continue;
    }
    uniqueSubtitles.push({ ...subtitle, normalizedText });
  }

  // バッチごとに処理（端数1件が出にくいよう調整）
  let index = 0;
  while (index < uniqueSubtitles.length) {
    const remaining = uniqueSubtitles.length - index;
    let size = Math.min(batchSize, remaining);
    if (remaining % batchSize === 1 && remaining > 1) {
      size = batchSize - 1;
    }
    const batch = uniqueSubtitles.slice(index, index + size);
    index += size;
    if (batch.length === 0) continue;
    
    try {
      await processBatch(batch, settings, translations, errors, (processed) => {
        processedCount += processed;
        const progress = Math.round((processedCount / totalSubtitles) * 100);
        sendProgress(progress);
      });
      
      // バッチ間の待機（レート制限対策）
      if (index < uniqueSubtitles.length) {
        await new Promise(resolve => setTimeout(resolve, getBatchDelay(preloadApiType)));
      }
      
    } catch (batchError) {
      console.error("Batch processing error:", batchError);
      errors.push({
        type: 'batch_error',
        message: batchError.message,
        batch: batch.map(s => s.text.substring(0, 50))
      });
    }
  }
  
  // 完了通知
  const finalProgress = {
    progress: 100,
    processed: processedCount,
    total: totalSubtitles,
    errors: errors.length,
    errorDetails: errors.slice(0, 5) // 最初の5件のエラー詳細
  };
  
  console.log(`Pre-translation completed: ${processedCount}/${totalSubtitles} success, ${errors.length} errors`);
  sendProgress(100, errors.length > 0 ? `${errors.length}件のエラーが発生しました` : null);
  
  return { translations, errors, stats: finalProgress };
}

// バッチサイズを決定
function getBatchSize(apiType) {
  switch (apiType) {
    case 'gas': return 15;
    case 'azure': return 15;
    case 'google': return 15;
    default: return 5;
  }
}

// バッチ間の待機時間を決定（ミリ秒）
function getBatchDelay(apiType) {
  switch (apiType) {
    case 'gas': return 200; // GASは少し長め
    case 'azure': return 100; // Azureは標準
    case 'google': return 50; // Google Cloudは短め
    default: return 100;
  }
}

// バッチ処理を実行
async function processBatch(batch, settings, translations, errors, onProgress) {
  const preloadApiType = settings.preloadApiType;
  let processedInBatch = 0;
  const batchTexts = batch.map((subtitle) => subtitle.text);
  const batchNormalized = batch.map((subtitle) => subtitle.normalizedText || normalizeSubtitleText(subtitle.text));

  const batchCharCount = batchTexts.reduce((sum, text) => sum + text.length, 0);
  const canBatchTranslate = batch.length > 1 && batchCharCount <= MAX_BATCH_CHARS;

  if (canBatchTranslate) {
    try {
      const translationsBatch = await translateBatchWithRetry(batchTexts, settings);
      for (let index = 0; index < translationsBatch.length; index++) {
        const translation = translationsBatch[index];
        const originalText = batchTexts[index];
        const normalizedText = batchNormalized[index] || normalizeSubtitleText(originalText);
        if (!translation) {
          continue;
        }
        translations.set(normalizedText, translation);
        translationTextCache.set(normalizedText, translation);
        addLooseCacheEntry(normalizedText, translation);
        await updateCharacterStats(originalText.length, preloadApiType + '_preload');
        processedInBatch++;
      }
      if (processedInBatch > 0) {
        onProgress(processedInBatch);
      }
      return;
    } catch (error) {
      console.warn("Batch translation failed, falling back to single:", error.message);
    }
  }

  for (const subtitle of batch) {
    try {
      const translation = await translateSingle(subtitle.text, settings);
      const normalizedText = subtitle.normalizedText || normalizeSubtitleText(subtitle.text);
      translations.set(normalizedText, translation);
      translationTextCache.set(normalizedText, translation);
      addLooseCacheEntry(normalizedText, translation);
      await updateCharacterStats(subtitle.text.length, preloadApiType + '_preload');
      
      processedInBatch++;
      onProgress(1);
      
      await new Promise(resolve => setTimeout(resolve, 100));
      
    } catch (error) {
      console.error(`Translation error for "${subtitle.text.substring(0, 30)}...":`, error);
      errors.push({
        text: subtitle.text.substring(0, 100),
        error: error.message,
        timestamp: new Date().toISOString()
      });
    }
  }
}

function buildBatchText(texts) {
  return texts
    .map((text, index) => `${BATCH_MARKER_PREFIX}${index + 1}]] ${text}`)
    .join("\n");
}

function buildGasBatchText(texts) {
  return texts
    .map((text, index) => `${GAS_BATCH_MARKER}${index + 1}@@@\n${text}`)
    .join("\n");
}

function parseBatchTranslation(translatedText, count) {
  const regex = /\[\[CR_(\d+)\]\]\s*/g;
  const markers = [];
  let match;
  
  while ((match = regex.exec(translatedText)) !== null) {
    markers.push({ id: parseInt(match[1], 10), index: match.index, markerLength: match[0].length });
  }
  
  if (markers.length !== count) {
    return null;
  }
  
  const results = new Array(count).fill("");
  for (let i = 0; i < markers.length; i++) {
    const current = markers[i];
    const start = current.index + current.markerLength;
    const end = i + 1 < markers.length ? markers[i + 1].index : translatedText.length;
    const value = translatedText.slice(start, end).trim();
    if (current.id >= 1 && current.id <= count) {
      results[current.id - 1] = value;
    }
  }
  
  if (results.some((value) => !value)) {
    return null;
  }
  
  return results;
}

function parseGasBatchTranslation(translatedText, count) {
  const regex = /@@@CRB\s*(\d+)\s*@@@/gi;
  const markers = [];
  let match;

  while ((match = regex.exec(translatedText)) !== null) {
    markers.push({ id: parseInt(match[1], 10), index: match.index, markerLength: match[0].length });
  }

  if (markers.length !== count) {
    return null;
  }

  const results = new Array(count).fill("");
  for (let i = 0; i < markers.length; i++) {
    const current = markers[i];
    const start = current.index + current.markerLength;
    const end = i + 1 < markers.length ? markers[i + 1].index : translatedText.length;
    const value = translatedText.slice(start, end).trim();
    if (current.id >= 1 && current.id <= count) {
      results[current.id - 1] = value;
    }
  }

  if (results.some((value) => !value)) {
    return null;
  }

  return results;
}

async function translateBatch(texts, settings) {
  const preloadApiType = settings.preloadApiType;
  if (preloadApiType === 'google') {
    if (!settings.apiKey) {
      throw new Error("Google Cloud APIキーが設定されていません");
    }
    const translated = await translateWithGoogleAPI(texts, settings.apiKey);
    if (!Array.isArray(translated) || translated.length !== texts.length) {
      throw new Error("Batch parse failed");
    }
    return translated;
  }
  if (preloadApiType === 'azure') {
    if (!settings.azureApiKey) {
      throw new Error("Azure Translation APIキーが設定されていません");
    }
    const translated = await translateWithAzureAPI(texts, settings.azureApiKey, settings.azureRegion);
    if (!Array.isArray(translated) || translated.length !== texts.length) {
      throw new Error("Batch parse failed");
    }
    return translated;
  }
  if (preloadApiType === 'gas') {
    if (!settings.gasUrl) {
      throw new Error("Google Apps Script URLが設定されていません");
    }
    const batchText = buildGasBatchText(texts);
    const translated = await translateWithGAS(batchText, settings.gasUrl, settings.gasTimeout);
    const parsed = parseGasBatchTranslation(translated, texts.length);
    if (!parsed) {
      throw new Error("Batch parse failed");
    }
    return parsed;
  }
  throw new Error("Batch translation not supported for this API");
}

async function translateBatchWithRetry(texts, settings) {
  const totalChars = texts.reduce((sum, text) => sum + text.length, 0);
  if (texts.length <= 1) {
    const single = await translateSingle(texts[0], settings);
    return [single];
  }
  if (totalChars > MAX_BATCH_CHARS) {
    console.warn(`Batch too large (${totalChars} chars), splitting ${texts.length} -> ${Math.ceil(texts.length / 2)} + ${Math.floor(texts.length / 2)}`);
    const mid = Math.ceil(texts.length / 2);
    const left = await translateBatchWithRetry(texts.slice(0, mid), settings);
    const right = await translateBatchWithRetry(texts.slice(mid), settings);
    return [...left, ...right];
  }
  try {
    return await translateBatch(texts, settings);
  } catch (error) {
    console.warn(`Batch parse failed (${texts.length} items), splitting ${texts.length} -> ${Math.ceil(texts.length / 2)} + ${Math.floor(texts.length / 2)}`);
    const mid = Math.ceil(texts.length / 2);
    const left = await translateBatchWithRetry(texts.slice(0, mid), settings);
    const right = await translateBatchWithRetry(texts.slice(mid), settings);
    return [...left, ...right];
  }
}

// 単一の翻訳を実行
async function translateSingle(text, settings) {
  const preloadApiType = settings.preloadApiType;
  
  if (preloadApiType === 'gas' && settings.gasUrl) {
    return await translateWithGAS(text, settings.gasUrl, settings.gasTimeout);
  } else if (preloadApiType === 'azure' && settings.azureApiKey) {
    return await translateWithAzureAPI(text, settings.azureApiKey, settings.azureRegion);
  } else if (preloadApiType === 'google' && settings.apiKey) {
    return await translateWithGoogleAPI(text, settings.apiKey);
  } else {
    throw new Error(`No valid API configured for pre-translation: ${preloadApiType}`);
  }
}

// コンテンツスクリプトからのVTT URL通知を処理
async function handleSubtitleUrlDetection(url, tabId, request = null) {
  try {
    console.log("Processing subtitle URL:", url);
    await ensureCacheLoaded();
    const normalizedUrl = normalizeSubtitleUrl(url);
    const initialSeriesTitle = request?.seriesTitle || '';
    const initialEpisodeTitle = request?.episodeTitle || '';
    const meta = (initialSeriesTitle || initialEpisodeTitle) ? { seriesTitle: initialSeriesTitle, episodeTitle: initialEpisodeTitle } : await fetchEpisodeMeta(tabId);

    if (!isSubtitleFileUrl(url)) {
      console.log("Skipping non-subtitle URL:", url);
      return { success: true, count: 0, skipped: true };
    }

    if (translationCache.has(normalizedUrl)) {
      const cachedTranslations = translationCache.get(normalizedUrl);
      if (meta.seriesTitle || meta.episodeTitle) {
        const existingMeta = cacheMeta.get(normalizedUrl);
        const existingUpdatedAt = typeof existingMeta === 'number' ? existingMeta : existingMeta?.updatedAt;
        cacheMeta.set(normalizedUrl, {
          updatedAt: existingUpdatedAt || Date.now(),
          seriesTitle: meta.seriesTitle || '',
          episodeTitle: meta.episodeTitle || ''
        });
        await persistTranslationCache();
      }
      console.log("Subtitle already pre-translated:", url);
      sendToTopFrame(tabId, {
        type: "subtitlesPreloaded",
        url: normalizedUrl,
        count: cachedTranslations.size,
        mode: settings.translationMode,
        errors: 0,
        stats: {
          progress: 100,
          processed: cachedTranslations.size,
          total: cachedTranslations.size,
          errors: 0,
          errorDetails: []
        },
        cached: true
      });
      return { success: true, count: cachedTranslations.size, cached: true };
    }

    if (inFlightSubtitleUrls.has(normalizedUrl)) {
      console.log("Subtitle pre-translation already in progress:", url);
      sendToTopFrame(tabId, {
        type: "preloadStarted",
        mode: settings.translationMode,
        url: normalizedUrl
      });
      return { success: true, count: 0, inProgress: true };
    }
    
    // 設定を取得
    const settings = await getSettings();
    
    // 事前翻訳が必要かチェック
    if (settings.translationMode === 'realtime') {
      console.log("🔄 Realtime mode selected, skipping pre-translation");
      return { success: true, count: 0, skipped: true };
    }

    inFlightSubtitleUrls.add(normalizedUrl);
    
    console.log(`🚀 Starting pre-translation in ${settings.translationMode} mode`);
    
    // コンテンツスクリプトに開始通知
    sendToTopFrame(tabId, {
      type: "preloadStarted",
      mode: settings.translationMode,
      url: normalizedUrl
    });
    
    // 字幕ファイルをダウンロードして解析
    const subtitles = await downloadAndParseVTT(url);
    
    // 事前翻訳を実行（進捗・エラー追跡付き）
    const result = await preTranslateSubtitles(subtitles, settings, tabId);
    
    // キャッシュに保存
    subtitleCache.set(normalizedUrl, subtitles);
    translationCache.set(normalizedUrl, result.translations);
    cacheMeta.set(normalizedUrl, {
      updatedAt: Date.now(),
      seriesTitle: meta.seriesTitle || '',
      episodeTitle: meta.episodeTitle || ''
    });
    await persistTranslationCache();
    
    console.log(`Pre-translated ${result.translations.size} subtitles from ${url}`);
    
    // コンテンツスクリプトに完了通知
    sendToTopFrame(tabId, {
      type: "subtitlesPreloaded",
      url: normalizedUrl,
      count: result.translations.size,
      mode: settings.translationMode,
      errors: result.errors.length,
      stats: result.stats
    });
    
    return { 
      success: true, 
      count: result.translations.size, 
      errors: result.errors.length,
      stats: result.stats
    };
    
  } catch (error) {
    console.error("Error processing subtitle file:", error);
    return { success: false, error: error.message };
  } finally {
    if (url) {
      inFlightSubtitleUrls.delete(normalizeSubtitleUrl(url));
    }
  }
}

// 事前翻訳された字幕を取得
function getPreTranslatedSubtitle(text) {
  const normalizedText = normalizeSubtitleText(text);
  if (!normalizedText) return null;
  const strictHit = translationTextCache.get(normalizedText);
  if (strictHit) return strictHit;
  const looseKey = normalizeSubtitleTextLoose(normalizedText);
  if (!looseKey || translationLooseAmbiguous.has(looseKey)) return null;
  return translationLooseCache.get(looseKey) || null;
}

// 拡張機能インストール時にローカル翻訳の可用性をチェック
chrome.runtime.onInstalled.addListener(() => {
  console.log("Crunchyroll Translator installed");
  // 少し遅らせてからチェック（タブが準備できるまで待つ）
  setTimeout(() => {
    checkLocalTranslationAvailability().then(available => {
      console.log("Local translation available:", available);
    });
  }, 2000);
});

ensureCacheLoaded();
