// background.js

// 設定を取得
async function getSettings() {
  const result = await chrome.storage.local.get(['apiType', 'apiKey', 'gasUrl', 'gasTimeout', 'fallbackToGoogle']);
  return {
    apiType: result.apiType || 'gas', // デフォルトはGAS
    apiKey: result.apiKey || '',
    gasUrl: result.gasUrl || '',
    gasTimeout: result.gasTimeout || 8000, // GASタイムアウト（8秒）
    fallbackToGoogle: result.fallbackToGoogle || false // Google APIへのフォールバック
  };
}

// 文字数統計を取得
async function getCharacterStats() {
  const result = await chrome.storage.local.get([
    'totalCharacters', 'sessionCharacters',
    'gasTotal', 'gasSession', 
    'googleTotal', 'googleSession'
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
    googleSession: 0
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

// Google Cloud Translation API で翻訳
async function translateWithGoogleAPI(text, apiKey) {
  const response = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${apiKey}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      q: text,
      source: "en",
      target: "ja",
      format: "text",
    }),
  });
  
  const data = await response.json();
  if (data.data && data.data.translations && data.data.translations.length > 0) {
    return data.data.translations[0].translatedText;
  } else {
    throw new Error("翻訳エラー: " + (data.error ? data.error.message : "不明"));
  }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === "translate") {
    const text = request.text;
    const characterCount = text.length;

    getSettings().then(async settings => {
      try {
        let translation;
        let usedApi = settings.apiType;
        
        if (settings.apiType === 'gas') {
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
      apiType: request.settings.apiType,
      apiKey: request.settings.apiKey,
      gasUrl: request.settings.gasUrl,
      gasTimeout: request.settings.gasTimeout,
      fallbackToGoogle: request.settings.fallbackToGoogle
    }).then(() => {
      sendResponse({ success: true });
    });
    return true;
  }
});