import { randomInt, randomUUID } from 'node:crypto';
import { createBoard, placePiece, hasWon, isDraw } from '../shared/gameRules.mjs';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function generateRoomCode() {
  return Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
}

function roomError(code, message) {
  return Object.assign(new Error(message), { code });
}

function normalizeCode(code) {
  if (typeof code !== 'string' || !/^[A-Z0-9]{6}$/.test(code.trim().toUpperCase())) {
    throw roomError('INVALID_ROOM_CODE', 'Enter a six-character room code using letters and numbers.');
  }
  return code.trim().toUpperCase();
}

// Pass player identity from authenticated server data, never from a client message.
function playerIdentity(player) {
  if (!player || typeof player.id !== 'string' || !player.id.trim() ||
      typeof player.displayName !== 'string' || !player.displayName.trim()) {
    throw roomError('INVALID_PLAYER', 'A player ID and display name are required.');
  }
  return { id: player.id, displayName: player.displayName.trim() };
}

export class GameRooms {
  #rooms = new Map();
  #playerRooms = new Map();
  #generateCode;

  constructor({ generateCode = generateRoomCode } = {}) {
    this.#generateCode = generateCode;
  }

  createRoom(player) {
    const host = playerIdentity(player);
    this.#requireAvailable(host.id);

    let code;
    for (let attempt = 0; attempt < 100; attempt++) {
      const candidate = normalizeCode(this.#generateCode());
      if (!this.#rooms.has(candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) throw roomError('ROOM_CODE_UNAVAILABLE', 'Unable to create a unique room. Please try again.');

    const room = {
      code,
      matchId: randomUUID(),
      resultSaveStatus: 'not_started',
      resultPlayers: null,
      rematch: null,
      players: { red: host, yellow: null },
      board: createBoard(),
      currentPlayer: 'red',
      status: 'waiting',
      result: null,
    };
    this.#rooms.set(code, room);
    this.#playerRooms.set(host.id, code);
    return structuredClone(room);
  }

  joinRoom(code, player) {
    const guest = playerIdentity(player);
    const normalizedCode = normalizeCode(code);
    this.#requireAvailable(guest.id);
    const room = this.#rooms.get(normalizedCode);
    if (!room) throw roomError('ROOM_NOT_FOUND', 'That room does not exist.');
    if (room.players.red && room.players.yellow) throw roomError('ROOM_FULL', 'That room already has two players.');
    // A disconnected match cannot silently replace its missing player.
    if (room.status !== 'waiting') throw roomError('ROOM_CLOSED', 'That match is no longer accepting players.');

    room.players.yellow = guest;
    room.status = 'playing';
    this.#playerRooms.set(guest.id, normalizedCode);
    return structuredClone(room);
  }

  makeMove(playerId, column, matchId) {
    const code = this.#playerRooms.get(playerId);
    if (!code) throw roomError('NOT_IN_ROOM', 'Create or join a room before making a move.');
    const room = this.#rooms.get(code);
    if (room.matchId !== matchId) throw roomError('STALE_MATCH', 'This move belongs to an earlier match.');
    if (room.status !== 'playing') throw roomError('MATCH_NOT_PLAYING', 'This match is not accepting moves.');
    const color = room.players.red?.id === playerId ? 'red' : 'yellow';
    if (color !== room.currentPlayer) throw roomError('NOT_YOUR_TURN', 'Wait for your turn.');
    if (!Number.isInteger(column) || column < 0 || column >= room.board[0].length) {
      throw roomError('INVALID_COLUMN', 'Choose a column from 0 through 6.');
    }
    const move = placePiece(room.board, column, color);
    if (!move) throw roomError('COLUMN_FULL', 'That column is full. Choose another column.');

    room.board = move.board;
    if (hasWon(room.board, move.row, column, color)) {
      room.result = color;
    } else if (isDraw(room.board)) {
      room.result = 'draw';
    }
    if (room.result) {
      room.resultPlayers = { red: room.players.red.id, yellow: room.players.yellow.id };
      room.status = 'finished';
      room.currentPlayer = null;
    } else {
      room.currentPlayer = color === 'red' ? 'yellow' : 'red';
    }
    return structuredClone(room);
  }

  requestRematch(playerId, matchId) {
    const room = this.#rematchRoom(playerId, matchId);
    if (room.rematch?.status === 'pending') {
      throw roomError('REMATCH_PENDING', 'A rematch request is already waiting for a response.');
    }
    room.rematch = {
      requestedBy: room.players.red.id === playerId ? 'red' : 'yellow',
      status: 'pending',
    };
    return structuredClone(room);
  }

  respondRematch(playerId, matchId, accept) {
    const room = this.#rematchRoom(playerId, matchId);
    if (typeof accept !== 'boolean') throw roomError('INVALID_REMATCH_RESPONSE', 'Accept or decline the rematch.');
    if (room.rematch?.status !== 'pending') throw roomError('NO_REMATCH_REQUEST', 'There is no pending rematch request.');
    const color = room.players.red.id === playerId ? 'red' : 'yellow';
    if (room.rematch.requestedBy === color) {
      throw roomError('REMATCH_SELF_RESPONSE', 'Your opponent must respond to your rematch request.');
    }
    if (!accept) {
      room.rematch.status = 'declined';
      return structuredClone(room);
    }
    room.matchId = randomUUID();
    room.board = createBoard();
    room.currentPlayer = 'red';
    room.status = 'playing';
    room.result = null;
    room.resultPlayers = null;
    room.resultSaveStatus = 'not_started';
    room.rematch = null;
    return structuredClone(room);
  }

  #rematchRoom(playerId, matchId) {
    const code = this.#playerRooms.get(playerId);
    if (!code) throw roomError('NOT_IN_ROOM', 'Create or join a room before requesting a rematch.');
    const room = this.#rooms.get(code);
    if (room.matchId !== matchId) throw roomError('STALE_MATCH', 'This request belongs to an earlier match.');
    if (room.status !== 'finished' || !room.players.red || !room.players.yellow) {
      throw roomError('REMATCH_UNAVAILABLE', 'A rematch requires a finished game and both players still connected.');
    }
    if (room.resultSaveStatus !== 'saved') {
      throw roomError('RESULT_NOT_SAVED', 'Save this game result before starting a rematch.');
    }
    return room;
  }

  setResultSaveStatus(code, matchId, status) {
    if (!['saving', 'saved', 'failed'].includes(status)) {
      throw roomError('INVALID_SAVE_STATUS', 'Unknown result save status.');
    }
    const room = this.#rooms.get(normalizeCode(code));
    if (!room || room.matchId !== matchId || !room.result) return null;
    room.resultSaveStatus = status;
    return structuredClone(room);
  }

  getRoom(code) {
    const room = this.#rooms.get(normalizeCode(code));
    return room ? structuredClone(room) : null;
  }

  getRoomForPlayer(playerId) {
    const code = this.#playerRooms.get(playerId);
    return code ? this.getRoom(code) : null;
  }

  // Returns the remaining room for a disconnect notification, or null if empty.
  leaveRoom(playerId) {
    const code = this.#playerRooms.get(playerId);
    if (!code) return null;
    const room = this.#rooms.get(code);
    this.#playerRooms.delete(playerId);
    const color = room.players.red?.id === playerId ? 'red' : 'yellow';
    room.players[color] = null;
    if (!room.players.red && !room.players.yellow) {
      this.#rooms.delete(code);
      return null;
    }
    room.status = 'disconnected';
    room.currentPlayer = null;
    room.rematch = null;
    return structuredClone(room);
  }

  #requireAvailable(playerId) {
    if (this.#playerRooms.has(playerId)) {
      throw roomError('PLAYER_ALREADY_IN_ROOM', 'Leave your current room before creating or joining another.');
    }
  }
}
