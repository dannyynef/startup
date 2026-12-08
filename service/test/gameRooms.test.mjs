import test from 'node:test';
import assert from 'node:assert/strict';
import { GameRooms } from '../gameRooms.mjs';

const red = { id: 'player-1', displayName: 'Red Player' };
const yellow = { id: 'player-2', displayName: 'Yellow Player' };
const third = { id: 'player-3', displayName: 'Third Player' };
const failsWith = code => error => error.code === code;

test('creates a waiting room with red host, empty board, and no secrets', () => {
  const rooms = new GameRooms();
  const room = rooms.createRoom({ ...red, token: 'private-token' });
  assert.match(room.code, /^[A-Z0-9]{6}$/);
  assert.deepEqual(room.players, { red, yellow: null });
  assert.equal(room.status, 'waiting');
  assert.equal(room.currentPlayer, 'red');
  assert.equal(room.result, null);
  assert.equal(room.board.length, 6);
  assert.ok(room.board.every(row => row.length === 7 && row.every(cell => cell === null)));
  assert.deepEqual(rooms.getRoomForPlayer(red.id), room);
});

test('second player joins as yellow and starts the match', () => {
  const rooms = new GameRooms();
  const created = rooms.createRoom(red);
  const joined = rooms.joinRoom(` ${created.code.toLowerCase()} `, yellow);
  assert.deepEqual(joined.players, { red, yellow });
  assert.equal(joined.status, 'playing');
  assert.equal(joined.currentPlayer, 'red');
  assert.deepEqual(rooms.getRoomForPlayer(yellow.id), joined);
});

test('rejects missing and malformed rooms without registering the guest', () => {
  const rooms = new GameRooms();
  assert.throws(() => rooms.joinRoom('ABC123', yellow), failsWith('ROOM_NOT_FOUND'));
  for (const code of ['', '123', 'ABC!23', null, 123456]) {
    assert.throws(() => rooms.joinRoom(code, yellow), failsWith('INVALID_ROOM_CODE'));
  }
  assert.equal(rooms.getRoomForPlayer(yellow.id), null);
});

test('rejects full rooms, duplicate joins, and membership in multiple rooms', () => {
  const rooms = new GameRooms();
  const first = rooms.createRoom(red);
  assert.throws(() => rooms.joinRoom(first.code, red), failsWith('PLAYER_ALREADY_IN_ROOM'));
  rooms.joinRoom(first.code, yellow);
  assert.throws(() => rooms.joinRoom(first.code, third), failsWith('ROOM_FULL'));
  assert.throws(() => rooms.joinRoom(first.code, yellow), failsWith('PLAYER_ALREADY_IN_ROOM'));
  assert.throws(() => rooms.createRoom(red), failsWith('PLAYER_ALREADY_IN_ROOM'));
  const second = rooms.createRoom(third);
  assert.throws(() => rooms.joinRoom(second.code, yellow), failsWith('PLAYER_ALREADY_IN_ROOM'));
});

test('retries code collisions without overwriting an existing room', () => {
  const codes = ['ABC123', 'ABC123', 'XYZ789'];
  const rooms = new GameRooms({ generateCode: () => codes.shift() });
  rooms.createRoom(red);
  assert.equal(rooms.createRoom(yellow).code, 'XYZ789');
  assert.equal(rooms.getRoom('ABC123').players.red.id, red.id);
});

test('bounded collision retries fail without corrupting membership', () => {
  const rooms = new GameRooms({ generateCode: () => 'ABC123' });
  rooms.createRoom(red);
  assert.throws(() => rooms.createRoom(yellow), failsWith('ROOM_CODE_UNAVAILABLE'));
  assert.equal(rooms.getRoomForPlayer(yellow.id), null);
});

test('leaving a waiting room deletes it and lets the host create another', () => {
  const rooms = new GameRooms();
  const room = rooms.createRoom(red);
  assert.equal(rooms.leaveRoom(red.id), null);
  assert.equal(rooms.getRoom(room.code), null);
  assert.equal(rooms.getRoomForPlayer(red.id), null);
  assert.ok(rooms.createRoom(red));
});

for (const leaving of [red, yellow]) {
  test(`disconnect by ${leaving.id} closes the match; last departure deletes it`, () => {
    const rooms = new GameRooms();
    const room = rooms.createRoom(red);
    rooms.joinRoom(room.code, yellow);
    const remaining = leaving.id === red.id ? yellow : red;
    const state = rooms.leaveRoom(leaving.id);
    assert.equal(state.status, 'disconnected');
    assert.equal(state.players[leaving.id === red.id ? 'red' : 'yellow'], null);
    assert.equal(rooms.getRoomForPlayer(leaving.id), null);
    assert.equal(rooms.getRoomForPlayer(remaining.id).code, room.code);
    assert.throws(() => rooms.joinRoom(room.code, third), failsWith('ROOM_CLOSED'));
    assert.equal(rooms.leaveRoom(remaining.id), null);
    assert.equal(rooms.getRoom(room.code), null);
    assert.equal(rooms.leaveRoom(remaining.id), null);
    assert.ok(rooms.createRoom(remaining));
  });
}

test('returned snapshots and input players cannot mutate managed rooms', () => {
  const rooms = new GameRooms();
  const player = { ...red };
  const room = rooms.createRoom(player);
  player.displayName = 'Changed';
  room.players.red.id = 'intruder';
  room.board[5][0] = 'yellow';
  const copy = rooms.getRoom(room.code);
  assert.deepEqual(copy.players.red, red);
  assert.equal(copy.board[5][0], null);
  copy.board[0][0] = 'red';
  assert.equal(rooms.getRoomForPlayer(red.id).board[0][0], null);
});

test('invalid identities do not create rooms or claim a player slot', () => {
  const rooms = new GameRooms();
  const room = rooms.createRoom(red);
  for (const player of [null, {}, { id: '', displayName: 'Name' }, { id: 'id', displayName: ' ' }]) {
    assert.throws(() => rooms.createRoom(player), failsWith('INVALID_PLAYER'));
    assert.throws(() => rooms.joinRoom(room.code, player), failsWith('INVALID_PLAYER'));
  }
  assert.equal(rooms.getRoom(room.code).players.yellow, null);
});
