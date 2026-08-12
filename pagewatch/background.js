/**
 * PageWatch — Background Service Worker
 * Manages page monitoring, scheduled checks, content comparison,
 * notifications, and communication with the side panel.
 * 100% local — no data leaves the browser.
 */

/* ─── Constants ─── */
const STORAGE_KEY = 'pagewatch_watches';
const SETTINGS_KEY = 'pagewatch_settings';
const ALARM_PREFIX = 'pw_check_';
const BADGE_COLOR = '#2563EB';
const MAX_HISTORY_DEFAULT = 50;
const NOISE_PATTERNS = [
  /data-timestamp="[^"]*"/gi,
  /data-nonce="[^"]*"/gi,
  /data-session="[^"]*"/gi,
  /data-csrf="[^"]*"/gi,
  /data-reactid="[^"]*"/gi,
  /data-testid="[^"]*"/gi,
  /csrf[_-]?token[^"]*"[^"]*"/gi,
  /nonce="[^"]*"/gi,
  /\b\d{10,13}\b/g,
  /[a-f0-9]{32,64}/gi,
  /<!--[\s\S]*?-->/g,
  /aria-describedby="[^"]*"/gi,
  /data-component-id="[^"]*"/gi
];

/* ─── Default Settings ─── */
const DEFAULT_SETTINGS = {
  defaultInterval: 60,
  notifySound: true,
  notifyDesktop: true,
  autoPauseAfter: 0,
  maxHistory: MAX_HISTORY_DEFAULT,
  noiseFilter: true
};

/* ─── Lifecycle ─── */
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    await chrome.storage.local.set({
      [SETTINGS_KEY]: DEFAULT_SETTINGS,
      [STORAGE_KEY]: []
    });

    chrome.tabs.create({ url: 'onboarding.html' });

    // Set up engagement tracker install date
    const engData = await getEngagementData();
    if (!engData.installDate) {
      engData.installDate = new Date().toISOString();
      await chrome.storage.local.set({ pagewatch_engagement: engData });
    }
  }

  // Context menu
  chrome.contextMenus.create({
    id: 'pagewatch-watch-page',
    title: 'Watch this page for changes',
    contexts: ['page']
  });

  chrome.contextMenus.create({
    id: 'pagewatch-watch-selection',
    title: 'Watch selected element for changes',
    contexts: ['selection']
  });
});

chrome.runtime.onStartup.addListener(async () => {
  await restoreAlarms();
  await updateBadge();
});

/* ─── Alarm Handler ─── */
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm.name.startsWith(ALARM_PREFIX)) return;

  const watchId = alarm.name.replace(ALARM_PREFIX, '');
  await checkWatch(watchId);
});

/* ─── Context Menu Handler ─── */
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'pagewatch-watch-page' && tab) {
    await addWatch({
      url: tab.url,
      title: tab.title || tab.url,
      selector: null,
      interval: (await getSettings()).defaultInterval
    });
    await chrome.sidePanel.open({ tabId: tab.id });
  }
});

/* ─── Command Handler ─── */
chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'open-pagewatch') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) await chrome.sidePanel.open({ tabId: tab.id });
  } else if (command === 'watch-current-page') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.url && !tab.url.startsWith('chrome://')) {
      await addWatch({
        url: tab.url,
        title: tab.title || tab.url,
        selector: null,
        interval: (await getSettings()).defaultInterval
      });
      await chrome.sidePanel.open({ tabId: tab.id });
    }
  }
});

/* ─── Action Click ─── */
chrome.action.onClicked.addListener(async (tab) => {
  await chrome.sidePanel.open({ tabId: tab.id });
});

/* ─── Message Handler ─── */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message).then(sendResponse).catch((err) => {
    console.error('PageWatch message error:', err);
    sendResponse({ error: err.message });
  });
  return true; // async
});

async function handleMessage(msg) {
  switch (msg.action) {
    case 'getWatches':
      return await getWatches();

    case 'addWatch':
      return await addWatch(msg.data);

    case 'removeWatch':
      return await removeWatch(msg.watchId);

    case 'togglePause':
      return await togglePause(msg.watchId);

    case 'checkNow':
      return await checkWatch(msg.watchId);

    case 'markSeen':
      return await markSeen(msg.watchId);

    case 'getHistory':
      return await getHistory(msg.watchId);

    case 'clearHistory':
      return await clearHistory(msg.watchId);

    case 'updateWatch':
      return await updateWatch(msg.watchId, msg.data);

    case 'getSettings':
      return await getSettings();

    case 'saveSettings':
      return await saveSettings(msg.data);

    case 'getStats':
      return await getStats();

    case 'exportData':
      return await exportData();

    case 'importData':
      return await importData(msg.data);

    case 'pauseAll':
      return await pauseAll();

    case 'resumeAll':
      return await resumeAll();

    case 'getCurrentTabInfo':
      return await getCurrentTabInfo();

    case 'testFetch':
      return await testFetch(msg.url, msg.selector);

    default:
      return { error: 'Unknown action' };
  }
}

