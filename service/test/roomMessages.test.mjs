import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import WebSocket from 'ws';
import { GameRooms } from '../gameRooms.mjs';
import { attachWebSocketServer } from '../webSocketServer.js';
import { attachRoomMessages } from '../roomMessages.js';

async function setup(t, saveResult) {
  const server = createServer((req, res) => res.end('OK'));
  const wss = attachWebSocketServer(server, { getUserByToken: async token => ({
    _id: token, email: `${token}@example.com`, displayName: `Player ${token}`,
    password: 'private-hash', token,
  }) });
  const rooms = new GameRooms();
  attachRoomMessages(wss, rooms, { saveResult });
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.terminate();
    for (const socket of wss.clients) socket.terminate();
    await new Promise(resolve => server.close(resolve));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = `127.0.0.1:${server.address().port}`;

  async function connect(id) {
    const socket = new WebSocket(`ws://${host}/ws`, {
      headers: { Cookie: `token=${id}`, Origin: `http://${host}` },
    });
    clients.push(socket);
    socket.on('error', () => {});
    const messages = [];
    const waiters = [];
    let matchId;
    socket.on('message', data => {
      const message = JSON.parse(data.toString());
      if (message.type === 'room_state') matchId = message.room.matchId;
      if (waiters.length) waiters.shift()(message);
      else messages.push(message);
    });
    await once(socket, 'open');
    return {
      socket,
      send: message => socket.send(JSON.stringify({ ...(message.type === 'move' ? { matchId } : {}), ...message })),
      next: () => messages.length ? Promise.resolve(messages.shift()) : new Promise(resolve => waiters.push(resolve)),
    };
  }
  return { connect, rooms, wss };
}

async function create(host) {
  host.send({ type: 'create_room' });
  const state = await host.next();
  assert.equal(state.type, 'room_state');
  return state;
}

async function expectError(client, message, code) {
  client.send(message);
  const response = await client.next();
  assert.equal(response.type, 'error');
  assert.equal(response.code, code);
  assert.equal(typeof response.message, 'string');
}

test('create and join notify both players with their colors and consistent room state', { timeout: 5000 }, async t => {
  const { connect } = await setup(t);
  const host = await connect('host');
  const guest = await connect('guest');
  const waiting = await create(host);
  assert.equal(waiting.color, 'red');
  assert.equal(waiting.room.status, 'waiting');
  assert.equal(waiting.room.players.yellow, null);
  guest.send({ type: 'join_room', code: waiting.room.code.toLowerCase() });
  const [hostState, guestState] = await Promise.all([host.next(), guest.next()]);
  assert.equal(hostState.color, 'red');
  assert.equal(guestState.color, 'yellow');
  assert.deepEqual(hostState.room, guestState.room);
  assert.equal(hostState.room.status, 'playing');
  assert.equal(hostState.room.currentPlayer, 'red');
  assert.equal(hostState.room.players.yellow.displayName, 'Player guest');
  assert.equal(hostState.room.board.length, 6);
  assert.ok(hostState.room.board.every(row => row.length === 7 && row.every(cell => cell === null)));
  assert.equal(hostState.room.result, null);
  const serialized = JSON.stringify(hostState);
  assert.ok(!serialized.includes('@example.com'));
  assert.ok(!serialized.includes('private-hash'));
  assert.ok(!serialized.includes('"token"'));
});

test('client-supplied identity and color cannot impersonate another player', { timeout: 5000 }, async t => {
  const { connect } = await setup(t);
  const host = await connect('host');
  host.send({ type: 'create_room', player: { id: 'victim', displayName: 'Fake' }, color: 'yellow' });
  const state = await host.next();
  assert.equal(state.room.players.red.id, 'host');
  assert.equal(state.room.players.red.displayName, 'Player host');
  assert.equal(state.color, 'red');
});

test('room errors do not disconnect clients or alter an existing match', { timeout: 5000 }, async t => {
  const { connect, rooms } = await setup(t);
  const host = await connect('host');
  const guest = await connect('guest');
  const third = await connect('third');
  await expectError(guest, { type: 'join_room', code: '!!!!!!' }, 'INVALID_ROOM_CODE');
  await expectError(guest, { type: 'join_room' }, 'INVALID_ROOM_CODE');
  await expectError(guest, { type: 'join_room', code: 'ABC123' }, 'ROOM_NOT_FOUND');
  const state = await create(host);
  await expectError(host, { type: 'join_room', code: state.room.code }, 'PLAYER_ALREADY_IN_ROOM');
  await expectError(host, { type: 'create_room' }, 'PLAYER_ALREADY_IN_ROOM');
  guest.send({ type: 'join_room', code: state.room.code });
  await Promise.all([host.next(), guest.next()]);
  const before = rooms.getRoom(state.room.code);
  await expectError(third, { type: 'join_room', code: state.room.code }, 'ROOM_FULL');
  await expectError(guest, { type: 'join_room', code: state.room.code }, 'PLAYER_ALREADY_IN_ROOM');
  assert.deepEqual(rooms.getRoom(state.room.code), before);
  assert.equal(third.socket.readyState, WebSocket.OPEN);
});

