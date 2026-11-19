const fs = require('fs/promises');
const { readDirectory } = require('../../src/main/index');

jest.mock('fs/promises', () => ({ readdir: jest.fn() }));

afterEach(() => jest.useRealTimers());

test('a stalled directory read times out', async () => {
  jest.useFakeTimers();
  fs.readdir.mockReturnValue(new Promise(() => {}));
  const result = readDirectory('/unavailable', 5000);
  const assertion = expect(result).rejects.toThrow('Folder unavailable');
  jest.advanceTimersByTime(5000);
  await assertion;
  expect(jest.getTimerCount()).toBe(0);
});

test('a completed directory read cancels its timeout', async () => {
  jest.useFakeTimers();
  fs.readdir.mockResolvedValue(['Example.app']);
  await expect(readDirectory('/Applications')).resolves.toEqual(['Example.app']);
  expect(jest.getTimerCount()).toBe(0);
});
