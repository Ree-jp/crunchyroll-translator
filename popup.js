// popup.js
document.addEventListener('DOMContentLoaded', async () => {
  // DOM要素を取得
  const tabButtons = document.querySelectorAll('.tab-button');
  const tabContents = document.querySelectorAll('.tab-content');
  const settingsForm = document.getElementById('settingsForm');
  const openManagePageButton = document.getElementById('openManagePage');
  
  // 翻訳モード関連
  const translationModeSelect = document.getElementById('translationMode');
  const realtimeApiTypeSelect = document.getElementById('realtimeApiType');
  const preloadApiTypeSelect = document.getElementById('preloadApiType');
  const preloadApiGroup = document.getElementById('preloadApiGroup');
  
  // 既存のAPI設定関連
  const localInfoGroup = document.getElementById('localInfoGroup');
  const gasUrlGroup = document.getElementById('gasUrlGroup');
  const gasOptionsGroup = document.getElementById('gasOptionsGroup');
  const apiKeyGroup = document.getElementById('apiKeyGroup');
  const azureApiKeyGroup = document.getElementById('azureApiKeyGroup');
  const azureRegionGroup = document.getElementById('azureRegionGroup');
  
  // 入力フィールド
  const gasUrlInput = document.getElementById('gasUrl');
  const gasTimeoutSelect = document.getElementById('gasTimeout');
  const fallbackToGoogleCheckbox = document.getElementById('fallbackToGoogle');
  const apiKeyInput = document.getElementById('apiKey');
  const azureApiKeyInput = document.getElementById('azureApiKey');
  const azureRegionSelect = document.getElementById('azureRegion');
  
  // ステータス表示
  const statusMessage = document.getElementById('statusMessage');
  const sessionCharsElement = document.getElementById('sessionChars');
  const totalCharsElement = document.getElementById('totalChars');
  const costInfo = document.getElementById('costInfo');
  const resetButton = document.getElementById('resetButton');
  
  // API別統計要素
  const localSessionCharsElement = document.getElementById('localSessionChars');
  const localTotalCharsElement = document.getElementById('localTotalChars');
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

  // 翻訳モード選択時の表示切り替え
  translationModeSelect.addEventListener('change', () => {
    const mode = translationModeSelect.value;
    if (mode === 'realtime') {
      preloadApiGroup.style.display = 'none';
    } else {
      preloadApiGroup.style.display = 'block';
    }
    updateApiGroupVisibility();
  });

  // API選択時の表示切り替え
  function updateApiGroupVisibility() {
    const mode = translationModeSelect.value;
    const realtimeApi = realtimeApiTypeSelect.value;
    const preloadApi = preloadApiTypeSelect.value;
    
    // 必要なAPIタイプを決定
    const requiredApis = new Set([realtimeApi]);
    if (mode !== 'realtime') {
      requiredApis.add(preloadApi);
    }
    
    // 各APIグループの表示状態を更新
    localInfoGroup.style.display = requiredApis.has('local') ? 'block' : 'none';
    gasUrlGroup.style.display = requiredApis.has('gas') ? 'block' : 'none';
    gasOptionsGroup.style.display = requiredApis.has('gas') ? 'block' : 'none';
    apiKeyGroup.style.display = requiredApis.has('google') ? 'block' : 'none';
    azureApiKeyGroup.style.display = requiredApis.has('azure') ? 'block' : 'none';
    azureRegionGroup.style.display = requiredApis.has('azure') ? 'block' : 'none';
  }

  realtimeApiTypeSelect.addEventListener('change', updateApiGroupVisibility);
  preloadApiTypeSelect.addEventListener('change', updateApiGroupVisibility);

  // 設定を読み込み
  async function loadSettings() {
    try {
      const settings = await chrome.runtime.sendMessage({ type: 'getSettings' });
      
      // 新しい設定項目
      translationModeSelect.value = settings.translationMode || 'realtime';
      realtimeApiTypeSelect.value = settings.realtimeApiType || settings.apiType || 'gas';
      preloadApiTypeSelect.value = settings.preloadApiType || settings.apiType || 'gas';
      
      // 既存の設定項目
      gasUrlInput.value = settings.gasUrl || '';
      gasTimeoutSelect.value = settings.gasTimeout?.toString() || '8000';
      fallbackToGoogleCheckbox.checked = settings.fallbackToGoogle !== false;
      apiKeyInput.value = settings.apiKey || '';
      azureApiKeyInput.value = settings.azureApiKey || '';
      azureRegionSelect.value = settings.azureRegion || 'global';
      
      // 表示を更新
      translationModeSelect.dispatchEvent(new Event('change'));
      
      // コスト情報を更新
      updateCostInfo(realtimeApiTypeSelect.value);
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
      localSessionCharsElement.textContent = response.local.session.toLocaleString();
      localTotalCharsElement.textContent = response.local.total.toLocaleString();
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
    if (apiType === 'local') {
      costInfo.textContent = 'ローカル翻訳使用中（完全無料・オフライン対応）';
      costInfo.style.backgroundColor = '#d1ecf1';
      costInfo.style.color = '#0c5460';
    } else if (apiType === 'gas') {
      costInfo.textContent = 'Google Apps Script使用中（完全無料）';
      costInfo.style.backgroundColor = '#d4edda';
      costInfo.style.color = '#155724';
    } else if (apiType === 'azure') {
      costInfo.textContent = 'Azure Translation API使用中（月200万文字無料、超過分$10/100万文字）';
      costInfo.style.backgroundColor = '#d1ecf1';
      costInfo.style.color = '#0c5460';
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
      // 新しい設定項目
      translationMode: translationModeSelect.value,
      realtimeApiType: realtimeApiTypeSelect.value,
      preloadApiType: preloadApiTypeSelect.value,
      
      // 既存の設定項目（下位互換性のため保持）
      apiType: realtimeApiTypeSelect.value, // デフォルトはリアルタイム翻訳API
      gasUrl: gasUrlInput.value.trim(),
      gasTimeout: parseInt(gasTimeoutSelect.value),
      fallbackToGoogle: fallbackToGoogleCheckbox.checked,
      apiKey: apiKeyInput.value.trim(),
      azureApiKey: azureApiKeyInput.value.trim(),
      azureRegion: azureRegionSelect.value
    };
    
    // バリデーション
    const requiredApis = new Set([settings.realtimeApiType]);
    if (settings.translationMode !== 'realtime') {
      requiredApis.add(settings.preloadApiType);
    }
    
    if (requiredApis.has('gas') && !settings.gasUrl) {
      showStatus('Google Apps Script URLを入力してください', true);
      return;
    }
    
    if (requiredApis.has('google') && !settings.apiKey) {
      showStatus('Google Cloud API Keyを入力してください', true);
      return;
    }
    
    if (requiredApis.has('azure') && !settings.azureApiKey) {
      showStatus('Azure Translation API Keyを入力してください', true);
      return;
    }
    
    try {
      await chrome.runtime.sendMessage({ 
        type: 'saveSettings', 
        settings: settings 
      });
      showStatus('設定を保存しました');
      updateCostInfo(settings.realtimeApiType);
    } catch (error) {
      console.error('Error saving settings:', error);
      showStatus('設定の保存に失敗しました', true);
    }
  });

  openManagePageButton.addEventListener('click', () => {
    if (chrome.runtime.openOptionsPage) {
      chrome.runtime.openOptionsPage();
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

  // ローカル翻訳の状態をチェック
  async function checkLocalTranslationStatus() {
    try {
      const response = await chrome.runtime.sendMessage({ type: 'checkLocalTranslation' });
      
      if (response && response.available === false) {
        // ローカル翻訳が利用できない場合の警告を追加
        const localInfoGroup = document.getElementById('localInfoGroup');
        if (localInfoGroup) {
          const warningDiv = document.createElement('div');
          warningDiv.className = 'api-info';
          warningDiv.style.backgroundColor = '#fff3cd';
          warningDiv.style.color = '#856404';
          warningDiv.style.borderColor = '#ffeaa7';
          warningDiv.innerHTML = `
            ⚠️ <strong>ローカル翻訳は現在利用できません</strong><br>
            Chrome 118以降でOrigin Trialが有効になっている必要があります。<br>
            Google Apps ScriptまたはGoogle Cloud APIをご利用ください。
          `;
          localInfoGroup.appendChild(warningDiv);
        }
        
        // APIタイプがローカルの場合は自動的にGASに変更
        const currentSettings = await chrome.runtime.sendMessage({ type: 'getSettings' });
        if (currentSettings.apiType === 'local') {
          apiTypeSelect.value = 'gas';
          apiTypeSelect.dispatchEvent(new Event('change'));
          showStatus('ローカル翻訳が利用できないため、Google Apps Scriptに変更しました', false);
        }
      } else if (response && response.available === true) {
        // ローカル翻訳が利用可能な場合
        const localInfoGroup = document.getElementById('localInfoGroup');
        if (localInfoGroup) {
          const successDiv = document.createElement('div');
          successDiv.className = 'api-info';
          successDiv.style.backgroundColor = '#d4edda';
          successDiv.style.color = '#155724';
          successDiv.style.borderColor = '#c3e6cb';
          successDiv.innerHTML = `
            ✅ <strong>ローカル翻訳が利用可能です！</strong><br>
            高速・無料でプライベートな翻訳をお楽しみください。
          `;
          localInfoGroup.appendChild(successDiv);
        }
      }
    } catch (error) {
      console.error('Error checking local translation status:', error);
    }
  }

  // 初期化
  await loadSettings();
  await loadStats();
  await checkLocalTranslationStatus();
});
