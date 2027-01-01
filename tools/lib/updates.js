'use strict';

/** What update-node.js and update-react-native.js have in common. */
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const ROOT = path.join(__dirname, '..', '..');

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const write = (file, text) => fs.writeFileSync(path.join(ROOT, file), text);

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    throw new Error(`${url} responded with status ${response.status}`);
  }
  return response;
}

const getText = async (url) => (await request(url)).text();
const getJson = async (url, options) => (await request(url, options)).json();

/** Negative if the first version is the older one. */
function compareVersions(a, b) {
  const [first, second] = [a, b].map((version) =>
    version.split('.').map(Number)
  );
  const index = first.findIndex((number, i) => number !== second[i]);
  return index === -1 ? 0 : first[index] - second[index];
}

/** Pre-releases are refused, because the result is published for everyone. */
function requireStableVersion(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Unexpected version: ${version}`);
  }
}

/**
 * Adds a line to the section of the next version. That section already exists if
 * there are changes that were not released yet.
 */
function updateChangelog(changelog, current, isBreaking, line) {
  const [, newest] = changelog.match(/^## (\d+\.\d+\.\d+)$/m);
  const start = changelog.indexOf(`## ${newest}\n`);
  if (compareVersions(newest, current) > 0) {
    const next = changelog.indexOf('\n## ', start);
    const end = next === -1 ? changelog.length : next;
    const section = changelog.slice(0, end).trimEnd();
    return {
      version: newest,
      changelog: `${section}\n${line}\n${changelog.slice(end)}`,
    };
  }
  const [major, minor, patch] = current.split('.').map(Number);
  let version = `${major}.${minor}.${patch + 1}`;
  if (isBreaking) {
    version = major === 0 ? `0.${minor + 1}.0` : `${major + 1}.0.0`;
  }
  return {
    version,
    changelog: `${changelog.slice(0, start)}## ${version}\n\n${line}\n\n${changelog.slice(start)}`,
  };
}

/**
 * The command line of a tool: `[version]` and `--check`. The output has the form of
 * GitHub's step outputs, for .github/workflows/update.yml.
 *
 * `plan` gets the version, if there is one, and resolves with the `release` to update
 * to, or with the `reason` why there is nothing to do. `update` changes the files and
 * resolves with the new `version` of this package and the `message` for the commit.
 */
async function runTool({ plan, update }) {
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: { check: { type: 'boolean' } },
    });
    const [requested] = positionals.filter(Boolean);
    const { release, reason } = await plan(requested);
    if (reason) {
      console.error(reason);
      console.log('update=false');
      return;
    }
    console.log(`update=true\nrelease=${release}`);
    if (!values.check) {
      const { version, message } = await update(release);
      console.log(`version=${version}\nmessage=${message}`);
    }
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = {
  ROOT,
  compareVersions,
  getJson,
  getText,
  read,
  requireStableVersion,
  runTool,
  updateChangelog,
  write,
};
