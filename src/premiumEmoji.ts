import type { Bot } from "grammy";
import type { MessageEntity } from "grammy/types";
import { repositories } from "./repositories";

type Icon = { emoji: string; id: string };
const emojiPattern = /(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)/gu;

export function animateText(text: string, entities: MessageEntity[], icons: Icon[]) {
  const added: MessageEntity[] = [];
  const boundaries = Array.from({ length: text.length + 1 }, (_, i) => i);
  let delta = 0;
  const result = text.replace(emojiPattern, (original: string, offset: number) => {
    if (entities.some(e => ["custom_emoji", "code", "pre", "text_link"].includes(e.type) && offset < e.offset + e.length && offset + original.length > e.offset)) return original;
    const icon = icons.find(i => i.emoji.replace(/\uFE0F/g, "") === original.replace(/\uFE0F/g, "")) || icons[0];
    added.push({ type: "custom_emoji", offset: offset + delta, length: icon.emoji.length, custom_emoji_id: icon.id });
    delta += icon.emoji.length - original.length;
    for (let i = offset + original.length; i <= text.length; i++) boundaries[i] = i + delta;
    return icon.emoji;
  });
  return { text: result, entities: [...entities.map(e => ({ ...e, offset: boundaries[e.offset], length: boundaries[e.offset + e.length] - boundaries[e.offset] })), ...added] };
}

export function animateHtml(text: string, icons: Icon[]): string {
  let protectedDepth = 0;
  return text.split(/(<[^>]*>)/g).map(part => {
    if (part.startsWith("<")) {
      if (/^<(?:code|pre|tg-emoji)\b/i.test(part)) protectedDepth++;
      if (/^<\/(?:code|pre|tg-emoji)>/i.test(part)) protectedDepth--;
      return part;
    }
    if (protectedDepth) return part;
    return part.replace(emojiPattern, original => {
      const icon = icons.find(i => i.emoji.replace(/\uFE0F/g, "") === original.replace(/\uFE0F/g, "")) || icons[0];
      return `<tg-emoji emoji-id="${icon.id}">${icon.emoji}</tg-emoji>`;
    });
  }).join("");
}

export function installPremiumEmoji<C extends import("grammy").Context>(bot: Bot<C>): void {
  bot.api.config.use(async (previous, method, payload, signal) => {
    if (!["sendMessage", "editMessageText", "sendPhoto", "sendDocument", "sendVideo", "sendAnimation", "sendAudio", "sendVoice", "editMessageCaption", "editMessageReplyMarkup"].includes(method)) return previous(method, payload, signal);
    const icons: Icon[] = JSON.parse(repositories.getSetting("premiumEmoji") || "[]");
    if (!icons.length) return previous(method, payload, signal);
    // Work on a copy: retries must never transform the original payload twice.
    const data = { ...payload } as Record<string, any>;
    if (data.reply_markup?.inline_keyboard) data.reply_markup = { ...data.reply_markup, inline_keyboard: data.reply_markup.inline_keyboard.map((row: any[]) => row.map(button => ({ ...button }))) };
    for (const [field, entityField] of [["text", "entities"], ["caption", "caption_entities"]]) {
      if (typeof data[field] !== "string") continue;
      if (data.parse_mode === "HTML") data[field] = animateHtml(data[field], icons);
      else if (!data.parse_mode) {
        const result = animateText(data[field], data[entityField] || [], icons);
        data[field] = result.text;
        data[entityField] = result.entities;
      }
    }
    for (const row of data.reply_markup?.inline_keyboard || []) {
      for (const button of row) {
        if (button.icon_custom_emoji_id) continue;
        const matches = [...String(button.text).matchAll(emojiPattern)];
        if (!matches.length) continue;
        const icon = icons.find(i => i.emoji.replace(/\uFE0F/g, "") === matches[0][0].replace(/\uFE0F/g, "")) || icons[0];
        button.icon_custom_emoji_id = icon.id;
        button.text = button.text.replace(emojiPattern, "").trim() || "Abrir";
      }
    }
    return previous(method, data as typeof payload, signal);
  });
}
