// content.js
let lastTranslatedText = ""; // 最後に翻訳したテキストを保持
let translationTimeout = null; // 翻訳処理のタイムアウト
let subtitleCheckInterval = null; // 定期的な字幕チェック用
let currentTranslationTimer = null; // 翻訳表示タイマー
let lastSubtitleTime = 0; // 最後に字幕が変わった時刻
let isTranslating = false; // 翻訳処理中フラグ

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

function findSubtitleElement() {
  const subtitleElement = document.querySelector('#vilosVttJs > div > div > div > b');
  
  if (subtitleElement && subtitleElement.textContent.trim()) {
    return subtitleElement;
  }
  
  return null;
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
      
      // 新しい字幕が出現 - 既存の翻訳を即座にクリア
      lastSubtitleTime = currentTime;
      cleanupExistingTranslations(true); // 強制的に全てクリア
      isTranslating = true; // 翻訳処理開始
      
      // 翻訳リクエストを送信
      chrome.runtime.sendMessage({ type: "translate", text: currentText }, (response) => {
        isTranslating = false; // 翻訳処理終了
        
        if (chrome.runtime.lastError) {
          console.error("Runtime error:", chrome.runtime.lastError);
          return;
        }
        
        if (response && response.translation) {
          const currentSubtitleElement = findSubtitleElement();
          if (currentSubtitleElement && currentSubtitleElement.textContent.trim() === currentText) {
            // 翻訳追加前にもう一度クリア（非同期処理での重複防止）
            cleanupExistingTranslations(true);
            addTranslation(currentSubtitleElement, response.translation);
            lastTranslatedText = currentText;
          }
        } else if (response && response.error) {
          console.error("Translation error:", response.error);
        }
      });
    }
  } else {
    // 字幕がない場合は翻訳もクリア
    if (lastTranslatedText && (currentTime - lastSubtitleTime > 1000)) {
      cleanupExistingTranslations(true);
      lastTranslatedText = "";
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

// 初期化関数
function initialize() {
    setupMutationObserver();
    startPeriodicCheck();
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
        
        setTimeout(() => {
            setupMutationObserver(); // 実際には何もしない
            startPeriodicCheck();
        }, 1000);
    }
}, 1000);

// ページがアンロードされる際にタイマーを停止
window.addEventListener('beforeunload', () => {
    if (subtitleCheckInterval) {
        clearInterval(subtitleCheckInterval);
    }
    clearTimeout(translationTimeout);
    clearTimeout(currentTranslationTimer);
});