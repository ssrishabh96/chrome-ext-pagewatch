/**
 * PageWatch — Side Panel Controller
 * Manages all UI interactions, view switching, watch cards, diff display, and settings.
 */

/* ─── State ─── */
let currentView = 'dashboard';
let watches = [];
let currentDiffWatchId = null;
let currentDiffIndex = 0;
let diffHistory = [];
let diffMode = 'inline';

/* ─── Initialization ─── */
document.addEventListener('DOMContentLoaded', async () => {
  await initPanel();
  setupEventListeners();
  if (window.EngagementTracker) await EngagementTracker.trackOpen();
});

async function initPanel() {
  await loadWatches();
  await loadSettings();
  renderWatches();
}

/* ─── Data Loading ─── */
async function loadWatches() {
  try {
    watches = await sendMessage({ action: 'getWatches' });
    if (!Array.isArray(watches)) watches = [];
  } catch (err) {
    console.error('Failed to load watches:', err);
    watches = [];
  }
}

async function loadSettings() {
  try {
    const settings = await sendMessage({ action: 'getSettings' });
    document.getElementById('set-default-interval').value = settings.defaultInterval;
    document.getElementById('set-notify-desktop').checked = settings.notifyDesktop;
    document.getElementById('set-noise-filter').checked = settings.noiseFilter;
    document.getElementById('set-auto-pause').value = settings.autoPauseAfter;
    document.getElementById('set-max-history').value = settings.maxHistory;
  } catch (err) {
    console.error('Failed to load settings:', err);
  }
}

/* ─── Message Helper ─── */
function sendMessage(msg) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

/* ─── Event Listeners ─── */
function setupEventListeners() {
  // Tab switching
  document.querySelectorAll('.pw-tab').forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.view));
  });

  // Header buttons
  document.getElementById('btn-add').addEventListener('click', () => showView('add'));
  document.getElementById('btn-settings').addEventListener('click', () => showView('settings'));

  // Add form
  document.getElementById('add-form').addEventListener('submit', handleAddWatch);
  document.getElementById('btn-use-current').addEventListener('click', fillCurrentTab);
  document.getElementById('btn-test-fetch').addEventListener('click', handleTestFetch);
  document.getElementById('btn-add-empty').addEventListener('click', () => showView('add'));

  // Back buttons
  document.getElementById('btn-back-add').addEventListener('click', () => showView('dashboard'));
  document.getElementById('btn-back-diff').addEventListener('click', () => showView('dashboard'));
  document.getElementById('btn-back-edit').addEventListener('click', () => showView('dashboard'));
  document.getElementById('btn-back-settings').addEventListener('click', () => showView('dashboard'));

  // Bulk actions
  document.getElementById('btn-pause-all').addEventListener('click', handlePauseAll);
  document.getElementById('btn-resume-all').addEventListener('click', handleResumeAll);

  // Edit form
  document.getElementById('edit-form').addEventListener('submit', handleEditWatch);
  document.getElementById('btn-edit-delete').addEventListener('click', handleDeleteFromEdit);

  // Settings
  document.getElementById('btn-save-settings').addEventListener('click', handleSaveSettings);
  document.getElementById('btn-export').addEventListener('click', handleExport);
  document.getElementById('import-file').addEventListener('change', handleImport);

  // Diff mode toggle
  document.querySelectorAll('.pw-toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pw-toggle-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      diffMode = btn.dataset.mode;
      renderDiff();
    });
  });

  // Diff navigation
  document.getElementById('btn-diff-prev').addEventListener('click', () => navigateDiff(-1));
  document.getElementById('btn-diff-next').addEventListener('click', () => navigateDiff(1));

  // Refresh periodically
  setInterval(async () => {
    if (currentView === 'dashboard') {
      await loadWatches();
      renderWatches();
    } else if (currentView === 'stats') {
      await renderStats();
    }
  }, 15000);
}

/* ─── View Management ─── */
function switchTab(viewName) {
  document.querySelectorAll('.pw-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.view === viewName);
    t.setAttribute('aria-selected', t.dataset.view === viewName);
  });
  showView(viewName);
}

