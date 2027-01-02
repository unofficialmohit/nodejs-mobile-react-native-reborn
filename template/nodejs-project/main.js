const { app, channel } = require('rn-bridge');

// Echoes every message that arrives from React Native.
channel.on('message', (message) => {
  channel.send(`Node.js ${process.version} received: ${message}`);
});

app.on('pause', (pauseLock) => {
  // Finish pending work here, then allow the app to be suspended.
  pauseLock.release();
});

// If you add a server, pass it to keepListening(), which comes from 'rn-bridge' too:
//
//   keepListening(server);
//
// When an iPhone is locked while the app is in the background, iOS takes the ports
// of the app away. The server does not notice, but refuses every connection from then
// on. This opens it again when the app comes back. To test it, go to the home screen,
// lock the phone for at least a minute, and return to the app.

channel.send('Node.js is ready');
