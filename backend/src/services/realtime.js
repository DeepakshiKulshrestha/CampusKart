import { Server } from 'socket.io';
import { authenticateToken } from '../middleware/auth.js';

let io = null;

// Socket.IO on the same HTTP server. The handshake must carry a valid JWT (auth.token); each connected user
// joins a private room "user:<id>", so events only ever reach that user. The default transports are
// websocket with long-polling as the fallback for hosts where websockets are unreliable.
function initRealtime(httpServer, allowedOrigins) {
  io = new Server(httpServer, {
    cors: { origin: allowedOrigins, methods: ['GET', 'POST'] },
    path: '/socket.io',
  });

  io.use(async (socket, next) => {
    try {
      const result = await authenticateToken(socket.handshake.auth?.token || '');
      if (!result.user) return next(new Error('unauthorized'));
      socket.data.userId = String(result.user._id);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(`user:${socket.data.userId}`);
  });

  return io;
}

// Safe to call before the server exists (scripts/tests): it simply does nothing
function emitToUser(userId, event, payload) {
  if (io) io.to(`user:${String(userId)}`).emit(event, payload);
}

export { initRealtime, emitToUser };