function showView(viewName) {
  currentView = viewName;
  document.querySelectorAll('.pw-view').forEach(v => v.classList.remove('active'));
  const view = document.getElementById('view-' + viewName);
  if (view) {
    view.classList.add('active');
    if (viewName === 'stats') renderStats();
    if (viewName === 'dashboard') renderWatches();
  }

  // Show/hide tabs bar based on view
  const tabsBar = document.querySelector('.pw-tabs');
  if (['dashboard', 'stats'].includes(viewName)) {
    tabsBar.style.display = 'flex';
  } else {
    tabsBar.style.display = 'none';
  }
}

/* ─── Render Watches ─── */
function renderWatches() {
  const list = document.getElementById('watch-list');
  const empty = document.getElementById('empty-state');

  if (watches.length === 0) {
    list.style.display = 'none';
    empty.style.display = 'flex';
    document.getElementById('watch-count').textContent = '0 pages watched';
    return;
  }

  list.style.display = 'flex';
  empty.style.display = 'none';
  document.getElementById('watch-count').textContent = `${watches.length} page${watches.length !== 1 ? 's' : ''} watched`;

  list.innerHTML = watches.map(w => renderWatchCard(w)).join('');

  // Attach card event listeners
  list.querySelectorAll('[data-action]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const action = btn.dataset.action;
      const watchId = btn.closest('.pw-watch-card').dataset.id;
      handleCardAction(action, watchId);
    });
  });
}

function renderWatchCard(watch) {
  const statusClass = watch.paused ? 'paused'
    : watch.hasUnread ? 'changed'
    : watch.status === 'error' ? 'error'
    : 'active';

  const cardClass = watch.paused ? 'is-paused'
    : watch.hasUnread ? 'has-changes'
    : watch.status === 'error' ? 'is-error'
    : '';

  const lastChecked = watch.lastChecked ? formatTime(watch.lastChecked) : 'Never';
  const lastChanged = watch.lastChanged ? formatTime(watch.lastChanged) : 'Never';
  const intervalLabel = formatInterval(watch.interval);

  return `
    <div class="pw-watch-card ${cardClass}" data-id="${watch.id}">
      <div class="pw-card-top">
        <span class="pw-card-status ${statusClass}" title="${statusClass}" aria-label="Status: ${statusClass}"></span>
        <div class="pw-card-info">
          <div class="pw-card-title" title="${escapeHtml(watch.title)}">${escapeHtml(watch.title)}</div>
          <div class="pw-card-url" title="${escapeHtml(watch.url)}">${escapeHtml(truncateUrl(watch.url))}</div>
        </div>
      </div>
      <div class="pw-card-meta">
        <span title="Check interval">⏱ ${intervalLabel}</span>
        <span title="Last checked">🔍 ${lastChecked}</span>
        <span title="Total changes">📝 ${watch.totalChanges || 0} changes</span>
        ${watch.selector ? `<span title="CSS Selector">🎯 ${escapeHtml(watch.selector)}</span>` : ''}
      </div>
      ${watch.status === 'error' && watch.errorMessage ? `
        <div class="pw-card-error">${escapeHtml(watch.errorMessage)}</div>
      ` : ''}
      <div class="pw-card-actions">
        <button class="pw-card-action" data-action="toggle" title="${watch.paused ? 'Resume' : 'Pause'}">${watch.paused ? '▶ Resume' : '⏸ Pause'}</button>
        <button class="pw-card-action" data-action="check" title="Check now">🔄 Check</button>
        ${watch.hasUnread ? `<button class="pw-card-action view-changes" data-action="diff" title="View changes">👁 Changes</button>` : `<button class="pw-card-action" data-action="diff" title="View history">📜 History</button>`}
        <button class="pw-card-action" data-action="edit" title="Edit">✏️ Edit</button>
        <button class="pw-card-action danger" data-action="delete" title="Delete">🗑</button>
      </div>
    </div>
  `;
}

/* ─── Card Actions ─── */
async function handleCardAction(action, watchId) {
  switch (action) {
    case 'toggle':
      await sendMessage({ action: 'togglePause', watchId });
      await loadWatches();
      renderWatches();
      break;

    case 'check':
      showToast('Checking page...');
      const result = await sendMessage({ action: 'checkNow', watchId });
      await loadWatches();
      renderWatches();
      if (result.changed) {
        showToast('Change detected!');
      } else if (result.error) {
        showToast('Error: ' + result.error);
      } else {
        showToast('No changes detected');
      }
      break;

    case 'diff':
      await showDiffView(watchId);
      break;

    case 'edit':
      showEditView(watchId);
      break;

    case 'delete':
      if (confirm('Remove this page from monitoring?')) {
        await sendMessage({ action: 'removeWatch', watchId });
        await loadWatches();
        renderWatches();
        showToast('Watch removed');
      }
      break;
  }
}

