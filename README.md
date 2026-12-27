# nodejs-mobile-react-native-reborn

Run a real Node.js 24 runtime inside your React Native app, on Android and iOS.

Node.js runs on its own thread next to your app. Your React Native code and your Node.js code exchange
messages through a channel. You can use the built-in modules of Node.js and most npm packages, including
packages with native code.

- Node.js 24.24.0 from [digidem/nodejs-mobile](https://github.com/digidem/nodejs-mobile)
- TurboModule for the New Architecture
- No changes to native files: you do not edit Gradle files, the Podfile, the Xcode project, Kotlin, Swift or Objective-C
- Works with CocoaPods and with Swift Package Manager
- Native addons are compiled for Android and iOS while your app is built
- Works on Android devices with 16 KB memory pages
- TypeScript types on both sides

Coming from `nodejs-mobile-react-native`? Read the [upgrade guide](docs/UPGRADING.md).

## Requirements

|               |                                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| React Native  | 0.76 or newer, with the New Architecture                                                                  |
| Android       | 7.0 (API 24) or newer, on `arm64-v8a`, `armeabi-v7a` or `x86_64`                                          |
| iOS           | The minimum version of your React Native version, on devices and on simulators of Macs with Apple silicon |
| Your computer | Node.js 20.19.4 or newer                                                                                  |

Expo Go cannot load this package, because it contains native code.

## Installation

```sh
npm install nodejs-mobile-react-native-reborn
npx nodejs-mobile-react-native-reborn init
```

`init` creates `nodejs-assets/nodejs-project` with a small example. It never changes an existing project.

For iOS, use the package manager of your app. With CocoaPods:

```sh
cd ios && pod install
```

With Swift Package Manager, which needs React Native 0.89 or newer:

```sh
cd ios && npx react-native spm
```

Then rebuild the app. The Node.js library (about 80 MB for Android, 40 MB for iOS) is downloaded once, by the first
Android build and by the iOS command above. Its checksum is verified, and it is kept in a cache for your other projects.

### Switching from CocoaPods to Swift Package Manager

An app uses one of the two at a time. React Native can switch it in both directions, and this package needs no extra
steps:

```sh
cd ios
npx react-native spm add --deintegrate   # from CocoaPods to Swift Package Manager
npx react-native spm deinit              # and back, followed by `pod install`
```

After switching to Swift Package Manager, open the `.xcodeproj` instead of the `.xcworkspace`.

## Usage

The Node.js side is a regular Node.js project in `nodejs-assets/nodejs-project`:

```js
// nodejs-assets/nodejs-project/main.js
const { channel } = require('rn-bridge');

channel.on('message', (message) => {
  channel.send(`Node.js ${process.version} received: ${message}`);
});
```

Start it from React Native and listen for messages:

```tsx
import { useEffect, useState } from 'react';
import { Button, Text, View } from 'react-native';
import nodejs from 'nodejs-mobile-react-native-reborn';

export default function App() {
  const [reply, setReply] = useState('');

  useEffect(() => {
    const subscription = nodejs.channel.addListener('message', setReply);
    nodejs.start('main.js').catch(console.error);
    return () => subscription.remove();
  }, []);

  return (
    <View>
      <Button title="Send" onPress={() => nodejs.channel.send('Hello')} />
      <Text>{reply}</Text>
    </View>
  );
}
```

Install npm packages in the Node.js project, not in the app:

```sh
cd nodejs-assets/nodejs-project
npm install express
```

The project becomes part of the app when the app is built, so rebuild the app after changing it. Fast Refresh and
reloading JavaScript only affect the React Native side. Node.js keeps running during a reload.

## React Native API

```ts
import nodejs from 'nodejs-mobile-react-native-reborn';
```

Everything is also available as a named export, for example `import { start, channel } from …`.

### `nodejs.start(scriptFileName, options?)`

Starts Node.js with a file of the project. Returns a promise that resolves once Node.js was launched, and rejects if
the file does not exist. Node.js runs once per app process: calling `start` while it is running does nothing, and it
cannot be started again after it has ended.

| Option                   | Type                     | Description                                                        |
| ------------------------ | ------------------------ | ------------------------------------------------------------------ |
| `args`                   | `string[]`               | Arguments for the script, see `process.argv.slice(2)`              |
| `env`                    | `Record<string, string>` | Environment variables that are set before Node.js starts           |
| `redirectOutputToLogcat` | `boolean`                | Android only. Shows the output of Node.js in logcat, on by default |

### `nodejs.startWithArgs(command, options?)`

Like `start`, with the script and its arguments in one string: `nodejs.startWithArgs('main.js --verbose')`. The string
is split at spaces. Use `args` for arguments that contain spaces.

### `nodejs.startWithScript(source, options?)`

Starts Node.js with source code instead of a file.

### `nodejs.isRunning()`

Returns whether Node.js is running.

### `nodejs.addExitListener(listener)`

Calls the listener with the exit code when Node.js ends, for example after `process.exit()` or an uncaught exception.
The app keeps running. Returns a subscription with a `remove()` method.

### `nodejs.channel`

| Method                                                | Description                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------ |
| `post(event, ...args)`                                | Sends an event to Node.js                                                |
| `send(...args)`                                       | Sends a `message` event to Node.js                                       |
| `addListener(event, listener, context?)`, `on(…)`     | Listens to an event from Node.js. Returns a subscription with `remove()` |
| `once(event, listener, context?)`                     | Listens to the next event only                                           |
| `removeListener(event, listener, context?)`, `off(…)` | Removes a listener                                                       |
| `removeAllListeners(event?)`                          | Removes all listeners, or those of one event                             |
| `listenerCount(event)`                                | Returns the number of listeners                                          |

Arguments can be anything that JSON supports, plus `BigInt`. As in JSON, a `Date` arrives as a string and functions are
left out. Convert binary data to a string first, for example with Base64. Messages sent before Node.js is ready are
delivered once the project has loaded `rn-bridge`.

## Node.js API

```js
const { app, channel } = require('rn-bridge');
```

`import { app, channel } from 'rn-bridge'` works in ES modules. You do not need to install `rn-bridge`, it is added to
your project during the build.

### `channel`

Has the methods of an [`EventEmitter`](https://nodejs.org/docs/latest-v24.x/api/events.html), except `emit`.
`channel.post(event, ...args)` and `channel.send(...args)` send events to React Native. Worker threads can send events
as well, but only the main thread receives them.

### `app.datadir()`

Returns a directory for files that you want to keep. It is also the working directory. Do not store files in the
project directory, because it is replaced when the app is updated.

|                 | Android                    | iOS                            |
| --------------- | -------------------------- | ------------------------------ |
| `app.datadir()` | Files directory of the app | Documents directory of the app |
| `os.tmpdir()`   | Cache directory of the app | Temporary directory of the app |

### `app.on('pause', listener)` and `app.on('resume', listener)`

Report that the app leaves or enters the foreground. A `pause` listener receives a lock. iOS suspends the app after
every listener has called `release()`, or when the time that iOS allows for this is over:

```js
app.on('pause', (lock) => {
  server.close(() => lock.release());
});
app.on('resume', () => {
  server.listen(port);
});
```

## Packages with native code

Install them like any other package. During the build, every native addon is either taken from a prebuilt file that the
package contains for Android or iOS, or compiled from source. Compiled addons are cached, so only the first build takes
longer.

Compiling works on macOS and Linux and needs:

- Python 3 and `make`
- Android: the NDK, which React Native already uses
- iOS: Xcode

If a package fails to compile although your project works without it, add it to `skipAddons` (see below). Desktop
binaries in your `node_modules` are never added to the app.

Prebuilt files are found at `prebuilds/<platform>-<arch>/<name>.node` inside a package. The platform is `android` or
`ios`, the architecture is `arm64`, `arm` or `x64`. Prebuilt files for iOS simulators belong in
`prebuilds/ios-arm64-simulator`. The files should use [Node-API](https://nodejs.org/docs/latest-v24.x/api/n-api.html).
Those that use V8 directly are not compatible with the `lite` flavor on Android, so such packages are compiled instead.

## Configuration

All settings are optional and belong in the `package.json` of your app:

```json
{
  "nodejs-mobile": {
    "flavor": "full",
    "projectDir": "nodejs-assets/nodejs-project",
    "skipAddons": []
  }
}
```

| Setting      | Description                                         |
| ------------ | --------------------------------------------------- |
| `flavor`     | `full` or `lite`, see below                         |
| `projectDir` | The Node.js project, relative to the `package.json` |
| `skipAddons` | Names of packages that are not compiled             |

The `lite` flavor makes the app smaller. It leaves out `Intl`, regular expressions with `\p{…}`, `node:sqlite` and
running TypeScript files directly. Many packages use one of these without mentioning it, so test your app well. For iOS,
run `pod install` or `npx react-native spm` after changing the flavor.

These environment variables affect the build:

| Variable                             | Description                                                  |
| ------------------------------------ | ------------------------------------------------------------ |
| `NODE_BINARY`                        | The Node.js executable of your computer                      |
| `NODEJS_MOBILE_CACHE_DIR`            | Where downloads are kept                                     |
| `NODEJS_MOBILE_MIRROR`               | A URL to download the Node.js library from instead of GitHub |
| `NODEJS_MOBILE_BUILD_NATIVE_MODULES` | `0` turns off compiling native addons                        |

## App size

Node.js takes up about 65 MB on the device, or 50 MB with the `lite` flavor. The download of the app grows by 20 to 25 MB.
On Android, publish an App Bundle, so that every user only gets the architecture of their device.

## Limitations

- Node.js cannot be restarted without restarting the app process.
- `child_process` cannot run other programs, because Android and iOS do not allow it. Use worker threads instead.
- iOS does not allow apps to create machine code, so JavaScript is only interpreted there. CPU-intensive code is slower
  than on Android, and WebAssembly runs through a much slower JavaScript implementation.
- The Node.js project cannot use React Native packages, and the React Native side cannot use built-in Node.js modules.
- iOS simulators on Intel Macs and Android emulators with the `x86` architecture are not supported.
- Android release builds block unencrypted HTTP by default. This also affects `fetch('http://localhost:…')` from React
  Native to a server in your Node.js project. The channel is not affected.

## Troubleshooting

**The native module was not found.** Rebuild the app after installing the package. For iOS, run `pod install` or
`npx react-native spm` first.

**The app was built without a Node.js project.** Run `npx nodejs-mobile-react-native-reborn init`, or check
`projectDir`.

**Node.js was not found while building with Xcode.** Run this in the `ios` directory:

```sh
echo "export NODE_BINARY=$(command -v node)" > .xcode.env.local
```

**Where is the output of `console.log`?** On Android in logcat: `adb logcat -s NODEJS-MOBILE`. On iOS in the console of
Xcode.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. Based on the ideas and the API of
[nodejs-mobile-react-native](https://github.com/nodejs-mobile/nodejs-mobile-react-native) by Janea Systems and its
contributors.
