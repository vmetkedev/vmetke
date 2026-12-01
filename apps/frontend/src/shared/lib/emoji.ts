export type EmojiCategory = {
  id: string;
  title: string;
  icon: string;
  emojis: string[];
};

// Только одиночные эмодзи (без ZWJ-последовательностей), разделитель — пробел
const list = (s: string) => s.split(" ");

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: "smileys",
    title: "Эмоции",
    icon: "😀",
    emojis: list(
      "😀 😃 😄 😁 😆 😅 😂 🤣 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🤧 🥵 🥶 🥴 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 ☹️ 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 ☠️ 💩 🤡 👹 👺 👻 👽 👾 🤖",
    ),
  },
  {
    id: "gestures",
    title: "Жесты и люди",
    icon: "👍",
    emojis: list(
      "👍 👎 👌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 👋 🤝 👏 🙌 👐 🤲 🙏 ✍️ 💪 🦾 🧠 👀 👁️ 👂 👃 👄 🦷 👶 🧒 👦 👧 🧑 👨 👩 🧓 👴 👵 🙍 🙎 🙅 🙆 💁 🙋 🙇 🤦 🤷 💃 🕺 🏃 🚶",
    ),
  },
  {
    id: "symbols",
    title: "Сердца и символы",
    icon: "❤️",
    emojis: list(
      "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💯 💢 💥 💫 💦 💤 ✨ ⭐ 🌟 🔥 ✅ ❌ ❓ ❗ ⚠️ ➕ ➖ ♻️ 🔞 🆗 🆒 🆕 🆓 ➡️ ⬅️ ⬆️ ⬇️",
    ),
  },
  {
    id: "nature",
    title: "Животные и природа",
    icon: "🐶",
    emojis: list(
      "🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🦇 🐺 🐗 🐴 🦄 🐝 🐛 🦋 🐌 🐞 🐜 🐢 🐍 🐙 🦀 🐠 🐟 🐬 🐳 🦈 🐊 🐘 🦒 🐈 🐕 🌵 🌲 🌳 🌴 🌱 🍀 🍁 🍄 🌹 🌻 🌼 🌸 🌞 🌝 🌈 ☁️ ⚡ ❄️ 🌊",
    ),
  },
  {
    id: "food",
    title: "Еда и напитки",
    icon: "🍎",
    emojis: list(
      "🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🍒 🍑 🍍 🥝 🍅 🥑 🍆 🥕 🌽 🥔 🍞 🧀 🥚 🍳 🥞 🥓 🍗 🍖 🌭 🍔 🍟 🍕 🥪 🌮 🌯 🍜 🍝 🍣 🍤 🍙 🍚 🍦 🍩 🍪 🎂 🍰 🍫 🍬 🍭 🍿 ☕ 🍵 🍺 🍻 🥂 🍷 🥃 🍸 🍹",
    ),
  },
  {
    id: "activities",
    title: "Активности",
    icon: "⚽",
    emojis: list(
      "⚽ 🏀 🏈 ⚾ 🎾 🏐 🏉 🎱 🏓 🏸 🥊 🎯 🎮 🎲 🎰 🎳 🎨 🎬 🎤 🎧 🎸 🎹 🥁 🏆 🥇 🥈 🥉 🎉 🎊 🎁 🎈",
    ),
  },
  {
    id: "travel",
    title: "Путешествия",
    icon: "🚗",
    emojis: list(
      "🚗 🚕 🚌 🚓 🚑 🚒 🚚 🚜 🏍️ 🚲 ✈️ 🚀 🚁 🚂 🚇 ⛵ 🚢 🏠 🏢 🏰 🗽 ⛰️ 🏖️ 🌍 🌙 ☀️",
    ),
  },
  {
    id: "objects",
    title: "Предметы",
    icon: "💡",
    emojis: list(
      "⌚ 📱 💻 ⌨️ 🖥️ 🖨️ 🖱️ 💾 📷 📹 📺 📻 ⏰ 🔋 💡 🔦 💰 💳 💎 🔧 🔨 🔑 🔒 🔓 📦 ✉️ 📧 📝 📚 📖 📌 📎 ✂️ 🗑️ 🔔 🔍 💊 🩹 🧲 🕯️ 🎓 👑 👓 🕶️ 👔 👕 👖 👟 👜 🎒 ☂️",
    ),
  },
];

const RECENT_KEY = "vmetke:recent-emoji";
const RECENT_MAX = 24;

export function loadRecentEmoji(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed
          .filter((x): x is string => typeof x === "string")
          .slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}

export function saveRecentEmoji(emoji: string): void {
  try {
    const next = [emoji, ...loadRecentEmoji().filter((e) => e !== emoji)].slice(
      0,
      RECENT_MAX,
    );
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // хранилище недоступно: недавние просто не запомнятся
  }
}
