# Changelog

This project follows [Semantic Versioning](https://semver.org).

## 0.2.0

- Node.js 26.15.1 instead of 24.24.0, from
  [nodejs-mobile-reborn](https://github.com/unofficialmohit/nodejs-mobile-reborn) instead of digidem/nodejs-mobile
- **iOS 16.5 or newer is required**, because Node.js 26 needs it. The README explains
  [how to set it](README.md#minimum-version-of-ios)
- `Intl` knows 16 languages instead of only English
- There is no `lite` flavor anymore. Apps that have it in their `package.json` get the full Node.js and a warning
- The library for Android is downloaded from Maven Central, or from GitHub if that does not work
- `NODEJS_MOBILE_MIRROR` also needs the archive with the headers of Node.js

## 0.1.2

- In the Node.js project, `app` and `channel` can also be imported from `nodejs-mobile-react-native-reborn/rn-bridge`
- Corrections in the README and in the description of the `args` option

## 0.1.1

- No changes to the library. First release that is published from GitHub.

## 0.1.0

First release.

- Node.js 24.24.0 for Android (`arm64-v8a`, `armeabi-v7a`, `x86_64`) and iOS (devices and arm64 simulators)
- TurboModule for the New Architecture, React Native 0.76 and newer
- API of `nodejs-mobile-react-native`, plus `args` and `env` options, `isRunning`, `addExitListener`, `once` and `BigInt`
  support
- The app keeps running when Node.js ends
- Native addons are compiled or taken from prebuilt files during the build of the app
- `full` and `lite` flavors of Node.js
- CocoaPods and, with React Native 0.89 or newer, Swift Package Manager
- Support for 16 KB memory pages on Android
