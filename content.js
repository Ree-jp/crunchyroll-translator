// content.js
let lastTranslatedText = ""; // 最後に翻訳したテキストを保持
let translationTimeout = null; // 翻訳処理のタイムアウト
let subtitleCheckInterval = null; // 定期的な字幕チェック用
let currentTranslationTimer = null; // 翻訳表示タイマー
let lastSubtitleTime = 0; // 最後に字幕が変わった時刻
let isTranslating = false; // 翻訳処理中フラグ
let lastSubtitleElement = null; // 最後に見つかった字幕要素
let lastAttemptedText = ""; // 直近に翻訳を試行した字幕
let lastAttemptTime = 0; // 翻訳試行時刻
let statusBadge = null; // 状態表示バッジ
let statusBadgeTimer = null; // バッジ自動非表示タイマー
let enableStatusBadge = true; // 状態表示のON/OFF
const detectedSubtitleUrls = new Set(); // 字幕URLの重複検出防止
const RETRY_COOLDOWN_MS = 2000; // 同一字幕の再試行待機
const STATUS_PREFIX = "[CR-Translator]";
let networkMonitorInjected = false; // ページ側のネットワーク監視を注入済みか
let messageListenerAttached = false; // windowメッセージ監視の重複防止
let debugEnabled = false; // 詳細ログのON/OFF
let commandBridgeAttached = false; // windowメッセージ経由のコマンド受付
let performanceEntryCursor = 0; // performance entriesの走査位置
let translationSettings = { translationMode: 'realtime' };
let uiStatus = {
  preloadTotal: 0,
  preloadProcessed: 0,
  preloadCompletedCount: null,
  lastSource: 'realtime',
  cacheReady: false
};
let translationStatusChip = null;

function logStatus(message, level = "info") {
  const text = `${STATUS_PREFIX} ${message}`;
  if (level === "error") {
    console.error(text);
  } else if (level === "warn") {
    console.warn(text);
  } else {
    console.log(text);
  }
  updateStatusBadge(message, level);
}

function debugLog(...args) {
  if (!debugEnabled) return;
  console.log(...args);
}

function getEpisodeMeta() {
  const seriesElement = document.querySelector('.show-title-link h4') || document.querySelector('.current-media-parent-ref h4');
  const episodeElement = document.querySelector('h1.title') || document.querySelector('h1.heading--nKNOf');
  return {
    seriesTitle: seriesElement ? seriesElement.textContent.trim() : '',
    episodeTitle: episodeElement ? episodeElement.textContent.trim() : ''
  };
}

function ensureTranslationStatusChip() {
  if (isInIframe()) return null;
  if (translationStatusChip && translationStatusChip.isConnected) {
    return translationStatusChip;
  }

  const titleElement = document.querySelector('h1.title') || document.querySelector('h1.heading--nKNOf');
  if (!titleElement || !titleElement.parentElement) {
    return null;
  }

  const chip = document.createElement('span');
  chip.id = 'crunchyroll-translation-status-chip';
  chip.style.cssText = `
    margin-left: 10px !important;
    padding: 4px 8px !important;
    border-radius: 999px !important;
    font-size: 12px !important;
    font-weight: bold !important;
    background: rgba(255, 140, 0, 0.15) !important;
    color: #ff8c00 !important;
    border: 1px solid rgba(255, 140, 0, 0.45) !important;
    display: inline-flex !important;
    align-items: center !important;
    gap: 6px !important;
    vertical-align: middle !important;
    line-height: 1 !important;
    white-space: nowrap !important;
  `;

  titleElement.insertAdjacentElement('afterend', chip);
  translationStatusChip = chip;
  renderTranslationStatusChip();
  return translationStatusChip;
}

function renderTranslationStatusChip() {
  const chip = ensureTranslationStatusChip();
  if (!chip) return;

  let label = 'リアルタイム';
  if (translationSettings.translationMode !== 'realtime') {
    if (uiStatus.preloadTotal > 0 && uiStatus.preloadProcessed < uiStatus.preloadTotal) {
      const progress = Math.round((uiStatus.preloadProcessed / uiStatus.preloadTotal) * 100);
      label = `事前翻訳 ${progress}%`;
    } else if (uiStatus.preloadCompletedCount !== null) {
      label = `事前翻訳 完了 (${uiStatus.preloadCompletedCount}件)`;
    } else {
      label = '事前翻訳 準備中';
    }
  }

  let sourceLabel = 'リアルタイム';
  if (uiStatus.lastSource === 'preload') {
    sourceLabel = '事前翻訳';
  }
  chip.textContent = `翻訳: ${label}・${sourceLabel}`;
}

function updateTranslationStatus(data = {}) {
  uiStatus = {
    ...uiStatus,
    ...data
  };
  renderTranslationStatusChip();
}

async function loadTranslationSettings() {
  try {
    const settings = await chrome.runtime.sendMessage({ type: 'getSettings' });
    translationSettings = settings || translationSettings;
  } catch (error) {
    // ignore
  }
  renderTranslationStatusChip();
}

function notifySubtitleUrl(url, source = "unknown") {
  if (!url || detectedSubtitleUrls.has(url)) return;
  detectedSubtitleUrls.add(url);
  const meta = getEpisodeMeta();
  chrome.runtime.sendMessage({ type: "detectSubtitleUrl", url, ...meta }, (response) => {
    if (chrome.runtime.lastError) {
      logStatus(`字幕URL通知エラー: ${chrome.runtime.lastError.message}`, "warn");
      return;
    }
    if (response && response.inProgress) {
      updateTranslationStatus({ preloadCompletedCount: null });
      logStatus("事前翻訳は実行中です", "info");
    } else if (response && response.cached) {
      updateTranslationStatus({ preloadCompletedCount: response.count || 0 });
      logStatus("事前翻訳は完了済みです", "success");
    } else if (response && response.success) {
      logStatus(`字幕URL検出: ${source}`, "info");
    } else if (response && response.error) {
      logStatus(`字幕URL処理エラー: ${response.error}`, "warn");
    }
  });
}

function createStatusBadge() {
  if (isInIframe() || statusBadge || !document.body) return;

  statusBadge = document.createElement("div");
  statusBadge.id = "crunchyroll-translation-status";
  statusBadge.style.cssText = `
    position: fixed !important;
    top: 12px !important;
    left: 12px !important;
    padding: 6px 10px !important;
    font-size: 12px !important;
    font-family: Arial, sans-serif !important;
    color: #fff !important;
    background: rgba(44, 62, 80, 0.9) !important;
    border-radius: 999px !important;
    z-index: 2147483647 !important;
    transition: opacity 0.3s ease !important;
    opacity: 0 !important;
    pointer-events: none !important;
  `;
  document.body.appendChild(statusBadge);
}

