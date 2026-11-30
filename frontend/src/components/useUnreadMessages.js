import { useEffect, useState } from 'react';
import { chatApi } from '../services/api';
import { connectSocket, disconnectSocket } from '../services/socket';

// Number of unread chat messages for the signed-in user. Refreshes instantly when the socket delivers a
// message and every 30 seconds as a fallback. Guests always get 0 and open no connection.
export default function useUnreadMessages(isAuthenticated) {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) {
      setUnread(0);
      disconnectSocket();
      return undefined;
    }

    let cancelled = false;
    const refresh = () =>
      chatApi
        .unreadCount()
        .then((d) => !cancelled && setUnread(d.unread || 0))
        .catch(() => {});

    refresh();
    const socket = connectSocket();
    socket?.on('message:new', refresh);
    socket?.on('conversation:read', refresh);
    const timer = setInterval(refresh, 30000);

    return () => {
      cancelled = true;
      socket?.off('message:new', refresh);
      socket?.off('conversation:read', refresh);
      clearInterval(timer);
    };
  }, [isAuthenticated]);

  return unread;
}
