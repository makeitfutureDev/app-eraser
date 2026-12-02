const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  trashPaths, parseFailureLines, parseReceipts, isUserCanceled, ADMIN_SHELL,
} = require('../../src/main/trash');

const BOX = '/Applications/Box.app';
const B_APP = '/Applications/B.app';
const NOT_PERMITTED = 'Operation not permitted';
const denied = () => Promise.reject(new Error('You don’t have permission to access it.'));

describe('trashPaths', () => {
  it('continues after a failed item instead of stopping', async () => {
    const trashItem = jest.fn((p) => (p === BOX ? denied() : Promise.resolve()));
    const result = await trashPaths([BOX, '/Users/u/Library/Logs/Box'], { trashItem });
    expect(trashItem).toHaveBeenCalledTimes(2);
    expect(result.trashed).toEqual(['/Users/u/Library/Logs/Box']);
    expect(result.failed.map((f) => f.path)).toEqual([BOX]);
  });

  it('hands only the failed items to Finder', async () => {
    const finderTrash = jest.fn(() => Promise.resolve([]));
    const adminTrash = jest.fn();
    const result = await trashPaths([BOX, '/tmp/a'], {
      trashItem: (p) => (p.endsWith('.app') ? denied() : Promise.resolve()),
      finderTrash,
      adminTrash,
    });
    expect(finderTrash).toHaveBeenCalledWith([BOX]);
    expect(adminTrash).not.toHaveBeenCalled();
    expect(result.trashed.sort()).toEqual([BOX, '/tmp/a']);
    expect(result.failed).toEqual([]);
  });

  it('falls back to the administrator step when Finder is not allowed', async () => {
    const adminTrash = jest.fn(() => Promise.resolve({ failed: [], failedReceipts: [] }));
    const result = await trashPaths([BOX], {
      trashItem: denied,
      finderTrash: () => Promise.reject(new Error('Not authorized to send Apple events to Finder. (-1743)')),
      adminTrash,
    });
    expect(adminTrash).toHaveBeenCalledWith([BOX]);
    expect(result.trashed).toEqual([BOX]);
  });

  it('falls back to the administrator step for items Finder could not move', async () => {
    const adminTrash = jest.fn(() => Promise.resolve({
      failed: [{ path: B_APP, error: NOT_PERMITTED }], failedReceipts: [],
    }));
    const result = await trashPaths(['/Applications/A.app', B_APP], {
      trashItem: denied,
      finderTrash: (paths) => Promise.resolve(paths.map((p) => ({ path: p, code: -5000, error: 'no access' }))),
      adminTrash,
    });
    expect(result.trashed).toEqual(['/Applications/A.app']);
    expect(result.failed).toEqual([{ path: B_APP, error: NOT_PERMITTED }]);
  });

  it('stops asking when the user cancels the Finder password prompt', async () => {
    const adminTrash = jest.fn();
    const result = await trashPaths([BOX], {
      trashItem: denied,
      finderTrash: () => Promise.resolve([{ path: BOX, code: -128, error: 'User canceled.' }]),
      adminTrash,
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

describe('parseReceipts', () => {
  it('returns third-party receipt ids and never Apple ones', () => {
    const out = 'volume: /\npath: /Applications/Box.app\n\npkgid: com.box.desktop.installer.desktop\n'
      + 'pkg-version: 2.40\n\npkgid: com.apple.files.data-template\npkgid: com.box.desktop.installer.desktop\n';
    expect(parseReceipts(out)).toEqual(['com.box.desktop.installer.desktop']);
    expect(parseReceipts('')).toEqual([]);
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