function updateStatusBadge(message, level = "info") {
  if (!enableStatusBadge) return;
  if (!statusBadge) createStatusBadge();
  if (!statusBadge) return;

  const levelColors = {
    info: "rgba(44, 62, 80, 0.9)",
    success: "rgba(46, 125, 50, 0.9)",
    warn: "rgba(245, 124, 0, 0.9)",
    error: "rgba(198, 40, 40, 0.9)"
  };
  statusBadge.textContent = message;
  statusBadge.style.background = levelColors[level] || levelColors.info;
  statusBadge.style.opacity = "1";

  if (statusBadgeTimer) {
    clearTimeout(statusBadgeTimer);
  }
  statusBadgeTimer = setTimeout(() => {
    if (statusBadge) statusBadge.style.opacity = "0";
  }, 6000);
}

function setStatusBadgeEnabled(enabled) {
  enableStatusBadge = enabled;
  if (!enabled && statusBadge && statusBadge.parentNode) {
    statusBadge.parentNode.removeChild(statusBadge);
    statusBadge = null;
  }
}

// 動画の再描画から完全に独立したオーバーレイを作成
function getOrCreateOverlay() {
  let overlay = document.getElementById('crunchyroll-translation-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'crunchyroll-translation-overlay';
    
    // iframe内でもviewportに固定してプレイヤーのDOM更新から独立
    overlay.style.cssText = `
      position: fixed !important;
      top: 0 !important;
      left: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      pointer-events: none !important;
      z-index: 2147483647 !important;
      font-family: inherit !important;
      background: transparent !important;
    `;
    
    // document.bodyに直接追加（プレイヤーコンテナではなく）
    document.body.appendChild(overlay);
    
    // DOM変更からオーバーレイを保護
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.removedNodes.forEach((node) => {
          if (node === overlay || (node.contains && node.contains(overlay))) {
            // オーバーレイが削除された場合は再作成
            if (!document.getElementById('crunchyroll-translation-overlay')) {
              document.body.appendChild(overlay);
            }
          }
        });
      });
    });
    
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }
  return overlay;
}

function cleanupExistingTranslations(force = false) {
  const overlay = document.getElementById('crunchyroll-translation-overlay');
  if (overlay) {
    if (force) {
      overlay.innerHTML = '';
    } else {
      // タイムスタンプをチェックして、最低表示時間を経過した翻訳のみ削除
      const translations = overlay.querySelectorAll('.crunchyroll-translated-subtitle');
      const now = Date.now();
      translations.forEach(translation => {
        const createdTime = parseInt(translation.dataset.createdTime) || 0;
        if (now - createdTime > 3000) { // 3秒以上経過した翻訳のみ削除
          translation.remove();
        }
      });
    }
  }
  if (force) {
    clearTimeout(currentTranslationTimer);
  }
}

function isElementVisible(element) {
  const rect = element.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return false;
  if (rect.bottom < 0 || rect.top > window.innerHeight) return false;

  const style = window.getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity) === 0) {
    return false;
  }
  return true;
}

function resolveSubtitleTextElement(element) {
  if (!element) return null;
  if (element.id === 'crunchyroll-translation-overlay') return null;
  if (element.classList && element.classList.contains('crunchyroll-translated-subtitle')) return null;
  if (element.closest && element.closest('#crunchyroll-translation-overlay')) return null;
  if (element.textContent && element.textContent.trim()) {
    return element;
  }

  const children = element.querySelectorAll("b, span, p, div");
  for (const child of children) {
    if (child.id === 'crunchyroll-translation-overlay') continue;
    if (child.classList && child.classList.contains('crunchyroll-translated-subtitle')) continue;
    if (child.closest && child.closest('#crunchyroll-translation-overlay')) continue;
    if (child.textContent && child.textContent.trim()) {
      return child;
    }
  }
  return null;
}

function scoreSubtitleCandidate(element, text) {
  const rect = element.getBoundingClientRect();
  let score = 0;
  const viewportHeight = window.innerHeight || 1;

  score += Math.min(40, rect.height);
  score += Math.min(40, rect.width / 10);
  score += Math.min(40, (rect.bottom / viewportHeight) * 40);

  if (rect.bottom > viewportHeight * 0.6) {
    score += 20;
  }
  if (text.length >= 4 && text.length <= 120) {
    score += 10;
  }
  return score;
}

function findSubtitleElement() {
  if (lastSubtitleElement && lastSubtitleElement.isConnected) {
    const cachedText = lastSubtitleElement.textContent.trim();
    if (cachedText) {
      return lastSubtitleElement;
    }
  }

  const selectors = [
    "#vilosVttJs > div > div > div > b",
    "#vilosVttJs b",
    "#vilosVttJs div",
    "[data-testid*='subtitle']",
    "[data-testid*='caption']",
    "[class*='subtitle']",
    "[class*='caption']",
    "[id*='subtitle']"
  ];

  const candidates = [];
  for (const selector of selectors) {
    const elements = document.querySelectorAll(selector);
    elements.forEach((element) => {
      const textElement = resolveSubtitleTextElement(element);
      if (!textElement) return;
      if (!isElementVisible(textElement)) return;

      const text = textElement.textContent.trim();
      if (!text || text.length > 200) return;
      candidates.push({
        element: textElement,
        score: scoreSubtitleCandidate(textElement, text)
      });
    });
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.score - a.score);
  lastSubtitleElement = candidates[0].element;
  return lastSubtitleElement;
}

function processSubtitle() {
  const subtitleElement = findSubtitleElement();
  const currentTime = Date.now();
  
  if (subtitleElement) {
    const currentText = subtitleElement.textContent.trim();
    
    // 字幕が空でない場合
    if (currentText) {
      // 同じ字幕の場合は何もしない
      if (currentText === lastTranslatedText) {
        return;
      }
      
      // 翻訳処理中の場合はスキップ
      if (isTranslating) {
        return;
      }

      // 同じ字幕の短時間連続試行を抑制
      if (currentText === lastAttemptedText && (currentTime - lastAttemptTime) < RETRY_COOLDOWN_MS) {
        return;
      }
      
      // 新しい字幕が出現 - 既存の翻訳を即座にクリア
      lastSubtitleTime = currentTime;
      cleanupExistingTranslations(true); // 強制的に全てクリア
      isTranslating = true; // 翻訳処理開始
      lastAttemptedText = currentText;
      lastAttemptTime = currentTime;
      logStatus("字幕検出: 翻訳リクエスト送信", "info");
      
      // 翻訳タイムアウト対策
      if (translationTimeout) {
        clearTimeout(translationTimeout);
      }
      translationTimeout = setTimeout(() => {
        isTranslating = false;
        logStatus("翻訳がタイムアウトしました", "warn");
      }, 12000);
      
      // 翻訳リクエストを送信
      chrome.runtime.sendMessage({ type: "translate", text: currentText }, (response) => {
        isTranslating = false; // 翻訳処理終了
        clearTimeout(translationTimeout);
        
        if (chrome.runtime.lastError) {
          console.error("Runtime error:", chrome.runtime.lastError);
          logStatus(`翻訳エラー: ${chrome.runtime.lastError.message}`, "error");
          return;
        }
        
        if (response && response.translation) {
          const currentSubtitleElement = findSubtitleElement();
          if (currentSubtitleElement && currentSubtitleElement.textContent.trim() === currentText) {
            // 翻訳追加前にもう一度クリア（非同期処理での重複防止）
            cleanupExistingTranslations(true);
            addTranslation(currentSubtitleElement, response.translation);
            lastTranslatedText = currentText;
            if (response.cached) {
              updateTranslationStatus({ lastSource: 'preload', cacheReady: true });
            } else {
              updateTranslationStatus({ lastSource: 'realtime' });
            }
            logStatus("翻訳表示: 成功", "success");
          }
        } else if (response && response.error) {
          console.error("Translation error:", response.error);
          logStatus(`翻訳エラー: ${response.error}`, "error");
        }
      });
    }
  } else {
    // 字幕がない場合は翻訳もクリア
    if (lastTranslatedText && (currentTime - lastSubtitleTime > 1000)) {
      cleanupExistingTranslations(true);
      lastTranslatedText = "";
      logStatus("字幕が消えたため翻訳をクリア", "info");
    }
  }
}