/* ─── Watch CRUD ─── */
async function getWatches() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return result[STORAGE_KEY] || [];
}

async function addWatch({ url, title, selector, interval }) {
  const watches = await getWatches();

  // Check for duplicates
  const exists = watches.find(w => w.url === url && w.selector === selector);
  if (exists) return { error: 'This page is already being watched', existing: exists };

  const id = generateId();
  const now = Date.now();

  // Initial fetch to get baseline content
  let initialContent = '';
  let fetchError = null;
  try {
    initialContent = await fetchPageContent(url, selector);
  } catch (err) {
    fetchError = err.message;
  }

  const watch = {
    id,
    url,
    title: title || url,
    selector: selector || null,
    interval: interval || 60,
    status: fetchError ? 'error' : 'active',
    paused: false,
    lastContent: initialContent,
    lastChecked: now,
    lastChanged: null,
    hasUnread: false,
    errorMessage: fetchError,
    consecutiveNoChange: 0,
    createdAt: now,
    totalChanges: 0
  };

  watches.push(watch);
  await chrome.storage.local.set({ [STORAGE_KEY]: watches });

  // Set up alarm
  if (!watch.paused && !fetchError) {
    await chrome.alarms.create(ALARM_PREFIX + id, {
      periodInMinutes: interval
    });
  }

  await trackEngagement('page_added');
  return watch;
}

async function removeWatch(watchId) {
  let watches = await getWatches();
  watches = watches.filter(w => w.id !== watchId);
  await chrome.storage.local.set({ [STORAGE_KEY]: watches });

  // Clear alarm
  await chrome.alarms.clear(ALARM_PREFIX + watchId);

  // Clear history
  await chrome.storage.local.remove('pw_history_' + watchId);

  await updateBadge();
  return { success: true };
}

async function updateWatch(watchId, data) {
  const watches = await getWatches();
  const idx = watches.findIndex(w => w.id === watchId);
  if (idx === -1) return { error: 'Watch not found' };

  const watch = watches[idx];
  const oldInterval = watch.interval;

  if (data.title !== undefined) watch.title = data.title;
  if (data.selector !== undefined) watch.selector = data.selector;
  if (data.interval !== undefined) watch.interval = data.interval;

  watches[idx] = watch;
  await chrome.storage.local.set({ [STORAGE_KEY]: watches });

  // Reschedule alarm if interval changed
  if (data.interval && data.interval !== oldInterval && !watch.paused) {
    await chrome.alarms.clear(ALARM_PREFIX + watchId);
    await chrome.alarms.create(ALARM_PREFIX + watchId, {
      periodInMinutes: data.interval
    });
  }

  return watch;
}

async function togglePause(watchId) {
  const watches = await getWatches();
  const idx = watches.findIndex(w => w.id === watchId);
  if (idx === -1) return { error: 'Watch not found' };

  const watch = watches[idx];
  watch.paused = !watch.paused;

  if (watch.paused) {
    await chrome.alarms.clear(ALARM_PREFIX + watchId);
    watch.status = 'paused';
  } else {
    await chrome.alarms.create(ALARM_PREFIX + watchId, {
      periodInMinutes: watch.interval
    });
    watch.status = 'active';
    watch.errorMessage = null;
  }

  watches[idx] = watch;
  await chrome.storage.local.set({ [STORAGE_KEY]: watches });
  return watch;
}

async function pauseAll() {
  const watches = await getWatches();
  for (const w of watches) {
    w.paused = true;
    w.status = 'paused';
    await chrome.alarms.clear(ALARM_PREFIX + w.id);
  }
  await chrome.storage.local.set({ [STORAGE_KEY]: watches });
  return { success: true };
}

async function resumeAll() {
  const watches = await getWatches();
  for (const w of watches) {
    w.paused = false;
    w.status = 'active';
    w.errorMessage = null;
    await chrome.alarms.create(ALARM_PREFIX + w.id, {
      periodInMinutes: w.interval
    });
  }
  await chrome.storage.local.set({ [STORAGE_KEY]: watches });
  return { success: true };
}