test('malformed, binary, and unknown messages get errors and permit a valid retry', { timeout: 5000 }, async t => {
  const { connect } = await setup(t);
  const host = await connect('host');
  for (const raw of ['not json', 'null', '[]', '"create_room"', '{}', '{"type":123}']) {
    host.socket.send(raw);
    assert.equal((await host.next()).code, 'INVALID_MESSAGE');
  }
  host.socket.send(Buffer.from('{"type":"create_room"}'));
  assert.equal((await host.next()).code, 'INVALID_MESSAGE');
  await expectError(host, { type: 'unknown_command' }, 'UNKNOWN_MESSAGE_TYPE');
  await create(host);
});

test('closing an unrelated tab does not remove an existing room membership', { timeout: 5000 }, async t => {
  const { connect, rooms, wss } = await setup(t);
  const host = await connect('host');
  const waiting = await create(host);
  const duplicateConnected = once(wss, 'connection');
  const duplicate = await connect('host');
  const [serverSocket] = await duplicateConnected;
  await expectError(duplicate, { type: 'create_room' }, 'PLAYER_ALREADY_IN_ROOM');
  const closed = once(serverSocket, 'close');
  duplicate.socket.close();
  await closed;
  assert.equal(rooms.getRoom(waiting.room.code).players.red.id, 'host');
  const guest = await connect('guest');
  guest.send({ type: 'join_room', code: waiting.room.code });
  assert.equal((await host.next()).room.status, 'playing');
  assert.equal((await guest.next()).color, 'yellow');
});

test('disconnect notifies the opponent and empty rooms are removed', { timeout: 5000 }, async t => {
  const { connect, rooms, wss } = await setup(t);
  const hostConnected = once(wss, 'connection');
  const host = await connect('host');
  const [hostServerSocket] = await hostConnected;
  const state = await create(host);
  const guestConnected = once(wss, 'connection');
  const guest = await connect('guest');
  const [guestServerSocket] = await guestConnected;
  guest.send({ type: 'join_room', code: state.room.code });
  await Promise.all([host.next(), guest.next()]);
  const hostClosed = once(hostServerSocket, 'close');
  host.socket.close();
  await hostClosed;
  const disconnected = await guest.next();
  assert.equal(disconnected.room.status, 'disconnected');
  assert.equal(disconnected.room.players.red, null);
  const outsider = await connect('outsider');
  await expectError(outsider, { type: 'join_room', code: state.room.code }, 'ROOM_CLOSED');
  const guestClosed = once(guestServerSocket, 'close');
  guest.socket.close();
  await guestClosed;
  assert.equal(rooms.getRoom(state.room.code), null);
});

test('unexpected failures return a generic error without leaking server details', { timeout: 5000 }, async t => {
  const { connect, rooms } = await setup(t);
  rooms.createRoom = () => { throw new Error('Sensitive internal details'); };
  const host = await connect('host');
  await expectError(host, { type: 'create_room' }, 'INTERNAL_ERROR');
});

async function startMatch(connect, hostId = 'host', guestId = 'guest') {
  const host = await connect(hostId);
  const guest = await connect(guestId);
  const waiting = await create(host);
  guest.send({ type: 'join_room', code: waiting.room.code });
  await Promise.all([host.next(), guest.next()]);
  return { host, guest, code: waiting.room.code };
}

async function broadcastMove(sender, host, guest, column, extra = {}) {
  sender.send({ type: 'move', column, ...extra });
  const [hostState, guestState] = await Promise.all([host.next(), guest.next()]);
  assert.equal(hostState.type, 'room_state');
  assert.equal(guestState.type, 'room_state');
  assert.equal(hostState.color, 'red');
  assert.equal(guestState.color, 'yellow');
  assert.deepEqual(hostState.room, guestState.room);
  return hostState.room;
}

