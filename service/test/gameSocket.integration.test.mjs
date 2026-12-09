import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import WebSocket from 'ws';
import viteConfig from '../../vite.config.mjs';
import { createGameSocket } from '../../src/play/gameSocket.mjs';
import { GameRooms } from '../gameRooms.mjs';
import { attachWebSocketServer } from '../webSocketServer.js';
import { attachRoomMessages } from '../roomMessages.js';

test('frontend connection exchanges room and move messages through the Vite WebSocket proxy', { timeout: 15000 }, async t => {
  const backend = createServer((req, res) => res.end('OK'));
  const wss = attachWebSocketServer(backend, { getUserByToken: async token => ({
    _id: token, email: `${token}@example.com`, displayName: `Player ${token}`,
  }) });
  attachRoomMessages(wss, new GameRooms());
  const clients = [];
  const errors = [];
  const cache = await mkdtemp(join(tmpdir(), 'connect4-vite-test-'));
  let vite;
  t.after(async () => {
    for (const client of clients) client.disconnect();
    for (const connection of wss.clients) connection.terminate();
    if (vite) await vite.close();
    await new Promise(resolve => backend.close(resolve));
    await rm(cache, { recursive: true, force: true });
  });
  backend.listen(0, '127.0.0.1');
  await once(backend, 'listening');
  assert.equal(viteConfig.server.proxy['/ws'].ws, true);
  assert.equal(viteConfig.server.proxy['/ws'].target, 'ws://localhost:4000');
  assert.equal(viteConfig.server.proxy['/api'], 'http://localhost:4000');
  vite = await createViteServer({
    configFile: false,
    root: fileURLToPath(new URL('../../', import.meta.url)),
    cacheDir: cache,
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: {
      host: '127.0.0.1', port: 0, watch: null,
      proxy: { '/ws': { ...viteConfig.server.proxy['/ws'], target: `ws://127.0.0.1:${backend.address().port}` } },
    },
  });
  await vite.listen();
  const host = `127.0.0.1:${vite.httpServer.address().port}`;
  async function connect(playerId) {
    let opened;
    const open = new Promise(resolve => { opened = resolve; });
    const messages = [], waiters = [];
    const client = createGameSocket({
      location: { protocol: 'http:', host },
      // Node test clients supply the cookie that browsers send automatically.
      WebSocketImpl: class extends WebSocket {
        constructor(url) { super(url, { headers: { Cookie: `token=${playerId}`, Origin: `http://${host}` } }); }
      },
      onStateChange: state => { if (state === 'open') opened(); },
      onRoomState: message => {
        if (waiters.length) waiters.shift()(message);
        else messages.push(message);
      },
      onError: error => errors.push(error),
    });
    clients.push(client);
    client.connect();
    await open;
    return { client, next: () => messages.length ? Promise.resolve(messages.shift()) : new Promise(resolve => waiters.push(resolve)) };
  }
  const red = await connect('redPlayer');
  const yellow = await connect('yellowPlayer');
  assert.equal(red.client.createRoom(), true);
  const waiting = await red.next();
  assert.equal(waiting.room.status, 'waiting');
  assert.equal(waiting.color, 'red');
  assert.equal(yellow.client.joinRoom(waiting.room.code), true);
  const [redState, yellowState] = await Promise.all([red.next(), yellow.next()]);
  assert.equal(yellowState.color, 'yellow');
  assert.deepEqual(redState.room, yellowState.room);
  assert.equal(redState.room.status, 'playing');
  assert.equal(red.client.makeMove(3, redState.room.matchId), true);
  const [redMove, yellowMove] = await Promise.all([red.next(), yellow.next()]);
  assert.deepEqual(redMove.room, yellowMove.room);
  assert.equal(yellowMove.room.board[5][3], 'red');
  assert.equal(yellowMove.room.currentPlayer, 'yellow');
  assert.deepEqual(errors, []);
});
