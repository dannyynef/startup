const { WebSocket } = require('ws');

const roomErrorCodes = new Set([
  'INVALID_ROOM_CODE', 'INVALID_PLAYER', 'ROOM_CODE_UNAVAILABLE',
  'ROOM_NOT_FOUND', 'ROOM_FULL', 'ROOM_CLOSED', 'PLAYER_ALREADY_IN_ROOM',
  'NOT_IN_ROOM', 'MATCH_NOT_PLAYING', 'NOT_YOUR_TURN', 'INVALID_COLUMN', 'COLUMN_FULL',
]);

function attachRoomMessages(wss, rooms) {
  // A room belongs to the connection that created or joined it, not other tabs.
  const members = new Map();

  function send(socket, message) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  function notifyRoom(room) {
    for (const color of ['red', 'yellow']) {
      const player = room.players[color];
      if (player) {
        const socket = members.get(player.id);
        if (socket) send(socket, { type: 'room_state', color, room });
      }
    }
  }

  wss.on('connection', (socket) => {
    // Capture identity before the connection layer clears it during cleanup.
    const player = socket.player;
    socket.on('message', (data, isBinary) => {
      let message;
      try {
        if (isBinary) throw new Error('Binary message');
        message = JSON.parse(data.toString());
        if (!message || typeof message !== 'object' || Array.isArray(message) ||
            typeof message.type !== 'string') throw new Error('Invalid message');
      } catch {
        send(socket, { type: 'error', code: 'INVALID_MESSAGE', message: 'Send a JSON object with a message type.' });
        return;
      }

      if (!['create_room', 'join_room', 'move'].includes(message.type)) {
        send(socket, { type: 'error', code: 'UNKNOWN_MESSAGE_TYPE', message: 'That message type is not supported.' });
        return;
      }

      try {
        // Ignore any identity or color in the message; trust only authentication.
        let room;
        if (message.type === 'move') {
          if (members.get(player.id) !== socket) {
            send(socket, { type: 'error', code: 'NOT_IN_ROOM', message: 'Create or join a room on this connection before making a move.' });
            return;
          }
          // The server chooses the room and color and computes the entire board.
          room = rooms.makeMove(player.id, message.column);
        } else {
          room = message.type === 'create_room'
            ? rooms.createRoom(player)
            : rooms.joinRoom(message.code, player);
          members.set(player.id, socket);
        }
        notifyRoom(room);
      } catch (error) {
        const knownError = roomErrorCodes.has(error.code);
        send(socket, {
          type: 'error',
          code: knownError ? error.code : 'INTERNAL_ERROR',
          message: knownError ? error.message : 'Unable to process the room request.',
        });
      }
    });

    socket.once('close', () => {
      // Closing a second tab must not remove the player's original connection.
      if (members.get(player.id) !== socket) return;
      members.delete(player.id);
      const room = rooms.leaveRoom(player.id);
      if (room) notifyRoom(room);
    });
  });
}

module.exports = { attachRoomMessages };
