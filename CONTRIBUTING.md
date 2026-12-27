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

Run it in a release build as well. This includes a check that an error in Node.js does not end the app.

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
| `example`        | Example app with the self-test                                              |

`src/codec.ts` and `rn-bridge/codec.js` implement the same message format. Always change both.

## Updating Node.js

Change `node-release.json`: the version, the URL and the SHA-256 checksums of the four archives. The checksums are part
of the [GitHub release](https://github.com/digidem/nodejs-mobile/releases). Then run the example app on both platforms.

The `lite` flavor for Android is built with other V8 settings, which `configureHeaders` in `scripts/fetch-libnode.js` adds
to the headers. Compare them with the documentation of the release.
