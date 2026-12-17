const crypto = require("crypto");

function getBotToken() {
  return (process.env.TELEGRAM_BOT_TOKEN || "").trim();
}

// initData'ni tekshiradi va { user, error } qaytaradi.
// error — faqat debug uchun qisqa sabab (maxfiy ma'lumot emas).
function verifyTelegramResult(initData) {
  if (!initData) {
    console.warn("[telegram] initData bo‘sh keldi");
    return { user: null, error: "initData bo‘sh" };
  }

  const botToken = getBotToken();
  if (!botToken) {
    console.warn("[telegram] TELEGRAM_BOT_TOKEN sozlanmagan");
    return { user: null, error: "TELEGRAM_BOT_TOKEN sozlanmagan" };
  }

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) {
    console.warn("[telegram] initData ichida hash yo‘q");
    return { user: null, error: "hash yo‘q" };
  }

  const authDate = Number(params.get("auth_date"));
  if (!authDate || Date.now() / 1000 - authDate > 86400) {
    console.warn("[telegram] auth_date eskirgan:", authDate);
    return { user: null, error: "auth_date eskirgan" };
  }

  const dataCheckString = [...params.entries()]
    .filter(([key]) => key !== "hash" && key !== "signature")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();

  const calculatedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  if (hash.length !== calculatedHash.length) {
    console.warn("[telegram] hash uzunligi mos emas");
    return { user: null, error: "hash uzunligi mos emas" };
  }

  if (!crypto.timingSafeEqual(
    Buffer.from(hash, "hex"),
    Buffer.from(calculatedHash, "hex")
  )) {
    console.warn("[telegram] hash mos emas: bot token boshqa botga tegishli yoki initData boshqa botdan olingan");
    return { user: null, error: "hash mos emas (token boshqa botnikimi?)" };
  }

  try {
    return { user: JSON.parse(params.get("user") || "{}"), error: null };
  } catch {
    console.warn("[telegram] user JSON noto‘g‘ri");
    return { user: null, error: "user JSON noto‘g‘ri" };
  }
}

function verifyTelegram(initData) {
  return verifyTelegramResult(initData).user;
}

// Serverdagi token qaysi botga tegishli ekanini tekshiradi (debug uchun)
async function getBotInfo() {
  const token = getBotToken();
  if (!token) return null;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getMe`);
    const data = await res.json();
    if (data?.ok && data.result) {
      return { id: data.result.id, username: data.result.username };
    }
  } catch (e) {
    console.error("getMe xatosi:", e.message);
  }
  return null;
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  }[c]));
}

function formatMoney(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

async function sendMessage(chatId, text) {
  const token = getBotToken();
  if (!token || !chatId) return false;

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML"
      })
    });
    return res.ok;
  } catch (e) {
    console.error("Telegram sendMessage xatosi:", e.message);
    return false;
  }
}

module.exports = { verifyTelegram, verifyTelegramResult, getBotInfo, escapeHtml, formatMoney, sendMessage };
