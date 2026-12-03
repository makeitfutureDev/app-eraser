const fs = require('fs');
const path = require('path');
const vm = require('vm');

const subtitleId = 'files-header-subtitle';
const testAppPath = '/Applications/Finicky.app';

function controller() {
  const elements = {};
  const element = () => ({
    style: {},
    classList: { add() {} },
    addEventListener() {},
    append() {},
    appendChild() {},
  });
  const ipcRenderer = { invoke: jest.fn(), send: jest.fn() };
  const findAppFilesToRemove = jest.fn().mockResolvedValue([testAppPath]);
  const context = vm.createContext({
    window: { addEventListener() {} },
    setInterval: () => 0,
    document: {
      getElementById: (id) => {
        if (!elements[id]) elements[id] = element();
        return elements[id];
      },
      createElement: element,
      createTextNode: (text) => text,
    },
    require: (name) => {
      if (name === 'electron') return { ipcRenderer };
      if (name === 'child_process') return { execFileSync: () => Buffer.from('com.johnste.finicky') };
      if (name === './index') return { findAppFilesToRemove };
      if (name === 'path') return path;
      throw new Error(`Unexpected module ${name}`);
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../src/main/controller.js'), 'utf8'), context);
  return {
    select: (appPath) => vm.runInContext(`appSelectionHandler(${JSON.stringify(appPath)})`, context),
    elements,
    ipcRenderer,
    findAppFilesToRemove,
  };
}

test('selection lists related files without invoking the native icon API', async () => {
  const c = controller();
  await c.select(testAppPath);
  // Only the Full Disk Access status check may use IPC; no native icon request.
  expect(c.ipcRenderer.invoke.mock.calls.filter(([channel]) => channel !== 'permissionStatus')).toEqual([]);
  expect(c.findAppFilesToRemove).toHaveBeenCalledWith('Finicky', 'com.johnste.finicky');
  expect(c.elements[subtitleId].textContent).toBe('1 Files Found');
  expect(c.elements['delete-button'].disabled).toBe(false);
  expect(c.elements['loading-container'].style.display).toBe('none');
});

test('a scan failure clears the loading indicator and disables removal', async () => {
  const c = controller();
  c.findAppFilesToRemove.mockRejectedValue(new Error('Cannot read files'));
  await c.select(testAppPath);
  expect(c.ipcRenderer.send).toHaveBeenCalledWith('handleError', 'Cannot read files');
  expect(c.elements['delete-button'].disabled).toBe(true);
  expect(c.elements['loading-container'].style.display).toBe('none');
});

test('selection visibly identifies an incomplete scan', async () => {
  const c = controller();
  const files = [testAppPath];
  files.unavailableFolders = ['/unavailable'];
  c.findAppFilesToRemove.mockResolvedValue(files);
  await c.select(testAppPath);
  expect(c.elements[subtitleId].textContent).toContain('some folders unavailable');
  expect(c.elements[subtitleId].title).toContain('/unavailable');
});
