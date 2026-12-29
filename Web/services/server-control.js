const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { createHash } = require('node:crypto');

const id = createHash('sha256').update(path.resolve(__dirname, '..')).digest('hex').slice(0, 20);
const endpoint = process.platform === 'win32'
  ? `\\\\.\\pipe\\firstseries-${id}`
  : path.join(os.tmpdir(), `firstseries-${id}.sock`);

function enableStop(server, socketPath = endpoint) {
  let stopping = false;
  const control = net.createServer(socket => {
    socket.setTimeout(2000, () => socket.destroy());
    socket.on('error', () => {});
    let command = '';
    socket.on('data', chunk => {
      command += chunk.toString();
      if (command === 'stop\n' && !stopping) {
        stopping = true;
        console.log('Arrêt de FirstSeries…');
        socket.end('ok\n');
        control.close();
        // Give active HTTP requests time to finish, then release all resources.
        setTimeout(() => process.exit(0), 5000).unref();
        server.close(() => process.exit(0));
      } else if (command.length > 16) socket.destroy();
    });
  });
  control.on('error', error => {
    if (process.platform !== 'win32' && ['EADDRINUSE', 'EACCES'].includes(error.code)) {
      const probe = net.createConnection(socketPath);
      probe.once('connect', () => {
        probe.destroy();
        console.error('Commande npm stop indisponible : un contrôle FirstSeries est déjà actif.');
      });
      probe.once('error', probeError => {
        if (probeError.code === 'ENOENT') {
          control.listen(socketPath);
          return;
        }
        if (probeError.code !== 'ECONNREFUSED') {
          console.error(`Commande npm stop indisponible : ${probeError.message}`);
          return;
        }
        try {
          if (!fs.lstatSync(socketPath).isSocket()) {
            console.error(`Commande npm stop indisponible : ${socketPath} existe et n'est pas un socket.`);
            return;
          }
          fs.unlinkSync(socketPath);
        } catch (cleanupError) {
          if (cleanupError.code !== 'ENOENT') {
            console.error(`Commande npm stop indisponible : ${cleanupError.message}`);
            return;
          }
        }
        control.listen(socketPath);
      });
      return;
    }
    console.error(`Commande npm stop indisponible : ${error.message}`);
  });
  control.listen(socketPath);
  process.on('exit', () => {
    if (process.platform !== 'win32' && control.listening) {
      try { fs.unlinkSync(socketPath); } catch {}
    }
  });
  return control;
}

module.exports = { endpoint, enableStop };