function addTranslation(subtitleElement, translation) {
  const overlay = getOrCreateOverlay();
  if (!overlay) return; // オーバーレイ作成に失敗した場合は終了
  
  // 同じ翻訳が既に存在するかチェック
  const existingTranslations = overlay.querySelectorAll('.crunchyroll-translated-subtitle');
  const originalText = subtitleElement.textContent.trim();
  
  for (const existing of existingTranslations) {
    if (existing.dataset.originalText === originalText) {
      // 同じ字幕の翻訳が既に存在する場合は何もしない
      return;
    }
  }
  
  // 最終的に全ての既存翻訳をクリア（重複防止）
  cleanupExistingTranslations(true);
  
  // 字幕要素のviewport上での絶対位置を取得
  const rect = subtitleElement.getBoundingClientRect();
  
  // 翻訳要素を作成
  const translatedDiv = document.createElement('div');
  translatedDiv.classList.add('crunchyroll-translated-subtitle');
  translatedDiv.dataset.originalText = originalText;
  translatedDiv.dataset.createdTime = Date.now().toString();
  
  // viewport基準の絶対位置で配置（動画の影響を受けない）
  translatedDiv.style.cssText = `
    position: fixed !important;
    left: 50% !important;
    top: ${rect.bottom + 5}px !important;
    transform: translateX(-50%) !important;
    color: #FFA500 !important;
    font-size: ${Math.max(14, Math.min(20, rect.height * 0.9))}px !important;
    font-weight: bold !important;
    background-color: rgba(0, 0, 0, 0.95) !important;
    padding: 4px 12px !important;
    border-radius: 4px !important;
    white-space: nowrap !important;
    text-align: center !important;
    max-width: 80vw !important;
    line-height: 1.3 !important;
    text-shadow: 2px 2px 4px rgba(0, 0, 0, 1) !important;
    border: 1px solid rgba(255, 165, 0, 0.6) !important;
    z-index: 2147483646 !important;
    pointer-events: none !important;
    font-family: 'Arial', 'Helvetica', sans-serif !important;
  `;
  
  // 長いテキストの場合は改行を許可
  if (translation.length > 40) {
    translatedDiv.style.whiteSpace = 'normal !important';
    translatedDiv.style.maxWidth = '70vw !important';
    translatedDiv.style.wordWrap = 'break-word !important';
  }
  
  translatedDiv.textContent = translation;
  
  // オーバーレイに追加
  overlay.appendChild(translatedDiv);

  // 画面外にはみ出す場合は位置を補正
  const translatedRect = translatedDiv.getBoundingClientRect();
  const viewportHeight = window.innerHeight || 0;
  if (translatedRect.bottom > viewportHeight - 8) {
    const adjustedTop = Math.max(8, rect.top - translatedRect.height - 8);
    translatedDiv.style.setProperty('top', `${adjustedTop}px`, 'important');
  } else if (translatedRect.top < 8) {
    translatedDiv.style.setProperty('top', '8px', 'important');
  }
}

