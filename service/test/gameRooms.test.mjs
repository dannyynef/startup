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

function playingRoom() {
  const rooms = new GameRooms();
  const room = rooms.createRoom(red);
  rooms.joinRoom(room.code, yellow);
  return { rooms, code: room.code };
}

function playSequence(rooms, columns) {
  return columns.reduce((state, column, index) =>
    makeMove(rooms, index % 2 === 0 ? red.id : yellow.id, column), null);
}

test('moves stack, alternate turns, and cannot be altered through returned snapshots', () => {
  const { rooms, code } = playingRoom();
  const first = makeMove(rooms, red.id, 2);
  assert.equal(first.board[5][2], 'red');
  assert.equal(first.currentPlayer, 'yellow');
  const second = makeMove(rooms, yellow.id, 2);
  assert.equal(second.board[4][2], 'yellow');
  assert.equal(second.board[5][2], 'red');
  assert.equal(second.currentPlayer, 'red');
  second.board[0][0] = 'yellow';
  assert.equal(rooms.getRoom(code).board[0][0], null);
  assert.equal(first.board[4][2], null);
});

test('outsiders, waiting players, and wrong-turn moves cannot change game state', () => {
  const rooms = new GameRooms();
  const room = rooms.createRoom(red);
  assert.throws(() => makeMove(rooms, third.id, 0), failsWith('NOT_IN_ROOM'));
  assert.throws(() => makeMove(rooms, red.id, 0), failsWith('MATCH_NOT_PLAYING'));
  assert.equal(rooms.getRoom(room.code).status, 'waiting');
  rooms.joinRoom(room.code, yellow);
  const before = rooms.getRoom(room.code);
  assert.throws(() => makeMove(rooms, yellow.id, 0), failsWith('NOT_YOUR_TURN'));
  assert.deepEqual(rooms.getRoom(room.code), before);
});

test('invalid columns and full columns do not consume a turn', () => {
  const { rooms, code } = playingRoom();
  const before = rooms.getRoom(code);
  for (const column of [-1, 7, 1.5, '0', null, undefined, NaN]) {
    assert.throws(() => makeMove(rooms, red.id, column), failsWith('INVALID_COLUMN'));
    assert.deepEqual(rooms.getRoom(code), before);
  }
  playSequence(rooms, [0, 0, 0, 0, 0, 0]);
  const fullColumn = rooms.getRoom(code);
  assert.throws(() => makeMove(rooms, red.id, 0), failsWith('COLUMN_FULL'));
  assert.deepEqual(rooms.getRoom(code), fullColumn);
  assert.equal(makeMove(rooms, red.id, 1).board[5][1], 'red');
});

for (const [name, columns, winner] of [
  ['red horizontal', [0, 6, 1, 6, 2, 5, 3], 'red'],
  ['yellow horizontal', [6, 0, 6, 1, 5, 2, 5, 3], 'yellow'],
  ['vertical', [0, 1, 0, 1, 0, 1, 0], 'red'],
  ['diagonal', [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3], 'red'],
]) {
  test(`${name} win finishes the match and rejects later moves`, () => {
    const { rooms, code } = playingRoom();
    const final = playSequence(rooms, columns);
    assert.equal(final.result, winner);
    assert.equal(final.status, 'finished');
    assert.equal(final.currentPlayer, null);
    for (const player of [red, yellow]) {
      assert.throws(() => makeMove(rooms, player.id, 4), failsWith('MATCH_NOT_PLAYING'));
    }
    assert.deepEqual(rooms.getRoom(code), final);
  });
}

test('a legal full-board draw finishes the match', () => {
  const { rooms } = playingRoom();
  const columns = [2,0,0,0,0,0,0,1,1,1,1,1,1,2,2,2,2,2,3,3,3,3,3,3,6,4,4,4,4,4,4,5,5,5,5,5,5,6,6,6,6,6];
  const final = playSequence(rooms, columns);
  assert.equal(final.result, 'draw');
  assert.equal(final.status, 'finished');
  assert.equal(final.currentPlayer, null);
  assert.ok(final.board.every(row => row.every(cell => cell !== null)));
});

