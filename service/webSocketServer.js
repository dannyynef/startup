const cookieParser = require('cookie-parser');
const { WebSocketServer } = require('ws');

// Authentication is injected so connection tests do not need production accounts.
function attachWebSocketServer(server, { getUserByToken }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const parseCookies = cookieParser();

  wss.on('connection', (socket) => {
    socket.isAlive = true;
    socket.on('pong', () => { socket.isAlive = true; });
    socket.on('error', () => socket.terminate());
    socket.once('close', () => { delete socket.player; });
  });

  // Browsers answer ping frames automatically. Remove broken connections.
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.isAlive) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, 30000);
  heartbeat.unref();
  wss.once('close', () => clearInterval(heartbeat));

  server.on('upgrade', async (request, socket, head) => {
    // HTTP upgrade sockets need an error listener while authentication awaits I/O.
    const onError = () => socket.destroy();
    socket.on('error', onError);
    socket.once('end', onError);
    function reject(status) {
      if (!socket.destroyed) {
        socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      }
    }

    let pathname;
    try {
      pathname = new URL(request.url, 'http://localhost').pathname;
    } catch {
      reject('400 Bad Request');
      return;
    }
    if (pathname !== '/ws') {
      reject('404 Not Found');
      return;
    }

    // WebSocket upgrades do not use Express middleware or CORS checks.
    // Require a same-host browser origin to prevent cross-site cookie reuse.
    try {
      const origin = new URL(request.headers.origin);
      if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== request.headers.host) {
        reject('403 Forbidden');
        return;
      }
    } catch {
      reject('403 Forbidden');
      return;
    }

    const timer = setTimeout(() => reject('503 Service Unavailable'), 10000);
    const clearAuthTimeout = () => clearTimeout(timer);
    socket.once('close', clearAuthTimeout);
    try {
      parseCookies(request, {}, () => {});
      const token = request.cookies.token;
      if (typeof token !== 'string' || !token) {
        reject('401 Unauthorized');
        return;
      }
      const user = await getUserByToken(token);
      if (socket.destroyed || socket.writableEnded) return;
      if (!user?._id || typeof user.email !== 'string' || typeof user.displayName !== 'string') {
        reject('401 Unauthorized');
        return;
      }
      socket.removeListener('error', onError);
      socket.removeListener('end', onError);
      wss.handleUpgrade(request, socket, head, (connection) => {
        // Only attach identity fields. Never retain password hashes or tokens.
        connection.player = { id: user._id.toString(), email: user.email, displayName: user.displayName };
        wss.emit('connection', connection, request);
      });
    } catch {
      // Do not expose database errors, cookies, or connection strings.
      reject('503 Service Unavailable');
    } finally {
      clearAuthTimeout();
      socket.removeListener('close', clearAuthTimeout);
    }
  });

  server.once('close', () => {
    for (const socket of wss.clients) socket.terminate();
    wss.close();
  });
  return wss;
}

module.exports = { attachWebSocketServer };
