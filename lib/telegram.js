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

/** Foydalanuvchiga bot orqali xabar yuboradi. true/false qaytaradi. */
async function sendMessage(chatId, text, extra = {}) {
  const token = getToken();
  if (!token || !chatId) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        ...extra
      })
    });
    const j = await r.json();
    if (!j.ok) console.error("sendMessage xatosi:", j.description);
    return !!j.ok;
  } catch (e) {
    console.error("sendMessage xatosi:", e.message);
    return false;
  }
}

module.exports = {
  verifyTelegramResult,
  getBotInfo,
  escapeHtml,
  formatMoney,
  sendMessage
};