/* ─── Add Watch ─── */
async function handleAddWatch(e) {
  e.preventDefault();

  const url = document.getElementById('add-url').value.trim();
  const title = document.getElementById('add-title').value.trim();
  const selector = document.getElementById('add-selector').value.trim();
  const interval = parseInt(document.getElementById('add-interval').value, 10);

  if (!url) return;

  const errorEl = document.getElementById('add-error');
  errorEl.style.display = 'none';

  try {
    const result = await sendMessage({
      action: 'addWatch',
      data: { url, title: title || url, selector: selector || null, interval }
    });

    if (result.error) {
      errorEl.textContent = result.error;
      errorEl.style.display = 'block';
      return;
    }

    // Reset form
    document.getElementById('add-url').value = '';
    document.getElementById('add-title').value = '';
    document.getElementById('add-selector').value = '';
    document.getElementById('add-interval').value = '60';
    document.getElementById('test-result').style.display = 'none';

    await loadWatches();
    showView('dashboard');
    renderWatches();
    showToast('Page added to watchlist!');
  } catch (err) {
    errorEl.textContent = 'Failed to add watch: ' + err.message;
    errorEl.style.display = 'block';
  }
}

async function fillCurrentTab() {
  try {
    const info = await sendMessage({ action: 'getCurrentTabInfo' });
    if (info.url) {
      document.getElementById('add-url').value = info.url;
      document.getElementById('add-title').value = info.title || '';
    }
  } catch (err) {
    showToast('Could not get current tab info');
  }
}

async function handleTestFetch() {
  const url = document.getElementById('add-url').value.trim();
  const selector = document.getElementById('add-selector').value.trim();
  const resultEl = document.getElementById('test-result');

  if (!url) {
    resultEl.textContent = 'Please enter a URL first.';
    resultEl.className = 'pw-test-result error';
    resultEl.style.display = 'block';
    return;
  }

  resultEl.textContent = 'Testing...';
  resultEl.className = 'pw-test-result';
  resultEl.style.display = 'block';

  try {
    const result = await sendMessage({ action: 'testFetch', url, selector: selector || null });
    if (result.success) {
      resultEl.textContent = `✓ Successfully fetched ${result.contentLength} characters (${result.lineCount} lines).\nPreview: ${result.preview.substring(0, 200)}...`;
      resultEl.className = 'pw-test-result success';
    } else {
      resultEl.textContent = `✗ Failed: ${result.error}`;
      resultEl.className = 'pw-test-result error';
    }
  } catch (err) {
    resultEl.textContent = `✗ Error: ${err.message}`;
    resultEl.className = 'pw-test-result error';
  }
}

/* ─── Edit Watch ─── */
function showEditView(watchId) {
  const watch = watches.find(w => w.id === watchId);
  if (!watch) return;

  document.getElementById('edit-id').value = watch.id;
  document.getElementById('edit-title').value = watch.title;
  document.getElementById('edit-selector').value = watch.selector || '';
  document.getElementById('edit-interval').value = watch.interval;

  showView('edit');
}

async function handleEditWatch(e) {
  e.preventDefault();

  const watchId = document.getElementById('edit-id').value;
  const title = document.getElementById('edit-title').value.trim();
  const selector = document.getElementById('edit-selector').value.trim();
  const interval = parseInt(document.getElementById('edit-interval').value, 10);

  await sendMessage({
    action: 'updateWatch',
    watchId,
    data: { title, selector: selector || null, interval }
  });

  await loadWatches();
  showView('dashboard');
  renderWatches();
  showToast('Watch updated');
}

async function handleDeleteFromEdit() {
  const watchId = document.getElementById('edit-id').value;
  if (confirm('Remove this page from monitoring?')) {
    await sendMessage({ action: 'removeWatch', watchId });
    await loadWatches();
    showView('dashboard');
    renderWatches();
    showToast('Watch removed');
  }
}

