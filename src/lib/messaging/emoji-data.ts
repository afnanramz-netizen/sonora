/**
 * The emoji in the picker. A fixed, hand-picked set (no outside library, nothing downloaded): each
 * entry is the emoji, then words people might search for. Only single emoji (no joined or
 * skin-tone variants), so they look the same everywhere and are easy to type and search.
 */
export interface EmojiEntry {
  readonly emoji: string;
  readonly name: string;
}

export interface EmojiCategory {
  readonly id: string;
  readonly label: string;
  /** The emoji shown on the category's tab. */
  readonly icon: string;
  readonly emoji: readonly EmojiEntry[];
}

const make = (lines: readonly string[]): EmojiEntry[] =>
  lines.map((line) => {
    const at = line.indexOf(" ");
    return { emoji: line.slice(0, at), name: line.slice(at + 1) };
  });

export const EMOJI_CATEGORIES: readonly EmojiCategory[] = [
  {
    id: "smileys",
    label: "Smileys",
    icon: "😀",
    emoji: make([
      "😀 grinning happy smile", "😃 smile big eyes happy", "😄 grin happy laugh", "😁 beaming grin", "😆 laughing squint", "😅 sweat smile relief",
      "🤣 rolling laughing lol rofl", "😂 tears of joy laugh crying", "🙂 slight smile", "🙃 upside down silly", "😉 wink", "😊 blush happy smile",
      "😇 angel halo innocent", "🥰 love hearts adore", "😍 heart eyes love", "🤩 star struck wow", "😘 kiss blow", "😗 kiss", "😚 kiss closed eyes",
      "😋 yum tasty delicious", "😛 tongue", "😜 wink tongue crazy", "🤪 zany goofy crazy", "😝 squint tongue", "🤑 money face rich", "🤗 hug hugging",
      "🤭 giggle oops hand over mouth", "🤫 shush quiet secret", "🤔 thinking hmm", "🤐 zipper mouth", "🤨 raised eyebrow suspicious", "😐 neutral",
      "😑 expressionless", "😶 no mouth silent", "😏 smirk", "😒 unamused", "🙄 eye roll", "😬 grimace awkward", "😌 relieved calm", "😔 pensive sad",
      "😪 sleepy tired", "🤤 drool", "😴 sleeping zzz", "😷 mask sick", "🤒 thermometer sick", "🤕 bandage hurt", "🤢 nauseated sick", "🤮 vomit",
      "🥵 hot", "🥶 cold freezing", "🥴 woozy drunk dizzy", "😵 dizzy knocked out", "🤯 mind blown exploding head", "🤠 cowboy", "🥳 party celebrate birthday",
      "😎 cool sunglasses", "🤓 nerd glasses", "🧐 monocle curious", "😕 confused", "😟 worried", "🙁 frown", "😮 surprised open mouth", "😯 hushed",
      "😲 astonished", "😳 flushed embarrassed", "🥺 pleading puppy eyes", "😦 frowning open mouth", "😧 anguished", "😨 fearful scared", "😰 anxious sweat",
      "😥 sad relieved", "😢 crying sad tear", "😭 loudly crying sobbing", "😱 scream shocked", "😖 confounded", "😣 persevering", "😞 disappointed",
      "😓 downcast sweat", "😩 weary tired", "😫 tired", "🥱 yawn", "😤 triumph steam angry", "😡 angry red mad", "😠 angry", "🤬 cursing swearing", "😈 devil smile",
      "👿 angry devil", "💀 skull dead", "☠️ skull crossbones", "💩 poop", "🤡 clown", "👻 ghost", "👽 alien", "🤖 robot", "😺 cat smile", "😸 cat grin", "😹 cat joy",
      "😻 cat heart eyes", "🙈 see no evil monkey", "🙉 hear no evil monkey", "🙊 speak no evil monkey",
    ]),
  },
  {
    id: "gestures",
    label: "Hands",
    icon: "👍",
    emoji: make([
      "👍 thumbs up yes good like", "👎 thumbs down no bad dislike", "👌 ok perfect", "✌️ peace victory", "🤞 fingers crossed luck", "🤟 love you gesture", "🤘 rock on metal",
      "🤙 call me shaka", "👈 point left", "👉 point right", "👆 point up", "👇 point down", "☝️ index up", "✋ raised hand stop", "🤚 raised back of hand",
      "🖐️ hand fingers splayed", "👋 wave hello bye", "🤝 handshake deal", "🙏 pray thanks please folded hands", "👏 clap applause bravo", "🙌 raised hands celebrate hooray",
      "👐 open hands", "🤲 palms up", "💪 muscle strong flex", "✍️ writing", "💅 nail polish", "🤳 selfie", "👀 eyes look", "👁️ eye", "👂 ear listen", "👃 nose",
      "👄 mouth lips", "🧠 brain", "🦷 tooth", "👅 tongue", "🫶 heart hands love", "🫡 salute", "🫠 melting face",
    ]),
  },
  {
    id: "hearts",
    label: "Hearts",
    icon: "❤️",
    emoji: make([
      "❤️ red heart love", "🧡 orange heart", "💛 yellow heart", "💚 green heart", "💙 blue heart", "💜 purple heart", "🖤 black heart", "🤍 white heart", "🤎 brown heart",
      "💔 broken heart", "❣️ heart exclamation", "💕 two hearts", "💞 revolving hearts", "💓 beating heart", "💗 growing heart", "💖 sparkling heart", "💘 heart arrow cupid",
      "💝 heart ribbon gift", "💟 heart decoration", "✨ sparkles shine", "⭐ star", "🌟 glowing star", "💫 dizzy star", "💥 boom collision", "💢 anger", "💦 sweat drops water",
      "💨 dash wind", "💤 sleep zzz", "🔥 fire hot lit", "🎉 party popper celebrate tada", "🎊 confetti ball", "💯 hundred perfect", "✅ check done yes", "❌ cross no wrong",
      "❓ question", "❗ exclamation", "⚡ lightning bolt energy", "🆗 ok button", "🆒 cool button", "🆕 new", "🔝 top", "💬 speech bubble chat", "💭 thought bubble",
    ]),
  },
  {
    id: "nature",
    label: "Nature",
    icon: "🐶",
    emoji: make([
      "🐶 dog puppy", "🐱 cat kitten", "🐭 mouse", "🐹 hamster", "🐰 rabbit bunny", "🦊 fox", "🐻 bear", "🐼 panda", "🐨 koala", "🐯 tiger", "🦁 lion", "🐮 cow", "🐷 pig",
      "🐸 frog", "🐵 monkey", "🐔 chicken", "🐧 penguin", "🐦 bird", "🦆 duck", "🦉 owl", "🦄 unicorn", "🐝 bee", "🦋 butterfly", "🐌 snail", "🐞 ladybug", "🐢 turtle",
      "🐍 snake", "🦖 dinosaur trex", "🐙 octopus", "🐠 fish tropical", "🐬 dolphin", "🐳 whale", "🦈 shark", "🌸 cherry blossom flower", "🌹 rose", "🌻 sunflower",
      "🌷 tulip", "🌱 seedling plant", "🌴 palm tree", "🌵 cactus", "🍀 four leaf clover luck", "🍁 maple leaf autumn", "🌈 rainbow", "☀️ sun", "🌙 moon night", "⭐ star night",
      "☁️ cloud", "🌧️ rain", "⛈️ storm thunder", "❄️ snow snowflake", "🌊 wave ocean", "🌍 earth world", "🌋 volcano",
    ]),
  },
  {
    id: "food",
    label: "Food",
    icon: "🍕",
    emoji: make([
      "🍎 apple red", "🍊 orange tangerine", "🍋 lemon", "🍌 banana", "🍉 watermelon", "🍇 grapes", "🍓 strawberry", "🍒 cherries", "🍑 peach", "🥭 mango", "🍍 pineapple",
      "🥑 avocado", "🍅 tomato", "🥕 carrot", "🌽 corn", "🥔 potato", "🍞 bread", "🥐 croissant", "🧀 cheese", "🍳 egg fried cooking", "🥞 pancakes", "🍔 burger hamburger",
      "🍟 fries", "🍕 pizza", "🌭 hot dog", "🌮 taco", "🌯 burrito", "🍝 spaghetti pasta", "🍜 ramen noodles", "🍣 sushi", "🍤 shrimp", "🍦 ice cream", "🍩 donut",
      "🍪 cookie", "🎂 birthday cake", "🍰 cake slice", "🍫 chocolate", "🍬 candy", "🍿 popcorn", "☕ coffee tea hot drink", "🍵 green tea", "🥤 soda cup", "🍺 beer",
      "🍻 cheers beers", "🥂 clinking glasses toast champagne", "🍷 wine", "🍹 tropical drink cocktail",
    ]),
  },
  {
    id: "activities",
    label: "Music & play",
    icon: "🎵",
    emoji: make([
      "🎵 music note song", "🎶 music notes song", "🎤 microphone sing karaoke", "🎧 headphones listen", "🎸 guitar", "🎹 piano keyboard", "🥁 drum", "🎺 trumpet", "🎷 saxophone",
      "🎻 violin", "🪕 banjo", "📻 radio", "🎼 score music", "🔊 loud speaker volume", "🔉 speaker", "🔈 speaker low", "🔇 muted", "🎬 clapper film movie", "🎮 video game controller",
      "🕹️ joystick", "🎲 dice game", "♟️ chess", "🎯 target bullseye", "🎳 bowling", "⚽ soccer football", "🏀 basketball", "🏈 american football", "⚾ baseball", "🎾 tennis",
      "🏐 volleyball", "🏓 ping pong", "🥊 boxing glove", "🏆 trophy winner", "🥇 gold medal first", "🥈 silver medal", "🥉 bronze medal", "🎨 art palette paint", "🎭 theater masks",
      "🪩 disco ball mirror", "🕺 dancing man", "💃 dancing woman", "🎈 balloon", "🎁 gift present", "🎀 ribbon", "🧩 puzzle",
    ]),
  },
  {
    id: "travel",
    label: "Places",
    icon: "🚗",
    emoji: make([
      "🚗 car", "🚕 taxi", "🚌 bus", "🏎️ race car fast", "🚓 police car", "🚑 ambulance", "🚒 fire truck", "🚲 bike bicycle", "🛵 scooter", "🏍️ motorcycle", "🚂 train", "🚆 train fast",
      "✈️ airplane flight", "🚀 rocket launch", "🛸 ufo", "🚁 helicopter", "⛵ sailboat", "🚢 ship", "⚓ anchor", "🏠 house home", "🏡 house garden", "🏢 office building",
      "🏫 school", "🏥 hospital", "🏖️ beach", "🏝️ island", "⛰️ mountain", "🏕️ camping", "🗽 statue of liberty", "🗼 tower", "🎡 ferris wheel", "🎢 roller coaster", "🌃 night city",
      "🌅 sunrise", "🌇 sunset", "🗺️ map", "🧭 compass", "⛽ fuel", "🚦 traffic light",
    ]),
  },
  {
    id: "objects",
    label: "Things",
    icon: "💡",
    emoji: make([
      "⌚ watch", "📱 phone mobile", "💻 laptop computer", "⌨️ keyboard", "🖥️ desktop computer", "🖨️ printer", "📷 camera", "📹 video camera", "📺 television tv", "🔋 battery",
      "🔌 plug", "💡 idea light bulb", "🔦 flashlight", "🕯️ candle", "📚 books", "📖 open book", "📝 memo note write", "✏️ pencil", "🖊️ pen", "📎 paperclip", "📌 pin pushpin",
      "✂️ scissors", "🔒 lock", "🔓 unlock", "🔑 key", "🔨 hammer", "🛠️ tools", "⚙️ gear settings", "🧲 magnet", "💣 bomb", "🔔 bell notification", "🔕 bell off muted",
      "📣 megaphone", "📢 loudspeaker announce", "💰 money bag", "💵 dollar cash", "💳 credit card", "🎟️ ticket", "🧸 teddy bear", "🛒 shopping cart", "⏰ alarm clock", "⏳ hourglass",
      "📅 calendar", "📍 location pin", "🔍 magnifier search", "🏷️ label tag", "🧳 luggage", "☂️ umbrella", "👑 crown", "💎 gem diamond", "👟 sneaker shoe", "🧢 cap hat", "👕 t-shirt",
      "🕶️ sunglasses",
    ]),
  },
];

