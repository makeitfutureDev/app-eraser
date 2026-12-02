// Main-process removal helpers. Every step moves items to the Trash (never deletes them)
// and never builds a shell command from a file name: paths travel as process arguments.
const { execFile } = require('child_process');
const os = require('os');
const path = require('path');

const OSASCRIPT = '/usr/bin/osascript';
const PKGUTIL = '/usr/sbin/pkgutil';

// Finder can move items the user does not own (it asks for an administrator password itself)
// and protected app bundles, and it keeps "Put Back" working.
const FINDER_SCRIPT = `on run argv
  set failedItems to {}
  repeat with p in argv
    set itemPath to p as text
    try
      set itemRef to (POSIX file itemPath) as alias
      with timeout of 600 seconds
        tell application "Finder" to delete itemRef
      end timeout
    on error errMsg number errNum
      set end of failedItems to itemPath & tab & errNum & tab & errMsg
    end try
  end repeat
  set AppleScript's text item delimiters to linefeed
  return failedItems as text
end run`;

// Last resort: one administrator prompt that moves the remaining items into the user's Trash
// and, when asked, forgets installer receipts. File names are positional shell arguments.
const ADMIN_SHELL = `trash="$1"; shift; mode=move
for a in "$@"; do
  if [ "$a" = "--forget" ]; then mode=forget; continue; fi
  if [ "$mode" = move ]; then
    if [ ! -e "$a" ] && [ ! -L "$a" ]; then continue; fi
    base=$(basename "$a"); d="$trash/$base"
    if [ -e "$d" ] || [ -L "$d" ]; then d="$trash/$base $(date +%H.%M.%S)"; fi
    err=$(/bin/mv "$a" "$d" 2>&1) || printf 'FAILED\\t%s\\t%s\\n' "$a" "$err"
  else
    /usr/sbin/pkgutil --forget "$a" >/dev/null 2>&1 || printf 'FAILEDPKG\\t%s\\n' "$a"
  fi
done
exit 0`;

const ADMIN_SCRIPT = `on run argv
  set cmd to "/bin/sh -c " & quoted form of (item 1 of argv) & " sh"
  repeat with i from 2 to count of argv
    set cmd to cmd & " " & quoted form of (item i of argv)
  end repeat
  return do shell script cmd with prompt "App Eraser needs an administrator password to finish removing the app you selected." with administrator privileges without altering line endings
end run`;

const USER_CANCELED = -128;

function run(file, args, timeout = 15 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        const err = error;
        err.stderr = String(stderr || '');
        reject(err);
      } else resolve(String(stdout || ''));
    });
  });
}

function isUserCanceled(error) {
  return /\(-128\)/.test(`${error && error.stderr} ${error && error.message}`);
}

function parseFailureLines(output, prefix) {
  return String(output || '').split('\n').filter(Boolean).flatMap((line) => {
    const parts = line.split('\t');
    if (prefix) {
      if (parts[0] !== prefix) return [];
      parts.shift();
    }
    return [{ path: parts[0], error: parts.slice(1).join(' ').trim() }];
  });
}

async function finderTrash(paths) {
  const out = await run(OSASCRIPT, ['-e', FINDER_SCRIPT, '--', ...paths]);
  return parseFailureLines(out).map((f) => {
    const [num, ...msg] = f.error.split(' ');
    return { path: f.path, code: Number(num), error: msg.join(' ') || num };
  });
}

async function adminTrash(paths, receipts = [], trashDir = path.join(os.homedir(), '.Trash')) {
  const args = [trashDir, ...paths];
  if (receipts.length) args.push('--forget', ...receipts);
  const out = await run(OSASCRIPT, ['-e', ADMIN_SCRIPT, '--', ADMIN_SHELL, ...args]);
  return {
    failed: parseFailureLines(out, 'FAILED'),
    failedReceipts: parseFailureLines(out, 'FAILEDPKG').map((f) => f.path),
  };
}

// pkgutil --file-info output -> receipt ids. Apple's own receipts (macOS, Xcode, Safari's
// com.apple.files.data-template) are never offered for removal.
function parseReceipts(output) {
  return [...new Set(String(output || '').split('\n')
    .map((l) => /^pkgid:\s*(\S+)/.exec(l.trim()))
    .filter(Boolean)
    .map((m) => m[1])
    .filter((id) => !id.startsWith('com.apple.')))];
}

// Installer receipts (pkgutil ids) that own an app bundle, e.g. Box.app -> com.box.desktop.
async function receiptsFor(appPath) {
  try {
    return parseReceipts(await run(PKGUTIL, ['--file-info', appPath], 20000));
  } catch (err) {
    return [];
  }
}

// Splits pending items after a fallback step: the ones it reports as failed stay pending.
function settle(pending, stepFailures, trashed) {
  const stillFailed = new Map(stepFailures.map((f) => [f.path, f]));
  pending.forEach((f) => { if (!stillFailed.has(f.path)) trashed.push(f.path); });
  return pending.filter((f) => stillFailed.has(f.path))
    .map((f) => ({ path: f.path, error: stillFailed.get(f.path).error || f.error }));
}

async function trashEach(paths, trashItem) {
  const trashed = [];
  const pending = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const p of paths) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await trashItem(p);
      trashed.push(p);
    } catch (err) {
      pending.push({ path: p, error: err.message });
    }
  }
  return { trashed, pending };
}

async function finderStep(pending, trashed, finder) {
  try {
    const finderFailed = await finder(pending.map((f) => f.path));
    return {
      pending: settle(pending, finderFailed, trashed),
      canceled: finderFailed.some((f) => f.code === USER_CANCELED),
    };
  } catch (err) {
    // Finder automation denied or unavailable: the admin step handles everything.
    return { pending, canceled: false };
  }
}

async function adminStep(pending, trashed, admin) {
  try {
    const { failed } = await admin(pending.map((f) => f.path));
    return { pending: settle(pending, failed, trashed), canceled: false };
  } catch (err) {
    return { pending, canceled: isUserCanceled(err) };
  }
}

/**
 * Moves paths to the Trash, continuing after errors.
 * 1. Electron's shell.trashItem (works for anything the user owns).
 * 2. Finder (asks for an administrator password itself for items the user does not own).
 * 3. One administrator prompt that moves what is left into ~/.Trash.
 * Returns { trashed, failed: [{path, error}], canceled }.
 */
async function trashPaths(paths, deps) {
  const { trashed, pending: initial } = await trashEach(paths, deps.trashItem);
  let state = { pending: initial, canceled: false };
  if (state.pending.length && deps.finderTrash) {
    state = await finderStep(state.pending, trashed, deps.finderTrash);
  }
  if (state.pending.length && !state.canceled && deps.adminTrash) {
    state = await adminStep(state.pending, trashed, deps.adminTrash);
  }
  return { trashed, failed: state.pending, canceled: state.canceled };
}

module.exports = {
  trashPaths,
  finderTrash,
  adminTrash,
  receiptsFor,
  parseReceipts,
  isUserCanceled,
  parseFailureLines,
  ADMIN_SHELL,
};
