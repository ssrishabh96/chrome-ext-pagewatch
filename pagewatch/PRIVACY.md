# Privacy Policy — PageWatch: Web Page Change Monitor

**Last updated:** August 8, 2026

## Summary

PageWatch is designed with privacy as a core principle. **No data ever leaves your browser.**

## Data Collection

PageWatch collects **zero** user data. Specifically:

- **No personal information** is collected, stored, or transmitted
- **No browsing history** is shared with any third party
- **No analytics or telemetry** is sent to external servers
- **No cookies** are set by PageWatch on any website
- **No user accounts** are required

## Data Storage

All data is stored locally in your browser using Chrome's `chrome.storage.local` API:

- **Watch list**: URLs you choose to monitor, their check intervals, and current content snapshots
- **Change history**: Records of detected changes with diffs, stored per-watch
- **Settings**: Your preferences (check intervals, notification settings, etc.)
- **Engagement metrics**: Anonymous, local-only usage statistics (feature usage counts, streaks) for improving UX — never transmitted

## Page Fetching

When checking for changes, PageWatch fetches the monitored URL from Chrome's service worker using the standard `fetch()` API. This request:

- Goes directly from your browser to the target website
- Does not pass through any proxy or intermediary
- Uses minimal headers and no cookies
- Is equivalent to you visiting the page in a browser tab

## Permissions Explained

| Permission | Why It's Needed |
|-----------|-----------------|
| `storage` | Save your watchlist, history, and settings locally |
| `sidePanel` | Display the persistent monitoring dashboard |
| `activeTab` | Get the URL and title of your current tab when adding a watch |
| `alarms` | Schedule periodic page checks |
| `notifications` | Alert you when a monitored page changes |
| `scripting` | Extract content from pages for comparison |
| `contextMenus` | Add "Watch this page" to the right-click menu |
| `host_permissions` | Fetch monitored pages to check for changes |

## Third-Party Services

PageWatch uses **zero** third-party services. No APIs, no analytics, no CDNs, no external resources.

## Data Deletion

To delete all PageWatch data:
1. Right-click the PageWatch icon → "Remove from Chrome"
2. Or go to Settings → Export (to backup) → then uninstall

All data is automatically removed when the extension is uninstalled.

## Contact

For questions about this privacy policy, please open an issue on our GitHub repository.

## Changes to This Policy

We will update this page if our privacy practices change. The "last updated" date at the top reflects the most recent revision.