async function markSeen(watchId) {
  const watches = await getWatches();
  const idx = watches.findIndex(w => w.id === watchId);
  if (idx === -1) return { error: 'Watch not found' };

  watches[idx].hasUnread = false;
  await chrome.storage.local.set({ [STORAGE_KEY]: watches });
  await updateBadge();
  return { success: true };
}

/* ─── Check Logic ─── */
async function checkWatch(watchId) {
  const watches = await getWatches();
  const idx = watches.findIndex(w => w.id === watchId);
  if (idx === -1) return { error: 'Watch not found' };

  const watch = watches[idx];
  if (watch.paused) return { skipped: true, reason: 'paused' };

  const now = Date.now();
  let newContent = '';
  let fetchError = null;

  try {
    newContent = await fetchPageContent(watch.url, watch.selector);
    watch.status = 'active';
    watch.errorMessage = null;
  } catch (err) {
    watch.status = 'error';
    watch.errorMessage = err.message;
    watch.lastChecked = now;
    watches[idx] = watch;
    await chrome.storage.local.set({ [STORAGE_KEY]: watches });
    return { error: err.message };
  }

  watch.lastChecked = now;

  // Compare content
  const settings = await getSettings();
  const oldClean = settings.noiseFilter ? stripNoise(watch.lastContent) : watch.lastContent;
  const newClean = settings.noiseFilter ? stripNoise(newContent) : newContent;

  if (oldClean !== newClean && watch.lastContent !== '') {
    // Change detected!
    const diff = computeDiff(watch.lastContent, newContent);

    watch.lastChanged = now;
    watch.hasUnread = true;
    watch.totalChanges++;
    watch.consecutiveNoChange = 0;

    // Save to history
    await addToHistory(watchId, {
      timestamp: now,
      oldContent: watch.lastContent,
      newContent: newContent,
      diff: diff,
      additions: diff.filter(d => d.type === 'added').length,
      removals: diff.filter(d => d.type === 'removed').length
    });

    watch.lastContent = newContent;
    watches[idx] = watch;
    await chrome.storage.local.set({ [STORAGE_KEY]: watches });

    // Notify
    await notifyChange(watch);
    await updateBadge();
    await trackEngagement('change_detected');

    return { changed: true, watch };
  } else {
    watch.consecutiveNoChange++;
    watch.lastContent = newContent;

    // Auto-pause if configured
    if (settings.autoPauseAfter > 0 && watch.consecutiveNoChange >= settings.autoPauseAfter) {
      watch.paused = true;
      watch.status = 'paused';
      await chrome.alarms.clear(ALARM_PREFIX + watchId);
    }

    watches[idx] = watch;
    await chrome.storage.local.set({ [STORAGE_KEY]: watches });
    return { changed: false, watch };
  }
}

/* ─── Content Fetching ─── */
async function fetchPageContent(url, selector) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; PageWatch/1.0)',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      },
      credentials: 'omit',
      cache: 'no-store'
    });

    clearTimeout(timeout);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const html = await response.text();
    return extractContent(html, selector);
  } catch (err) {
    clearTimeout(timeout);
    if (err.name === 'AbortError') {
      throw new Error('Request timed out after 30 seconds');
    }
    throw err;
  }
}

