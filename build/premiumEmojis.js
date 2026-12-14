"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.premiumEmojiTransformer = void 0;
exports.premiumizeHtml = premiumizeHtml;
/**
 * IDs de emojis customizados públicos do Telegram. O caractere Unicode é usado
 * apenas como fallback exigido pelo Bot API; nos clientes compatíveis ele é
 * renderizado como o emoji customizado/premium correspondente.
 */
const PREMIUM_EMOJI_IDS = {
    "🧑‍💻": "5771887475421090729",
    "⬅️": "5875082500023258804",
    "🗑️": "5879896690210639947",
    "⏸️": "5877219383691972108",
    "⏳": "5451732530048802485",
    "⌛": "5258113901106580375",
    "⌨️": "5877396173135811032",
    "▶️": "5264919878082509254",
    "◀️": "5877629862306385808",
    "↩️": "5875082500023258804",
    "✍️": "5258331647358540449",
    "✅": "5776375003280838798",
    "✨": "5222108309795908493",
    "❌": "5778527486270770928",
    "⚠️": "5881702736843511327",
    "⚙️": "5877260593903177342",
    "⛔": "5275969776668134187",
    "🆔": "5472308992514464048",
    "🎭": "5891093751555694829",
    "🎯": "5350460637182993292",
    "🏆": "5409008750893734809",
    "👋": "5994750571041525522",
    "👍": "5992199545151295755",
    "👤": "5771887475421090729",
    "👥": "5915556996215476302",
    "💎": "5963312935148195483",
    "💬": "5886666250158870040",
    "💰": "5811989245761426317",
    "💲": "5811989245761426317",
    "💳": "5967548335542767952",
    "💵": "5967390100357648692",
    "💸": "5233326571099534068",
    "💹": "5877485980901971030",
    "💼": "5967389567781703494",
    "💾": "5884448719889240368",
    "📄": "5839323457015256759",
    "📊": "5877485980901971030",
    "📋": "5839323457015256759",
    "📚": "5260512129240276089",
    "📢": "5771695636411847302",
    "📣": "5260268501515377807",
    "📤": "5877540355187937244",
    "📥": "5877307202888273539",
    "📨": "5406631276042002796",
    "🔄": "5839200986022812209",
    "🔌": "5877465816030515018",
    "🔍": "5258274739041883702",
    "🔎": "5874960879434338403",
    "🔐": "5472308992514464048",
    "🔑": "6005570495603282482",
    "🔒": "5832546462478635761",
    "🔔": "5909201569898827582",
    "🔗": "5877465816030515018",
    "🔢": "5226513232549664618",
    "🚀": "5445284980978621387",
    "🚨": "5395695537687123235",
    "🛡️": "5926783847453692661",
    "🤖": "5931415565955503486",
    "🤝": "5357080225463149588",
    "🥇": "5961051261204696786",
    "🥈": "5447203607294265305",
    "🥉": "5453902265922376865",
    "🧮": "5472404950673791399",
    "🧹": "5845947563601041174",
    "🧾": "5839323457015256759",
    "🪪": "5936017305585586269",
};
const emojiTokens = Object.keys(PREMIUM_EMOJI_IDS).sort((a, b) => b.length - a.length);
const emojiPattern = new RegExp(emojiTokens.map(escapeRegExp).join("|"), "gu");
function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function premiumizeHtml(text) {
    // Preserve custom emoji supplied by admins, code and HTML attributes.
    return text.split(/(<tg-emoji\b[^>]*>[\s\S]*?<\/tg-emoji>|<pre\b[^>]*>[\s\S]*?<\/pre>|<code\b[^>]*>[\s\S]*?<\/code>|<[^>]+>)/gi)
        .map((part, index) => index % 2 ? part : part.replace(emojiPattern, (emoji) => `<tg-emoji emoji-id="${PREMIUM_EMOJI_IDS[emoji]}">${emoji}</tg-emoji>`))
        .join("");
}
function premiumizeInlineKeyboard(payload) {
    const rows = payload.reply_markup?.inline_keyboard;
    if (!Array.isArray(rows))
        return;
    for (const row of rows) {
        if (!Array.isArray(row))
            continue;
        for (const button of row) {
            if (!button || typeof button.text !== "string" || button.icon_custom_emoji_id)
                continue;
            const emoji = emojiTokens.find((candidate) => button.text.startsWith(candidate));
            if (!emoji)
                continue;
            button.text = button.text.slice(emoji.length).trimStart() || " ";
            button.icon_custom_emoji_id = PREMIUM_EMOJI_IDS[emoji];
        }
    }
}
/** Aplica emojis premium a todas as mensagens, legendas e teclados de saída. */
const premiumEmojiTransformer = async (prev, method, payload, signal) => {
    const mutablePayload = payload;
    if (mutablePayload.parse_mode === "HTML") {
        if (typeof mutablePayload.text === "string") {
            mutablePayload.text = premiumizeHtml(mutablePayload.text);
        }
        if (typeof mutablePayload.caption === "string") {
            mutablePayload.caption = premiumizeHtml(mutablePayload.caption);
        }
    }
    premiumizeInlineKeyboard(mutablePayload);
    return prev(method, payload, signal);
};
exports.premiumEmojiTransformer = premiumEmojiTransformer;
