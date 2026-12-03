const { hasFullDiskAccess } = require('../../src/main/permissions');

const fail = (code) => () => {
  const err = new Error(code);
  err.code = code;
  throw err;
};

describe('hasFullDiskAccess', () => {
  it('is on when a protected file opens', () => {
    expect(hasFullDiskAccess(['/a', '/b'], (p) => {
      if (p === '/a') fail('EPERM')();
      return 3;
    }, () => {})).toBe(true);
  });

  it('is off when protected files are refused', () => {
    expect(hasFullDiskAccess(['/a', '/b'], fail('EPERM'), () => {})).toBe(false);
    expect(hasFullDiskAccess(['/a', '/b'], (p) => (p === '/a' ? fail('ENOENT')() : fail('EACCES')()), () => {})).toBe(false);
  });

  it('does not nag when no probe file exists', () => {
    expect(hasFullDiskAccess(['/a'], fail('ENOENT'), () => {})).toBe(true);
  });
});
