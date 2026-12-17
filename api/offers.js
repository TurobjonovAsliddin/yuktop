const { verifyTelegram, escapeHtml, formatMoney, sendMessage } = require("../lib/telegram");
const { db, getOrCreateProfile, UUID_RE } = require("../lib/db");

function parseBody(req) {
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body || {};
}

function clean(v, max = 200) {
  return String(v ?? "").trim().slice(0, max);
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json");

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const user = verifyTelegram(req.headers["x-telegram-init-data"]);

  if (!user?.id) {
    return res.status(401).json({
      error: "Telegram foydalanuvchisi tekshirilmadi"
    });
  }

  try {
    const body = parseBody(req);
    const loadId = clean(body.load_id, 64);

    if (!UUID_RE.test(loadId)) {
      return res.status(400).json({ error: "E’lon tanlanmadi" });
    }

    const price = Number(body.price);
    if (!Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ error: "Taklif narxini to‘g‘ri kiriting" });
    }

    const message = clean(body.message, 500);

    const loadRows = await db(`loads?id=eq.${loadId}&select=*&limit=1`);
    const load = loadRows && loadRows[0];
    if (!load) {
      return res.status(404).json({ error: "E’lon topilmadi" });
    }
    if (load.status !== "open") {
      return res.status(400).json({ error: "Bu e’lon yopilgan" });
    }

    const profile = await getOrCreateProfile(user);
    if (!profile) {
      return res.status(500).json({ error: "Profil yaratilmadi" });
    }
    if (load.owner_id === profile.id) {
      return res.status(400).json({ error: "O‘z e’loningizga taklif bera olmaysiz" });
    }

    const rows = await db("offers?on_conflict=load_id,driver_id", {
      method: "POST",
      headers: {
        Prefer: "resolution=merge-duplicates,return=representation"
      },
      body: JSON.stringify({
        load_id: loadId,
        driver_id: profile.id,
        price: Math.round(price),
        message: message || null,
        status: "pending"
      })
    });

    // E'lon egasiga bot orqali xabar yuborish
    let notified = false;
    try {
      const ownerRows = await db(
        `profiles?id=eq.${load.owner_id}&select=telegram_id&limit=1`
      );
      const chatId = ownerRows?.[0]?.telegram_id;

      if (chatId) {
        const driverName = profile.full_name ||
          [user.first_name, user.last_name].filter(Boolean).join(" ") ||
          "Haydovchi";

        const text =
          "🚚 <b>Yangi taklif</b>\n" +
          `${escapeHtml(load.from_city)} → ${escapeHtml(load.to_city)}\n` +
          `Yuk: ${escapeHtml(load.cargo_name)}\n` +
          `Taklif narxi: ${formatMoney(price)} so‘m\n` +
          `Haydovchi: ${escapeHtml(driverName)}` +
          (message ? `\nIzoh: ${escapeHtml(message)}` : "") +
          "\n\nYukway.uz";

        notified = await sendMessage(chatId, text);
      }
    } catch (notifyError) {
      console.error("Bildirishnoma xatosi:", notifyError.message);
    }

    return res.status(201).json({
      success: true,
      offer: rows?.[0] || null,
      notified
    });

  } catch (error) {
    console.error("offers API xatosi:", error.message);
    return res.status(error.status && error.status < 500 ? error.status : 500).json({
      error: error.status && error.status < 500
        ? error.message
        : "Serverda xatolik yuz berdi"
    });
  }
};

