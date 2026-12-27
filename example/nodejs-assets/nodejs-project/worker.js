const { workerData } = require('node:worker_threads');
const { channel } = require('rn-bridge');

channel.post('from-worker', workerData);
