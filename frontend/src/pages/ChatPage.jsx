import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, MessageSquare, Send } from 'lucide-react';
import { chatApi, getErrorMessage } from '../services/api';
import { connectSocket } from '../services/socket';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_PRODUCT_IMAGE } from '../utils/imageUrl';
import LoadingSpinner from '../components/LoadingSpinner';
import ErrorMessage from '../components/ErrorMessage';

const POLL_MS = 20000; // safety net: the list and open thread refresh on a timer even if the socket is down

const timeLabel = (iso) => {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

export default function ChatPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [conversations, setConversations] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [active, setActive] = useState(null); // { conversation, messages }
  const [threadLoading, setThreadLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);
  const activeIdRef = useRef(conversationId);
  activeIdRef.current = conversationId;

  const loadList = useCallback(async () => {
    try {
      const data = await chatApi.list();
      setConversations(data.conversations || []);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load your conversations'));
    } finally {
      setListLoading(false);
    }
  }, []);

  const loadThread = useCallback(async (id, { quiet = false } = {}) => {
    if (!quiet) setThreadLoading(true);
    try {
      const data = await chatApi.getMessages(id);
      if (activeIdRef.current !== id) return; // user already switched to another conversation
      setActive({ conversation: data.conversation, messages: data.messages });
      if (data.conversation.unread > 0) {
        await chatApi.markRead(id).catch(() => {});
        loadList();
      }
    } catch (err) {
      if (activeIdRef.current === id) {
        setActive(null);
        setError(err.response?.status === 403 ? 'You do not have access to this conversation.' : getErrorMessage(err, 'Could not load this conversation'));
      }
    } finally {
      if (!quiet) setThreadLoading(false);
    }
  }, [loadList]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    setError('');
    setActive(null);
    if (conversationId) loadThread(conversationId);
  }, [conversationId, loadThread]);

  // Live updates over the socket, plus a slow timer as the fallback
  useEffect(() => {
    const socket = connectSocket();
    const onNew = ({ conversationId: cid, message }) => {
      loadList();
      if (cid !== activeIdRef.current) return;
      setActive((prev) =>
        prev && !prev.messages.some((m) => m._id === message._id) ? { ...prev, messages: [...prev.messages, message] } : prev
      );
      if (String(message.senderId) !== String(user?.id)) chatApi.markRead(cid).then(loadList).catch(() => {});
    };
    const onRead = ({ conversationId: cid }) => {
      if (cid !== activeIdRef.current) return;
      setActive((prev) => (prev ? { ...prev, messages: prev.messages.map((m) => ({ ...m, isRead: true })) } : prev));
    };
    socket?.on('message:new', onNew);
    socket?.on('conversation:read', onRead);

    const timer = setInterval(() => {
      loadList();
      if (activeIdRef.current) loadThread(activeIdRef.current, { quiet: true });
    }, POLL_MS);

    return () => {
      socket?.off('message:new', onNew);
      socket?.off('conversation:read', onRead);
      clearInterval(timer);
    };
  }, [loadList, loadThread, user?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [active?.messages.length]);

  const handleSend = async (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !conversationId || sending) return;
    setSending(true);
    setError('');
    try {
      const { message } = await chatApi.send(conversationId, text);
      setDraft('');
      setActive((prev) => (prev && !prev.messages.some((m) => m._id === message._id) ? { ...prev, messages: [...prev.messages, message] } : prev));
      loadList();
    } catch (err) {
      setError(getErrorMessage(err, 'Your message could not be sent'));
    } finally {
      setSending(false);
    }
  };

  const conversation = active?.conversation;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <h1 className="mb-4 text-2xl font-heading font-black text-[#111111]">Messages</h1>
      {error && <ErrorMessage title="Messages" message={error} onDismiss={() => setError('')} className="mb-4" />}

      <div className="grid min-h-[70vh] overflow-hidden rounded-4xl border border-[#E8E8E8] bg-white shadow-card md:grid-cols-[320px_1fr]">
        {/* Conversation list (hidden on phones while a thread is open) */}
        <aside className={`border-b border-[#E8E8E8] md:border-b-0 md:border-r ${conversationId ? 'hidden md:block' : ''}`}>
          {listLoading ? (
            <div className="p-8"><LoadingSpinner label="Loading conversations..." /></div>
          ) : conversations.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#62666F]">
              <MessageSquare className="mx-auto mb-2 h-8 w-8 text-[#0638C9]" />
              No conversations yet. Open a listing and choose <strong>Contact Seller</strong> to start one.
              <Link to="/marketplace" className="mt-3 block text-xs font-heading font-bold text-[#0638C9] hover:underline">Browse marketplace</Link>
            </div>
          ) : (
            <ul className="max-h-[70vh] overflow-y-auto divide-y divide-[#E8E8E8]">
              {conversations.map((c) => (
                <li key={c.id}>
                  <Link
                    to={`/chat/${c.id}`}
                    className={`flex gap-3 p-4 transition hover:bg-[#F5F5F2] ${c.id === conversationId ? 'bg-[#F5F5F2]' : ''}`}
                  >
                    <img src={c.productImage || DEFAULT_PRODUCT_IMAGE} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-heading font-bold text-[#111111]">{c.otherUser?.name || 'Student'}</p>
                        <span className="shrink-0 text-[10px] text-[#62666F]">{timeLabel(c.lastMessageAt)}</span>
                      </div>
                      <p className="truncate text-[11px] font-semibold text-[#0638C9]">{c.productTitle || 'Listing'}</p>
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs text-[#62666F]">{c.lastMessagePreview}</p>
                        {c.unread > 0 && (
                          <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[#0638C9] px-1.5 text-[10px] font-bold text-white" aria-label={`${c.unread} unread`}>
                            {c.unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </aside>

        {/* Thread */}
        <section className={`flex min-h-[60vh] flex-col ${conversationId ? '' : 'hidden md:flex'}`}>
          {!conversationId ? (
            <div className="m-auto p-8 text-center text-sm text-[#62666F]">Select a conversation to read and reply.</div>
          ) : threadLoading || !conversation ? (
            <div className="m-auto p-8">{threadLoading ? <LoadingSpinner label="Loading messages..." /> : <p className="text-sm text-[#62666F]">Conversation unavailable.</p>}</div>
          ) : (
            <>
              <header className="flex items-center gap-3 border-b border-[#E8E8E8] p-4">
                <button type="button" onClick={() => navigate('/chat')} className="md:hidden rounded-full p-1.5 hover:bg-[#F5F5F2]" aria-label="Back to conversations">
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <img src={conversation.productImage || DEFAULT_PRODUCT_IMAGE} alt="" className="h-10 w-10 rounded-xl object-cover" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-heading font-bold text-[#111111]">
                    {conversation.otherUser?.name} <span className="font-normal text-[#62666F]">({conversation.youAre === 'buyer' ? 'seller' : 'buyer'})</span>
                  </p>
                  <Link to={`/product/${conversation.productId}`} className="truncate text-xs font-semibold text-[#0638C9] hover:underline">
                    {conversation.productTitle}
                  </Link>
                </div>
              </header>

              <div className="flex-1 space-y-2 overflow-y-auto bg-[#F5F5F2]/60 p-4" style={{ maxHeight: '52vh' }} aria-live="polite">
                {active.messages.map((m) => {
                  const mine = String(m.senderId) === String(user?.id);
                  return (
                    <div key={m._id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm shadow-sm ${mine ? 'bg-[#0638C9] text-white' : 'bg-white text-[#111111]'}`}>
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                        <p className={`mt-1 text-right text-[10px] ${mine ? 'text-blue-100' : 'text-[#62666F]'}`}>
                          {timeLabel(m.createdAt)}{mine && (m.isRead ? ' · Read' : ' · Sent')}
                        </p>
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              <form onSubmit={handleSend} className="flex items-end gap-2 border-t border-[#E8E8E8] p-3">
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) handleSend(e);
                  }}
                  rows={1}
                  maxLength={2000}
                  placeholder="Write a message..."
                  className="max-h-32 flex-1 resize-none rounded-2xl border border-slate-300 p-3 text-sm focus:border-blue-600 focus:outline-none"
                  aria-label="Message"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim()}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0638C9] text-white transition hover:bg-[#052c9f] disabled:opacity-50"
                  aria-label="Send message"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
