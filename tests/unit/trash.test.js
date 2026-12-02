const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  trashPaths, parseFailureLines, isUserCanceled, ADMIN_SHELL,
} = require('../../src/main/trash');

const BOX = '/Applications/Box.app';
const LOGS = '/Users/u/Library/Logs/box';
const CONTAINER = '/Users/u/Library/Containers/com.box.desktop.findersyncext';
const NOT_PERMITTED = 'Operation not permitted';
const denied = () => Promise.reject(new Error('You don’t have permission to access it.'));

describe('trashPaths', () => {
  const RECEIPTS = ['/private/var/db/receipts/com.box.desktop.installer.bom',
    '/private/var/db/receipts/com.box.desktop.installer.plist'];

  // Simulated file system: a step "removes" paths by deleting them from this set.
  const fsWith = (paths) => {
    const present = new Set(paths);
    return { present, exists: (p) => present.has(p) };
  };

  it('continues after a failed item instead of stopping', async () => {
    const trashItem = jest.fn((p) => (p === BOX ? denied() : Promise.resolve()));
    const { exists } = fsWith([BOX]);
    const result = await trashPaths([BOX, LOGS], { trashItem, exists });
    expect(trashItem).toHaveBeenCalledTimes(2);
    expect(result.trashed).toEqual([LOGS]);
    expect(result.failed.map((f) => f.path)).toEqual([BOX]);
  });

  it('sends every protected item to Finder in ONE call (one password prompt)', async () => {
    const files = fsWith([BOX, ...RECEIPTS]);
    const finderTrash = jest.fn((paths) => {
      paths.forEach((p) => files.present.delete(p));
      return Promise.resolve({ canceled: false, error: '' });
    });
    const adminTrash = jest.fn();
    const result = await trashPaths([BOX, LOGS, ...RECEIPTS], {
      trashItem: (p) => (p === LOGS ? Promise.resolve() : denied()),
      finderTrash,
      adminTrash,
      exists: files.exists,
    });
    expect(finderTrash).toHaveBeenCalledTimes(1);
    expect(finderTrash).toHaveBeenCalledWith([BOX, ...RECEIPTS]);
    expect(adminTrash).not.toHaveBeenCalled();
    expect(result.failed).toEqual([]);
    expect(result.trashed.sort()).toEqual([BOX, LOGS, ...RECEIPTS].sort());
  });

  it('judges success by whether the item is gone, not by Finder\'s reply', async () => {
    const files = fsWith([BOX, CONTAINER]);
    const adminTrash = jest.fn((paths) => {
      paths.forEach((p) => files.present.delete(p));
      return Promise.resolve({ failed: [] });
    });
    const result = await trashPaths([BOX, CONTAINER], {
      trashItem: denied,
      // Finder reports success but leaves the container in place.
      finderTrash: () => { files.present.delete(BOX); return Promise.resolve({ canceled: false, error: '' }); },
      adminTrash,
      exists: files.exists,
    });
    expect(adminTrash).toHaveBeenCalledTimes(1);
    expect(adminTrash).toHaveBeenCalledWith([CONTAINER]);
    expect(result.failed).toEqual([]);
  });

  it('falls back to ONE administrator prompt when Finder is not allowed', async () => {
    const files = fsWith([BOX, ...RECEIPTS]);
    const adminTrash = jest.fn((paths) => {
      paths.forEach((p) => files.present.delete(p));
      return Promise.resolve({ failed: [] });
    });
    const result = await trashPaths([BOX, ...RECEIPTS], {
      trashItem: denied,
      finderTrash: () => Promise.reject(new Error('Not authorized to send Apple events to Finder. (-1743)')),
      adminTrash,
      exists: files.exists,
    });
    expect(adminTrash).toHaveBeenCalledTimes(1);
    expect(adminTrash).toHaveBeenCalledWith([BOX, ...RECEIPTS]);
    expect(result.trashed).toEqual([BOX, ...RECEIPTS]);
  });

  it('reports what is still there with the administrator step\'s error', async () => {
    const files = fsWith([CONTAINER]);
    const result = await trashPaths([CONTAINER], {
      trashItem: denied,
      finderTrash: () => Promise.resolve({ canceled: false, error: 'no access' }),
      adminTrash: () => Promise.resolve({ failed: [{ path: CONTAINER, error: NOT_PERMITTED }] }),
      exists: files.exists,
    });
    expect(result.failed).toEqual([{ path: CONTAINER, error: NOT_PERMITTED }]);
  });

  it('stops asking when the user cancels the Finder password prompt', async () => {
    const adminTrash = jest.fn();
    const result = await trashPaths([BOX], {
      trashItem: denied,
      finderTrash: () => Promise.resolve({ canceled: true, error: 'User canceled.' }),
      adminTrash,
      exists: fsWith([BOX]).exists,
    });
    expect(adminTrash).not.toHaveBeenCalled();
    expect(result.canceled).toBe(true);
    expect(result.failed.map((f) => f.path)).toEqual([BOX]);
  });

  it('reports a canceled administrator prompt as canceled', async () => {
    const err = new Error('Command failed');
    err.stderr = 'execution error: User canceled. (-128)';
    const result = await trashPaths([BOX], {
      trashItem: denied,
      adminTrash: () => Promise.reject(err),
      exists: fsWith([BOX]).exists,
    });
    expect(result.canceled).toBe(true);
    expect(isUserCanceled(err)).toBe(true);
  });
});

describe('parseFailureLines', () => {
  it('reads tab-separated failures and filters by prefix', () => {
    const out = 'FAILED\t/Applications/X.app\tmv: Operation not permitted\nFAILEDPKG\tcom.x.pkg\n';
    expect(parseFailureLines(out, 'FAILED')).toEqual([{ path: '/Applications/X.app', error: 'mv: Operation not permitted' }]);
    expect(parseFailureLines(out, 'FAILEDPKG')).toEqual([{ path: 'com.x.pkg', error: '' }]);
    expect(parseFailureLines('', 'FAILED')).toEqual([]);
  });
});

describe('administrator shell step', () => {
  // Runs the exact script (without sudo) to check names with spaces, quotes and collisions.
  it('moves items into the Trash folder without overwriting', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eraser-'));
    const trash = path.join(root, 'Trash');
    fs.mkdirSync(trash);
    const app = path.join(root, "Box's App $(touch pwned).app");
    fs.mkdirSync(app);
    fs.writeFileSync(path.join(trash, 'notes.txt'), 'old');
    const notes = path.join(root, 'notes.txt');
    fs.writeFileSync(notes, 'new');
    const out = execFileSync('/bin/sh', ['-c', ADMIN_SHELL, 'sh', trash, app, notes, path.join(root, 'missing')], { cwd: root }).toString();
    expect(out).toBe('');
    expect(fs.existsSync(app)).toBe(false);
    expect(fs.existsSync(path.join(trash, path.basename(app)))).toBe(true);
    expect(fs.existsSync(path.join(root, 'pwned'))).toBe(false);
    expect(fs.readFileSync(path.join(trash, 'notes.txt'), 'utf8')).toBe('old');
    const moved = fs.readdirSync(trash).filter((n) => n.startsWith('notes.txt '));
    expect(moved.length).toBe(1);
    fs.rmSync(root, { recursive: true, force: true });
  });
});
