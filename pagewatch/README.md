# PageWatch: Web Page Change Monitor

Monitor any web page for changes and get notified the moment content updates. Visual diffs, CSS selector targeting, smart noise filtering — all 100% private in your browser.

## Features

- **Watch Any Page** — Add any URL to your watchlist with one click or right-click context menu
- **CSS Selector Targeting** — Monitor specific parts of a page (prices, status messages, etc.) instead of the whole page
- **Customizable Intervals** — Check every 5 minutes, hourly, daily, or anything in between
- **Visual Diffs** — See exactly what changed with inline or side-by-side diff views
- **Smart Noise Filtering** — Automatically ignores timestamps, session tokens, and dynamic noise
- **Desktop Notifications** — Get instant alerts when monitored pages change
- **Change History** — Browse through all past changes with timestamps
- **Bulk Actions** — Pause all, resume all, manage multiple watches at once
- **Export/Import** — Backup and restore your watchlist as JSON
- **Side Panel UI** — Persistent dashboard alongside your browsing
- **Dark Mode** — Automatic dark theme support
- **Keyboard Shortcuts** — Ctrl+Shift+W to open, Ctrl+Shift+M to watch current page
- **100% Private** — Everything runs locally, no data sent anywhere

## Installation

1. Download or clone this extension
2. Open `chrome://extensions` in Chrome
3. Enable "Developer mode" (top right)
4. Click "Load unpacked" and select the `pagewatch` folder
5. Pin the PageWatch icon in your toolbar

## Usage

### Watch a page
1. Navigate to any page you want to monitor
2. Click the PageWatch icon or press `Ctrl+Shift+M`
3. Set your preferred check interval
4. Optionally enter a CSS selector to monitor only a specific element

### View changes
When a page changes, you'll see a notification and a badge count. Click "Changes" on the watch card to see a visual diff showing exactly what was added or removed.

### Smart noise filtering
PageWatch automatically strips out:
- Timestamps and date strings
- CSRF tokens and session identifiers
- Random nonces and hashes
- Script and style tags
- HTML comments

This dramatically reduces false positives from dynamic page elements.

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+Shift+W` (`⌘+Shift+W`) | Open PageWatch side panel |
| `Ctrl+Shift+M` (`⌘+Shift+M`) | Watch current page |

## Privacy

PageWatch is 100% private. All page fetching and content comparison happens locally in your browser. No data is ever sent to any external server. See [PRIVACY.md](PRIVACY.md) for full details.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

MIT
