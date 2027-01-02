# Changelog

From 1.5.0 on, this package has the same version as the
[nodejs-mobile-reborn](https://github.com/unofficialmohit/nodejs-mobile-reborn) inside it. The
[changelog on the website](https://nodejs-mobile-reborn.github.io/docs/changelog) shows the changes of both.

## Unreleased

- **The version goes from 0.4.0 to 1.5.0**, because this package now always has the same version as the
  nodejs-mobile-reborn inside it, also after a patch. Nothing that you use in 0.4.0 was removed or works differently

## 0.4.0

- New function [`keepListening(server)`](README.md#keeplisteningserver) for the Node.js project. When an iPhone is locked
  while the app is in the background, iOS takes the ports of the app away, and the server refuses every connection from
  then on. This opens it again when the app comes back
- The README explains how to find [slow code on iOS](README.md#slow-code-on-ios) with a CPU profile

## 0.3.0

- `dns.resolve()`, `dns.resolveMx()` and the similar functions work on Android. They failed with `ECONNREFUSED`, because
  Node.js did not know the DNS servers of the phone. This adds the permission `ACCESS_NETWORK_STATE`, which does not ask
  the user anything
- **Node.js no longer runs `.ts` files**, which saves 3 MB. Compile them to JavaScript before you build the app, as the
  [guide](https://github.com/unofficialmohit/nodejs-mobile-reborn/blob/main/docs/guides.md#typescript) shows
- Node.js takes up a quarter less space on the device: 61 instead of 80 MB on Android (`arm64-v8a`)
  and 55 instead of 75 MB on iOS. The download of the app gets 5 to 6 MB smaller
- `Intl.DisplayNames` has the names of countries, languages, scripts and currencies in all 16 languages
- Native addons can only use Node-API, libuv and the public functions of V8 and Node.js. Functions of other libraries
  inside Node.js, such as OpenSSL and zlib, are no longer visible to them
- Releases of the library have symbols for crash reports
  [of iOS](https://github.com/unofficialmohit/nodejs-mobile-reborn/blob/main/docs/guides.md#debug-and-measure) too
- Faster starts: Node.js now keeps [compiled code](README.md#faster-starts) for the next start. Until now it only did so
  when it ended, which hardly ever happens on a phone. Loading Express and socket.io takes 70 instead of 84 ms on a
  Galaxy S24
- `react` and `react-native` are optional peer dependencies. A server project that installs this package for the types of
  the bridge gets no warnings about them, and npm does not install them there
- Node.js 26.15.1, from nodejs-mobile-reborn 1.1.0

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
