import { io } from 'socket.io-client';
import { getToken } from './storage';

// The socket lives on the backend's origin (VITE_API_URL without its /api suffix). It authenticates with the same
// JWT as the REST calls. Socket.IO tries websocket first and falls back to long-polling by itself, and the
// chat screens also re-fetch on a timer, so messages still arrive if the socket cannot connect at all.
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const SOCKET_URL = API_URL.replace(/\/api\/?$/, '');

let socket = null;

export function connectSocket() {
  const token = getToken();
  if (!token) return null;
  if (socket && socket.auth?.token === token) return socket;
  if (socket) socket.disconnect();
  socket = io(SOCKET_URL, { auth: { token }, transports: ['websocket', 'polling'], reconnectionDelayMax: 15000 });
  return socket;
}

export function disconnectSocket() {
  if (socket) socket.disconnect();
  socket = null;
}
