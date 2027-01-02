# Contributing

## Setup

You need Node.js (see `.nvmrc`), Android Studio with the NDK, and Xcode for iOS.

```sh
corepack enable
yarn
cd example/ios && pod install && cd ../..
```

## Checks

```sh
yarn test
yarn typecheck
yarn lint
```

The example app runs a self-test on the device and shows the results on the screen:

```sh
yarn example android
yarn example ios
```

Run it in a release build as well. This includes a check that an error in Node.js does not end the app. CI does that with
`tools/self-test.js`, which also works on your computer with a build for the emulator or the simulator.

The example uses CocoaPods. Changes to `ios`, `cpp` or `scripts` also have to work with Swift Package Manager:

```sh
cd example/ios
npx react-native spm add --deintegrate   # switch, then open the .xcodeproj
npx react-native spm deinit && pod install   # switch back before you commit
```

## Layout

| Path             | Content                                                                     |
| ---------------- | --------------------------------------------------------------------------- |
| `src`            | React Native side                                                           |
| `rn-bridge`      | The module that the Node.js project loads                                   |
| `cpp`            | Bridge between Node.js and the native code, shared by both platforms        |
| `android`, `ios` | Native modules                                                              |
| `Package.swift`  | The iOS code for Swift Package Manager, set up by `scripts/spm-plugin.js`   |
| `scripts`        | Run during the build: download Node.js, package the project, compile addons |
| `template`       | The project that `init` creates                                             |
| `tools`          | Used in this repository only: run the self-test, install updates            |
| `example`        | Example app with the self-test                                              |

`src/codec.ts` and `rn-bridge/codec.js` implement the same message format. Always change both.

## Updating Node.js

Node.js comes from [nodejs-mobile-reborn](https://github.com/unofficialmohit/nodejs-mobile-reborn). This package always
has the same version as the library in it, and updates are automatic, also for a patch. Every hour, the workflow
`Update Node.js` looks for a new release. If there is one, the workflow

1. changes `node-release.json`, the documentation, the changelog and the version, on a branch named
   `update-node/<version>`
2. runs everything that `CI` runs: the checks, the builds for Android and iOS, and the self-test of the example app in an
   emulator and in a simulator
3. moves `main` to that commit, creates a release and publishes it to npm

If a step before the last one fails, `main` and npm stay as they are, and the workflow opens an issue with the label
`update-failed`. It tries that version again when the issue is closed. An update is always published together with
everything else that is on `main`.

To start it at once or for another version, open **Actions > Update Node.js > Run workflow**. To prepare an update on your
computer:

```sh
node tools/update-node.js         # or with a version, such as 1.5.1
```

In the changelog, the section `Unreleased` becomes the section of the new version.

If the library needs a newer iOS, the update fails, because apps have to be changed for it. Change the minimum version in
the podspec, `Package.swift`, the example app and the documentation yourself, and close the issue.

If only the last step failed, `main` already has the update. Create the release for its version by hand, or start the
`Publish` workflow for its tag if the release exists.

## Updating React Native

The workflow `Update React Native` does the same for new releases of React Native. Every hour, it looks for a newer
version with the tag `latest` on npm. It changes the development dependencies, the example app and `yarn.lock`, runs the
same tests, and moves `main` to the result. The versions of `react` and the command line tools come from the
[template](https://github.com/react-native-community/template) for new apps.

Apps are not affected by the version that is used here. What they can use is in `peerDependencies`, and updates do not
change that. So nothing is published for it alone. The changelog names the tested version in the next release.

An update starts about a day after the release, because Yarn refuses newer packages. Pre-releases are ignored. A new
version of React Native sometimes needs changes in the example app, such as another version of Gradle. Then the tests
fail, and the workflow opens an issue. To prepare such an update on your computer:

```sh
node tools/update-react-native.js   # or with a version, such as 0.89.2
yarn
```

## Releasing

This package has no versions of its own. To release a change:

1. Describe it in `CHANGELOG.md`, in a section `## Unreleased` at the top, and push it to `main`.
2. Release a new version of nodejs-mobile-reborn, as its
   [documentation](https://github.com/unofficialmohit/nodejs-mobile-reborn/blob/main/docs/updates-and-releases.md#releasing-a-change-of-your-own)
   explains. That also works if nothing has changed there.

Within an hour after that, `Update Node.js` tests this package with it, and publishes both changes with the same version.
The `Publish` workflow refuses a version that differs from the one in `node-release.json`.