function extractContent(html, selector) {
  // Parse HTML and extract meaningful text content
  let content = html;

  // Remove script tags and their content
  content = content.replace(/<script[\s\S]*?<\/script>/gi, '');

  // Remove style tags and their content
  content = content.replace(/<style[\s\S]*?<\/style>/gi, '');

  // Remove HTML comments
  content = content.replace(/<!--[\s\S]*?-->/g, '');

  // Remove noscript
  content = content.replace(/<noscript[\s\S]*?<\/noscript>/gi, '');

  // Remove SVG
  content = content.replace(/<svg[\s\S]*?<\/svg>/gi, '');

  // Remove iframe
  content = content.replace(/<iframe[\s\S]*?<\/iframe>/gi, '');

  if (selector) {
    // Try to extract content matching the selector pattern
    // Since we're in a service worker without DOM, we use a simple regex approach
    // For class selectors
    if (selector.startsWith('.')) {
      const className = selector.slice(1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`<[^>]+class="[^"]*\\b${className}\\b[^"]*"[^>]*>[\\s\\S]*?(?=<\\/\\w+>)`, 'gi');
      const matches = content.match(regex);
      if (matches) content = matches.join('\n');
    }
    // For ID selectors
    else if (selector.startsWith('#')) {
      const id = selector.slice(1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`<[^>]+id="${id}"[^>]*>[\\s\\S]*?(?=<\\/\\w+>)`, 'gi');
      const matches = content.match(regex);
      if (matches) content = matches.join('\n');
    }
  }

  // Strip remaining HTML tags
  content = content.replace(/<[^>]+>/g, ' ');

  // Decode common HTML entities
  content = content.replace(/&amp;/g, '&');
  content = content.replace(/&lt;/g, '<');
  content = content.replace(/&gt;/g, '>');
  content = content.replace(/&quot;/g, '"');
  content = content.replace(/&#39;/g, "'");
  content = content.replace(/&nbsp;/g, ' ');

  // Normalize whitespace
  content = content.replace(/\s+/g, ' ').trim();

  // Split into lines for better diffing
  const words = content.split(' ');
  const lines = [];
  let currentLine = '';
  for (const word of words) {
    if (currentLine.length + word.length > 80) {
      lines.push(currentLine.trim());
      currentLine = word;
    } else {
      currentLine += (currentLine ? ' ' : '') + word;
    }
  }
  if (currentLine.trim()) lines.push(currentLine.trim());

  return lines.join('\n');
}

/* ─── Noise Filtering ─── */
function stripNoise(content) {
  let cleaned = content;
  for (const pattern of NOISE_PATTERNS) {
    cleaned = cleaned.replace(pattern, '');
  }
  // Normalize whitespace after stripping
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  return cleaned;
}

/* ─── Diff Algorithm (LCS-based) ─── */
function computeDiff(oldText, newText) {
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');

  // Simple line-by-line diff using LCS
  const lcs = lcsMatrix(oldLines, newLines);
  const diff = [];

  let i = oldLines.length;
  let j = newLines.length;

  const result = [];

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
      result.unshift({ type: 'unchanged', text: oldLines[i - 1], oldIdx: i - 1, newIdx: j - 1 });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || lcs[i][j - 1] >= lcs[i - 1][j])) {
      result.unshift({ type: 'added', text: newLines[j - 1], newIdx: j - 1 });
      j--;
    } else if (i > 0) {
      result.unshift({ type: 'removed', text: oldLines[i - 1], oldIdx: i - 1 });
      i--;
    }
  }

  return result;
}

function lcsMatrix(a, b) {
  const m = a.length;
  const n = b.length;

  // For very large pages, limit comparison to avoid performance issues
  if (m > 500 || n > 500) {
    return lcsMatrixFast(a.slice(0, 500), b.slice(0, 500));
  }

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  return dp;
}

function lcsMatrixFast(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  return dp;
}

/* ─── History ─── */
async function addToHistory(watchId, entry) {
  const key = 'pw_history_' + watchId;
  const result = await chrome.storage.local.get(key);
  let history = result[key] || [];

  history.push(entry);

  // Trim to max history
  const settings = await getSettings();
  const maxHistory = settings.maxHistory || MAX_HISTORY_DEFAULT;
  if (history.length > maxHistory) {
    history = history.slice(-maxHistory);
  }

  await chrome.storage.local.set({ [key]: history });
}

async function getHistory(watchId) {
  const key = 'pw_history_' + watchId;
  const result = await chrome.storage.local.get(key);
  return result[key] || [];
}

async function clearHistory(watchId) {
  const key = 'pw_history_' + watchId;
  await chrome.storage.local.remove(key);
  return { success: true };
}

/* ─── Notifications ─── */
async function notifyChange(watch) {
  const settings = await getSettings();

  if (settings.notifyDesktop) {
    try {
      await chrome.notifications.create('pw_change_' + watch.id, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: 'Page Changed!',
        message: `${watch.title} has been updated.`,
        priority: 2
      });
    } catch (err) {
      console.warn('Notification failed:', err);
    }
  }
}

chrome.notifications.onClicked.addListener(async (notificationId) => {
  if (notificationId.startsWith('pw_change_')) {
    const watchId = notificationId.replace('pw_change_', '');
    const watches = await getWatches();
    const watch = watches.find(w => w.id === watchId);
    if (watch) {
      await chrome.tabs.create({ url: watch.url });
    }
  }
});

