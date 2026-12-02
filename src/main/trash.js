// Main-process removal helpers. Every step moves items to the Trash (never deletes them)
// and never builds a shell command from a file name: paths travel as process arguments.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const OSASCRIPT = '/usr/bin/osascript';

// Finder can move items the user does not own and other apps' containers; it keeps "Put Back"
// working. All items go to Finder in ONE delete command, so macOS asks for the password once.
const FINDER_SCRIPT = `on run argv
  set itemRefs to {}
  repeat with p in argv
    try
      set end of itemRefs to ((POSIX file (p as text)) as alias)
    end try
  end repeat
  if (count of itemRefs) is 0 then return ""
  try
    with timeout of 900 seconds
      tell application "Finder" to delete itemRefs
    end timeout
  on error errMsg number errNum
    return (errNum as text) & tab & errMsg
  end try
  return ""
end run`;

// Last resort: one administrator prompt that moves the remaining items into the user's Trash.
// File names are positional shell arguments, never part of the command text.
const ADMIN_SHELL = `trash="$1"; shift
for a in "$@"; do
  if [ ! -e "$a" ] && [ ! -L "$a" ]; then continue; fi
  base=$(basename "$a"); d="$trash/$base"
  if [ -e "$d" ] || [ -L "$d" ]; then d="$trash/$base $(date +%H.%M.%S)"; fi
  err=$(/bin/mv "$a" "$d" 2>&1) || printf 'FAILED\\t%s\\t%s\\n' "$a" "$err"
done
exit 0`;

const ADMIN_SCRIPT = `on run argv
  set cmd to "/bin/sh -c " & quoted form of (item 1 of argv) & " sh"
  repeat with i from 2 to count of argv
    set cmd to cmd & " " & quoted form of (item i of argv)
  end repeat
  return do shell script cmd with prompt "App Eraser needs an administrator password to move the remaining items to the Trash." with administrator privileges without altering line endings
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

// One Finder delete for every path. Returns { canceled, error }; success is checked by the caller.
async function finderTrash(paths) {
  const out = (await run(OSASCRIPT, ['-e', FINDER_SCRIPT, '--', ...paths])).trim();
  if (!out) return { canceled: false, error: '' };
  const [num, ...msg] = out.split('\t');
  return { canceled: Number(num) === USER_CANCELED, error: msg.join(' ') || out };
}

// One administrator prompt for every path. Returns per-item mv errors.
async function adminTrash(paths, trashDir = path.join(os.homedir(), '.Trash')) {
  const out = await run(OSASCRIPT, ['-e', ADMIN_SCRIPT, '--', ADMIN_SHELL, trashDir, ...paths]);
  return { failed: parseFailureLines(out, 'FAILED') };
}

function existsNow(p) {
  try {
    fs.lstatSync(p);
    return true;
  } catch (err) {
    return err.code !== 'ENOENT';
  }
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

// After a batch step, an item counts as removed only if it is really gone from its place.
function settle(pending, trashed, exists, errors = new Map(), fallback = '') {
  const left = [];
  pending.forEach((f) => {
    if (!exists(f.path)) {
      trashed.push(f.path);
      return;
    }
    left.push({ path: f.path, error: errors.get(f.path) || fallback || f.error });
  });
  return left;
}

/**
 * Moves paths to the Trash, continuing after errors, with at most two password prompts:
 * 1. Electron's shell.trashItem for each item (no prompt; works for anything the user owns).
 * 2. ONE Finder delete for everything left (Finder asks for the password once).
 * 3. ONE administrator prompt that moves whatever still exists into ~/.Trash.
 * Returns { trashed, failed: [{path, error}], canceled }.
 */
async function trashPaths(paths, deps) {
  const exists = deps.exists || existsNow;
  const { trashed, pending: initial } = await trashEach(paths, deps.trashItem);
  let pending = initial;
  let canceled = false;

  if (pending.length && deps.finderTrash) {
    let finderError = '';
    try {
      const result = await deps.finderTrash(pending.map((f) => f.path));
      canceled = result.canceled;
      finderError = result.error;
    } catch (err) {
      // Finder automation denied or unavailable: the administrator step handles everything.
    }
    pending = settle(pending, trashed, exists, new Map(), finderError);
  }

  if (pending.length && !canceled && deps.adminTrash) {
    try {
      const { failed } = await deps.adminTrash(pending.map((f) => f.path));
      pending = settle(pending, trashed, exists, new Map(failed.map((f) => [f.path, f.error])));
    } catch (err) {
      canceled = isUserCanceled(err);
    }
  }

  return { trashed, failed: pending, canceled };
}

module.exports = {
  trashPaths,
  finderTrash,
  adminTrash,
  isUserCanceled,
  parseFailureLines,
  ADMIN_SHELL,
};