test('a disconnected match cannot accept more moves', () => {
  const { rooms, code } = playingRoom();
  rooms.leaveRoom(yellow.id);
  const before = rooms.getRoom(code);
  assert.throws(() => makeMove(rooms, red.id, 0), failsWith('MATCH_NOT_PLAYING'));
  assert.deepEqual(rooms.getRoom(code), before);
});

test('completed matches retain participants and save status through disconnects', () => {
  const { rooms, code } = playingRoom();
  const final = playSequence(rooms, [0,6,1,6,2,5,3]);
  assert.deepEqual(final.resultPlayers, { red: red.id, yellow: yellow.id });
  assert.equal(final.resultSaveStatus, 'not_started');
  assert.match(final.matchId, /^[0-9a-f-]{36}$/);
  assert.equal(rooms.setResultSaveStatus(code, 'different-match', 'saved'), null);
  assert.equal(rooms.setResultSaveStatus(code, final.matchId, 'saving').resultSaveStatus, 'saving');
  rooms.leaveRoom(red.id);
  const saved = rooms.setResultSaveStatus(code, final.matchId, 'saved');
  assert.deepEqual(saved.resultPlayers, final.resultPlayers);
  assert.equal(saved.resultSaveStatus, 'saved');
  rooms.leaveRoom(yellow.id);
  assert.equal(rooms.setResultSaveStatus(code, final.matchId, 'saved'), null);
});

test('reused room codes get new match IDs so old saves cannot affect new games', () => {
  const rooms = new GameRooms({ generateCode: () => 'ABC123' });
  const first = rooms.createRoom(red);
  rooms.leaveRoom(red.id);
  const second = rooms.createRoom(red);
  assert.equal(first.code, second.code);
  assert.notEqual(first.matchId, second.matchId);
  assert.equal(rooms.setResultSaveStatus(second.code, first.matchId, 'saved'), null);
});

function makeMove(rooms, playerId, column) {
  return rooms.makeMove(playerId, column, rooms.getRoomForPlayer(playerId)?.matchId);
}

function savedGame() {
  const { rooms, code } = playingRoom();
  const final = playSequence(rooms, [0,6,1,6,2,5,3]);
  rooms.setResultSaveStatus(code, final.matchId, 'saved');
  return { rooms, code, matchId: final.matchId };
}

test('rematch starts only after the opponent accepts and uses fresh match identity', () => {
  const { rooms, code, matchId } = savedGame();
  const before = rooms.getRoom(code);
  const requested = rooms.requestRematch(red.id, matchId);
  assert.deepEqual(requested.rematch, { requestedBy: 'red', status: 'pending' });
  assert.equal(requested.matchId, matchId);
  assert.deepEqual(requested.board, before.board);
  assert.throws(() => rooms.respondRematch(red.id, matchId, true), failsWith('REMATCH_SELF_RESPONSE'));
  const next = rooms.respondRematch(yellow.id, matchId, true);
  assert.equal(next.code, code);
  assert.notEqual(next.matchId, matchId);
  assert.deepEqual(next.players, before.players);
  assert.ok(next.board.every(row => row.every(piece => piece === null)));
  assert.equal(next.currentPlayer, 'red');
  assert.equal(next.result, null);
  assert.equal(next.resultPlayers, null);
  assert.equal(next.resultSaveStatus, 'not_started');
  assert.equal(next.status, 'playing');
  assert.equal(next.rematch, null);
  assert.throws(() => rooms.makeMove(red.id, 0, matchId), failsWith('STALE_MATCH'));
  assert.throws(() => rooms.respondRematch(yellow.id, matchId, true), failsWith('STALE_MATCH'));
  assert.equal(rooms.setResultSaveStatus(code, matchId, 'saved'), null);
  assert.deepEqual(rooms.getRoom(code), next);
  assert.equal(rooms.makeMove(red.id, 0, next.matchId).board[5][0], 'red');
});