test('valid moves broadcast authoritative boards and ignore forged state and identity', { timeout: 5000 }, async t => {
  const { connect } = await setup(t);
  const { host, guest } = await startMatch(connect);
  const first = await broadcastMove(host, host, guest, 2, {
    player: { id: 'guest' }, color: 'yellow', board: [['yellow']], result: 'yellow',
  });
  assert.equal(first.board[5][2], 'red');
  assert.equal(first.currentPlayer, 'yellow');
  assert.equal(first.result, null);
  const second = await broadcastMove(guest, host, guest, 2);
  assert.equal(second.board[4][2], 'yellow');
  assert.equal(second.currentPlayer, 'red');
});

test('socket moves reject outsiders, wrong turns, invalid columns, and full columns', { timeout: 5000 }, async t => {
  const { connect, rooms } = await setup(t);
  const outsider = await connect('outsider');
  const { host, guest, code } = await startMatch(connect);
  await expectError(outsider, { type: 'move', code, column: 0 }, 'NOT_IN_ROOM');
  await expectError(guest, { type: 'move', column: 0 }, 'NOT_YOUR_TURN');
  const initial = rooms.getRoom(code);
  for (const column of [undefined, null, '0', -1, 7, 1.5]) {
    await expectError(host, { type: 'move', column }, 'INVALID_COLUMN');
    assert.deepEqual(rooms.getRoom(code), initial);
  }
  for (let i = 0; i < 6; i++) await broadcastMove(i % 2 ? guest : host, host, guest, 0);
  const before = rooms.getRoom(code);
  await expectError(host, { type: 'move', column: 0 }, 'COLUMN_FULL');
  assert.deepEqual(rooms.getRoom(code), before);
  assert.equal((await broadcastMove(host, host, guest, 1)).board[5][1], 'red');
});

test('another connection for the same account cannot make moves for its active tab', { timeout: 5000 }, async t => {
  const { connect, rooms } = await setup(t);
  const { host, guest, code } = await startMatch(connect);
  const duplicate = await connect('host');
  const before = rooms.getRoom(code);
  await expectError(duplicate, { type: 'move', column: 0 }, 'NOT_IN_ROOM');
  assert.deepEqual(rooms.getRoom(code), before);
  await broadcastMove(host, host, guest, 0);
});

for (const [outcome, columns] of [
  ['red', [0, 6, 1, 6, 2, 5, 3]],
  ['draw', [2,0,0,0,0,0,0,1,1,1,1,1,1,2,2,2,2,2,3,3,3,3,3,3,6,4,4,4,4,4,4,5,5,5,5,5,5,6,6,6,6,6]],
]) {
  test(`broadcasts a completed ${outcome} result and rejects subsequent moves`, { timeout: 5000 }, async t => {
    const { connect, rooms } = await setup(t);
    const { host, guest, code } = await startMatch(connect);
    let final;
    for (const [index, column] of columns.entries()) {
      final = await broadcastMove(index % 2 ? guest : host, host, guest, column);
      assert.equal(final.status, index === columns.length - 1 ? 'finished' : 'playing');
    }
    assert.equal(final.result, outcome);
    assert.equal(final.currentPlayer, null);
    await expectError(host, { type: 'move', column: 4 }, 'MATCH_NOT_PLAYING');
    await expectError(guest, { type: 'move', column: 4 }, 'MATCH_NOT_PLAYING');
    assert.deepEqual(rooms.getRoom(code), final);
  });
}

test('a supplied room code cannot direct a move into another match', { timeout: 5000 }, async t => {
  const { connect, rooms } = await setup(t);
  const first = await startMatch(connect, 'firstHost', 'firstGuest');
  const second = await startMatch(connect, 'secondHost', 'secondGuest');
  const before = rooms.getRoom(second.code);
  const state = await broadcastMove(first.host, first.host, first.guest, 0, { code: second.code });
  assert.equal(state.code, first.code);
  assert.equal(state.board[5][0], 'red');
  assert.deepEqual(rooms.getRoom(second.code), before);
});

test('waiting room rejects moves until a real second player joins', { timeout: 5000 }, async t => {
  const { connect, rooms } = await setup(t);
  const host = await connect('host');
  const waiting = await create(host);
  await expectError(host, { type: 'move', column: 0 }, 'MATCH_NOT_PLAYING');
  assert.deepEqual(rooms.getRoom(waiting.room.code), waiting.room);
});

