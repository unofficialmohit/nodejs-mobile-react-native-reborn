const { app, channel } = require('rn-bridge');

// Echoes every message that arrives from React Native.
channel.on('message', (message) => {
  channel.send(`Node.js ${process.version} received: ${message}`);
});

app.on('pause', (pauseLock) => {
  // Finish pending work here, then allow the app to be suspended.
  pauseLock.release();
});

channel.send('Node.js is ready');
