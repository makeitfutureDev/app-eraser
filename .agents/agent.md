# App Eraser — Makeitfuture build

Read `../../.agents/agent.md` from this directory for shared signing, notarization and FTPS policy. Based on https://github.com/davunt/app-eraser at `1b801bb3db4de54233d788e5f5866ce4f30f5da4`. Preserve upstream attribution, licenses and user data.

Bundle ID `com.makeitfuture.AppEraser`, team `3J929KZ29B`, developer `tsocaci@makeitfuture.com`. Release configuration is public in `release-config.json`; Updates are managed only by Makeitfuture Apps. No Sparkle framework or self-updater is embedded. Release payloads reuse the existing `com.makeitfuture.Apps` signing key in Keychain; do not generate another key. Shared notary profile `InputStudio`.

Build with `./scripts/build-makeitfuture.sh`. Release with `NOTARY_PROFILE=InputStudio ./scripts/release-makeitfuture.sh`. Shared implementation in `../.agents/distribution/` prepares a catalogue-managed app and signs/notarizes with the shared identity. Publish matching source archives alongside immutable installers. Do not use upstream release/publish scripts: they may target other accounts or modify installed apps.

Feed: https://public.makeitfuture.eu/app-eraser/appcast.xml
Installer: https://public.makeitfuture.eu/app-eraser/AppEraser-3.dmg

Validation and actual publication outcomes will be recorded here when complete.

User policy confirmed 2026-11-11: only the catalogue embeds Sparkle. Other apps link to the catalogue to manage updates. All new payloads use the catalogue’s existing public key. Old per-app keys remain untouched for historical releases. Signing uses the stable Developer ID-signed tool at `~/.local/share/makeitfuture/sparkle/2.10.1/bin/generate_appcast`. Keychain password dialogs are handled by the user.

Publication requires the source/artifact-matched security gate in `../.agents/distribution/security_gate.py`. User policy: no app-originated external service calls. See `SECURITY_REVIEW.json` and `SECURITY_REVIEW.md` for the current audit and functional limitations.

## Reviewed release — 2026-11-11

Version 1.0.0, build 3. Catalogue-managed only; no embedded Sparkle. Payload signing reuses `com.makeitfuture.Apps`.

App notarization `776cce6b-28e4-4840-a9bd-2e50c7c24be0`; DMG notarization `9734b26e-28c3-4427-98b0-99353a85a36f`: Accepted. Stapling, strict signatures and app Gatekeeper passed. Installer SHA-256 `403fdf87453a54509e2fcda218e10c998fb9bb8e6d00010180f31bcf5772ec41`.

Installer: https://public.makeitfuture.eu/app-eraser/AppEraser-3.dmg
Source: https://public.makeitfuture.eu/app-eraser/AppEraser-3-source.zip

Security review: `SECURITY_REVIEW.md` and source/artifact-matched `SECURITY_REVIEW.json`. Publication and actual catalogue installation checks are recorded after final verification.

Final verification: canonical HTTPS installer/feed/source uploads matched local bytes. Corrected enclosure signatures verified independently with CryptoKit against the catalogue's existing public key. `MIF_INSTALLER_INTEGRATION=1 swift test` in Makeitfuture Apps passed all 17 checks: eight core regressions and nine real public-download/install/cancellation checks, including all six new apps. Copies were installed only in isolated temporary folders. Existing signed-copy replacement was also checked where an eligible installed copy existed. No real Pesty/Stats/Jot/ActivityWatch installation or user data was modified by those tests.

The app's own runtime contains no Sparkle. App Eraser's UI was opened for a read-only check; no removal was executed. Finicky's task-created installed copy was separately corrected to reviewed build 3, with the previous task-created copy retained under build/*.previous; its user configuration and default browser handlers were preserved.

## Local crash correction — 2026-11-13, build 4

Build 3 crashed on app selection on macOS 26.6.2 (Apple silicon). Reproduced by selecting Finicky and separately by calling Electron 45.3.0 `app.getFileIcon(path, { size: 'large' })` in a minimal official-runtime probe: process terminated with SIGTRAP before returning. JavaScript try/catch cannot recover from this native failure. Removed the icon IPC handler and use the bundled files icon during scans. Selection now catches scan/metadata failures, clears results, disables removal and always hides the loading indicator.

