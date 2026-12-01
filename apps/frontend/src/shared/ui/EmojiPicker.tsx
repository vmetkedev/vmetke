import { useEffect, useRef, useState } from "react";
import { Clock, Smile } from "lucide-react";
import {
  EMOJI_CATEGORIES,
  loadRecentEmoji,
  saveRecentEmoji,
} from "@/shared/lib/emoji";

type Section = { id: string; title: string; icon?: string; emojis: string[] };

// Кнопки не забирают фокус у поля ввода
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

export function EmojiPicker({
  onSelect,
  className = "",
}: {
  onSelect: (emoji: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  // «Недавние» читаются при открытии и не переставляются, пока панель открыта
  const [recent, setRecent] = useState<string[]>([]);
  const [activeId, setActiveId] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef(new Map<string, HTMLElement>());

  const sections: Section[] = [
    ...(recent.length
      ? [{ id: "recent", title: "Недавние", emojis: recent }]
      : []),
    ...EMOJI_CATEGORIES,
  ];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = () => {
    if (!open) {
      const r = loadRecentEmoji();
      setRecent(r);
      setActiveId(r.length ? "recent" : EMOJI_CATEGORIES[0].id);
    }
    setOpen(!open);
  };

  const pick = (emoji: string) => {
    saveRecentEmoji(emoji);
    onSelect(emoji);
  };

  const goTo = (id: string) => {
    const box = scrollRef.current;
    const el = sectionRefs.current.get(id);
    if (!box || !el) return;
    setActiveId(id);
    box.scrollTo?.({ top: el.offsetTop, behavior: "smooth" });
  };

  const handleScroll = () => {
    const box = scrollRef.current;
    if (!box) return;
    let current = sections[0]?.id ?? "";
    for (const s of sections) {
      const el = sectionRefs.current.get(s.id);
      if (el && el.offsetTop <= box.scrollTop + 8) current = s.id;
    }
    setActiveId(current);
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        onMouseDown={keepFocus}
        onClick={toggle}
        aria-label="Эмодзи"
        aria-expanded={open}
        className="flex h-9 w-9 items-center justify-center rounded text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
      >
        <Smile size={20} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Выбор эмодзи"
          className="absolute bottom-full right-0 z-30 mb-2 flex h-80 w-72 flex-col overflow-hidden rounded-lg border bg-white shadow-lg sm:w-80 dark:border-gray-600 dark:bg-gray-800"
        >
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="relative flex-1 overflow-y-auto p-2"
          >
            {sections.map((s) => (
              <section
                key={s.id}
                ref={(el) => {
                  if (el) sectionRefs.current.set(s.id, el);
                  else sectionRefs.current.delete(s.id);
                }}
              >
                <h4 className="px-1 pb-1 pt-2 text-xs font-medium text-gray-500 dark:text-gray-400">
                  {s.title}
                </h4>
                <div className="grid grid-cols-8 gap-0.5">
                  {s.emojis.map((emoji, i) => (
                    <button
                      key={`${emoji}-${i}`}
                      type="button"
                      onMouseDown={keepFocus}
                      onClick={() => pick(emoji)}
                      className="flex h-8 items-center justify-center rounded text-xl hover:bg-gray-100 dark:hover:bg-gray-700"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>

          <div className="flex items-center justify-around border-t px-1 py-1 dark:border-gray-700">
            {sections.map((s) => (
              <button
                key={s.id}
                type="button"
                onMouseDown={keepFocus}
                onClick={() => goTo(s.id)}
                aria-label={s.title}
                title={s.title}
                className={`flex h-7 w-7 items-center justify-center rounded text-base ${
                  activeId === s.id
                    ? "bg-blue-100 dark:bg-blue-900/40"
                    : "opacity-60 hover:opacity-100"
                }`}
              >
                {s.id === "recent" ? <Clock size={16} /> : s.icon}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