/** Every emoji of every category, in order, without repeats. */
export const ALL_EMOJI: readonly EmojiEntry[] = (() => {
  const seen = new Set<string>();
  const all: EmojiEntry[] = [];
  for (const category of EMOJI_CATEGORIES) {
    for (const entry of category.emoji) {
      if (seen.has(entry.emoji)) continue;
      seen.add(entry.emoji);
      all.push(entry);
    }
  }
  return all;
})();

/** The emoji whose name contains every word typed (so "heart eyes" finds 😍), best matches first. */
export function searchEmoji(query: string, limit = 80): EmojiEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const scored: { entry: EmojiEntry; score: number }[] = [];
  for (const entry of ALL_EMOJI) {
    const name = entry.name.toLowerCase();
    const tokens = name.split(/\s+/);
    if (!words.every((word) => name.includes(word))) continue;
    // Words that start a name word rank above words found in the middle of one.
    const score = words.reduce((total, word) => total + (tokens.some((token) => token.startsWith(word)) ? 0 : 1), 0);
    scored.push({ entry, score });
  }
  return scored.sort((a, b) => a.score - b.score).slice(0, limit).map((item) => item.entry);
}

/** A "recently used" row: the newest first, no repeats, at most `max`. */
export function addRecentEmoji(recent: readonly string[], emoji: string, max = 24): string[] {
  return [emoji, ...recent.filter((item) => item !== emoji)].slice(0, max);
}

/** Puts `emoji` into `text` at the caret (or over the selection) and says where the caret goes. */
export function insertAtCaret(text: string, start: number, end: number, emoji: string): { text: string; caret: number } {
  const from = Math.max(0, Math.min(start, text.length));
  const to = Math.max(from, Math.min(end, text.length));
  return { text: `${text.slice(0, from)}${emoji}${text.slice(to)}`, caret: from + emoji.length };
}