28 unit tests pass, including selection without native icon IPC, scan failure recovery, stalled directory deadlines and partial-scan notices. Live QA also exposed blocked native directory reads; each read now has a five-second deadline, unavailable folders are identified in the results subtitle and tooltip, and missing directories are ignored as before. Native reads themselves cannot be cancelled, so repeated blocked reads can still occupy Node worker threads; no complete scan is claimed when folders are unavailable. Lint has no errors (six existing console warnings); production npm audit reports zero vulnerabilities. Build helper preserves the previous signed bundle before copying a new one, avoiding macOS denial when overwriting sealed files. Build 4 is a local correction only until explicitly published; build 3's published installer/feed/source remain unchanged. Its SECURITY_REVIEW.json records the historical build 3 release and must be renewed for a future build 4 installer.

Live QA additionally found that the upstream publisher-namespace pattern selected unrelated Makeitfuture app data. Removed publisher-prefix matching; only app-name variations and the complete bundle identifier are used. Added a regression proving Finicky does not match Input Studio or the catalogue. No deletion was performed.

Final pre-install UI QA: selecting `/Applications/Finicky.app` completed without a crash and returned five Finicky-specific items. The previous 26-item list included unrelated Makeitfuture apps; those are now excluded. The read-only test did not invoke Remove or Trash.

Final local installation: build 4 app notarization `80b97d6c-d9fa-4aec-a388-c7c05d082b36` Accepted; ticket stapled and validated; strict deep signatures and Gatekeeper passed. Installed to `/Applications/App Eraser.app`, verified executable/app.asar match the signed build and opened the installed UI. Original installed build 3 is retained in `build/local-crash-fix/installed-build3/App Eraser.app`. No user settings or app data were removed. Public feed and downloads remain at build 3; no build 4 DMG was published.

## GitHub fork — 2026-11-19

Source fork: https://github.com/makeitfutureDev/app-eraser, branch `makeitfuture`. `origin` points to the Makeitfuture fork; `upstream` preserves davunt/app-eraser. The branch saves the current local Makeitfuture changes and preserves upstream history/licenses. Release artifacts, credentials and signing material remain excluded. Shared release helpers in the parent workspace’s `.agents/distribution/` are required and are not part of this app repository. This source backup does not publish a new installer or renew a historical security review.

## Published release — 2026-12-03, 1.0.1 (5)

Fixes "couldn't be moved to the trash because you don't have permission" for root-owned apps installed by a .pkg (e.g. Box): per-item Trash that continues after errors, Finder fallback (admin password prompt, Put Back works), administrator fallback moving leftovers into ~/.Trash, optional `pkgutil --forget` for non-Apple receipts, failure report with Privacy & Security buttons. "Manage Updates in Makeitfuture Apps" menu item removed.

Built on DevTest: the arm64 and x64 bundles are packaged in the agent container (`npm ci --ignore-scripts`, `electron-builder --mac dir --arm64|--x64 --publish never`, signing off) and passed as `APP_ERASER_ARM64_TGZ`/`APP_ERASER_X64_TGZ`; `scripts/merge-universal.py` joins them. Release with `.agents/release-one.sh "App Eraser" app-eraser` after staging the live appcast.xml and every historical DMG/source zip in `releases/`.

Installer: https://public.makeitfuture.eu/app-eraser/AppEraser-5.dmg (SHA-256 21e0a3e0d0f9598b6ede115f2b344dbbe6d2b85fb36f6bed8fb1c1ad9c692800). Feed keeps build 3. Security review in SECURITY_REVIEW.md/.json (gate verified). Removal of a root-owned app was not executed during QA (prompts can't run over SSH).

## Published release — 2026-12-03, 1.0.2 (6)

Build 5 asked for the password once per protected item (~10 prompts for Box: each /var/db/receipts file) and left 4 items. Build 6 batches: one Finder delete for everything trashItem could not move, then one administrator prompt for what still exists; success = the item is gone (lstat). The pkgutil --forget dialog is removed (receipt files are already in the scan). Installer SHA-256 f7aad22e85d6409c67f57d05aabac29b0a3f147848bf5aec267bde8bb260ca03; feed keeps builds 5 and 3.

## Published release — 2026-12-03, 1.0.3 (7)

Asks for Full Disk Access (an app cannot grant it to itself): first-launch explanation with Open System Settings, plus a live banner with Grant Access at the top of the file list while it is off. Detection = whether opening the per-user TCC.db is refused. Installer SHA-256 622e34b059371dd33db41865fb8c037913e103fed3b3c0802357132730897e3b. Pre-granting without user action needs an MDM PPPC profile (SystemPolicyAllFiles for com.makeitfuture.AppEraser, team 3J929KZ29B).
