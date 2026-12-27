'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** Never useful in an app. `.npmrc` can also contain access tokens. */
const IGNORED_NAMES = new Set([
  '.git',
  '.svn',
  '.hg',
  '.DS_Store',
  '.npmrc',
  '.yarnrc.yml',
]);
const IGNORED_IN_NODE_MODULES = new Set(['.bin', '.cache']);
const IGNORED_FILES = /(~|\.o|\.a|\.obj|\.lib)$/;

/**
 * Lists the files of a project as `Map<relative path, absolute path>`. Relative
 * paths use forward slashes. Links are followed, because they cannot be packaged.
 */
function listFiles(root) {
  const files = new Map();

  function visit(directory, relative, parents) {
    const realPath = fs.realpathSync(directory);
    if (parents.includes(realPath)) {
      return; // A link to one of its own parents, for example in workspaces.
    }
    const names = fs.readdirSync(directory).sort();
    const isBuiltPackage = names.includes('binding.gyp');
    const isNodeModules = path.basename(directory) === 'node_modules';
    for (const name of names) {
      if (
        IGNORED_NAMES.has(name) ||
        (isNodeModules && IGNORED_IN_NODE_MODULES.has(name)) ||
        // Compiled for this computer by "npm install".
        (isBuiltPackage && name === 'build')
      ) {
        continue;
      }
      const file = path.join(directory, name);
      const relativeFile = relative ? `${relative}/${name}` : name;
      const stats = fs.statSync(file, { throwIfNoEntry: false });
      if (stats?.isDirectory()) {
        visit(file, relativeFile, [...parents, realPath]);
      } else if (stats?.isFile() && !IGNORED_FILES.test(name)) {
        files.set(relativeFile, file);
      }
    }
  }

  visit(root, '', []);
  return files;
}

/** Removes a directory and creates it again. */
function emptyDirectory(directory) {
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
}

module.exports = { listFiles, emptyDirectory };