function waitForElement(selector, timeout = 30000) {
  return new Promise((resolve) => {
    const element = document.querySelector(selector);
    if (element) {
      resolve(element);
      return;
    }

    const observer = new MutationObserver(() => {
      const element = document.querySelector(selector);
      if (element) {
        observer.disconnect();
        resolve(element);
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    // タイムアウト
    setTimeout(() => {
      observer.disconnect();
      resolve(null);
    }, timeout);
  });
}


async function setupMutationObserver() {
  // MutationObserverは無効化 - 動画プレイヤーのDOM変更が激しすぎるため
  // 定期チェックのみに依存
  console.log("MutationObserver disabled - using timer-based detection only");
}

async function startPeriodicCheck() {
  const vilosVttJs = await waitForElement('#vilosVttJs', 15000);
  
  if (!vilosVttJs) {
    setTimeout(startPeriodicCheck, 5000);
    return;
  }
  
  // MutationObserver無効化に伴い、チェック間隔を短く（500msに1回）
  subtitleCheckInterval = setInterval(processSubtitle, 500);
}

// iframe内かどうかを判定
function isInIframe() {
    return window.self !== window.top;
}

// ページコンテキストでネットワーク監視を注入（字幕URL検出用）
function setupNetworkMonitor() {
  if (networkMonitorInjected) return;
  networkMonitorInjected = true;
  logStatus("字幕URL検出はDOMベースで動作中（CSP制限）", "warn");

  if (!messageListenerAttached) {
    window.addEventListener("message", (event) => {
      if (event.source !== window) return;
      const data = event.data || {};
      if (data.source !== "cr-translator" || data.type !== "subtitleUrl") return;

      const url = data.url;
      if (!url || detectedSubtitleUrls.has(url)) return;
      detectedSubtitleUrls.add(url);

      chrome.runtime.sendMessage({ type: "detectSubtitleUrl", url }, (response) => {
        if (chrome.runtime.lastError) {
          logStatus(`字幕URL通知エラー: ${chrome.runtime.lastError.message}`, "warn");
          return;
        }
        if (response && response.success) {
          logStatus("字幕URLを検出しました: 事前翻訳を開始", "info");
        } else if (response && response.error) {
          logStatus(`字幕URL処理エラー: ${response.error}`, "warn");
        }
      });
    });
    messageListenerAttached = true;
  }
}

// 字幕URLを検出してバックグラウンドに通知
function detectSubtitleUrls() {
  debugLog("🔍 Starting advanced subtitle URL detection...");
  
  // 実際のCrunchyrollURLパターンを基にした検出パターン
  const subtitlePatterns = [
    '.vtt', '.srt', '.ass', '.ssa',
    'subtitle', 'caption', 'text_track',
    '/subs/', '/captions/', '/tracks/',
    'v.vrv.co/evs3', 'sub-f1.vtt', 'sub-f2.vtt', // 実際のCrunchyrollパターン
    'Policy=', 'Key-Pair-Id=', 'Signature=' // AWS署名付きURL
  ];
  
  // より精密なCrunchyroll字幕URL判定
  const isCrunchyrollSubtitleUrl = (url) => {
    if (!url || typeof url !== 'string') return false;
    const lowerUrl = url.toLowerCase();
    
    // v.vrv.co/evs3 のパターンをチェック
    if (lowerUrl.includes('v.vrv.co/evs3') && lowerUrl.includes('.vtt')) {
      return true;
    }
    
    // AWS署名付きの字幕URLパターン
    if (lowerUrl.includes('.vtt') && lowerUrl.includes('policy=') && lowerUrl.includes('signature=')) {
      return true;
    }
    
    return false;
  };
  
  const isSubtitleUrl = (url) => {
    if (!url || typeof url !== 'string') return false;
    const lowerUrl = url.toLowerCase();
    const hasSubtitleExt = lowerUrl.includes('.vtt') || lowerUrl.includes('.srt') || lowerUrl.includes('.ass') || lowerUrl.includes('.ssa');
    if (!hasSubtitleExt) return false;
    return subtitlePatterns.some(pattern => lowerUrl.includes(pattern));
  };
  
  // 検出済みURLを記録（重複防止）
  const detectedUrls = detectedSubtitleUrls;
  
  // ネットワークリクエストを監視（ページ内のfetchやXHRをインターセプト）
  const originalFetch = window.fetch;
  const originalXMLHttpRequest = window.XMLHttpRequest.prototype.open;
  const originalXMLHttpRequestSend = window.XMLHttpRequest.prototype.send;
  
  // Responseオブジェクトもインターセプト
  const originalResponse = window.Response;
  const originalResponseClone = Response.prototype.clone;
  
  // fetch API のインターセプト（強化版）
  window.fetch = function(...args) {
    const url = args[0];
    const options = args[1] || {};
    
    // リクエスト詳細をログ（Crunchyroll字幕関連のみ表示）
    if (typeof url === 'string') {
      // 字幕関連のリクエストのみログ表示（ノイズ削減）
      if (url.includes('.vtt') || url.includes('subtitle') || url.includes('caption') ||
          url.includes('v.vrv.co') || url.includes('crunchyroll') || url.includes('evs3')) {
        debugLog("🌐 Subtitle-related fetch request:", {
          url: url,
          method: options.method || 'GET',
          isCrunchyroll: isCrunchyrollSubtitleUrl(url),
          isGeneral: isSubtitleUrl(url)
        });
      }
      
      // Crunchyroll特有のパターンを最優先でチェック
      if (isCrunchyrollSubtitleUrl(url) && !detectedUrls.has(url)) {
        debugLog("🎯 Detected Crunchyroll subtitle URL via fetch:", url);
        notifySubtitleUrl(url, "fetch");
      } else if (isSubtitleUrl(url) && !detectedUrls.has(url)) {
        debugLog("✅ Detected subtitle URL via fetch:", url);
        notifySubtitleUrl(url, "fetch");
      }
    }
    
    // 応答も監視
    const fetchPromise = originalFetch.apply(this, args);
    
    fetchPromise.then(response => {
      if (response && response.url && isSubtitleUrl(response.url) && !detectedUrls.has(response.url)) {
        debugLog("✅ Detected subtitle URL via fetch response:", response.url);
        notifySubtitleUrl(response.url, "fetch-response");
      }
      
      // レスポンスのContent-Typeをチェック
      const contentType = response.headers?.get('content-type') || '';
      if ((contentType.includes('text/vtt') || contentType.includes('application/x-subrip')) && !detectedUrls.has(response.url)) {
        debugLog("✅ Detected subtitle by content-type:", response.url, contentType);
        notifySubtitleUrl(response.url, "content-type");
      }
    }).catch(err => {
      // エラーは無視
    });
    
    return fetchPromise;
  };
  
  // XMLHttpRequest のインターセプト（強化版）
  XMLHttpRequest.prototype.open = function(method, url, ...args) {
    this._url = url; // URLを保存
    this._method = method;
    
    if (typeof url === 'string') {
      // 字幕関連のリクエストのみログ表示
      if (url.includes('.vtt') || url.includes('subtitle') || url.includes('caption') || 
          url.includes('v.vrv.co') || url.includes('crunchyroll') || url.includes('evs3')) {
        debugLog("🌐 Subtitle-related XHR request:", {
          method: method,
          url: url,
          isCrunchyroll: isCrunchyrollSubtitleUrl(url),
          isGeneral: isSubtitleUrl(url)
        });
      }
      
      // Crunchyroll特有のパターンを最優先でチェック
      if (isCrunchyrollSubtitleUrl(url) && !detectedUrls.has(url)) {
        debugLog("🎯 Detected Crunchyroll subtitle URL via XHR:", url);
        notifySubtitleUrl(url, "xhr");
      } else if (isSubtitleUrl(url) && !detectedUrls.has(url)) {
        debugLog("✅ Detected subtitle URL via XHR:", url);
        notifySubtitleUrl(url, "xhr");
      }
    }
    return originalXMLHttpRequest.apply(this, [method, url, ...args]);
  };
  
  // XMLHttpRequest send もインターセプト
  XMLHttpRequest.prototype.send = function(...args) {
    const xhr = this;
    
    // レスポンスハンドラーを設定
    const originalOnReadyStateChange = xhr.onreadystatechange;
    xhr.onreadystatechange = function() {
      if (xhr.readyState === 4 && xhr.status === 200) {
        const contentType = xhr.getResponseHeader('content-type') || '';
        if ((contentType.includes('text/vtt') || contentType.includes('application/x-subrip')) && xhr._url && !detectedUrls.has(xhr._url)) {
          debugLog("✅ Detected subtitle by XHR content-type:", xhr._url, contentType);
          notifySubtitleUrl(xhr._url, "xhr-content-type");
        }
      }
      
      if (originalOnReadyStateChange) {
        originalOnReadyStateChange.apply(this, arguments);
      }
    };
    
    return originalXMLHttpRequestSend.apply(this, args);
  };
  
  // DOM内の字幕関連要素をより詳細にチェック
  const checkForSubtitleTracks = () => {
    debugLog("🔍 Checking for subtitle tracks in DOM...");
    
    const videos = document.querySelectorAll('video');
    debugLog(`Found ${videos.length} video elements`);
    
    videos.forEach((video, index) => {
      debugLog(`Video ${index}:`, video);
      
      const tracks = video.querySelectorAll('track[kind="subtitles"], track[kind="captions"], track');
      debugLog(`  Found ${tracks.length} track elements`);
      
      tracks.forEach((track, trackIndex) => {
        const src = track.getAttribute('src');
        const kind = track.getAttribute('kind');
        debugLog(`  Track ${trackIndex}: src="${src}", kind="${kind}"`);
        
        if (src && !track.dataset.processed) {
          debugLog("✅ Detected subtitle track:", src);
          track.dataset.processed = 'true';
          notifySubtitleUrl(src, "track");
        }
      });
    });
    
    // Crunchyroll特有の字幕要素もチェック
    const vilosElements = document.querySelectorAll('[id*="vilos"], [class*="vilos"], [id*="subtitle"], [class*="subtitle"]');
    debugLog(`Found ${vilosElements.length} vilos/subtitle elements`);
    
    vilosElements.forEach((element, index) => {
      debugLog(`Vilos element ${index}:`, element);
    });
  };

  const scanPerformanceEntries = () => {
    if (!('performance' in window) || !performance.getEntriesByType) return;
    const entries = performance.getEntriesByType('resource');
    for (let i = performanceEntryCursor; i < entries.length; i++) {
      const entry = entries[i];
      const url = entry?.name;
      if (isCrunchyrollSubtitleUrl(url) || isSubtitleUrl(url)) {
        notifySubtitleUrl(url, "performance");
      }
    }
    performanceEntryCursor = entries.length;
  };
  
  // より頻繁にチェック
  setInterval(() => {
    checkForSubtitleTracks();
    scanPerformanceEntries();
  }, 3000);
  
  // 即座に初回チェック
  setTimeout(checkForSubtitleTracks, 1000);
  setTimeout(scanPerformanceEntries, 1200);
  
  // Service Worker と Web Worker の監視
  const monitorWorkers = () => {
    debugLog("🔧 Monitoring Service Workers and Web Workers...");
    
    // Service Worker の監視
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then(registrations => {
        debugLog(`Found ${registrations.length} service worker registrations`);
        registrations.forEach((registration, index) => {
          debugLog(`Service Worker ${index}:`, registration);
        });
      });
    }
    
    // Web Worker の作成を監視
    const OriginalWorker = window.Worker;
    if (OriginalWorker) {
      window.Worker = function(scriptURL, options) {
        debugLog("🔧 New Worker created:", scriptURL, options);
        return new OriginalWorker(scriptURL, options);
      };
    }
  };
  
  // Blob URL の内容解析
  const analyzeBlobUrls = () => {
    debugLog("🔍 Analyzing blob URLs...");
    
    const originalCreateObjectURL = URL.createObjectURL;
    URL.createObjectURL = function(object) {
      const url = originalCreateObjectURL.apply(this, arguments);
      debugLog("🔗 Created blob URL:", url, "from object:", object);
      
      // Blob の内容をチェック
      if (object instanceof Blob) {
        const reader = new FileReader();
        reader.onload = function() {
          const content = reader.result;
          if (typeof content === 'string' && (content.includes('WEBVTT') || content.includes('subtitle') || content.includes('caption'))) {
            debugLog("✅ Detected VTT content in blob:", url);
            chrome.runtime.sendMessage({
              type: "detectSubtitleUrl",
              url: url,
              content: content.substring(0, 500) // 最初の500文字のみ
            });
          }
        };
        reader.readAsText(object);
      }
      
      return url;
    };
  };
  
  // プレイヤーAPI のインターセプト試行（大幅強化版）
  const interceptCrunchyrollPlayer = () => {
    debugLog("🎮 Attempting to intercept Crunchyroll player...");
    
    // DOM内のすべてのJavaScriptオブジェクトを検査
    const checkGlobalObjects = () => {
      const globalKeys = Object.keys(window);
      const playerKeys = globalKeys.filter(key => 
        key.toLowerCase().includes('player') || 
        key.toLowerCase().includes('vilos') || 
        key.toLowerCase().includes('crunchyroll') ||
        key.toLowerCase().includes('subtitle') ||
        key.toLowerCase().includes('caption')
      );
      
      debugLog("🔍 Found potential player objects:", playerKeys);
      
      playerKeys.forEach(key => {
        try {
          const obj = window[key];
          if (obj && typeof obj === 'object') {
            debugLog(`📦 ${key}:`, obj);
            
            // オブジェクトのメソッドをチェック
            const methods = Object.getOwnPropertyNames(obj).filter(prop => typeof obj[prop] === 'function');
            if (methods.length > 0) {
              debugLog(`  Methods:`, methods);
            }
            
            // 字幕関連のプロパティを探す
            const subtitleProps = Object.keys(obj).filter(prop => 
              prop.toLowerCase().includes('subtitle') || 
              prop.toLowerCase().includes('caption') ||
              prop.toLowerCase().includes('track') ||
              prop.toLowerCase().includes('vtt')
            );
            
            if (subtitleProps.length > 0) {
              debugLog(`  Subtitle properties:`, subtitleProps);
              subtitleProps.forEach(prop => {
                debugLog(`    ${prop}:`, obj[prop]);
              });
            }
          }
        } catch (error) {
          // エラーは無視
        }
      });
    };
    
    checkGlobalObjects();
    
    // React や Vue の DevTools hook を利用
    if (window.__REACT_DEVTOOLS_GLOBAL_HOOK__) {
      debugLog("⚛️ React DevTools detected, analyzing fiber tree...");
      // React fiber tree の解析は複雑なので、ここでは基本的なログのみ
    }
    
    // より深い DOM 解析
    const analyzeVilosElements = () => {
      const vilosRoot = document.getElementById('vilosRoot');
      if (vilosRoot) {
        debugLog("🎯 Found vilosRoot, analyzing...");
        
        // React fiber ノードへアクセス試行
        const fiberKey = Object.keys(vilosRoot).find(key => key.startsWith('__reactFiber'));
        if (fiberKey) {
          debugLog("⚛️ Found React fiber node");
          const fiber = vilosRoot[fiberKey];
          // fiber tree の詳細解析は必要に応じて実装
        }
      }
    };
    
    analyzeVilosElements();
    
    // 手動テスト機能をグローバルスコープに確実に設定
    setupTestFunctions();
    
    debugLog("💡 Manual test functions available:");
    debugLog("  testSubtitleDetection('your-url-here') - Test any URL");
    debugLog("  testCrunchyrollUrl() - Test with actual Crunchyroll pattern");
  };
  
  // 各機能を初期化
  monitorWorkers();
  analyzeBlobUrls();
  
  // 複数のタイミングでインターセプト試行
  setTimeout(interceptCrunchyrollPlayer, 1000);
  setTimeout(interceptCrunchyrollPlayer, 5000);
  setTimeout(interceptCrunchyrollPlayer, 10000);
  setTimeout(interceptCrunchyrollPlayer, 20000);
}

// テスト関数をグローバルスコープに設定
function setupTestFunctions() {
  // より広範囲な検出パターン（detectSubtitleUrls関数内のパターンを参照）
  const testSubtitlePatterns = [
    '.vtt', '.srt', '.ass', '.ssa', 
    'subtitle', 'caption', 'cc', 'text_track',
    '/subs/', '/captions/', '/text/', '/tracks/',
    'vilos', 'crunchyroll', 'beta-api', 
    'v.vrv.co/evs3', 'sub-f1.vtt', 'sub-f2.vtt',
    'Policy=', 'Key-Pair-Id=', 'Signature=',
    'manifest', 'm3u8', 'dash', 'mpd'
  ];
  
  const testIsCrunchyrollSubtitleUrl = (url) => {
    if (!url || typeof url !== 'string') return false;
    const lowerUrl = url.toLowerCase();
    
    if (lowerUrl.includes('v.vrv.co/evs3') && lowerUrl.includes('.vtt')) {
      return true;
    }
    
    if (lowerUrl.includes('.vtt') && lowerUrl.includes('policy=') && lowerUrl.includes('signature=')) {
      return true;
    }
    
    return false;
  };
  
  const testIsSubtitleUrl = (url) => {
    if (!url || typeof url !== 'string') return false;
    const lowerUrl = url.toLowerCase();
    return testSubtitlePatterns.some(pattern => lowerUrl.includes(pattern));
  };
  
  // 手動テスト機能（強化版）
  window.testSubtitleDetection = function(url) {
    debugLog("🧪 Manual test for URL:", url);
    
    const results = {
      isCrunchyroll: testIsCrunchyrollSubtitleUrl(url),
      isGeneral: testIsSubtitleUrl(url),
      patterns: []
    };
    
    // どのパターンにマッチしたかを詳細表示
    testSubtitlePatterns.forEach(pattern => {
      if (url.toLowerCase().includes(pattern)) {
        results.patterns.push(pattern);
      }
    });
    
    debugLog("🔍 Detection results:", results);
    
    if (results.isCrunchyroll) {
      debugLog("🎯 ✅ Crunchyroll-specific pattern detected!");
      chrome.runtime.sendMessage({
        type: "detectSubtitleUrl",
        url: url
      });
      return true;
    } else if (results.isGeneral) {
      debugLog("✅ General subtitle pattern detected");
      chrome.runtime.sendMessage({
        type: "detectSubtitleUrl",
        url: url
      });
      return true;
    } else {
      debugLog("❌ URL would not be detected");
      return false;
    }
  };
  
  // 実際のCrunchyroll URLでテスト
  window.testCrunchyrollUrl = function() {
    const testUrl = "https://v.vrv.co/evs3/d5435b887e8d49d9a413543c01177d94/assets/f915d7880dde7624b2a31652bfe5cbad_29861.txt/sub-f1.vtt?Policy=test";
    debugLog("🎯 Testing actual Crunchyroll URL pattern...");
    return window.testSubtitleDetection(testUrl);
  };
  
  debugLog("🧪 Test functions loaded successfully");
}

// 拡張機能の状態確認用デバッグ関数
function setupGlobalDebugFunctions() {
  // 拡張機能の状態確認
  window.crunchyrollTranslatorStatus = function() {
    console.log("🔍 Crunchyroll Translator Extension Status:");
    console.log("  Extension loaded:", !!window.testSubtitleDetection);
    console.log("  Current URL:", window.location.href);
    console.log("  Video elements:", document.querySelectorAll('video').length);
    console.log("  Vilos elements:", document.querySelectorAll('[id*="vilos"]').length);
    console.log("  Translation overlay:", !!document.getElementById('crunchyroll-translation-overlay'));
    console.log("  Translating:", isTranslating);
    console.log("  Last subtitle:", lastTranslatedText || "(none)");
    return true;
  };
  
  // 手動で字幕URL検出をトリガー
  window.triggerSubtitleDetection = function() {
    console.log("🚀 Manually triggering subtitle detection...");
    detectSubtitleUrls();
    return true;
  };
  
  // 拡張機能の再初期化
  window.reinitializeExtension = function() {
    console.log("🔄 Reinitializing Crunchyroll Translator...");
    initialize();
    return true;
  };

  window.toggleTranslatorDebug = function(enabled = true) {
    debugEnabled = !!enabled;
    console.log(`🧪 Debug logs ${debugEnabled ? "enabled" : "disabled"}`);
    return true;
  };

  window.toggleTranslatorStatus = function(enabled = true) {
    setStatusBadgeEnabled(enabled);
    console.log(`🧭 Status badge ${enabled ? "enabled" : "disabled"}`);
    return true;
  };
  
  console.log("🛠️ Debug functions available:");
  console.log("  crunchyrollTranslatorStatus() - Check extension status");
  console.log("  triggerSubtitleDetection() - Manually trigger detection");
  console.log("  reinitializeExtension() - Reinitialize extension");
  console.log("  toggleTranslatorDebug(true|false) - Toggle debug logs");
  console.log("  toggleTranslatorStatus(true|false) - Toggle status badge");
}

function setupCommandBridge() {
  if (commandBridgeAttached) return;

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data || {};
    if (data.source !== "cr-translator-command") return;

    if (data.type === "status") {
      const status = {
        url: window.location.href,
        isTranslating,
        lastSubtitle: lastTranslatedText || "",
        overlay: !!document.getElementById("crunchyroll-translation-overlay"),
        debugEnabled
      };
      console.log("🔍 Crunchyroll Translator Status:", status);
      window.postMessage({ source: "cr-translator", type: "status", status }, "*");
    } else if (data.type === "toggleDebug") {
      debugEnabled = !!data.enabled;
      console.log(`🧪 Debug logs ${debugEnabled ? "enabled" : "disabled"}`);
      window.postMessage({ source: "cr-translator", type: "toggleDebug", enabled: debugEnabled }, "*");
    }
  });

  commandBridgeAttached = true;
}

