// One instance per Play view. Connect on entering friend mode and disconnect on exit.
export function createGameSocket({
  onStateChange = () => {},
  onRoomState = () => {},
  onError = () => {},
  WebSocketImpl = globalThis.WebSocket,
  location = globalThis.location,
} = {}) {
  let socket = null;
  let state = 'closed';
  let removeListeners = () => {};

  function setState(nextState) {
    if (state === nextState) return;
    state = nextState;
    onStateChange(state);
  }

  function reportError(code, message) {
    onError({ code, message });
  }

  function connect() {
    if (socket || state === 'connecting' || state === 'open') return;
    if (!location || !['http:', 'https:'].includes(location.protocol)) {
      reportError('INVALID_PROTOCOL', 'Multiplayer requires an HTTP or HTTPS page.');
      return;
    }
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    setState('connecting');
    let connection;
    try {
      // The browser sends the existing same-site login cookie automatically.
      connection = new WebSocketImpl(`${protocol}//${location.host}/ws`);
    } catch {
      setState('closed');
      reportError('CONNECTION_FAILED', 'Unable to connect to multiplayer. Please try again.');
      return;
    }
    socket = connection;
    const handlers = {
      open: () => setState('open'),
      message: (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          reportError('INVALID_SERVER_MESSAGE', 'Received an unreadable multiplayer message.');
          return;
        }
        if (message?.type === 'room_state' && message.room &&
            ['red', 'yellow'].includes(message.color)) {
          onRoomState({ room: message.room, color: message.color });
        } else if (message?.type === 'error' && typeof message.code === 'string' &&
                   typeof message.message === 'string') {
          onError({ code: message.code, message: message.message });
        } else {
          reportError('INVALID_SERVER_MESSAGE', 'Received an unsupported multiplayer message.');
        }
      },
      error: () => reportError('CONNECTION_FAILED', 'Multiplayer connection failed. Check your connection and login, then try again.'),
      close: () => {
        removeListeners();
        socket = null;
        setState('closed');
      },
    };
    for (const [event, handler] of Object.entries(handlers)) connection.addEventListener(event, handler);
    removeListeners = () => {
      for (const [event, handler] of Object.entries(handlers)) connection.removeEventListener(event, handler);
    };
  }

  function disconnect() {
    const connection = socket;
    removeListeners();
    socket = null;
    setState('closed');
    if (connection && connection.readyState < 2) connection.close();
  }

  function send(message) {
    if (state !== 'open' || socket?.readyState !== 1) {
      reportError('NOT_CONNECTED', 'Wait for the multiplayer connection before trying again.');
      return false;
    }
    try {
      socket.send(JSON.stringify(message));
      return true;
    } catch {
      reportError('SEND_FAILED', 'Unable to send the multiplayer request. Please reconnect.');
      return false;
    }
  }

  return {
    connect,
    disconnect,
    get state() { return state; },
    createRoom: () => send({ type: 'create_room' }),
    joinRoom: (code) => send({ type: 'join_room', code }),
    makeMove: (column, matchId) => send({ type: 'move', column, matchId }),
    requestRematch: (matchId) => send({ type: 'request_rematch', matchId }),
    respondRematch: (matchId, accept) => send({ type: 'respond_rematch', matchId, accept }),
    retryResultSave: () => send({ type: 'retry_result_save' }),
  };
}
