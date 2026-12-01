import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ArrowLeft, Check, CheckCheck, Heart, Send, X } from "lucide-react";
import { useAuth } from "@/entities/session";
import { AppLayout } from "@/widgets/layout";
import { Avatar } from "@/shared/ui/Avatar";
import { EmojiPicker } from "@/shared/ui/EmojiPicker";
import { insertAtCursor } from "@/shared/lib/insertAtCursor";
import { ConversationMenu } from "./ConversationMenu";
import { DeleteConversationModal } from "./DeleteConversationModal";
import { ForwardModal } from "./ForwardModal";
import { MessageMenu } from "./MessageMenu";
import { ReportDialog } from "@/features/report";
import {
  MAX_MESSAGE,
  blockUser,
  deleteConversation,
  deleteMessage,
  editMessage,
  fetchConversations,
  fetchMessages,
  forwardMessage,
  likeMessage,
  markConversationRead,
  markConversationUnread,
  sendMessage,
  unblockUser,
  unlikeMessage,
  sendTyping,
  type Conversation,
  type ConversationUser,
  type DeleteScope,
  type ForwardAuthor,
  type Message,
  type RequestError,
} from "@/entities/message";
import { coalesce } from "@/shared/lib/coalesce";
import { useRealtime } from "@/shared/api";

// Пока SSE не подключён, список и открытый тред обновляются редким опросом
const LIST_FALLBACK_POLL_MS = 60000;
const THREAD_FALLBACK_POLL_MS = 15000;
// Серия событий подряд превращается в один запрос
const EVENT_COALESCE_MS = 150;
const LIKE_HOVER_DELAY_MS = 400;
// Отправитель шлёт сигнал не чаще раза в 3 с; без новых сигналов «печатает…» гаснет через 5 с
const TYPING_SEND_INTERVAL_MS = 3000;
const TYPING_TTL_MS = 5000;

function isToday(d: Date) {
  const now = new Date();
  return d.toDateString() === now.toDateString();
}

function formatListDate(iso: string) {
  const d = new Date(iso);
  return isToday(d)
    ? d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}

function formatMessageTime(iso: string) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return isToday(d)
    ? time
    : `${d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}, ${time}`;
}

function mergeMessages(prev: Message[], incoming: Message[]): Message[] {
  const map = new Map<number, Message>();
  for (const m of prev) map.set(m.id, m);
  for (const m of incoming) map.set(m.id, m);
  return [...map.values()].sort((a, b) => a.id - b.id);
}

function ReadTicks({
  read,
  className = "",
}: {
  read: boolean;
  className?: string;
}) {
  const Icon = read ? CheckCheck : Check;
  return (
    <Icon
      size={12}
      role="img"
      aria-label={read ? "Прочитано" : "Отправлено"}
      className={className}
    />
  );
}

