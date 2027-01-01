'use strict';

const {
  compareVersions,
  requireStableVersion,
  updateChangelog,
} = require('../lib/updates');

it('compares versions by their numbers', () => {
  expect(compareVersions('1.10.0', '1.9.3')).toBeGreaterThan(0);
  expect(compareVersions('1.0.1', '1.1.0')).toBeLessThan(0);
  expect(compareVersions('1.0.1', '1.0.1')).toBe(0);
});

it('refuses pre-releases', () => {
  expect(() => requireStableVersion('0.90.0')).not.toThrow();
  expect(() => requireStableVersion('0.90.0-rc.1')).toThrow('0.90.0-rc.1');
  expect(() => requireStableVersion('latest')).toThrow('latest');
});

describe('updateChangelog', () => {
  const CHANGELOG = '# Changelog\n\n## 0.2.0\n\n- B\n\n## 0.1.2\n\n- A\n';

  it('starts a new section after a release', () => {
    expect(updateChangelog(CHANGELOG, '0.2.0', false, '- C')).toEqual({
      version: '0.2.1',
      changelog:
        '# Changelog\n\n## 0.2.1\n\n- C\n\n## 0.2.0\n\n- B\n\n## 0.1.2\n\n- A\n',
    });
  });

  it('adds to the section of changes that were not released yet', () => {
    expect(updateChangelog(CHANGELOG, '0.1.2', true, '- C')).toEqual({
      version: '0.2.0',
      changelog: '# Changelog\n\n## 0.2.0\n\n- B\n- C\n\n## 0.1.2\n\n- A\n',
    });
  });

  it('shows in the version that an update is breaking', () => {
    const versionAfter = (current) =>
      updateChangelog(`## ${current}\n`, current, true, '- C').version;
    expect(versionAfter('0.2.3')).toBe('0.3.0');
    expect(versionAfter('1.2.3')).toBe('2.0.0');
  });
});
