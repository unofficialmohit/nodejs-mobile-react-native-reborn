# Upgrading from nodejs-mobile-react-native

The JavaScript API is the same, so most apps only need a new package name, a rebuild and a check of their native
addons. Node.js goes from version 18 to version 26.

## Before you start

Your app needs:

- React Native 0.76 or newer with the New Architecture. The old architecture is not supported.
- iOS 16.5 or newer. See [how to set it](../README.md#minimum-version-of-ios).
- A Mac with Apple silicon if you use the iOS simulator. Simulators on Intel Macs are not supported.
- Android devices or emulators with `arm64-v8a`, `armeabi-v7a` or `x86_64`. The 32-bit `x86` architecture is not
  supported.

If you still use an older React Native version, upgrade React Native first and this package afterwards.

## Steps

### 1. Replace the package

```sh
npm uninstall nodejs-mobile-react-native
npm install nodejs-mobile-react-native-reborn
```

Your project stays in `nodejs-assets/nodejs-project`. If your app only has the `sample-main.js` and
`sample-package.json` files of the old package, you can delete the directory and create a new example with
`npx nodejs-mobile-react-native-reborn init`.

### 2. Change the imports in React Native

```diff
-import nodejs from 'nodejs-mobile-react-native';
+import nodejs from 'nodejs-mobile-react-native-reborn';
```

On the Node.js side, `require('rn-bridge')` still works, so nothing has to change there. The same `app` and `channel` are
also available from `nodejs-mobile-react-native-reborn/rn-bridge`.

### 3. Remove workarounds

These are no longer needed:

- Your own changes to `build.gradle`, the `Podfile` or the Xcode project that were only there for the old package
- Patches for the old package, for example from `patch-package`
- `ANDROID_NDK_HOME`. The build uses the NDK version of your app
- `nodejs-mobile-gyp`, and a second, older Node.js version for building native modules
- The entries for `nodejs-assets`, `android` and `ios` in the block list of `metro.config.js`

### 4. Reinstall the packages of the Node.js project

Native addons that were built for Node.js 18 may not work with Node.js 26, so start clean:

```sh
cd nodejs-assets/nodejs-project
rm -rf node_modules
npm install
```

### 5. Rebuild the app

```sh
cd ios && pod install && cd ..
cd android && ./gradlew clean && cd ..
```

If your app uses Swift Package Manager, run `npx react-native spm` in the `ios` directory instead of `pod install`. This
needs React Native 0.89 or newer.

Then build the app as usual. The Node.js library is downloaded on the way.

## What is different

### Starting Node.js

|                                                                | Before                            | Now                                            |
| -------------------------------------------------------------- | --------------------------------- | ---------------------------------------------- |
| Return value of `start`, `startWithArgs` and `startWithScript` | Nothing                           | A promise                                      |
| The script does not exist                                      | React Native is not told about it | The promise is rejected                        |
| Arguments with spaces                                          | Not possible                      | `start('main.js', { args: ['with space'] })`   |
| Environment variables                                          | Not possible                      | `start('main.js', { env: { NAME: 'value' } })` |

Existing calls keep working. Add a `catch` to see errors:

```js
nodejs.start('main.js').catch(console.error);
```

### When Node.js ends

An uncaught exception or `process.exit()` in Node.js no longer closes the app. Use `addExitListener` to find out about
it:

```js
nodejs.addExitListener((code) =>
  console.warn(`Node.js ended with code ${code}`)
);
```

If your code used `process.exit()` to close the app, it needs another way to do that.

### Channel

- `BigInt` values can be sent.
- `addListener` returns a subscription with a `remove()` method. `removeListener` still works.
- `nodejs.channel` is no longer based on the internal `EventEmitter` of React Native. It has `addListener`, `on`,
  `once`, `removeListener`, `off`, `removeAllListeners` and `listenerCount`.
- Worker threads can send events to React Native.

### Where files are stored

`app.datadir()` returns the same directory as before, so files that your app has stored there are still available after
the update.

On Android, the project itself is now unpacked to another directory, which is not part of backups. Directories that the
old package created (`nodejs-project`, `nodejs-builtin_modules` and `nodejs-project-trash` in the files directory of the
app) are deleted when the new version starts for the first time. The old package also replaced its project directory with
every update, so files stored inside it were already temporary. Use `__dirname` to find files of your project instead of
a fixed path.

The working directory is now `app.datadir()`. Relative paths like `fs.readFileSync('./config.json')` do not point to
your project. Use `path.join(__dirname, 'config.json')`.

### Native addons

- Addons are compiled with the regular `node-gyp` and the Node.js version of your computer.
- Every package is handled separately. A package with a prebuilt file no longer turns off compiling for the others.
- Your `node_modules` are not changed by the build anymore.
- Compiled addons are cached and only compiled again when they change.
- `nodejs-assets/BUILD_NATIVE_MODULES.txt` with the content `0` still turns off compiling. With `1`, it has no effect,
  because addons are detected automatically. To leave out single packages, use `skipAddons`:

```json
{
  "nodejs-mobile": {
    "skipAddons": ["package-name"]
  }
}
```

- Prebuilt files for iOS simulators on Macs with Apple silicon belong in `prebuilds/ios-arm64-simulator`. Files in
  `prebuilds/ios-x64` and `prebuilds/android-ia32` are ignored.
- On iOS, addons are added to the app as signed frameworks and other binaries are left out, as the App Store requires.

If an addon does not compile, update it first. Old versions often do not support Node.js 26.

### Node.js 26

Your code and your packages now run on Node.js 26 instead of 18. The release notes of
[Node.js 20](https://nodejs.org/en/blog/announcements/v20-release-announce),
[Node.js 22](https://nodejs.org/en/blog/announcements/v22-release-announce),
[Node.js 24](https://nodejs.org/en/blog/release/v24.0.0) and
[Node.js 26](https://nodejs.org/en/blog/release/v26.0.0) list what was added and removed. If a package fails, look for
a newer version of it first.

## Reported problems of the old package

| Problem                                                                                     | Now                                                          |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Google Play requires support for 16 KB memory pages (#94)                                   | All libraries are aligned to 16 KB                           |
| No Node.js 20 or newer (#90, #97)                                                           | Node.js 26                                                   |
| Build errors with new Gradle versions (#95) and the New Architecture (#12, #78, #88)        | Built for current Gradle versions and the New Architecture   |
| `Cannot read property 'default' of undefined` and other emitter errors (#17, #18, #71, #84) | No internal modules of React Native are used                 |
| `BigInt` cannot be sent (#98)                                                               | Supported                                                    |
| `ERR_NO_ICU` (#86)                                                                          | ICU is always included                                       |
| Works in development but not in release builds (#89, #91)                                   | The project is packaged in one archive, so no files get lost |
| App Store rejects the app because of binaries (#21)                                         | Loose binaries are left out, addons are frameworks           |
| Native modules are compiled in every build (#45)                                            | Compiled addons are cached                                   |
| Native modules are not found or not built (#19, #42, #57)                                   | New detection per package, including `node-gyp-build`        |
| Native builds need an old Node.js version (#62, #74, #75, #87)                              | Any supported Node.js version of your computer works         |
| Monorepos (#16)                                                                             | The location of `node_modules` does not matter               |
| No simulator on Macs with Apple silicon (#10)                                               | Supported                                                    |

Two requests remain impossible: Node.js cannot start other programs such as `ffmpeg` (#31), because Android and iOS do
not allow it, and the Node.js project cannot use React Native packages (#32).