function Thread({
  conversationId,
  conversations,
  otherUser,
  myId,
  otherTyping,
  onMarkedUnread,
  onChanged,
}: {
  conversationId: number;
  conversations: Conversation[];
  otherUser: ConversationUser | null;
  myId: string;
  otherTyping: boolean;
  // подсказка списку: в открытом диалоге показать бейдж после ручной отметки
  onMarkedUnread: (conversationId: number | null) => void;
  onChanged: () => void;
}) {
  const navigate = useNavigate();
  const [messages, setMessages] = useState<Message[]>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [menu, setMenu] = useState<{
    id: number;
    mine: boolean;
    anchor: DOMRect;
  } | null>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [forwarding, setForwarding] = useState<Message | null>(null);
  const [reporting, setReporting] = useState<Message | null>(null);
  const [forwardBusy, setForwardBusy] = useState(false);
  const [forwardError, setForwardError] = useState<string | null>(null);
  // Сообщение, над которым курсор продержался LIKE_HOVER_DELAY_MS: рядом с ним показываем кнопку лайка
  const [hoverId, setHoverId] = useState<number | null>(null);
  // До какого сообщения дочитал собеседник (только растёт)
  const [otherLastReadId, setOtherLastReadId] = useState(0);
  // Над каким сообщением стоит разделитель «Непрочитанные сообщения»
  const [unreadFromId, setUnreadFromId] = useState<number | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);
  const prevScrollHeight = useRef<number | null>(null);
  const lastMarkedId = useRef(0);
  // Сообщения, скрытые «у меня»: защищают от «воскрешения» опросом, начатым до удаления
  const hiddenIds = useRef<Set<number>>(new Set());
  // Что было в поле ввода до входа в режим правки
  const draftBeforeEdit = useRef("");
  // Сообщения, у которых лайк сейчас в полёте: повторные нажатия игнорируем
  const likeBusy = useRef<Set<number>>(new Set());
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const visibleMessages = messages.filter(
    (m) => !m.deleted && !hiddenIds.current.has(m.id),
  );
  const otherName = otherUser
    ? otherUser.displayName || otherUser.username
    : undefined;
  // Если оригинал пропал (удалён или скрыт), пока я писал ответ, плашка исчезает
  const activeReply =
    replyTo && visibleMessages.some((m) => m.id === replyTo.id)
      ? replyTo
      : null;
  const authorName = (senderId: string | null) =>
    senderId === myId ? "Вы" : (otherName ?? "Собеседник");
  const forwardName = (a: ForwardAuthor) =>
    a.id === myId ? "Вы" : a.displayName || a.username;
  const menuTarget = menu ? messages.find((m) => m.id === menu.id) : undefined;
  const otherRead = otherLastReadId;

  const markIfNeeded = useCallback(
    (list: Message[]) => {
      const incoming = list.filter((m) => m.senderId !== myId);
      const last = incoming[incoming.length - 1];
      if (!last || last.id <= lastMarkedId.current) return;
      lastMarkedId.current = last.id;
      markConversationRead(conversationId)
        .then(onChanged)
        .catch(() => {});
    },
    [conversationId, myId, onChanged],
  );

  const loadRef = useRef<(initial: boolean) => Promise<void>>(async () => {});
  const loadSeq = useRef({ started: 0, applied: 0 });
  // Сколько раз пришла граница прочтения собеседника: свежее любого ответа, начатого раньше
  const readEventSeq = useRef(0);
  // Разделитель «Непрочитанные сообщения» и флаг «при открытии прокрутить к нему»
  const dividerRef = useRef<HTMLDivElement>(null);
  const scrollToDivider = useRef(false);
  const lastTypingSent = useRef(0);

  useEffect(() => {
    let cancelled = false;

    const load = async (initial: boolean) => {
      const seq = ++loadSeq.current.started;
      const readEvents = readEventSeq.current;
      try {
        const data = await fetchMessages(conversationId);
        // ответ старее уже применённого не должен откатывать правки и лайки
        if (cancelled || seq < loadSeq.current.applied) return;
        loadSeq.current.applied = seq;
        const asc = [...data.messages].reverse();
        setMessages((prev) => mergeMessages(prev, asc));
        if (initial) {
          setNextCursor(data.nextCursor);
          // Разделитель ставим один раз, по состоянию до открытия диалога.
          // Если граница прочтения выше загруженной страницы, место неизвестно: не ставим.
          if (data.myReadId !== undefined) {
            const readId = data.myReadId;
            const boundaryLoaded =
              data.nextCursor === null ||
              (asc[0] !== undefined && asc[0].id <= readId);
            const firstUnread = asc.find(
              (m) => !m.deleted && m.senderId !== myId && m.id > readId,
            );
            if (firstUnread && boundaryLoaded) {
              // открываем диалог на разделителе, а не в конце переписки
              scrollToDivider.current = true;
              stickToBottom.current = false;
              setUnreadFromId(firstUnread.id);
            }
          }
        }
        markIfNeeded(asc);
        // Ручная отметка снимается при открытии, даже если на первой странице нет входящих
        if (
          initial &&
          data.markedUnread === true &&
          lastMarkedId.current === 0
        ) {
          markConversationRead(conversationId)
            .then(onChanged)
            .catch(() => {});
        }
        setBlockedByMe(data.blockedByMe === true);
        // Граница собеседника может и уменьшиться. Событие, пришедшее во время запроса,
        // свежее ответа: тогда границу из ответа не применяем.
        if (readEventSeq.current === readEvents) {
          setOtherLastReadId(data.otherLastReadId ?? 0);
        }
        setError(null);
      } catch (e) {
        if (cancelled) return;
        if (initial) {
          setError((e as Error).message);
        } else if ((e as RequestError).status === 404) {
          // собеседник удалил диалог у всех
          onChanged();
          navigate("/messages", { replace: true });
        }
      } finally {
        if (initial && !cancelled) setLoading(false);
      }
    };

    loadRef.current = load;
    load(true);
    return () => {
      cancelled = true;
      loadRef.current = async () => {};
    };
  }, [conversationId, markIfNeeded, navigate, onChanged]);

  const refreshThread = useMemo(
    () => coalesce(() => void loadRef.current(false), EVENT_COALESCE_MS),
    [],
  );
  useEffect(() => () => refreshThread.cancel(), [refreshThread]);

  const { connected } = useRealtime(myId, {
    onEvent: (e) => {
      if (e.type === "conversation.read") {
        // граница прочтения собеседника: может и уменьшиться, если он отметил непрочитанным
        const lastReadId = e.lastReadId;
        if (e.conversationId === conversationId && lastReadId !== undefined) {
          readEventSeq.current += 1;
          setOtherLastReadId(lastReadId);
        }
        return;
      }
      if (e.type === "conversation.unread") return;
      if (e.conversationId !== undefined && e.conversationId !== conversationId)
        return;
      refreshThread();
    },
    onCatchUp: () => void loadRef.current(false),
  });

  const notifyTyping = () => {
    const now = Date.now();
    if (now - lastTypingSent.current < TYPING_SEND_INTERVAL_MS) return;
    lastTypingSent.current = now;
    Promise.resolve(sendTyping(conversationId)).catch(() => {});
  };

  // Пока SSE не подключён, тред обновляется редким опросом
  useEffect(() => {
    if (connected) return;
    const interval = setInterval(
      () => void loadRef.current(false),
      THREAD_FALLBACK_POLL_MS,
    );
    return () => clearInterval(interval);
  }, [connected]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (prevScrollHeight.current !== null) {
      el.scrollTop += el.scrollHeight - prevScrollHeight.current;
      prevScrollHeight.current = null;
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);
  // Диалог открыт с непрочитанными: ставим разделитель у верхнего края.
  // Работает один раз за открытие: ручная отметка (handleMarkUnread) не прокручивает.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const divider = dividerRef.current;
    if (!el || !divider || !scrollToDivider.current) return;
    scrollToDivider.current = false;
    const top =
      divider.getBoundingClientRect().top -
      el.getBoundingClientRect().top +
      el.scrollTop;
    el.scrollTop = Math.max(0, top - 8);
  }, [unreadFromId]);

  // Редактируемое сообщение пропало (например, я удалил его из меню): выходим из правки
  useEffect(() => {
    if (!editing) return;
    const alive = messages.some(
      (m) => m.id === editing.id && !m.deleted && !hiddenIds.current.has(m.id),
    );
    if (!alive) {
      setEditing(null);
      setText(draftBeforeEdit.current);
      draftBeforeEdit.current = "";
    }
  }, [editing, messages]);

  // Ушли из диалога: бейдж у него снова скрывается как у любого открытого
  useEffect(() => () => onMarkedUnread(null), [onMarkedUnread]);

  // Таймер наведения не должен пережить компонент
  useEffect(() => {
    return () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
    };
  }, []);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    if (menu) setMenu(null);
    stickToBottom.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await fetchMessages(conversationId, nextCursor);
      prevScrollHeight.current = scrollRef.current?.scrollHeight ?? null;
      stickToBottom.current = false;
      setMessages((prev) => mergeMessages(prev, [...data.messages].reverse()));
      setNextCursor(data.nextCursor);
    } catch (e) {
      Promise.resolve(sendTyping(conversationId)).catch(() => {});
    } finally {
      setLoadingMore(false);
    }
  };

  const cancelEdit = () => {
    setEditing(null);
    setText(draftBeforeEdit.current);
    draftBeforeEdit.current = "";
  };

  const handleSend = async () => {
    const content = text.trim();
    if (!content || sending) return;

    // Текст не изменился: выходим из правки без запроса
    if (editing && content === editing.content) {
      cancelEdit();
      return;
    }

    setSending(true);
    try {
      if (editing) {
        const updated = await editMessage(conversationId, editing.id, content);
        setMessages((prev) => mergeMessages(prev, [updated]));
        setEditing(null);
        setText(draftBeforeEdit.current);
        draftBeforeEdit.current = "";
      } else {
        const msg = activeReply
          ? await sendMessage(conversationId, content, activeReply.id)
          : await sendMessage(conversationId, content);
        stickToBottom.current = true;
        setMessages((prev) => mergeMessages(prev, [msg]));
        setText("");
        setReplyTo(null);
        setUnreadFromId(null);
        lastTypingSent.current = 0;
      }
      setError(null);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      if (editing) {
        cancelEdit();
        return;
      }
      if (replyTo) {
        setReplyTo(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleEmoji = (emoji: string) => {
    const el = inputRef.current;
    const r = insertAtCursor(
      text,
      emoji,
      el?.selectionStart ?? text.length,
      el?.selectionEnd ?? text.length,
      MAX_MESSAGE,
    );
    if (!r) return;
    setText(r.value);
    if (!editing && !blockedByMe) notifyTyping();
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(r.cursor, r.cursor);
    });
  };

  const handleDeleteMessage = async (id: number, scope: DeleteScope) => {
    setMenu(null);
    try {
      await deleteMessage(conversationId, id, scope);
      if (scope === "me") {
        hiddenIds.current.add(id);
        setMessages((prev) => prev.filter((m) => m.id !== id));
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === id ? { ...m, content: "", deleted: true } : m,
          ),
        );
      }
      setError(null);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleToggleLike = async (id: number) => {
    setMenu(null);
    const target = messages.find((m) => m.id === id);
    if (!target || likeBusy.current.has(id)) return;

    likeBusy.current.add(id);
    try {
      const likes =
        target.likes?.likedByMe === true
          ? await unlikeMessage(conversationId, id)
          : await likeMessage(conversationId, id);
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, likes } : m)),
      );
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      likeBusy.current.delete(id);
    }
  };

  const startHover = (id: number) => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHoverId(id), LIKE_HOVER_DELAY_MS);
  };

  const endHover = (id: number) => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
    setHoverId((cur) => (cur === id ? null : cur));
  };

  const toggleMenu = (id: number, mine: boolean, el: HTMLElement) => {
    setMenu((cur) =>
      cur?.id === id ? null : { id, mine, anchor: el.getBoundingClientRect() },
    );
  };

  const handleReply = (id: number) => {
    const target = messages.find((m) => m.id === id);
    setMenu(null);
    if (!target) return;
    if (editing) cancelEdit();
    setReplyTo(target);
    inputRef.current?.focus();
  };

  const handleStartEdit = (id: number) => {
    const target = messages.find((m) => m.id === id);
    setMenu(null);
    if (!target || target.senderId !== myId || target.forwardedFrom) return;
    // Черновик запоминаем один раз: переход от правки к правке его не затирает
    if (!editing) draftBeforeEdit.current = text;
    setReplyTo(null);
    setEditing(target);
    setText(target.content);
    inputRef.current?.focus();
  };

  const handleStartForward = (id: number) => {
    const target = messages.find((m) => m.id === id);
    setMenu(null);
    if (!target) return;
    setForwardError(null);
    setForwarding(target);
  };

  const handleStartReport = (id: number) => {
    const target = messages.find((m) => m.id === id);
    setMenu(null);
    if (target) setReporting(target);
  };

  const closeForward = () => {
    setForwarding(null);
    setForwardError(null);
  };

  const handleForward = async (toConversationId: number) => {
    if (!forwarding || forwardBusy) return;
    setForwardBusy(true);
    setForwardError(null);
    try {
      const sent = await forwardMessage(
        conversationId,
        forwarding.id,
        toConversationId,
      );
      setForwardBusy(false);
      setForwarding(null);
      onChanged();
      if (toConversationId === conversationId) {
        stickToBottom.current = true;
        setMessages((prev) => mergeMessages(prev, [sent]));
      } else {
        // переходим в диалог получателя, чтобы было видно, что сообщение ушло
        navigate(`/messages/${toConversationId}`, {
          state: {
            otherUser: conversations.find((c) => c.id === toConversationId)
              ?.otherUser,
          },
        });
      }
    } catch (e) {
      setForwardError((e as Error).message);
      setForwardBusy(false);
    }
  };

  const scrollToMessage = (id: number) => {
    const el = scrollRef.current?.querySelector<HTMLElement>(
      `[data-message-id="${id}"]`,
    );
    if (!el) return;
    stickToBottom.current = false;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const handleDeleteConversation = async (scope: DeleteScope) => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteConversation(conversationId, scope);
      onChanged();
      navigate("/messages", { replace: true });
    } catch (e) {
      setDeleteError((e as Error).message);
      setDeleting(false);
    }
  };

  // Диалог остаётся открытым: отметка вступает в силу, когда уйдёшь из него
  // и откроешь снова (или придёт новое входящее: оно снимет отметку)
  const handleMarkUnread = async (id: number) => {
    setMenu(null);
    try {
      await markConversationUnread(conversationId, id);
      setError(null);
      setUnreadFromId(id);
      onMarkedUnread(conversationId);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleBlock = async () => {
    if (!otherUser || blockBusy) return;
    const name = otherUser.displayName || otherUser.username;
    if (
      !window.confirm(
        `Заблокировать ${name}? Переписка будет невозможна, пока вы не разблокируете.`,
      )
    ) {
      return;
    }
    setBlockBusy(true);
    try {
      await blockUser(otherUser.id);
      setBlockedByMe(true);
      setError(null);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBlockBusy(false);
    }
  };

  const handleUnblock = async () => {
    if (!otherUser || blockBusy) return;
    setBlockBusy(true);
    try {
      await unblockUser(otherUser.id);
      setBlockedByMe(false);
      setError(null);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBlockBusy(false);
    }
  };

  return (
    <>
      <div className="flex items-center gap-3 px-4 py-3 border-b dark:border-gray-700">
        <Link
          to="/messages"
          className="md:hidden text-gray-500 dark:text-gray-400"
          aria-label="Назад"
        >
          <ArrowLeft size={18} />
        </Link>
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {otherUser && (
            // аватар дублирует ссылку с именем, поэтому скрыт от скринридеров и табуляции
            <Link
              to={`/u/${otherUser.username}`}
              aria-hidden="true"
              tabIndex={-1}
              className="shrink-0"
            >
              <Avatar
                username={otherUser.username}
                displayName={otherUser.displayName}
                avatarColor={otherUser.avatarColor}
                size="sm"
              />
            </Link>
          )}
          <div
            className={`relative min-w-0 leading-tight transition-transform duration-150 ${
              otherTyping ? "-translate-y-2" : ""
            }`}
          >
            {otherUser ? (
              <Link
                to={`/u/${otherUser.username}`}
                className="block truncate text-sm font-medium hover:underline dark:text-gray-100"
              >
                {otherName}
              </Link>
            ) : (
              <span className="block text-sm font-medium dark:text-gray-100">
                Диалог
              </span>
            )}
            {/* Вне потока: без «печатает…» имя по центру, высота шапки не меняется */}
            <p
              aria-live="polite"
              className="absolute left-0 top-full whitespace-nowrap text-xs italic leading-4 text-blue-600 dark:text-blue-400"
            >
              {otherTyping ? "печатает…" : ""}
            </p>
          </div>
        </div>
        <ConversationMenu
          blocked={blockedByMe}
          canBlock={otherUser !== null}
          busy={blockBusy}
          onBlockToggle={() => {
            if (blockedByMe) handleUnblock();
            else handleBlock();
          }}
          onDelete={() => setShowDelete(true)}
        />
      </div>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-4 space-y-2"
      >
        {loading ? (
          <p className="text-gray-500 dark:text-gray-400 text-center text-sm py-8">
            Загрузка...
          </p>
        ) : (
          <>
            {nextCursor && (
              <div className="text-center">
                <button
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50"
                >
                  {loadingMore ? "Загрузка..." : "Показать более ранние"}
                </button>
              </div>
            )}
            {visibleMessages.length === 0 && !error && (
              <p className="text-gray-500 dark:text-gray-400 text-center text-sm py-8">
                Сообщений пока нет. Напишите первым.
              </p>
            )}
            {visibleMessages.map((m) => {
              const mine = m.senderId === myId;
              const selected = menu?.id === m.id || editing?.id === m.id;
              const quote = m.replyTo ?? null;
              const forwardedFrom = m.forwardedFrom ?? null;
              const likes = m.likes ?? null;
              const likedByMe = likes?.likedByMe === true;
              const read = mine && m.id <= otherRead;
              // Кнопка лайка: после 1,5 с наведения, а также пока открыто меню сообщения
              // (так до неё можно добраться с тачскрина и с клавиатуры).
              // При блокировке ставить лайк нельзя, но снять свой можно.
              const showHeart =
                (hoverId === m.id || menu?.id === m.id) &&
                (!blockedByMe || likedByMe);
              return (
                <Fragment key={m.id}>
                  {unreadFromId === m.id && (
                    <div
                      ref={dividerRef}
                      className="flex items-center gap-2 py-1 text-xs text-blue-600 dark:text-blue-400"
                    >
                      <span className="h-px flex-1 bg-current opacity-30" />
                      <span>Непрочитанные сообщения</span>
                      <span className="h-px flex-1 bg-current opacity-30" />
                    </div>
                  )}
                  <div
                    data-message-id={m.id}
                    className={`flex ${mine ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      data-testid={`msg-hover-${m.id}`}
                      className="relative max-w-[80%]"
                      onMouseEnter={() => startHover(m.id)}
                      onMouseLeave={() => endHover(m.id)}
                    >
                      <div
                        data-message-bubble
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          // выделение текста мышью не должно открывать меню
                          if (window.getSelection()?.toString()) return;
                          toggleMenu(m.id, mine, e.currentTarget);
                        }}
                        onKeyDown={(e) => {
                          // Enter на вложенной кнопке (сердечко) не должен открывать меню
                          if (e.target !== e.currentTarget) return;
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            toggleMenu(m.id, mine, e.currentTarget);
                          }
                        }}
                        className={`cursor-pointer rounded-lg px-3 py-2 text-sm ${
                          mine
                            ? "bg-blue-600 text-white"
                            : "bg-gray-100 dark:bg-gray-700 dark:text-gray-100"
                        } ${selected ? "ring-2 ring-blue-400" : ""}`}
                      >
                        {forwardedFrom && (
                          <p className="mb-1 truncate text-xs font-medium italic opacity-80">
                            Переслано от {forwardName(forwardedFrom)}
                          </p>
                        )}
                        {quote && (
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!quote.deleted) scrollToMessage(quote.id);
                            }}
                            className={`mb-1 rounded border-l-2 px-2 py-1 text-xs ${
                              mine
                                ? "border-blue-200 bg-blue-500/60"
                                : "border-gray-400 bg-gray-200 dark:bg-gray-600"
                            } ${quote.deleted ? "" : "cursor-pointer"}`}
                          >
                            {quote.deleted ? (
                              <p className="italic opacity-80">
                                Сообщение удалено
                              </p>
                            ) : (
                              <>
                                <p className="font-medium truncate">
                                  {authorName(quote.senderId)}
                                </p>
                                <p className="line-clamp-2 whitespace-pre-wrap wrap-anywhere opacity-90">
                                  {quote.content}
                                </p>
                              </>
                            )}
                          </div>
                        )}
                        <p className="whitespace-pre-wrap wrap-anywhere">
                          {m.content}
                        </p>
                        <div className="mt-1 flex items-center justify-between gap-3">
                          {likes && likes.count > 0 ? (
                            <button
                              type="button"
                              aria-label={
                                likes.likedByMe
                                  ? "Убрать лайк"
                                  : "Поставить лайк"
                              }
                              aria-pressed={likes.likedByMe}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleLike(m.id);
                              }}
                              className={`flex items-center gap-1 text-[11px] ${
                                likes.likedByMe
                                  ? mine
                                    ? "text-red-300"
                                    : "text-red-500"
                                  : "opacity-60"
                              }`}
                            >
                              <Heart size={12} className="fill-current" />
                              {likes.count > 1 && <span>{likes.count}</span>}
                            </button>
                          ) : (
                            <span />
                          )}
                          <p
                            className={`ml-auto flex items-center gap-1 text-[10px] ${
                              mine
                                ? "text-blue-100"
                                : "text-gray-400 dark:text-gray-400"
                            }`}
                          >
                            {m.editedAt && <span>изменено</span>}
                            <span>{formatMessageTime(m.createdAt)}</span>
                            {mine && (
                              <ReadTicks
                                read={read}
                                className={
                                  read ? "text-white" : "text-blue-200"
                                }
                              />
                            )}
                          </p>
                        </div>
                      </div>
                      {showHeart && (
                        // Нижний угол пузыря снаружи: слева у моих сообщений, справа у чужих.
                        // Кнопка вплотную к пузырю, чтобы курсор мог перейти на неё без разрыва.
                        <button
                          type="button"
                          data-like-button
                          data-testid={`like-hover-${m.id}`}
                          aria-label={likedByMe ? "Убрать лайк" : "Нравится"}
                          aria-pressed={likedByMe}
                          onClick={() => handleToggleLike(m.id)}
                          className={`absolute bottom-0 pb-0.5 ${
                            mine
                              ? "right-full pl-1 pr-1.5"
                              : "left-full pl-1.5 pr-1"
                          } ${likedByMe ? "text-red-500" : "text-gray-400 hover:text-red-500"}`}
                        >
                          <Heart
                            size={16}
                            className={likedByMe ? "fill-current" : ""}
                          />
                        </button>
                      )}
                    </div>
                  </div>
                </Fragment>
              );
            })}
          </>
        )}
      </div>

      {error && <p className="px-4 pb-1 text-xs text-red-600">{error}</p>}

      {blockedByMe ? (
        <div className="flex items-center justify-between gap-3 p-3 border-t dark:border-gray-700">
          <span className="text-sm text-gray-500 dark:text-gray-400">
            Вы заблокировали этого пользователя.
          </span>
          <button
            onClick={handleUnblock}
            disabled={blockBusy}
            className="text-sm text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 shrink-0"
          >
            Разблокировать
          </button>
        </div>
      ) : (
        <div className="border-t dark:border-gray-700">
          {editing ? (
            <div className="flex items-center gap-2 px-3 pt-2 text-xs">
              <div className="flex-1 min-w-0 border-l-2 border-amber-500 pl-2">
                <p className="font-medium text-amber-600 dark:text-amber-400">
                  Редактирование
                </p>
                <p className="truncate text-gray-500 dark:text-gray-400">
                  {editing.content}
                </p>
              </div>
              <button
                onClick={cancelEdit}
                aria-label="Отменить редактирование"
                className="shrink-0 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
              >
                <X size={14} />
              </button>
            </div>
          ) : activeReply ? (
            <div className="flex items-center gap-2 px-3 pt-2 text-xs">
              <div className="flex-1 min-w-0 border-l-2 border-blue-500 pl-2">
                <p className="font-medium text-blue-600 dark:text-blue-400 truncate">
                  {authorName(activeReply.senderId)}
                </p>
                <p className="truncate text-gray-500 dark:text-gray-400">
                  {activeReply.content}
                </p>
              </div>
              <button
                onClick={() => setReplyTo(null)}
                aria-label="Отменить ответ"
                className="shrink-0 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
              >
                <X size={14} />
              </button>
            </div>
          ) : null}
          <div className="flex items-end gap-2 p-3">
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (e.target.value.trim() && !editing && !blockedByMe)
                  notifyTyping();
              }}
              onKeyDown={handleKeyDown}
              maxLength={MAX_MESSAGE}
              rows={1}
              placeholder="Напишите сообщение..."
              className="flex-1 resize-none max-h-32 border dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 rounded px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <EmojiPicker onSelect={handleEmoji} />
            <button
              onClick={handleSend}
              disabled={sending || !text.trim()}
              aria-label={editing ? "Сохранить" : "Отправить"}
              className="bg-blue-600 text-white rounded p-2.5 disabled:opacity-50"
            >
              {editing ? <Check size={16} /> : <Send size={16} />}
            </button>
          </div>
        </div>
      )}

      {menu && (
        <MessageMenu
          anchor={menu.anchor}
          mine={menu.mine}
          canReply={!blockedByMe}
          canEdit={menu.mine && !blockedByMe && !menuTarget?.forwardedFrom}
          onClose={() => setMenu(null)}
          onReply={() => handleReply(menu.id)}
          onForward={() => handleStartForward(menu.id)}
          onEdit={() => handleStartEdit(menu.id)}
          onDeleteForMe={() => handleDeleteMessage(menu.id, "me")}
          onDeleteForAll={() => handleDeleteMessage(menu.id, "all")}
          canReport={!menu.mine}
          onReport={() => handleStartReport(menu.id)}
          canMarkUnread={!menu.mine}
          onMarkUnread={() => handleMarkUnread(menu.id)}
        />
      )}

      {forwarding && (
        <ForwardModal
          conversations={conversations}
          preview={forwarding.content}
          busy={forwardBusy}
          error={forwardError}
          onClose={closeForward}
          onConfirm={handleForward}
        />
      )}

      {reporting && (
        <ReportDialog
          targetType="message"
          targetId={String(reporting.id)}
          onClose={() => setReporting(null)}
        />
      )}

      <DeleteConversationModal
        open={showDelete}
        busy={deleting}
        error={deleteError}
        userName={otherName}
        onClose={() => {
          setShowDelete(false);
          setDeleteError(null);
        }}
        onConfirm={handleDeleteConversation}
      />
    </>
  );
}

export default function MessagesPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const location = useLocation();
  const parsedId = id ? Number(id) : null;
  const activeId =
    parsedId !== null && Number.isInteger(parsedId) && parsedId > 0
      ? parsedId
      : null;

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  // Диалог, который я только что вручную отметил непрочитанным, не выходя из него
  const [markedUnreadId, setMarkedUnreadId] = useState<number | null>(null);

  const listSeq = useRef({ started: 0, applied: 0 });
  const [typingIds, setTypingIds] = useState<Set<number>>(new Set());
  const typingTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const clearTyping = useCallback((conversationId: number) => {
    const timer = typingTimers.current.get(conversationId);
    if (timer) clearTimeout(timer);
    typingTimers.current.delete(conversationId);
    setTypingIds((prev) => {
      if (!prev.has(conversationId)) return prev;
      const next = new Set(prev);
      next.delete(conversationId);
      return next;
    });
  }, []);

  const markTyping = useCallback(
    (conversationId: number) => {
      const timer = typingTimers.current.get(conversationId);
      if (timer) clearTimeout(timer);
      typingTimers.current.set(
        conversationId,
        setTimeout(() => clearTyping(conversationId), TYPING_TTL_MS),
      );
      setTypingIds((prev) =>
        prev.has(conversationId) ? prev : new Set(prev).add(conversationId),
      );
    },
    [clearTyping],
  );

  useEffect(() => {
    const timers = typingTimers.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    };
  }, []);

  const loadConversations = useCallback(async () => {
    const seq = ++listSeq.current.started;
    try {
      const data = await fetchConversations();
      if (seq < listSeq.current.applied) return;
      listSeq.current.applied = seq;
      setConversations(data.conversations);
    } catch {
      // следующее событие или опрос попробует снова
    }
  }, []);

  useEffect(() => {
    loadConversations().finally(() => setLoading(false));
  }, [loadConversations]);

  const refreshList = useMemo(
    () => coalesce(() => void loadConversations(), EVENT_COALESCE_MS),
    [loadConversations],
  );
  useEffect(() => () => refreshList.cancel(), [refreshList]);

  const { connected } = useRealtime(user?.id, {
    onEvent: (e) => {
      if (e.type === "typing") {
        if (e.conversationId !== undefined) markTyping(e.conversationId);
        return;
      }
      // новое сообщение гасит «печатает…» в этом диалоге
      if (e.type === "message.new" && e.conversationId !== undefined)
        clearTyping(e.conversationId);
      // лайки и уведомления на список диалогов не влияют
      if (e.type === "message.like" || e.type.startsWith("notification."))
        return;
      refreshList();
    },
    onCatchUp: () => void loadConversations(),
  });

  useEffect(() => {
    if (connected) return;
    const interval = setInterval(
      () => void loadConversations(),
      LIST_FALLBACK_POLL_MS,
    );
    return () => clearInterval(interval);
  }, [connected, loadConversations]);

  const stateUser =
    (location.state as { otherUser?: ConversationUser } | null)?.otherUser ??
    null;
  const activeUser =
    conversations.find((c) => c.id === activeId)?.otherUser ?? stateUser;

  return (
    <AppLayout>
      <div className="max-w-5xl mx-auto p-4 sm:p-8">
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow flex h-[70vh] min-h-[400px] overflow-hidden">
          {/* Список диалогов */}
          <div
            className={`${
              activeId ? "hidden md:flex" : "flex"
            } flex-col w-full md:w-80 shrink-0 md:border-r dark:border-gray-700`}
          >
            <h1 className="px-4 py-3 text-sm font-semibold border-b dark:border-gray-700 dark:text-gray-100">
              Сообщения
            </h1>
            <div className="flex-1 overflow-y-auto">
              {loading ? (
                <p className="text-gray-500 dark:text-gray-400 text-center text-sm py-8">
                  Загрузка...
                </p>
              ) : conversations.length === 0 ? (
                <p className="text-gray-500 dark:text-gray-400 text-center text-sm py-8 px-4">
                  Пока нет диалогов. Откройте профиль пользователя и нажмите
                  «Написать».
                </p>
              ) : (
                conversations.map((c) => {
                  const mine = c.lastMessage.senderId === user?.id;
                  return (
                    <Link
                      key={c.id}
                      to={`/messages/${c.id}`}
                      state={{ otherUser: c.otherUser }}
                      className={`flex items-center gap-3 px-4 py-3 border-b dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 ${
                        c.id === activeId ? "bg-gray-50 dark:bg-gray-700" : ""
                      }`}
                    >
                      <Avatar
                        username={c.otherUser.username}
                        displayName={c.otherUser.displayName}
                        avatarColor={c.otherUser.avatarColor}
                        size="sm"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium truncate dark:text-gray-100">
                            {c.otherUser.displayName || c.otherUser.username}
                          </span>
                          <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500 shrink-0">
                            {mine && (
                              <ReadTicks
                                read={
                                  c.lastMessage.id <= (c.otherLastReadId ?? 0)
                                }
                                className="text-blue-500"
                              />
                            )}
                            {formatListDate(c.lastMessage.createdAt)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-gray-500 dark:text-gray-400 truncate">
                            {typingIds.has(c.id) && c.id !== activeId ? (
                              <span className="italic text-blue-600 dark:text-blue-400">
                                печатает…
                              </span>
                            ) : (
                              <>
                                {mine ? "Вы: " : ""}
                                {c.lastMessage.content}
                              </>
                            )}
                          </span>
                          {c.unreadCount > 0 &&
                            (c.id !== activeId || c.id === markedUnreadId) && (
                              <span className="bg-blue-600 text-white text-[10px] rounded-full min-w-4 h-4 px-1 flex items-center justify-center shrink-0">
                                {c.unreadCount > 99 ? "99+" : c.unreadCount}
                              </span>
                            )}
                        </div>
                      </div>
                    </Link>
                  );
                })
              )}
            </div>
          </div>

          {/* Переписка */}
          <div
            className={`${activeId ? "flex" : "hidden md:flex"} flex-col flex-1 min-w-0`}
          >
            {activeId && user ? (
              <Thread
                key={activeId}
                conversationId={activeId}
                conversations={conversations}
                otherUser={activeUser}
                otherTyping={typingIds.has(activeId)}
                myId={user.id}
                onMarkedUnread={setMarkedUnreadId}
                onChanged={loadConversations}
              />
            ) : (
              <div className="flex-1 flex items-center justify-center text-sm text-gray-500 dark:text-gray-400">
                Выберите диалог
              </div>
            )}
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
