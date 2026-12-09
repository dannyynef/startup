const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { once } = require('node:events');
const WebSocket = require('ws');
const { attachWebSocketServer } = require('../webSocketServer');

async function setup(t, lookup = async token => token === 'valid-token' ? {
  _id: 'player-1', email: 'player@example.com', displayName: 'Player',
  password: 'private-hash', token: 'valid-token',
} : null) {
  const server = createServer((req, res) => res.end('HTTP still works'));
  const wss = attachWebSocketServer(server, { getUserByToken: lookup });
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.terminate();
    for (const connection of wss.clients) connection.terminate();
    await new Promise(resolve => server.close(resolve));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = `127.0.0.1:${server.address().port}`;
  function connect({ path = '/ws', cookie = 'token=valid-token', origin = `http://${host}`, autoPong = true } = {}) {
    const headers = {};
    if (cookie !== null) headers.Cookie = cookie;
    if (origin !== null) headers.Origin = origin;
    const client = new WebSocket(`ws://${host}${path}`, { headers, autoPong, handshakeTimeout: 2000 });
    // Rejected or deliberately terminated clients must not emit unhandled errors.
    client.on('error', () => {});
    clients.push(client);
    return client;
  }
  return { server, wss, connect, host };
}

async function rejection(client) {
  return new Promise((resolve, reject) => {
    client.once('open', () => reject(new Error('Connection unexpectedly accepted')));
    client.once('unexpected-response', (request, response) => {
      response.resume();
      request.destroy();
      resolve(response.statusCode);
    });
    client.once('error', reject);
  });
}

test('valid cookie connects and attaches only authenticated player identity', { timeout: 5000 }, async t => {
  let receivedToken;
  const { wss, connect, host } = await setup(t, async token => {
    receivedToken = token;
    return { _id: 'player-1', email: 'player@example.com', displayName: 'Player', password: 'secret', token };
  });
  const connected = once(wss, 'connection');
  const client = connect({ cookie: 'other=value; token=valid%2Dtoken' });
  await once(client, 'open');
  const [connection] = await connected;
  assert.equal(receivedToken, 'valid-token');
  assert.deepEqual(connection.player, { id: 'player-1', email: 'player@example.com', displayName: 'Player' });
  assert.equal(wss.clients.size, 1);
  assert.equal(await (await fetch(`http://${host}/api/check`)).text(), 'HTTP still works');
  const closed = once(connection, 'close');
  client.close();
  await closed;
  assert.equal(wss.clients.size, 0);
  assert.equal(connection.player, undefined);
});

for (const cookie of [null, '', 'other=value', 'token=', 'token=invalid-token']) {
  test(`rejects missing or invalid session: ${JSON.stringify(cookie)}`, { timeout: 5000 }, async t => {
    const { connect, wss } = await setup(t);
    assert.equal(await rejection(connect({ cookie })), 401);
    assert.equal(wss.clients.size, 0);
  });
}

for (const origin of [null, 'null', 'https://attacker.example', 'ftp://127.0.0.1']) {
  test(`rejects untrusted browser origin: ${origin}`, { timeout: 5000 }, async t => {
    const { connect } = await setup(t);
    assert.equal(await rejection(connect({ origin })), 403);
  });
}

test('rejects upgrades on other paths without looking up credentials', { timeout: 5000 }, async t => {
  const { connect } = await setup(t, async () => { throw new Error('Must not authenticate an unrelated path'); });
  assert.equal(await rejection(connect({ path: '/api/stats' })), 404);
});

test('database failure rejects upgrade without stopping the HTTP server', { timeout: 5000 }, async t => {
  const { connect, host } = await setup(t, async () => { throw new Error('Private database details'); });
  assert.equal(await rejection(connect()), 503);
  assert.equal((await fetch(`http://${host}/`)).status, 200);
});

test('handles a client disconnect while authentication is still pending', { timeout: 5000 }, async t => {
  let resolveLookup;
  let lookupStarted;
  const started = new Promise(resolve => { lookupStarted = resolve; });
  const { server, connect, wss } = await setup(t, () => {
    lookupStarted();
    return new Promise(resolve => { resolveLookup = resolve; });
  });
  const upgraded = once(server, 'upgrade');
  const client = connect();
  await started;
  const [, pendingSocket] = await upgraded;
  const socketClosed = once(pendingSocket, 'close');
  const closed = new Promise(resolve => client.once('close', resolve));
  client.terminate();
  await Promise.all([closed, socketClosed]);
  resolveLookup({ _id: 'player-1', email: 'player@example.com', displayName: 'Player' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(wss.clients.size, 0);
});

test('socket errors remove failed connections', { timeout: 5000 }, async t => {
  const { connect, wss } = await setup(t);
  const connected = once(wss, 'connection');
  await once(connect(), 'open');
  const [connection] = await connected;
  const closed = new Promise(resolve => connection.once('close', resolve));
  connection.emit('error', new Error('Simulated connection failure'));
  await closed;
  assert.equal(wss.clients.size, 0);
});

test('heartbeat removes a connection that no longer answers ping frames', { timeout: 5000 }, async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { connect, wss } = await setup(t);
  const connected = once(wss, 'connection');
  const client = connect({ autoPong: false });
  await once(client, 'open');
  const [connection] = await connected;
  const ping = once(client, 'ping');
  t.mock.timers.tick(30000);
  await ping;
  const closed = new Promise(resolve => connection.once('close', resolve));
  t.mock.timers.tick(30000);
  await closed;
  assert.equal(wss.clients.size, 0);
});

test('heartbeat keeps a responsive connection alive across multiple checks', { timeout: 5000 }, async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { connect, wss } = await setup(t);
  const connected = once(wss, 'connection');
  await once(connect(), 'open');
  const [connection] = await connected;
  for (let i = 0; i < 2; i++) {
    const pong = once(connection, 'pong');
    t.mock.timers.tick(30000);
    await pong;
  }
  assert.equal(wss.clients.size, 1);
  assert.equal(connection.readyState, WebSocket.OPEN);
});
