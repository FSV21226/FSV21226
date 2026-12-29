const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { enableStop } = require('../services/server-control');

function waitForServer(server) {
  return new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
}

function waitForListening(server) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Le socket de contrôle n’a pas démarré.')), 2000);
    server.once('listening', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

test('le contrôle reprend un socket resté après un arrêt brutal', async t => {
  if (process.platform === 'win32') return t.skip('Les sockets Unix ne sont pas utilisés sous Windows.');

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'firstseries-control-'));
  const socketPath = path.join(directory, 'server.sock');
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const child = spawn(process.execPath, [
    '-e',
    "require('node:net').createServer().listen(process.argv[1], () => process.stdout.write('ready'))",
    socketPath,
  ]);
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.stdout.once('data', resolve);
  });
  child.kill('SIGKILL');
  await new Promise(resolve => child.once('exit', resolve));
  assert.equal(fs.lstatSync(socketPath).isSocket(), true);

  const server = net.createServer().listen(0);
  await waitForServer(server);
  const control = enableStop(server, socketPath);
  t.after(async () => {
    if (control.listening) await new Promise(resolve => control.close(resolve));
    await new Promise(resolve => server.close(resolve));
  });
  await waitForListening(control);
  assert.equal(fs.lstatSync(socketPath).isSocket(), true);
});

test('le contrôle ne remplace pas un socket encore actif', async t => {
  if (process.platform === 'win32') return t.skip('Les sockets Unix ne sont pas utilisés sous Windows.');

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'firstseries-control-'));
  const socketPath = path.join(directory, 'server.sock');
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const owner = net.createServer().listen(socketPath);
  await waitForServer(owner);
  const server = net.createServer().listen(0);
  await waitForServer(server);
  const logged = new Promise(resolve => {
    t.mock.method(console, 'error', resolve);
  });
  const control = enableStop(server, socketPath);
  t.after(async () => {
    if (control.listening) await new Promise(resolve => control.close(resolve));
    await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => owner.close(resolve));
  });

  assert.match(await logged, /déjà actif/);
  assert.equal(fs.lstatSync(socketPath).isSocket(), true);
});
