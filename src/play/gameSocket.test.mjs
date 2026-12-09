import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameSocket } from './gameSocket.mjs';

class FakeWebSocket extends EventTarget {
  static instances = [];
  constructor(url) {
    super();
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    FakeWebSocket.instances.push(this);
  }
  open() { this.readyState = 1; this.dispatchEvent(new Event('open')); }
  message(data) { this.dispatchEvent(new MessageEvent('message', { data })); }
  send(data) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
}

function setup(protocol = 'http:') {
  const states = [], rooms = [], errors = [];
  const client = createGameSocket({
    WebSocketImpl: FakeWebSocket,
    location: { protocol, host: 'example.com:5173' },
    onStateChange: state => states.push(state),
    onRoomState: room => rooms.push(room),
    onError: error => errors.push(error),
  });
  return { client, states, rooms, errors, socket: () => FakeWebSocket.instances.at(-1) };
}

for (const [protocol, expected] of [['http:', 'ws:'], ['https:', 'wss:']]) {
  test(`${protocol} page uses ${expected} on the current host and /ws`, () => {
    const { client, states, socket } = setup(protocol);
    client.connect();
    assert.equal(socket().url, `${expected}//example.com:5173/ws`);
    assert.equal(client.state, 'connecting');
    socket().open();
    assert.equal(client.state, 'open');
    assert.deepEqual(states, ['connecting', 'open']);
    client.disconnect();
  });
}

test('connection is explicit and repeated connects do not create duplicate sockets', () => {
  const { client, socket } = setup();
  const before = FakeWebSocket.instances.length;
  assert.equal(client.state, 'closed');
  assert.equal(FakeWebSocket.instances.length, before);
  client.connect();
  const first = socket();
  client.connect();
  first.open();
  client.connect();
  assert.equal(FakeWebSocket.instances.length, before + 1);
  assert.equal(socket(), first);
  client.disconnect();
});

test('sends exactly the server create-room, join-room, and move protocol', () => {
  const { client, socket, errors } = setup();
  client.connect();
  socket().open();
  assert.equal(client.createRoom(), true);
  assert.equal(client.joinRoom('ABC123'), true);
  assert.equal(client.makeMove(4, 'match-1'), true);
  assert.equal(client.retryResultSave(), true);
  assert.equal(client.requestRematch('match-1'), true);
  assert.equal(client.respondRematch('match-1', false), true);
  assert.deepEqual(socket().sent, [
    { type: 'create_room' }, { type: 'join_room', code: 'ABC123' }, { type: 'move', column: 4, matchId: 'match-1' }, { type: 'retry_result_save' },
    { type: 'request_rematch', matchId: 'match-1' }, { type: 'respond_rematch', matchId: 'match-1', accept: false },
  ]);
  assert.deepEqual(errors, []);
  client.disconnect();
});

test('does not queue or send requests before open or after close', () => {
  const { client, socket, errors } = setup();
  assert.equal(client.createRoom(), false);
  client.connect();
  assert.equal(client.joinRoom('ABC123'), false);
  socket().open();
  assert.deepEqual(socket().sent, []);
  socket().close();
  assert.equal(client.makeMove(0), false);
  assert.deepEqual(errors.map(e => e.code), ['NOT_CONNECTED', 'NOT_CONNECTED', 'NOT_CONNECTED']);
});

test('delivers room state and server errors without losing connection', () => {
  const { client, socket, rooms, errors } = setup();
  client.connect();
  socket().open();
  const room = { code: 'ABC123', status: 'waiting' };
  socket().message(JSON.stringify({ type: 'room_state', color: 'red', room }));
  socket().message(JSON.stringify({ type: 'error', code: 'ROOM_FULL', message: 'That room already has two players.' }));
  assert.deepEqual(rooms, [{ room, color: 'red' }]);
  assert.deepEqual(errors, [{ code: 'ROOM_FULL', message: 'That room already has two players.' }]);
  assert.equal(client.state, 'open');
  client.disconnect();
});

test('malformed server messages report errors and valid messages still work', () => {
  const { client, socket, rooms, errors } = setup();
  client.connect();
  socket().open();
  for (const value of ['bad JSON', 'null', '{}', '{"type":"room_state","color":"blue","room":{}}']) socket().message(value);
  assert.equal(errors.length, 4);
  assert.ok(errors.every(error => error.code === 'INVALID_SERVER_MESSAGE'));
  socket().message('{"type":"room_state","color":"yellow","room":{"code":"ABC123"}}');
  assert.equal(rooms.length, 1);
  client.disconnect();
});

test('errors and closure are reported; a fresh connection can be opened manually', () => {
  const { client, socket, states, errors } = setup();
  client.connect();
  socket().dispatchEvent(new Event('error'));
  socket().close();
  assert.equal(client.state, 'closed');
  assert.equal(errors[0].code, 'CONNECTION_FAILED');
  client.connect();
  socket().open();
  assert.deepEqual(states, ['connecting', 'closed', 'connecting', 'open']);
  client.disconnect();
});

test('disconnect removes callbacks and stale sockets cannot change a new connection', () => {
  const { client, socket, rooms, errors } = setup();
  client.connect();
  const old = socket();
  client.disconnect();
  client.connect();
  old.open();
  old.message('{"type":"room_state","color":"red","room":{}}');
  old.dispatchEvent(new Event('error'));
  old.close();
  assert.equal(client.state, 'connecting');
  assert.deepEqual(rooms, []);
  assert.deepEqual(errors, []);
  socket().open();
  assert.equal(client.state, 'open');
  client.disconnect();
  client.disconnect();
});

test('constructor and send failures produce useful errors', () => {
  const errors = [];
  const unavailable = createGameSocket({
    location: { protocol: 'http:', host: 'localhost' },
    WebSocketImpl: class { constructor() { throw new Error('Unavailable'); } },
    onError: error => errors.push(error),
  });
  unavailable.connect();
  assert.equal(unavailable.state, 'closed');
  assert.equal(errors[0].code, 'CONNECTION_FAILED');
  const { client, socket, errors: sendErrors } = setup();
  client.connect();
  socket().open();
  socket().send = () => { throw new Error('Disconnected'); };
  assert.equal(client.createRoom(), false);
  assert.equal(sendErrors[0].code, 'SEND_FAILED');
  client.disconnect();
});

test('non-web page protocols cannot open multiplayer connections', () => {
  const { client, errors } = setup('file:');
  client.connect();
  assert.equal(client.state, 'closed');
  assert.equal(errors[0].code, 'INVALID_PROTOCOL');
});