/* ─── Badge ─── */
async function updateBadge() {
  const watches = await getWatches();
  const unreadCount = watches.filter(w => w.hasUnread).length;

  if (unreadCount > 0) {
    await chrome.action.setBadgeText({ text: String(unreadCount) });
    await chrome.action.setBadgeBackgroundColor({ color: '#EF4444' });
  } else {
    await chrome.action.setBadgeText({ text: '' });
  }
}

/* ─── Settings ─── */
async function getSettings() {
  const result = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...result[SETTINGS_KEY] };
}

async function saveSettings(newSettings) {
  const current = await getSettings();
  const merged = { ...current, ...newSettings };
  await chrome.storage.local.set({ [SETTINGS_KEY]: merged });
  return merged;
}

/* ─── Stats ─── */
async function getStats() {
  const watches = await getWatches();

  const totalPages = watches.length;
  const activePages = watches.filter(w => w.status === 'active').length;
  const pausedPages = watches.filter(w => w.paused).length;
  const errorPages = watches.filter(w => w.status === 'error').length;
  const totalChanges = watches.reduce((sum, w) => sum + (w.totalChanges || 0), 0);
  const unreadChanges = watches.filter(w => w.hasUnread).length;

  let mostActive = null;
  let maxChanges = 0;
  for (const w of watches) {
    if ((w.totalChanges || 0) > maxChanges) {
      maxChanges = w.totalChanges;
      mostActive = w;
    }
  }

  return {
    totalPages,
    activePages,
    pausedPages,
    errorPages,
    totalChanges,
    unreadChanges,
    mostActive: mostActive ? { title: mostActive.title, url: mostActive.url, changes: mostActive.totalChanges } : null
  };
}

/* ─── Export / Import ─── */
async function exportData() {
  const watches = await getWatches();
  const settings = await getSettings();
  const histories = {};

  for (const w of watches) {
    histories[w.id] = await getHistory(w.id);
  }

  return {
    version: '1.0.0',
    exportedAt: new Date().toISOString(),
    watches,
    settings,
    histories
  };
}

async function importData(data) {
  if (!data || !data.watches) return { error: 'Invalid import data' };

  // Clear existing
  const oldWatches = await getWatches();
  for (const w of oldWatches) {
    await chrome.alarms.clear(ALARM_PREFIX + w.id);
    await chrome.storage.local.remove('pw_history_' + w.id);
  }

  // Import watches
  await chrome.storage.local.set({ [STORAGE_KEY]: data.watches });

  // Import settings
  if (data.settings) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: data.settings });
  }

  // Import histories
  if (data.histories) {
    for (const [id, history] of Object.entries(data.histories)) {
      await chrome.storage.local.set({ ['pw_history_' + id]: history });
    }
  }

  // Restore alarms
  await restoreAlarms();
  await updateBadge();

  return { success: true, imported: data.watches.length };
}

/* ─── Tab Info ─── */
async function getCurrentTabInfo() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      return { url: tab.url, title: tab.title };
    }
  } catch (err) {
    console.warn('Could not get tab info:', err);
  }
  return { url: '', title: '' };
}

/* ─── Test Fetch ─── */
async function testFetch(url, selector) {
  try {
    const content = await fetchPageContent(url, selector);
    return {
      success: true,
      contentLength: content.length,
      preview: content.substring(0, 500),
      lineCount: content.split('\n').length
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/* ─── Alarm Restore ─── */
async function restoreAlarms() {
  const watches = await getWatches();
  for (const w of watches) {
    if (!w.paused && w.status !== 'error') {
      await chrome.alarms.create(ALARM_PREFIX + w.id, {
        periodInMinutes: w.interval
      });
    }
  }
}

/* ─── Engagement Tracking ─── */
async function getEngagementData() {
  const result = await chrome.storage.local.get('pagewatch_engagement');
  return result.pagewatch_engagement || {
    installDate: null,
    totalOpens: 0,
    pagesAdded: 0,
    changesDetected: 0,
    diffsViewed: 0,
    exportsCompleted: 0,
    sessionsPerDay: {},
    streaks: { current: 0, longest: 0, lastActiveDate: null },
    milestones: {}
  };
}

async function trackEngagement(event) {
  const data = await getEngagementData();
  switch (event) {
    case 'page_added': data.pagesAdded++; break;
    case 'change_detected': data.changesDetected++; break;
    case 'diff_viewed': data.diffsViewed++; break;
    case 'export': data.exportsCompleted++; break;
  }
  await chrome.storage.local.set({ pagewatch_engagement: data });
}

/* ─── Utilities ─── */
function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
}
