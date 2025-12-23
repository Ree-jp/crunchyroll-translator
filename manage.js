const cacheTableBody = document.getElementById('cacheTableBody');
const emptyState = document.getElementById('emptyState');
const refreshButton = document.getElementById('refreshButton');
const clearButton = document.getElementById('clearButton');

function formatTime(ts) {
  if (!ts) return '-';
  const date = new Date(ts);
  return date.toLocaleString();
}

function renderRows(entries) {
  cacheTableBody.innerHTML = '';
  if (!entries || entries.length === 0) {
    emptyState.style.display = 'block';
    return;
  }

  emptyState.style.display = 'none';

  entries.forEach((entry) => {
    const row = document.createElement('tr');

    const titleCell = document.createElement('td');
    titleCell.className = 'title-cell';
    const seriesLine = entry.seriesTitle ? entry.seriesTitle : '不明';
    const episodeLine = entry.episodeTitle ? entry.episodeTitle : '不明';
    const seriesDiv = document.createElement('div');
    const seriesStrong = document.createElement('strong');
    seriesStrong.textContent = seriesLine;
    seriesDiv.appendChild(seriesStrong);
    const episodeDiv = document.createElement('div');
    episodeDiv.className = 'muted';
    episodeDiv.textContent = episodeLine;
    titleCell.appendChild(seriesDiv);
    titleCell.appendChild(episodeDiv);

    const urlCell = document.createElement('td');
    urlCell.className = 'url-cell';
    urlCell.textContent = entry.url;

    const countCell = document.createElement('td');
    const pill = document.createElement('span');
    pill.className = 'pill';
    pill.textContent = `${entry.count}件`;
    countCell.appendChild(pill);

    const updatedCell = document.createElement('td');
    updatedCell.innerHTML = `<span class="muted">${formatTime(entry.updatedAt)}</span>`;

    const actionCell = document.createElement('td');
    const removeButton = document.createElement('button');
    removeButton.className = 'secondary';
    removeButton.textContent = '削除';
    removeButton.addEventListener('click', async () => {
      await chrome.runtime.sendMessage({ type: 'removePretranslationCache', url: entry.url });
      await loadCache();
    });
    actionCell.appendChild(removeButton);

    row.appendChild(titleCell);
    row.appendChild(urlCell);
    row.appendChild(countCell);
    row.appendChild(updatedCell);
    row.appendChild(actionCell);
    cacheTableBody.appendChild(row);
  });
}

async function loadCache() {
  const response = await chrome.runtime.sendMessage({ type: 'getPretranslationCache' });
  const entries = (response?.entries || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  renderRows(entries);
}

refreshButton.addEventListener('click', loadCache);
clearButton.addEventListener('click', async () => {
  if (!confirm('全ての事前翻訳キャッシュを削除しますか？')) return;
  await chrome.runtime.sendMessage({ type: 'clearPretranslationCache' });
  await loadCache();
});

loadCache();