test('declining keeps the finished board and either player can request again', () => {
  const { rooms, code, matchId } = savedGame();
  const before = rooms.getRoom(code);
  rooms.requestRematch(red.id, matchId);
  const declined = rooms.respondRematch(yellow.id, matchId, false);
  assert.equal(declined.rematch.status, 'declined');
  assert.deepEqual(declined.board, before.board);
  assert.equal(declined.matchId, matchId);
  assert.equal(rooms.requestRematch(yellow.id, matchId).rematch.requestedBy, 'yellow');
  assert.equal(rooms.respondRematch(red.id, matchId, true).status, 'playing');
});

test('rematches reject outsiders, missing requests, duplicate requests, and invalid responses', () => {
  const { rooms, matchId } = savedGame();
  assert.throws(() => rooms.requestRematch(third.id, matchId), failsWith('NOT_IN_ROOM'));
  assert.throws(() => rooms.respondRematch(yellow.id, matchId, true), failsWith('NO_REMATCH_REQUEST'));
  rooms.requestRematch(red.id, matchId);
  for (const player of [red, yellow]) assert.throws(() => rooms.requestRematch(player.id, matchId), failsWith('REMATCH_PENDING'));
  for (const accept of [undefined, null, 'true', 1]) assert.throws(() => rooms.respondRematch(yellow.id, matchId, accept), failsWith('INVALID_REMATCH_RESPONSE'));
});

test('a rematch cannot bypass unfinished games or unsaved statistics', () => {
  const { rooms, code } = playingRoom();
  const id = rooms.getRoom(code).matchId;
  assert.throws(() => rooms.requestRematch(red.id, id), failsWith('REMATCH_UNAVAILABLE'));
  playSequence(rooms, [0,6,1,6,2,5,3]);
  for (const status of ['saving', 'failed']) {
    rooms.setResultSaveStatus(code, id, status);
    assert.throws(() => rooms.requestRematch(red.id, id), failsWith('RESULT_NOT_SAVED'));
  }
});

for (const leaving of [red, yellow]) {
  test(`disconnect by ${leaving.id} cancels a pending rematch and cleans membership`, () => {
    const { rooms, code, matchId } = savedGame();
    rooms.requestRematch(red.id, matchId);
    const remaining = leaving.id === red.id ? yellow : red;
    const disconnected = rooms.leaveRoom(leaving.id);
    assert.equal(disconnected.rematch, null);
    assert.equal(disconnected.currentPlayer, null);
    assert.equal(disconnected.status, 'disconnected');
    assert.throws(() => rooms.respondRematch(remaining.id, matchId, true), failsWith('REMATCH_UNAVAILABLE'));
    assert.throws(() => rooms.requestRematch(remaining.id, matchId), failsWith('REMATCH_UNAVAILABLE'));
    rooms.leaveRoom(remaining.id);
    assert.equal(rooms.getRoom(code), null);
    assert.ok(rooms.createRoom(remaining));
  });
}

test('multiple accepted rematches receive distinct IDs and reset all result state', () => {
  const { rooms, code, matchId } = savedGame();
  const seen = new Set([matchId]);
  for (let i = 0; i < 3; i++) {
    const previous = rooms.getRoom(code).matchId;
    rooms.requestRematch(red.id, previous);
    const next = rooms.respondRematch(yellow.id, previous, true);
    assert.equal(seen.has(next.matchId), false);
    seen.add(next.matchId);
    const final = playSequence(rooms, [0,6,1,6,2,5,3]);
    assert.equal(final.resultSaveStatus, 'not_started');
    rooms.setResultSaveStatus(code, next.matchId, 'saved');
  }
  assert.equal(seen.size, 4);
});
