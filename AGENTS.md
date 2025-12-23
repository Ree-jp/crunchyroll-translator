# Repository Guidelines

## Project Structure & Module Organization
- `manifest.json` defines permissions, content scripts, and extension metadata.
- `background.js` is the service worker that handles translation requests, settings, and usage stats.
- `content.js` runs on Crunchyroll pages to detect subtitles and render translated overlays.
- `popup.html` and `popup.js` implement the extension UI for configuration and stats.
- `icons/` contains extension icons.

## Build, Test, and Development Commands
This repo is a Chrome extension with no build step.
- Load locally: open `chrome://extensions`, enable Developer mode, click "Load unpacked", and select this repo.
- Debug logs: use the extension background console and the page console on Crunchyroll.

## Coding Style & Naming Conventions
- Use 2-space indentation in JavaScript and HTML to match existing files.
- Prefer clear, descriptive names (e.g., `gasTimeout`, `lastTranslatedText`).
- Keep DOM selectors and timing constants near the logic that uses them.
- No automated formatter or linter is currently configured.

## Testing Guidelines
- No automated tests are present.
- Manual test flow: load the extension, open a Crunchyroll video with English subtitles, verify translation rendering and fallback behavior.
- If you add tests later, place them in a dedicated `tests/` directory and document how to run them here.

## Commit & Pull Request Guidelines
- Git history only shows an initial commit with an emoji prefix; there is no established convention.
- Use short, imperative commit messages (emoji optional) that describe the change, e.g., "fix subtitle selector".
- PRs should include: purpose, manual testing steps, and screenshots for popup/UI changes.

## Configuration & Security Notes
- API keys and endpoints are stored in `chrome.storage.local`; avoid hard-coding secrets.
- Be cautious when changing subtitle selectors in `content.js`, as Crunchyroll DOM changes frequently.