// 初期化関数
function initialize() {
    console.log("🚀 Initializing Crunchyroll Translator...");
    
    // テスト関数を最初に設定
    setupTestFunctions();
    setupGlobalDebugFunctions();
    setupCommandBridge();
    
    setupNetworkMonitor();
    setupMutationObserver();
    startPeriodicCheck();
    detectSubtitleUrls();
    loadTranslationSettings();
    
    console.log("✅ Crunchyroll Translator initialization complete");
    console.log("🧪 Available functions: testSubtitleDetection, testCrunchyrollUrl, crunchyrollTranslatorStatus");
    logStatus("拡張機能を初期化しました", "info");
}

// ページの読み込みが完了したら監視を開始
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialize);
} else {
    initialize();
}

// ページ遷移時に監視を再開始
let currentUrl = location.href;
setInterval(() => {
    if (location.href !== currentUrl) {
        currentUrl = location.href;
        
        // 全てのタイマーをクリア
        if (subtitleCheckInterval) {
            clearInterval(subtitleCheckInterval);
        }
        clearTimeout(translationTimeout);
        clearTimeout(currentTranslationTimer);
        
        // 翻訳をクリア
        cleanupExistingTranslations(true); // 強制クリア
        lastTranslatedText = "";
        detectedSubtitleUrls.clear();
        performanceEntryCursor = 0;
        
        setTimeout(() => {
            setupMutationObserver(); // 実際には何もしない
            startPeriodicCheck();
            setupNetworkMonitor();
            detectSubtitleUrls();
            loadTranslationSettings();
        }, 1000);
    }
}, 1000);

