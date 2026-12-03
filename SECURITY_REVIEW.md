# App Eraser security and privacy review

Reviewed 2026-11-11 for the Makeitfuture distribution.

Replaced CDN styles/fonts with bundled assets. HTTP(S)/WebSocket resource requests and external renderer navigation are blocked. Removed upstream updater/native updater addon. Application names render as text; filenames are not interpolated into shell commands. Confirmed removal uses recoverable shell.trashItem.

Verification: 22 unit tests pass; lint passes with pre-existing console warnings; production npm dependency audit has zero known vulnerabilities. Electron is pinned at 45.3.0.

Limits: The local renderer still uses Node APIs for application/file discovery. Remote content is blocked and untrusted filenames are never interpreted as HTML. No deletion was executed during QA.

All updates are installed through Makeitfuture Apps. This app contains no Sparkle framework. No app-originated external services are enabled. Deliberate user navigation is separate from transmitting stored application data. Source review, dependency scanning and regression tests do not establish the absence of every possible vulnerability.

Publication is blocked unless SECURITY_REVIEW.json matches the current source, build and immutable installer SHA-256. A source or installer change requires another review.

Final installation verification: all 17 catalogue checks passed, including nine real signed public downloads/isolated installs. Catalogue-managed feeds explicitly sign installer payloads even though app bundles contain no Sparkle metadata. Publication independently verifies each payload signature with CryptoKit.

Local build 4 review, 2026-11-13: removed the crashing native icon IPC endpoint; selection uses a bundled SVG and now handles scan failures. Rechecked runtime networking, subprocess arguments, renderer output and Trash IPC: existing external request/navigation blocks remain; no new dependencies or external services were added. Folder reads now have five-second deadlines and the UI reports incomplete scans; missing directories are ignored. The underlying OS reads are not cancellable and can retain worker threads. All 28 tests pass; lint has zero errors and six existing console warnings; production dependency audit reports zero vulnerabilities. The renderer still has Node access for local discovery. No removal was executed. SECURITY_REVIEW.json remains the historical build 3 installer record; publication of build 4 requires a fresh final-installer-matched review and signed feed.

Live QA additionally found that the upstream publisher-namespace pattern selected unrelated Makeitfuture app data. Removed publisher-prefix matching; only app-name variations and the complete bundle identifier are used. Added a regression proving Finicky does not match Input Studio or the catalogue. No deletion was performed.

Final read-only UI check: Finicky selection completed and returned five app-specific items, excluding the unrelated publisher-wide results observed before the matcher correction. No files were moved to Trash.

Final local installation: build 4 app notarization `80b97d6c-d9fa-4aec-a388-c7c05d082b36` Accepted; ticket stapled and validated; strict deep signatures and Gatekeeper passed. Installed to `/Applications/App Eraser.app`, verified executable/app.asar match the signed build and opened the installed UI. Original installed build 3 is retained in `build/local-crash-fix/installed-build3/App Eraser.app`. No user settings or app data were removed. Public feed and downloads remain at build 3; no build 4 DMG was published.

## Build 5 review — 2026-12-03 (1.0.1, published)

Scope: fix for "couldn't be moved to the trash because you don't have permission" on apps installed by an installer package (root-owned bundles such as Box.app). Source `makeitfuture` @ dd59588.

Changes reviewed:
- `src/main/trash.js` (new): per-item `shell.trashItem`; items that fail go to Finder (`osascript`, `tell application "Finder" to delete`), which asks for an administrator password itself and keeps Put Back; if Finder automation is denied, one `do shell script … with administrator privileges` moves the remaining items into the user's `~/.Trash` with `/bin/mv` (never `rm`). The shell script is a constant; every path and receipt id is a separate positional argument, quoted with AppleScript `quoted form of`. A regression test runs that exact script on names containing spaces, quotes and `$(…)`: nothing is executed, nothing is overwritten (name collisions get a time suffix), missing paths are skipped.
- Installer receipts: `pkgutil --file-info <app>` before removal; `com.apple.*` receipts are never offered; `pkgutil --forget` runs only after an explicit "Remove Record" confirmation and an administrator prompt. It removes the receipt record only, no files.
- Paths reaching the main process are still validated as absolute strings and come from the app's own scan (children of the search folders) plus the user's checkbox selection. As before, the renderer has Node access for local discovery, so the IPC handler is not a new privilege boundary; elevation always needs the user's password in a macOS prompt.
- `openPrivacyPane` IPC opens only three fixed `x-apple.systempreferences:` URLs (App Management, Automation, Full Disk Access) from an allow-list.
- Removed the "Manage Updates in Makeitfuture Apps" menu item (and its `open -b com.makeitfuture.Apps` spawn).
- Build: container-packaged arm64/x64 Electron 45.3.0 bundles (signing off) joined on DevTest with `scripts/merge-universal.py` (lipo for differing Mach-O files; every other file must be identical; arch-specific v8 snapshots kept). Signed with the shared Developer ID identity, hardened runtime, existing entitlements unchanged.