/* ─── Diff View ─── */
async function showDiffView(watchId) {
  currentDiffWatchId = watchId;
  const watch = watches.find(w => w.id === watchId);
  if (!watch) return;

  document.getElementById('diff-title').textContent = watch.title;

  // Mark as seen
  await sendMessage({ action: 'markSeen', watchId });

  // Load history
  diffHistory = await sendMessage({ action: 'getHistory', watchId });

  if (diffHistory.length === 0) {
    document.getElementById('diff-content').innerHTML = '<div style="padding:20px;text-align:center;color:var(--pw-text-muted);">No changes recorded yet.</div>';
    document.getElementById('diff-meta').innerHTML = '';
    document.getElementById('diff-counter').textContent = '0 / 0';
    document.getElementById('btn-diff-prev').disabled = true;
    document.getElementById('btn-diff-next').disabled = true;
    showView('diff');
    return;
  }

  currentDiffIndex = diffHistory.length - 1; // Show latest
  renderDiff();
  showView('diff');

  if (window.EngagementTracker) await EngagementTracker.trackFeature('diff_viewed');
}

function renderDiff() {
  if (diffHistory.length === 0) return;

  const entry = diffHistory[currentDiffIndex];

  // Update counter
  document.getElementById('diff-counter').textContent = `${currentDiffIndex + 1} / ${diffHistory.length}`;
  document.getElementById('btn-diff-prev').disabled = currentDiffIndex === 0;
  document.getElementById('btn-diff-next').disabled = currentDiffIndex >= diffHistory.length - 1;

  // Meta info
  const time = new Date(entry.timestamp).toLocaleString();
  document.getElementById('diff-meta').innerHTML = `
    <span>🕒 ${time}</span>
    <span class="additions">+${entry.additions || 0} added</span>
    <span class="removals">-${entry.removals || 0} removed</span>
  `;

  // Render diff
  const contentEl = document.getElementById('diff-content');

  if (diffMode === 'inline') {
    renderInlineDiff(contentEl, entry.diff);
  } else {
    renderSideBySideDiff(contentEl, entry.diff);
  }
}

function renderInlineDiff(container, diff) {
  if (!diff || !Array.isArray(diff)) {
    container.innerHTML = '<div style="padding:16px;color:var(--pw-text-muted);">Diff data unavailable for this entry.</div>';
    return;
  }

  const html = diff.map(line => {
    const cls = line.type === 'added' ? 'added'
      : line.type === 'removed' ? 'removed'
      : 'unchanged';
    return `<div class="pw-diff-line ${cls}">${escapeHtml(line.text)}</div>`;
  }).join('');

  container.innerHTML = html;
}

function renderSideBySideDiff(container, diff) {
  if (!diff || !Array.isArray(diff)) {
    container.innerHTML = '<div style="padding:16px;color:var(--pw-text-muted);">Diff data unavailable.</div>';
    return;
  }

  let leftLines = [];
  let rightLines = [];

  for (const line of diff) {
    if (line.type === 'unchanged') {
      leftLines.push({ text: line.text, type: 'unchanged' });
      rightLines.push({ text: line.text, type: 'unchanged' });
    } else if (line.type === 'removed') {
      leftLines.push({ text: line.text, type: 'removed' });
      rightLines.push({ text: '', type: 'empty' });
    } else if (line.type === 'added') {
      leftLines.push({ text: '', type: 'empty' });
      rightLines.push({ text: line.text, type: 'added' });
    }
  }

  const renderCol = (lines, label) => {
    const linesHtml = lines.map(l => {
      const cls = l.type === 'empty' ? 'unchanged' : l.type;
      return `<div class="pw-diff-line ${cls}">${escapeHtml(l.text)}</div>`;
    }).join('');
    return `<div class="pw-diff-side-col"><div class="pw-diff-side-header">${label}</div>${linesHtml}</div>`;
  };

  container.innerHTML = `<div class="pw-diff-side">${renderCol(leftLines, 'Before')}${renderCol(rightLines, 'After')}</div>`;
}

function navigateDiff(direction) {
  const newIndex = currentDiffIndex + direction;
  if (newIndex >= 0 && newIndex < diffHistory.length) {
    currentDiffIndex = newIndex;
    renderDiff();
  }
}