// 進捗表示UI
let progressContainer = null;
let progressBar = null;
let progressText = null;

function createProgressUI() {
  if (isInIframe()) return null;
  if (progressContainer) return progressContainer;
  
  progressContainer = document.createElement('div');
  progressContainer.id = 'crunchyroll-preload-progress';
  progressContainer.style.cssText = `
    position: fixed !important;
    top: 20px !important;
    right: 20px !important;
    width: 320px !important;
    background-color: rgba(30, 30, 30, 0.95) !important;
    color: white !important;
    padding: 16px !important;
    border-radius: 12px !important;
    font-family: Arial, sans-serif !important;
    font-size: 13px !important;
    z-index: 2147483647 !important;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.4) !important;
    border: 1px solid rgba(255, 165, 0, 0.3) !important;
    backdrop-filter: blur(10px) !important;
  `;
  
  // ヘッダー
  const header = document.createElement('div');
  header.style.cssText = `
    display: flex !important;
    align-items: center !important;
    margin-bottom: 12px !important;
    font-weight: bold !important;
  `;
  header.innerHTML = `
    <span style="margin-right: 8px;">🔄</span>
    字幕事前翻訳中...
  `;
  
  // 進捗バー
  const progressBarContainer = document.createElement('div');
  progressBarContainer.style.cssText = `
    width: 100% !important;
    height: 8px !important;
    background-color: rgba(255, 255, 255, 0.2) !important;
    border-radius: 4px !important;
    overflow: hidden !important;
    margin-bottom: 8px !important;
  `;
  
  progressBar = document.createElement('div');
  progressBar.style.cssText = `
    height: 100% !important;
    background: linear-gradient(90deg, #ff6b35, #f7931e) !important;
    border-radius: 4px !important;
    transition: width 0.3s ease !important;
    width: 0% !important;
  `;
  
  progressBarContainer.appendChild(progressBar);
  
  // 進捗テキスト
  progressText = document.createElement('div');
  progressText.style.cssText = `
    font-size: 12px !important;
    color: rgba(255, 255, 255, 0.8) !important;
    line-height: 1.4 !important;
  `;
  
  progressContainer.appendChild(header);
  progressContainer.appendChild(progressBarContainer);
  progressContainer.appendChild(progressText);
  
  document.body.appendChild(progressContainer);
  
  return progressContainer;
}

