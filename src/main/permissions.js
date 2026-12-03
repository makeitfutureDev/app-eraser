// Full Disk Access cannot be queried directly; reading a file that only Full Disk Access
// unlocks tells us. The per-user TCC database exists for every user on macOS 10.14+.
const fs = require('fs');
const os = require('os');
const path = require('path');

const PROBES = [
  path.join(os.homedir(), 'Library/Application Support/com.apple.TCC/TCC.db'),
  '/Library/Application Support/com.apple.TCC/TCC.db',
  path.join(os.homedir(), 'Library/Safari/Bookmarks.plist'),
];

function hasFullDiskAccess(probes = PROBES, open = fs.openSync, close = fs.closeSync) {
  let denied = false;
  // eslint-disable-next-line no-restricted-syntax
  for (const probe of probes) {
    try {
      close(open(probe, 'r'));
      return true;
    } catch (err) {
      if (err.code === 'EPERM' || err.code === 'EACCES') denied = true;
    }
  }
  // Nothing readable: off if any probe was refused; unknown (treated as on) if none exist.
  return !denied;
}

module.exports = { hasFullDiskAccess, PROBES };