Network: no new destinations. The HTTP(S)/WebSocket request block and navigation block are unchanged; external service requests remain disabled.

Verification: 37 unit tests pass (9 new); lint has zero errors (six existing console warnings); production `npm audit` reports zero vulnerabilities. Notarized and stapled app and DMG; strict deep signature and Gatekeeper accepted; payload Ed25519 signature verified against the catalogue key.

Limits: the Finder and administrator prompts cannot be exercised over SSH on DevTest, so the removal of a root-owned app was not executed during QA; Tiberiu tests it through the catalogue. Apps protected by macOS App Management may still need App Eraser enabled in Privacy & Security; the failure dialog links there.

## Build 6 review — 2026-12-03 (1.0.2, published)

Tiberiu's test of build 5 on Box: macOS asked for the password about 10 times and 4 items stayed (two Box containers in ~/Library/Containers, ~/Library/Application Support/box, ~/Library/Logs/box). Cause: build 5 sent each protected item to Finder separately, so every root-owned file (each receipt .bom/.plist in /private/var/db/receipts) raised its own prompt, and success was read from Finder's reply.

Changes reviewed (`src/main/trash.js`, `app.js`):
- All items that `shell.trashItem` could not move go to Finder in ONE `delete` command (one password prompt). Missing paths are skipped when building the alias list.
- Whatever still exists afterwards goes to ONE administrator prompt; the constant shell script moves each path (positional argument, `quoted form of`) into `~/.Trash` with `/bin/mv`, never `rm`, never overwriting.
- An item counts as removed only when `lstat` says it is gone.
- Removed the separate `pkgutil --forget` step and its dialog: the scan already lists receipt files in /private/var/db/receipts, so they are removed in the same batch. No `pkgutil` call remains.
- The failure dialog opens only the fixed Full Disk Access settings URL.

Network: unchanged; external service requests remain disabled. No new dependencies.

Verification: 37 unit tests pass (batching, existence-based success, cancel handling, and the exact admin shell script on hostile file names); lint has zero errors (six existing console warnings); production `npm audit` zero vulnerabilities. Notarized/stapled app and DMG, Gatekeeper accepted, payload Ed25519 signature verified.

Limits: the Finder/administrator prompts cannot run over SSH on DevTest; the Box removal is tested by Tiberiu through the catalogue. Other apps' containers may still need Full Disk Access for App Eraser.

## Build 7 review — 2026-12-03 (1.0.3, published)

Tiberiu asked to give App Eraser Full Disk Access by default. macOS never lets an app grant itself Full Disk Access; only the user (System Settings) or an MDM PPPC profile can. Build 7 asks for it clearly:
- `src/main/permissions.js` (new): detects Full Disk Access by opening (read-only, then closing) the per-user TCC database, the system TCC database or Safari bookmarks. Nothing is read or parsed; only whether `open` is refused (EPERM/EACCES). If no probe exists, it reports "on" so it never nags without evidence.
- First launch without access: one explanation dialog with "Open System Settings" (fixed `x-apple.systempreferences:…Privacy_AllFiles` URL); a marker file in the app's own userData folder prevents repeats.
- Main window: a banner at the top of the file list with a Grant Access button while access is off; it re-checks on focus and every 2 s while shown and hides itself once access is on. New IPC `permissionStatus` returns only a boolean.

Network: unchanged; external service requests remain disabled. No new dependencies; no change to the removal path reviewed for build 6.

Verification: 40 unit tests pass (3 new for detection; selection tests updated to allow only the status IPC); lint zero errors (six existing console warnings); production `npm audit` zero vulnerabilities. Notarized/stapled app and DMG, Gatekeeper accepted, payload Ed25519 signature verified.
