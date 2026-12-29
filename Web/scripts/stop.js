const net = require('node:net');
const { endpoint } = require('../services/server-control');

const socket = net.createConnection(endpoint);
socket.setTimeout(7000, () => {
  console.error('Le serveur ne répond pas à la demande d’arrêt.');
  process.exitCode = 1;
  socket.destroy();
});
socket.on('connect', () => socket.write('stop\n'));
socket.on('data', () => console.log('Arrêt de FirstSeries demandé.'));
socket.on('error', error => {
  if (['ENOENT', 'ECONNREFUSED'].includes(error.code)) {
    console.log('Aucun serveur FirstSeries à arrêter.');
  } else {
    console.error(`Impossible d’arrêter FirstSeries : ${error.message}`);
    process.exitCode = 1;
  }
});