/* ─── Settings ─── */
async function handleSaveSettings() {
  const settings = {
    defaultInterval: parseInt(document.getElementById('set-default-interval').value, 10),
    notifyDesktop: document.getElementById('set-notify-desktop').checked,
    noiseFilter: document.getElementById('set-noise-filter').checked,
    autoPauseAfter: parseInt(document.getElementById('set-auto-pause').value, 10) || 0,
    maxHistory: parseInt(document.getElementById('set-max-history').value, 10) || 50
  };

  await sendMessage({ action: 'saveSettings', data: settings });
  showToast('Settings saved');
  showView('dashboard');
}

async function handleExport() {
  try {
    const data = await sendMessage({ action: 'exportData' });
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pagewatch-export-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Data exported');
    if (window.EngagementTracker) await EngagementTracker.trackFeature('export');
  } catch (err) {
    showToast('Export failed: ' + err.message);
  }
}

async function handleImport(e) {
  const file = e.target.files[0];
  if (!file) return;

  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const result = await sendMessage({ action: 'importData', data });
    if (result.error) {
      showToast('Import failed: ' + result.error);
    } else {
      showToast(`Imported ${result.imported} watches`);
      await loadWatches();
      renderWatches();
    }
  } catch (err) {
    showToast('Invalid file: ' + err.message);
  }

  e.target.value = '';
}

/* ─── Bulk Actions ─── */
async function handlePauseAll() {
  await sendMessage({ action: 'pauseAll' });
  await loadWatches();
  renderWatches();
  showToast('All watches paused');
}

async function handleResumeAll() {
  await sendMessage({ action: 'resumeAll' });
  await loadWatches();
  renderWatches();
  showToast('All watches resumed');
}

/* ─── Stats ─── */
async function renderStats() {
  try {
    const stats = await sendMessage({ action: 'getStats' });
    const grid = document.getElementById('stats-grid');

    grid.innerHTML = `
      <div class="pw-stat-card">
        <div class="pw-stat-value">${stats.totalPages}</div>
        <div class="pw-stat-label">Pages Watched</div>
      </div>
      <div class="pw-stat-card accent">
        <div class="pw-stat-value">${stats.activePages}</div>
        <div class="pw-stat-label">Active</div>
      </div>
      <div class="pw-stat-card warning">
        <div class="pw-stat-value">${stats.totalChanges}</div>
        <div class="pw-stat-label">Total Changes Detected</div>
      </div>
      <div class="pw-stat-card danger">
        <div class="pw-stat-value">${stats.unreadChanges}</div>
        <div class="pw-stat-label">Unread Changes</div>
      </div>
      <div class="pw-stat-card">
        <div class="pw-stat-value">${stats.pausedPages}</div>
        <div class="pw-stat-label">Paused</div>
      </div>
      <div class="pw-stat-card">
        <div class="pw-stat-value">${stats.errorPages}</div>
        <div class="pw-stat-label">Errors</div>
      </div>
      ${stats.mostActive ? `
        <div class="pw-stat-card wide">
          <div class="pw-stat-label">Most Active Page</div>
          <div style="font-size:13px;font-weight:600;margin-top:4px;color:var(--pw-text);">${escapeHtml(stats.mostActive.title)}</div>
          <div style="font-size:11px;color:var(--pw-text-muted);margin-top:2px;">${stats.mostActive.changes} changes detected</div>
        </div>
      ` : ''}
    `;
  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

/* ─── Utilities ─── */
function formatTime(ts) {
  const d = new Date(ts);
  const now = new Date();
  const diffMs = now - d;
  const diffMin = Math.floor(diffMs / 60000);

  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffMin < 1440) return `${Math.floor(diffMin / 60)}h ago`;
  if (diffMin < 10080) return `${Math.floor(diffMin / 1440)}d ago`;
  return d.toLocaleDateString();
}

function formatInterval(minutes) {
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${minutes / 60}h`;
  return `${minutes / 1440}d`;
}

function truncateUrl(url) {
  try {
    const u = new URL(url);
    const path = u.pathname.length > 30 ? u.pathname.substring(0, 30) + '...' : u.pathname;
    return u.hostname + path;
  } catch {
    return url.length > 50 ? url.substring(0, 50) + '...' : url;
  }
}

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 3000);
}
