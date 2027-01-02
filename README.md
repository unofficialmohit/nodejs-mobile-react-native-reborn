# nodejs-mobile-react-native-reborn

Run a real Node.js 26 runtime inside your React Native app, on Android and iOS.

Node.js runs on its own thread next to your app. Your React Native code and your Node.js code exchange
messages through a channel. You can use the built-in modules of Node.js and most npm packages, including
packages with native code.

**Documentation: [nodejs-mobile-reborn.github.io/react-native](https://nodejs-mobile-reborn.github.io/react-native/)**

- Node.js 26.15.1 from [nodejs-mobile-reborn](https://github.com/unofficialmohit/nodejs-mobile-reborn), which has the
  same version as this package from 1.5.0 on
- TurboModule for the New Architecture
- No changes to native code: apart from the [minimum version of iOS](#minimum-version-of-ios), you do not edit Gradle files,
  the Podfile, the Xcode project, Kotlin, Swift or Objective-C
- Works with CocoaPods and with Swift Package Manager
- Native addons are compiled for Android and iOS while your app is built
- Works on Android devices with 16 KB memory pages
- TypeScript types on both sides

Coming from `nodejs-mobile-react-native`? Read the [upgrade guide](docs/UPGRADING.md).

## Requirements

|               |                                                                        |
| ------------- | ---------------------------------------------------------------------- |
| React Native  | 0.76 or newer, with the New Architecture                               |
| Android       | 7.0 (API 24) or newer, on `arm64-v8a`, `armeabi-v7a` or `x86_64`       |
| iOS           | 16.5 or newer, on devices and on simulators of Macs with Apple silicon |
| Your computer | Node.js 20.19.4 or newer                                               |

Expo Go cannot load this package, because it contains native code.

On Android, the package adds the permissions `INTERNET` and `ACCESS_NETWORK_STATE` to your app. Neither asks the user
anything.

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

Then rebuild the app. The Node.js library (about 70 MB for Android, 46 MB for iOS) is downloaded once, by the first
Android build and by the iOS command above. Its checksum is verified, and it is kept in a cache for your other projects.
For Android it comes from Maven Central, or from GitHub if that does not work. For iOS it comes from GitHub. The headers
of Node.js (10 MB) come from nodejs.org.

### Minimum version of iOS

Node.js 26 needs iOS 16.5, and a new React Native app starts with an older version. Change it in two places:

- In `ios/Podfile`, if you use CocoaPods: `platform :ios, '16.5'`
- In Xcode, under **Build Settings > iOS Deployment Target** of the project and the app target: `16.5`

With Expo, set `ios.deploymentTarget` of
[`expo-build-properties`](https://docs.expo.dev/versions/latest/sdk/build-properties/) instead.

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
const { channel } = require('nodejs-mobile-react-native-reborn/rn-bridge');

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
| `args`                   | `string[]`               | Arguments for the script, available in `process.argv`              |
| `env`                    | `Record<string, string>` | Environment variables that are set before Node.js starts           |
| `redirectOutputToLogcat` | `boolean`                | Android only. Shows the output of Node.js in logcat, on by default |

### `nodejs.startWithArgs(command, options?)`

Like `start`, with the script and its arguments in one string: `nodejs.startWithArgs('main.js --verbose')`. The string
is split at spaces. Use `args` for arguments that contain spaces.

### `nodejs.startWithScript(source, options?)`

Starts Node.js with source code instead of a file. Because there is no file name in `process.argv`, the arguments start
at `process.argv[1]`. With `start` and `startWithArgs` they start at `process.argv[2]`.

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
delivered once the project has loaded the bridge.

## Node.js API

`app`, `channel` and `keepListening` are part of this package. Import what you need in your Node.js project, with
`require` or `import`:

```js
// CommonJS
const { app, channel } = require('nodejs-mobile-react-native-reborn/rn-bridge');
```

```js
// ES modules
import { app, channel } from 'nodejs-mobile-react-native-reborn/rn-bridge';
```

Node.js uses CommonJS for `.js` files, unless the `package.json` of the Node.js project contains `"type": "module"`.

If the name `app` is already taken, for example by an Express app, choose another one:

```js
// CommonJS
const {
  app: phone,
  channel,
} = require('nodejs-mobile-react-native-reborn/rn-bridge');
```

```js
// ES modules
import {
  app as phone,
  channel,
} from 'nodejs-mobile-react-native-reborn/rn-bridge';
```

There is nothing else to install, and you do not add anything to the `package.json` of the Node.js project. The bridge
becomes part of the project when the app is built. TypeScript finds the types in the `node_modules` of your app, and also
needs `@types/node`.

If you write the Node.js side in TypeScript, in a folder of its own, install the package there for its types. That does
not install React or React Native:

```sh
npm install --save-dev nodejs-mobile-react-native-reborn @types/node
```

The short name `rn-bridge` works as well and gives you the same objects: `require('rn-bridge')`.

### `channel`

Has the methods of an [`EventEmitter`](https://nodejs.org/docs/latest-v26.x/api/events.html), except `emit`.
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

Report that the app leaves or enters the foreground. A `pause` listener receives a lock. On iOS, the app stays active
until every listener has called `release()`, or until the time that iOS allows for this is over. On Android, `release()`
has no effect:

```js
app.on('pause', (lock) => {
  saveChanges().finally(() => lock.release());
});
app.on('resume', () => {
  loadNews();
});
```

### `keepListening(server)`

Use this if your project has a server. Otherwise, the server can stop answering on iOS:

**When an iPhone is locked while your app is in the background, iOS takes the ports of the app away.** Node.js is not
told. The server still looks fine, but it refuses every connection, and your app only sees failed requests. If the phone
is not locked, the server keeps its port, even if the user spends some minutes in another app.

```js
const {
  keepListening,
} = require('nodejs-mobile-react-native-reborn/rn-bridge');

const server = express().listen(3000, '127.0.0.1');
keepListening(server);
```

Whenever the app comes back, this connects to the server. If that fails or takes longer than a second, it closes the
server and opens it again with the same port and host. The server then emits `listening` once more, or `error` if that
did not work. You do not have to close the server on `pause`.

It works with the servers of `node:http`, `node:https`, `node:http2` and `node:net`, and with everything that is based on
them, such as Express and Socket.IO. Connections that were open before, such as WebSockets, have to be made again.

Send the next request when the `AppState` of React Native is `active` again. On an iPhone 15, that was 0.7 seconds after
`resume`.

**Test this on an iPhone:** open your app, go to the home screen, and lock the phone for at least a minute. Then unlock
it, go back to your app and send a request. Going to the home screen without locking the phone is not enough.

## Faster starts

Node.js keeps the compiled form of your scripts and packages in the cache directory of the app, and loads that at the
next start. It writes it five seconds after the start, and again whenever the app goes to the background. There is
nothing to set up. To turn it off:

```ts
nodejs.start('main.js', { env: { NODE_DISABLE_COMPILE_CACHE: '1' } });
```

## Slow code on iOS

iOS does not allow apps to create machine code, so JavaScript is only interpreted there. Code that waits for the network
or for files hardly notices it. Calculations in JavaScript take much longer: one hash of `bcryptjs` with cost 10 takes 1.2
seconds on an iPhone 15.

- **Do not calculate while `main.js` loads.** Until that is done, Node.js receives no messages and answers no requests. Do
  it when the result is needed for the first time.
- **Use what Node.js has built in.** It is not written in JavaScript. For passwords, there is
  [`crypto.scrypt()`](https://nodejs.org/docs/latest-v26.x/api/crypto.html#cryptoscryptpassword-salt-keylen-options-callback).
- **Move long calculations to a worker thread.** They take just as long there, but Node.js keeps answering.

To find out what takes long, record a CPU profile. Put this at the top of `main.js`:

```js
const fs = require('node:fs');
const { Session } = require('node:inspector');

const session = new Session();
session.connect();
session.post('Profiler.enable');
session.post('Profiler.start');

setTimeout(() => {
  session.post('Profiler.stop', (error, { profile }) => {
    fs.writeFileSync('start.cpuprofile', JSON.stringify(profile));
  });
}, 10_000);
```

Start the app, wait ten seconds, and copy the file to your computer:

```sh
# iOS, with the name of your iPhone
xcrun devicectl device copy from --device 'My iPhone' --domain-type appDataContainer \
  --domain-identifier com.example.app --source Documents/start.cpuprofile --destination start.cpuprofile

# Android, with a debug build
adb exec-out run-as com.example.app cat files/start.cpuprofile > start.cpuprofile
```

Open it in Visual Studio Code, or in the **Performance** panel of Chrome. In an ES module, `import` runs before all other
lines. To see your imports in the profile, load them with `await import()` below these lines instead.

## Packages with native code

Install them like any other package. During the build, every native addon is either taken from a prebuilt file that the
package contains for Android or iOS, or compiled from source. Compiled addons are cached, so only the first build takes
longer.

Compiling for Android works on macOS and Linux, compiling for iOS needs a Mac. Windows can only use prebuilt files. You
need:

- Python 3 and `make`
- Android: the NDK, which React Native already uses
- iOS: Xcode

If a package fails to compile although your project works without it, add it to `skipAddons` (see below). Addons (`.node`
files) that were built for your computer are never added to the app.

Every `.node` file that was built for Android or iOS is found, wherever it is in your `node_modules`. If you publish
prebuilt files yourself, put them in `prebuilds/<platform>-<arch>/<name>.node`. The platform is `android` or `ios`, the
architecture is `arm64`, `arm` or `x64`. Files for iOS simulators belong in `prebuilds/ios-arm64-simulator`. The files
should use [Node-API](https://nodejs.org/docs/latest-v26.x/api/n-api.html), because files that use V8 directly only work with
the version of Node.js they were built for.

## Configuration

All settings are optional and belong in the `package.json` of your app:

```json
{
  "nodejs-mobile": {
    "projectDir": "nodejs-assets/nodejs-project",
    "skipAddons": []
  }
}
```

| Setting      | Description                                         |
| ------------ | --------------------------------------------------- |
| `projectDir` | The Node.js project, relative to the `package.json` |
| `skipAddons` | Names of packages that are not compiled             |

These environment variables affect the build:

| Variable                             | Description                                                               |
| ------------------------------------ | ------------------------------------------------------------------------- |
| `NODE_BINARY`                        | The Node.js executable of your computer                                   |
| `NODEJS_MOBILE_CACHE_DIR`            | Where downloads are kept                                                  |
| `NODEJS_MOBILE_MIRROR`               | A URL to download all files from, instead of those [above](#installation) |
| `NODEJS_MOBILE_BUILD_NATIVE_MODULES` | `0` turns off compiling native addons                                     |

## App size

Node.js takes up 55 to 62 MB on the device. The download of the app grows by 20 to 23 MB.
On Android, publish an App Bundle, so that every user only gets the architecture of their device.

## Limitations

- Node.js cannot be restarted without restarting the app process.
- `child_process` cannot start Node.js again or run programs that packages bring along. iOS does not allow apps to start
  other programs, and Android does not allow it for files in the storage of the app. Use worker threads instead.
- iOS does not allow apps to create machine code, so JavaScript is only interpreted there. CPU-intensive code is slower
  than on Android, and WebAssembly runs through a much slower JavaScript implementation. See
  [Slow code on iOS](#slow-code-on-ios).
- Node.js does not run `.ts` files. Compile them to JavaScript before you build the app. The
  [guide of the library](https://github.com/unofficialmohit/nodejs-mobile-reborn/blob/main/docs/guides.md#typescript)
  shows how.
- `dns.resolve()` and similar functions read the DNS servers of the phone once. After a change of network, use a new
  `dns.Resolver()`. `fetch`, `http` and `dns.lookup()` are not affected.
- `Intl` knows 16 languages with all their regions, and uses English for others. The
  [guide of the library](https://github.com/unofficialmohit/nodejs-mobile-reborn/blob/main/docs/guides.md#languages) lists
  them and explains how to add more.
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

**On iOS, the server refuses connections after the phone was locked.** Use [`keepListening`](#keeplisteningserver).

**Where is the output of `console.log`?** On Android in logcat: `adb logcat -s NODEJS-MOBILE`. On iOS in the console of
Xcode.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. Based on the ideas and the API of
[nodejs-mobile-react-native](https://github.com/nodejs-mobile/nodejs-mobile-react-native) by Janea Systems and its
contributors.