test('saves a finished match once and tells both players when saving completes', { timeout: 5000 }, async t => {
  const calls = [];
  let finishSave;
  const { connect } = await setup(t, match => {
    calls.push(match);
    return new Promise(resolve => { finishSave = resolve; });
  });
  const { host, guest } = await startMatch(connect);
  let final;
  for (const [index, column] of [0,6,1,6,2,5,3].entries()) final = await broadcastMove(index % 2 ? guest : host, host, guest, column);
  assert.equal(final.resultSaveStatus, 'saving');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { matchId: final.matchId, players: { red: 'host', yellow: 'guest' }, result: 'red' });
  host.send({ type: 'retry_result_save' });
  guest.send({ type: 'retry_result_save' });
  await expectError(host, { type: 'move', column: 4 }, 'MATCH_NOT_PLAYING');
  finishSave();
  const [savedHost, savedGuest] = await Promise.all([host.next(), guest.next()]);
  assert.equal(savedHost.room.resultSaveStatus, 'saved');
  assert.deepEqual(savedHost.room, savedGuest.room);
  host.send({ type: 'retry_result_save' });
  await expectError(host, { type: 'move', column: 4 }, 'MATCH_NOT_PLAYING');
  assert.equal(calls.length, 1);
});

test('failed saves support safe retries and never disclose database errors', { timeout: 5000 }, async t => {
  const calls = [];
  const { connect } = await setup(t, async match => {
    calls.push(match);
    if (calls.length === 1) throw new Error('Private database information');
  });
  const { host, guest } = await startMatch(connect);
  let final;
  for (const [index, column] of [0,6,1,6,2,5,3].entries()) final = await broadcastMove(index % 2 ? guest : host, host, guest, column);
  const [failedHost, failedGuest] = await Promise.all([host.next(), guest.next()]);
  assert.equal(failedHost.room.resultSaveStatus, 'failed');
  assert.deepEqual(failedHost.room, failedGuest.room);
  assert.ok(!JSON.stringify(failedHost).includes('Private database information'));
  const outsider = await connect('outsider');
  await expectError(outsider, { type: 'retry_result_save', matchId: final.matchId }, 'NOT_IN_ROOM');
  host.send({ type: 'retry_result_save' });
  const [retryHost, retryGuest] = await Promise.all([host.next(), guest.next()]);
  assert.equal(retryHost.room.resultSaveStatus, 'saving');
  assert.equal(retryGuest.room.resultSaveStatus, 'saving');
  const [savedHost, savedGuest] = await Promise.all([host.next(), guest.next()]);
  assert.equal(savedHost.room.resultSaveStatus, 'saved');
  assert.deepEqual(savedHost.room, savedGuest.room);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(savedHost.room.board, final.board);
});

test('saving captures both original players before either can disconnect', { timeout: 5000 }, async t => {
  let finishSave, savedMatch;
  const { connect, wss } = await setup(t, match => {
    savedMatch = match;
    return new Promise(resolve => { finishSave = resolve; });
  });
  const { host, guest } = await startMatch(connect);
  for (const [index, column] of [0,6,1,6,2,5,3].entries()) await broadcastMove(index % 2 ? guest : host, host, guest, column);
  const hostSocket = [...wss.clients].find(socket => socket.player.id === 'host');
  const closed = once(hostSocket, 'close');
  host.socket.close();
  await closed;
  assert.equal((await guest.next()).room.status, 'disconnected');
  finishSave();
  assert.equal((await guest.next()).room.resultSaveStatus, 'saved');
  assert.deepEqual(savedMatch.players, { red: 'host', yellow: 'guest' });
});

async function finishSavedMatch(connect) {
  const match = await startMatch(connect);
  let final;
  for (const [index, column] of [0,6,1,6,2,5,3].entries()) final = await broadcastMove(index % 2 ? match.guest : match.host, match.host, match.guest, column);
  const [savedHost, savedGuest] = await Promise.all([match.host.next(), match.guest.next()]);
  assert.equal(savedHost.room.resultSaveStatus, 'saved');
  assert.deepEqual(savedHost.room, savedGuest.room);
  return { ...match, final };
}