function updateProgress(progress, processed, total, error = null) {
  if (!progressContainer) createProgressUI();
  if (!progressContainer) return;
  
  if (progressBar) {
    progressBar.style.width = `${progress}%`;
  }
  
  if (progressText) {
    let text = `${processed}/${total} (${progress}%)`;
    if (error) {
      text += `\n⚠️ ${error}`;
      progressText.style.color = 'rgba(255, 200, 200, 0.9) !important';
    }
    progressText.textContent = text;
  }
}

function hideProgress(success = true, finalMessage = '') {
  if (!progressContainer) return;
  
  if (success && finalMessage) {
    // 成功メッセージを表示
    const header = progressContainer.querySelector('div');
    if (header) {
      header.innerHTML = `<span style="margin-right: 8px;">✅</span>${finalMessage}`;
    }
    if (progressBar) {
      progressBar.style.background = 'linear-gradient(90deg, #4caf50, #8bc34a) !important';
    }
  }
  
  // フェードアウトして削除
  progressContainer.style.transition = 'opacity 0.5s ease !important';
  progressContainer.style.opacity = '0';
  
  setTimeout(() => {
    if (progressContainer && progressContainer.parentNode) {
      progressContainer.parentNode.removeChild(progressContainer);
    }
    progressContainer = null;
    progressBar = null;
    progressText = null;
  }, success ? 2000 : 500);
}

// 事前翻訳完了通知を表示
function showPreloadNotification(count, errors = 0) {
  let message = `字幕事前翻訳完了: ${count}件`;
  if (errors > 0) {
    message += ` (${errors}件エラー)`;
  }
  
  hideProgress(true, message);
}

// ハイブリッドモードのフォールバック通知
function showHybridFallbackNotification(message) {
  const notification = document.createElement('div');
  notification.style.cssText = `
    position: fixed !important;
    top: 20px !important;
    right: 20px !important;
    width: 320px !important;
    background-color: rgba(255, 193, 7, 0.95) !important;
    color: #856404 !important;
    padding: 16px !important;
    border-radius: 8px !important;
    font-family: Arial, sans-serif !important;
    font-size: 13px !important;
    font-weight: bold !important;
    z-index: 2147483647 !important;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3) !important;
    border: 1px solid rgba(255, 193, 7, 0.6) !important;
  `;
  
  notification.innerHTML = `
    <div style="display: flex; align-items: center; margin-bottom: 8px;">
      <span style="margin-right: 8px;">🔀</span>
      ハイブリッドモード
    </div>
    <div style="font-weight: normal; font-size: 12px; line-height: 1.4;">
      ${message}
    </div>
  `;
  
  document.body.appendChild(notification);
  
  // 5秒後に削除
  setTimeout(() => {
    if (notification.parentNode) {
      notification.parentNode.removeChild(notification);
    }
  }, 5000);
}

// ローカル翻訳メッセージハンドラ
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === "localTranslate") {
    translateWithLocalAPI(request.text)
      .then(translation => {
        sendResponse({ translation: translation });
      })
      .catch(error => {
        sendResponse({ error: error.message });
      });
    return true; // 非同期レスポンスを示す
  } else if (request.type === "testLocalTranslation") {
    // ローカル翻訳の可用性をテスト
    testLocalTranslationAvailability()
      .then(available => {
        sendResponse({ available: available });
      })
      .catch(error => {
        console.error("Test local translation error:", error);
        sendResponse({ available: false, error: error.message });
      });
    return true; // 非同期レスポンスを示す
  } else if (request.type === "subtitlesPreloaded") {
    // 事前翻訳完了通知
    console.log(`Pre-translation completed: ${request.count} subtitles from ${request.url}`);
    if (request.errors !== undefined) {
      showPreloadNotification(request.count, request.errors);
      if (request.stats) {
        console.log('Pre-translation stats:', request.stats);
      }
    } else {
      showPreloadNotification(request.count);
    }
    updateTranslationStatus({
      preloadCompletedCount: request.count,
      preloadTotal: request.stats?.total || request.count || 0,
      preloadProcessed: request.stats?.processed || request.count || 0,
      cacheReady: true
    });
    logStatus(`事前翻訳完了: ${request.count}件`, request.errors ? "warn" : "success");
    sendResponse({ received: true });
  } else if (request.type === "preloadProgress") {
    // 事前翻訳進捗更新
    updateProgress(
      request.progress, 
      request.processed, 
      request.total, 
      request.error
    );
    if (request.progress === 0) {
      logStatus("事前翻訳を開始しました", "info");
    }
    updateTranslationStatus({
      preloadTotal: request.total || 0,
      preloadProcessed: request.processed || 0,
      cacheReady: request.total > 0
    });
    sendResponse({ received: true });
  } else if (request.type === "hybridFallback") {
    // ハイブリッドモードのフォールバック通知
    console.log("🔀 Hybrid mode fallback:", request.message);
    showHybridFallbackNotification(request.message);
    updateTranslationStatus({ lastSource: 'realtime' });
    logStatus("ハイブリッド: リアルタイムに切り替え", "warn");
    sendResponse({ received: true });
  } else if (request.type === "preloadStarted") {
    // 事前翻訳開始通知
    console.log(`🚀 Pre-translation started in ${request.mode} mode for:`, request.url);
    createProgressUI(); // 進捗UIを表示
    updateTranslationStatus({
      preloadTotal: 0,
      preloadProcessed: 0,
      preloadCompletedCount: null,
      cacheReady: false
    });
    logStatus("事前翻訳を準備中...", "info");
    sendResponse({ received: true });
  } else if (request.type === "getEpisodeMeta") {
    sendResponse(getEpisodeMeta());
  }
});

