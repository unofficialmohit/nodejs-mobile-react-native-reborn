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
  const RELEASED = '# Changelog\n\n## 1.5.0\n\n- A\n';

  it('collects changes until there is a version for them', () => {
    const one = updateChangelog(RELEASED, '- B');
    expect(one).toBe(
      '# Changelog\n\n## Unreleased\n\n- B\n\n## 1.5.0\n\n- A\n'
    );
    const two = updateChangelog(one, '- C');
    expect(two).toBe(
      '# Changelog\n\n## Unreleased\n\n- B\n- C\n\n## 1.5.0\n\n- A\n'
    );
    expect(updateChangelog(two, '- D', '1.5.1')).toBe(
      '# Changelog\n\n## 1.5.1\n\n- B\n- C\n- D\n\n## 1.5.0\n\n- A\n'
    );
  });

  it('starts a section for a version without other changes', () => {
    expect(updateChangelog(RELEASED, '- B', '1.5.1')).toBe(
      '# Changelog\n\n## 1.5.1\n\n- B\n\n## 1.5.0\n\n- A\n'
    );
    expect(updateChangelog('## Unreleased\n\n- A\n', '- B', '1.5.0')).toBe(
      '## 1.5.0\n\n- A\n- B\n'
    );
  });
});
