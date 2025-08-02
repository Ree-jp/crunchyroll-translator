// popup.js
document.addEventListener('DOMContentLoaded', async () => {
  // DOM要素を取得
  const tabButtons = document.querySelectorAll('.tab-button');
  const tabContents = document.querySelectorAll('.tab-content');
  const settingsForm = document.getElementById('settingsForm');
  const apiTypeSelect = document.getElementById('apiType');
  const gasUrlGroup = document.getElementById('gasUrlGroup');
  const gasOptionsGroup = document.getElementById('gasOptionsGroup');
  const apiKeyGroup = document.getElementById('apiKeyGroup');
  const gasUrlInput = document.getElementById('gasUrl');
  const gasTimeoutSelect = document.getElementById('gasTimeout');
  const fallbackToGoogleCheckbox = document.getElementById('fallbackToGoogle');
  const apiKeyInput = document.getElementById('apiKey');
  const statusMessage = document.getElementById('statusMessage');
  const sessionCharsElement = document.getElementById('sessionChars');
  const totalCharsElement = document.getElementById('totalChars');
  const costInfo = document.getElementById('costInfo');
  const resetButton = document.getElementById('resetButton');
  
  // API別統計要素
  const gasSessionCharsElement = document.getElementById('gasSessionChars');
  const gasTotalCharsElement = document.getElementById('gasTotalChars');
  const googleSessionCharsElement = document.getElementById('googleSessionChars');
  const googleTotalCharsElement = document.getElementById('googleTotalChars');
  const estimatedCostElement = document.getElementById('estimatedCost');

  // タブ切り替え
  tabButtons.forEach(button => {
    button.addEventListener('click', () => {
      const targetTab = button.dataset.tab;
      
      // タブボタンの状態更新
      tabButtons.forEach(btn => btn.classList.remove('active'));
      button.classList.add('active');
      
      // タブコンテンツの表示切り替え
      tabContents.forEach(content => {
        content.classList.remove('active');
      });
      document.getElementById(`${targetTab}-tab`).classList.add('active');
      
      // 統計タブを開いた時にデータを更新
      if (targetTab === 'stats') {
        loadStats();
      }
    });
  });

  // API選択時の表示切り替え
  apiTypeSelect.addEventListener('change', () => {
    const apiType = apiTypeSelect.value;
    if (apiType === 'gas') {
      gasUrlGroup.style.display = 'block';
      gasOptionsGroup.style.display = 'block';
      apiKeyGroup.style.display = 'none';
    } else {
      gasUrlGroup.style.display = 'none';
      gasOptionsGroup.style.display = 'none';
      apiKeyGroup.style.display = 'block';
    }
  });

  // 設定を読み込み
  async function loadSettings() {
    try {
      const settings = await chrome.runtime.sendMessage({ type: 'getSettings' });
      apiTypeSelect.value = settings.apiType;
      gasUrlInput.value = settings.gasUrl;
      gasTimeoutSelect.value = settings.gasTimeout.toString();
      fallbackToGoogleCheckbox.checked = settings.fallbackToGoogle;
      apiKeyInput.value = settings.apiKey;
      
      // API選択に応じて表示を切り替え
      apiTypeSelect.dispatchEvent(new Event('change'));
      
      // コスト情報を更新
      updateCostInfo(settings.apiType);
    } catch (error) {
      console.error('Error loading settings:', error);
    }
  }

  // 統計を読み込み
  async function loadStats() {
    try {
      const response = await chrome.runtime.sendMessage({ type: 'getStats' });
      // 全体統計
      sessionCharsElement.textContent = response.session.toLocaleString();
      totalCharsElement.textContent = response.total.toLocaleString();
      
      // API別統計
      gasSessionCharsElement.textContent = response.gas.session.toLocaleString();
      gasTotalCharsElement.textContent = response.gas.total.toLocaleString();
      googleSessionCharsElement.textContent = response.google.session.toLocaleString();
      googleTotalCharsElement.textContent = response.google.total.toLocaleString();
      
      // Google Cloud APIの推定コスト計算（$20 per 1M characters）
      const googleTotalCost = (response.google.total / 1000000) * 20;
      estimatedCostElement.textContent = googleTotalCost.toFixed(2);
      
    } catch (error) {
      console.error('Error loading stats:', error);
      sessionCharsElement.textContent = 'エラー';
      totalCharsElement.textContent = 'エラー';
    }
  }

  // コスト情報を更新
  function updateCostInfo(apiType) {
    if (apiType === 'gas') {
      costInfo.textContent = 'Google Apps Script使用中（完全無料）';
      costInfo.style.backgroundColor = '#d4edda';
      costInfo.style.color = '#155724';
    } else {
      costInfo.textContent = 'Google Cloud Translation API使用中（1百万文字あたり$20）';
      costInfo.style.backgroundColor = '#fff3cd';
      costInfo.style.color = '#856404';
    }
  }

  // ステータスメッセージを表示
  function showStatus(message, isError = false) {
    statusMessage.textContent = message;
    statusMessage.className = `status-message ${isError ? 'status-error' : 'status-success'}`;
    statusMessage.style.display = 'block';
    
    setTimeout(() => {
      statusMessage.style.display = 'none';
    }, 3000);
  }

  // 設定を保存
  settingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const settings = {
      apiType: apiTypeSelect.value,
      gasUrl: gasUrlInput.value.trim(),
      apiKey: apiKeyInput.value.trim()
    };
    
    // バリデーション
    if (settings.apiType === 'gas' && !settings.gasUrl) {
      showStatus('Google Apps Script URLを入力してください', true);
      return;
    }
    
    if (settings.apiType === 'google' && !settings.apiKey) {
      showStatus('Google Cloud API Keyを入力してください', true);
      return;
    }
    
    try {
      await chrome.runtime.sendMessage({ 
        type: 'saveSettings', 
        settings: settings 
      });
      showStatus('設定を保存しました');
      updateCostInfo(settings.apiType);
    } catch (error) {
      console.error('Error saving settings:', error);
      showStatus('設定の保存に失敗しました', true);
    }
  });

  // セッション統計をリセット
  resetButton.addEventListener('click', async () => {
    try {
      await chrome.runtime.sendMessage({ type: 'resetSession' });
      await loadStats();
      showStatus('セッション統計をリセットしました');
    } catch (error) {
      console.error('Error resetting session stats:', error);
      showStatus('リセットに失敗しました', true);
    }
  });

  // 初期化
  await loadSettings();
  await loadStats();
});