// ローカル翻訳の可用性をテスト
async function testLocalTranslationAvailability() {
  try {
    // Chrome Translator APIの基本的な可用性をチェック
    if (!('Translator' in window) && !('translation' in window) && !('ai' in window)) {
      return false;
    }
    
    // 短いテキストで翻訳を試行
    const testResult = await translateWithLocalAPI("Hello");
    return true; // 翻訳が成功した場合
  } catch (error) {
    console.warn("Local translation test failed:", error.message);
    return false;
  }
}

// Chrome Translator API でローカル翻訳
async function translateWithLocalAPI(text) {
  // Chrome Translator APIの可用性をチェック
  if (!('Translator' in window) && !('translation' in window)) {
    throw new Error("Chrome Translator APIが利用できません。Chrome 118以降でTranslator origin trialに参加する必要があります。");
  }
  
  let Translator;
  
  // 新しいAPIと古いAPIの両方をサポート
  if (window.Translator) {
    Translator = window.Translator;
  } else if (window.translation && window.translation.createTranslator) {
    Translator = window.translation;
  } else if (window.ai && window.ai.translator) {
    Translator = window.ai.translator;
  } else {
    throw new Error("Translator APIにアクセスできません。Chrome 118以降でorigin trialが有効になっているか確認してください。");
  }
  
  try {
    // 翻訳可能性をチェック
    const availabilityParams = {
      sourceLanguage: 'en',
      targetLanguage: 'ja'
    };
    
    let availability;
    if (Translator.availability) {
      availability = await Translator.availability(availabilityParams);
    } else if (Translator.canTranslate) {
      availability = await Translator.canTranslate(availabilityParams);
    } else {
      // availability checkができない場合はそのまま進む
      availability = 'available';
    }
    
    if (availability === 'unavailable' || availability === 'no') {
      throw new Error("英語から日本語への翻訳はこのデバイスでは利用できません。");
    }
    
    if (availability === 'downloadable' || availability === 'after-download') {
      // 言語パックのダウンロードを試行
      console.log("言語パックをダウンロード中...");
      // ダウンロードプロセスを開始
      if (Translator.ready) {
        await Translator.ready(availabilityParams);
      }
      throw new Error("翻訳に必要な言語パックをダウンロード中です。しばらく待ってから再試行してください。");
    }
    
    // 翻訳インスタンスを作成
    let translator;
    if (Translator.create) {
      translator = await Translator.create(availabilityParams);
    } else if (Translator.createTranslator) {
      translator = await Translator.createTranslator(availabilityParams);
    } else {
      throw new Error("翻訳インスタンスを作成できません。");
    }
    
    // 翻訳実行
    const translation = await translator.translate(text);
    
    // リソースクリーンアップ
    if (translator.destroy) {
      translator.destroy();
    } else if (translator.close) {
      translator.close();
    }
    
    return translation;
    
  } catch (error) {
    console.error("Local translation error:", error);
    
    // より詳細なエラーメッセージを提供
    if (error.message.includes('NotSupportedError')) {
      throw new Error('このブラウザではローカル翻訳がサポートされていません。Chrome 118以降でorigin trialを有効にしてください。');
    } else if (error.message.includes('NotAllowedError')) {
      throw new Error('ローカル翻訳の権限が拒否されました。ブラウザの設定を確認してください。');
    } else if (error.message.includes('NetworkError')) {
      throw new Error('言語パックのダウンロードに失敗しました。インターネット接続を確認してください。');
    }
    
    throw new Error(`ローカル翻訳エラー: ${error.message}`);
  }
}

// 即座にテスト関数を利用可能にする（フォールバック）
try {
  setupTestFunctions();
  console.log("✅ Test functions set up successfully");
} catch (error) {
  console.error("❌ Failed to set up test functions:", error);
}

// より簡単にアクセスできるテスト関数を直接定義
window.testCR = function(url) {
  const testUrl = url || "https://v.vrv.co/evs3/d5435b887e8d49d9a413543c01177d94/assets/f915d7880dde7624b2a31652bfe5cbad_29861.txt/sub-f1.vtt?Policy=test";
  console.log("🧪 Testing URL:", testUrl);
  
  const isVrv = testUrl.includes('v.vrv.co/evs3') && testUrl.includes('.vtt');
  const isVtt = testUrl.includes('.vtt');
  const hasPolicy = testUrl.includes('Policy=');
  
  console.log("🔍 Test results:", {
    isVrv: isVrv,
    isVtt: isVtt,
    hasPolicy: hasPolicy,
    wouldDetect: isVrv || (isVtt && hasPolicy)
  });
  
  if (isVrv || (isVtt && hasPolicy)) {
    console.log("✅ URL would be detected!");
    try {
      chrome.runtime.sendMessage({
        type: "detectSubtitleUrl",
        url: testUrl
      });
      console.log("📤 Message sent to background script");
    } catch (error) {
      console.error("❌ Failed to send message:", error);
    }
    return true;
  } else {
    console.log("❌ URL would NOT be detected");
    return false;
  }
};

window.statusCR = function() {
  console.log("🔍 Crunchyroll Translator Status:");
  console.log("  testCR function:", typeof window.testCR);
  console.log("  statusCR function:", typeof window.statusCR);
  console.log("  Video elements:", document.querySelectorAll('video').length);
  console.log("  Vilos elements:", document.querySelectorAll('[id*="vilos"]').length);
  console.log("  Translation elements:", document.querySelectorAll('.crunchyroll-translated-subtitle').length);
  return true;
};

console.log("🛠️ Simple test functions available: testCR(), statusCR()");

// ページがアンロードされる際にタイマーを停止
window.addEventListener('beforeunload', () => {
    if (subtitleCheckInterval) {
        clearInterval(subtitleCheckInterval);
    }
    clearTimeout(translationTimeout);
    clearTimeout(currentTranslationTimer);
});

// デバッグ用：拡張機能の状態を定期的にチェック
setInterval(() => {
  if (!window.testSubtitleDetection) {
    console.warn("⚠️ Test functions missing, reloading...");
    setupTestFunctions();
  }
}, 10000); // 10秒ごとにチェック
