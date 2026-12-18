const crypto = require("crypto");

function getToken() {
  return (process.env.TELEGRAM_BOT_TOKEN || "").trim();
}

/**
 * Telegram Mini App initData ni tekshiradi.
 * Qaytaradi: { user } yoki { error }
 * MUHIM: faqat "hash" olib tashlanadi, "signature" data-check-string ichida QOLADI.
 */
function verifyTelegramResult(initData) {
  const token = getToken();
  if (!token) return { error: "token yo'q" };
  if (!initData || typeof initData !== "string") {
    return { error: "initData bo'sh" };
  }

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return { error: "hash yo'q" };
  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secret = crypto
    .createHmac("sha256", "WebAppData")
    .update(token)
    .digest();

  const calc = crypto
    .createHmac("sha256", secret)
    .update(dataCheckString)
    .digest("hex");

  const a = Buffer.from(calc, "hex");
  const b = Buffer.from(String(hash), "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { error: "hash mos emas" };
  }

  const authDate = Number(params.get("auth_date") || 0);
  if (!authDate || Date.now() / 1000 - authDate > 7 * 24 * 3600) {
    return { error: "initData eskirgan" };
  }

  try {
    const user = JSON.parse(params.get("user") || "null");
    if (!user || !user.id) return { error: "user topilmadi" };
    return { user };
  } catch {
    return { error: "user o'qilmadi" };
  }
}

/** Token qaysi botniki ekanini aniqlaydi (diagnostika uchun). */
async function getBotInfo() {
  const token = getToken();
  if (!token) return null;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/getMe`);
    const j = await r.json();
    return j && j.ok ? j.result : null;
  } catch {
    return null;
  }
}

function escapeHtml(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatMoney(v) {
  const n = Math.round(Number(v) || 0);
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

async function tgCall(method, payload) {
  const token = getToken();
  if (!token) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const j = await r.json();
    if (!j.ok) console.error(`${method} xatosi:`, j.description);
    return !!j.ok;
  } catch (e) {
    console.error(`${method} xatosi:`, e.message);
    return false;
  }
}

/** Foydalanuvchiga bot orqali xabar yuboradi. true/false qaytaradi. */
async function sendMessage(chatId, text, extra = {}) {
  if (!chatId) return false;
  return tgCall("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...extra
  });
}

/** Xarita nuqtasini (lokatsiya) yuboradi. */
async function sendLocation(chatId, lat, lng) {
  if (!chatId) return false;
  const la = Number(lat);
  const lo = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return false;
  return tgCall("sendLocation", { chat_id: chatId, latitude: la, longitude: lo });
}

/** Inline tugma bosilganda Telegram'ga javob beradi. */
async function answerCallback(callbackId, text, alert = false) {
  return tgCall("answerCallbackQuery", {
    callback_query_id: callbackId,
    text: text ? String(text).slice(0, 190) : undefined,
    show_alert: !!alert
  });
}

/** Xabar ostidagi tugmalarni almashtiradi. */
async function editReplyMarkup(chatId, messageId, markup) {
  return tgCall("editMessageReplyMarkup", {
    chat_id: chatId,
    message_id: messageId,
    reply_markup: markup
  });
}

module.exports = {
  verifyTelegramResult,
  getBotInfo,
  escapeHtml,
  formatMoney,
  sendMessage,
  sendLocation,
  answerCallback,
  editReplyMarkup
};