test('accepted rematch synchronizes reset boards and rejects stale moves and responses', { timeout: 5000 }, async t => {
  const saved = [];
  const { connect } = await setup(t, async match => { saved.push(match); });
  const { host, guest, final } = await finishSavedMatch(connect);
  host.send({ type: 'request_rematch', matchId: final.matchId });
  const [requestedHost, requestedGuest] = await Promise.all([host.next(), guest.next()]);
  assert.deepEqual(requestedHost.room, requestedGuest.room);
  assert.equal(requestedHost.room.rematch.requestedBy, 'red');
  assert.equal(requestedHost.room.matchId, final.matchId);
  await expectError(host, { type: 'respond_rematch', matchId: final.matchId, accept: true }, 'REMATCH_SELF_RESPONSE');
  guest.send({ type: 'respond_rematch', matchId: final.matchId, accept: true });
  const [nextHost, nextGuest] = await Promise.all([host.next(), guest.next()]);
  assert.deepEqual(nextHost.room, nextGuest.room);
  assert.equal(nextHost.room.status, 'playing');
  assert.notEqual(nextHost.room.matchId, final.matchId);
  assert.equal(nextHost.room.result, null);
  assert.ok(nextHost.room.board.every(row => row.every(piece => piece === null)));
  await expectError(host, { type: 'move', column: 0, matchId: final.matchId }, 'STALE_MATCH');
  await expectError(host, { type: 'move', column: 0, matchId: undefined }, 'STALE_MATCH');
  await expectError(guest, { type: 'respond_rematch', matchId: final.matchId, accept: true }, 'STALE_MATCH');
  await broadcastMove(host, host, guest, 0);
  // Finish a second game in the same room and prove it saves under a new ID.
  for (const [index, column] of [6,1,6,2,5,3].entries()) await broadcastMove(index % 2 ? host : guest, host, guest, column);
  const [savedHost, savedGuest] = await Promise.all([host.next(), guest.next()]);
  assert.equal(savedHost.room.resultSaveStatus, 'saved');
  assert.deepEqual(savedHost.room, savedGuest.room);
  assert.equal(saved.length, 2);
  assert.notEqual(saved[0].matchId, saved[1].matchId);
});

test('decline and a new request preserve the game until both players agree', { timeout: 5000 }, async t => {
  const { connect } = await setup(t, async () => {});
  const { host, guest, final } = await finishSavedMatch(connect);
  host.send({ type: 'request_rematch', matchId: final.matchId });
  await Promise.all([host.next(), guest.next()]);
  await expectError(guest, { type: 'request_rematch', matchId: final.matchId }, 'REMATCH_PENDING');
  guest.send({ type: 'respond_rematch', matchId: final.matchId, accept: false });
  const [declinedHost, declinedGuest] = await Promise.all([host.next(), guest.next()]);
  assert.deepEqual(declinedHost.room, declinedGuest.room);
  assert.equal(declinedHost.room.rematch.status, 'declined');
  assert.deepEqual(declinedHost.room.board, final.board);
  guest.send({ type: 'request_rematch', matchId: final.matchId });
  const [requestedHost, requestedGuest] = await Promise.all([host.next(), guest.next()]);
  assert.equal(requestedHost.room.rematch.requestedBy, 'yellow');
  assert.deepEqual(requestedHost.room, requestedGuest.room);
  host.send({ type: 'respond_rematch', matchId: final.matchId, accept: true });
  const [nextHost, nextGuest] = await Promise.all([host.next(), guest.next()]);
  assert.equal(nextHost.room.status, 'playing');
  assert.deepEqual(nextHost.room, nextGuest.room);
});

test('disconnect cancels a pending request and another tab cannot accept it', { timeout: 5000 }, async t => {
  const { connect, rooms, wss } = await setup(t, async () => {});
  const { host, guest, code, final } = await finishSavedMatch(connect);
  host.send({ type: 'request_rematch', matchId: final.matchId });
  await Promise.all([host.next(), guest.next()]);
  const duplicate = await connect('guest');
  await expectError(duplicate, { type: 'respond_rematch', matchId: final.matchId, accept: true }, 'NOT_IN_ROOM');
  const hostSocket = [...wss.clients].find(socket => socket.player.id === 'host');
  const closed = once(hostSocket, 'close');
  host.socket.close();
  await closed;
  const disconnected = await guest.next();
  assert.equal(disconnected.room.rematch, null);
  assert.equal(disconnected.room.status, 'disconnected');
  await expectError(guest, { type: 'respond_rematch', matchId: final.matchId, accept: true }, 'REMATCH_UNAVAILABLE');
  const guestSocket = [...wss.clients].find(socket => socket.player.id === 'guest');
  const guestClosed = once(guestSocket, 'close');
  guest.socket.close();
  await guestClosed;
  assert.equal(rooms.getRoom(code), null);
});

test('oversized messages close only the sender and release room membership', { timeout: 5000 }, async t => {
  const { connect, rooms, wss } = await setup(t);
  const { host, guest, code } = await startMatch(connect);
  const hostSocket = [...wss.clients].find(socket => socket.player.id === 'host');
  const closed = new Promise(resolve => hostSocket.once('close', resolve));
  host.socket.send('x'.repeat(16 * 1024 + 1));
  await closed;
  const disconnected = await guest.next();
  assert.equal(disconnected.room.status, 'disconnected');
  assert.equal(disconnected.room.players.red, null);
  assert.equal(rooms.getRoomForPlayer('host'), null);
  assert.equal(wss.clients.size, 1);
  assert.equal(guest.socket.readyState, WebSocket.OPEN);
  assert.equal(rooms.getRoom(code).currentPlayer, null);
});
