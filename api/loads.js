const { verifyTelegramResult, getBotInfo } = require("../lib/telegram");
const { db, findProfile, getOrCreateProfile, UUID_RE } = require("../lib/db");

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

function readLoadFields(b) {
  const negotiable = b.negotiable === true || b.negotiable === "true";
  const rawPrice = b.price === undefined || b.price === null || b.price === ""
    ? null
    : Number(b.price);
  const price = negotiable ? null : rawPrice;

  return {
    from_city: clean(b.from_city, 80),
    to_city: clean(b.to_city, 80),
    cargo_name: clean(b.cargo_name, 120),
    vehicle_type: clean(b.vehicle_type, 40) || "Gazel",
    load_date: clean(b.load_date, 10),
    phone: clean(b.phone, 40),
    cargo_weight: clean(b.cargo_weight, 40) || null,
    cargo_volume: clean(b.cargo_volume, 40) || null,
    description: clean(b.description, 1000) || null,
    negotiable,
    price
  };
}

function validateLoadFields(f) {
  if (!f.from_city || !f.to_city || !f.cargo_name) {
    return "Qayerdan, qayerga va yuk nomini kiriting";
  }
  if (!f.phone) return "Telefon raqamni kiriting";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.load_date)) return "Yuklash sanasini tanlang";
  if (!f.negotiable && (!Number.isFinite(f.price) || f.price <= 0)) {
    return "Narxni to‘g‘ri kiriting";
  }
  if (f.price !== null) f.price = Math.round(f.price);
  return null;
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json");

  if (!["GET", "POST", "PATCH"].includes(req.method)) {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!(process.env.TELEGRAM_BOT_TOKEN || "").trim()) {
    return res.status(500).json({
      error: "Server sozlamalari to‘liq emas: TELEGRAM_BOT_TOKEN yo‘q"
    });
  }

  const auth = verifyTelegramResult(req.headers["x-telegram-init-data"]);
  const user = auth.user;

  if (!user?.id) {
    let extra = auth.error || "";
    if (extra.includes("hash")) {
      const bot = await getBotInfo();
      extra += bot ? `; tokendagi bot: @${bot.username}` : "; token Telegram tomonidan rad etildi";
    }
    return res.status(401).json({
      error: "Telegram foydalanuvchisi tekshirilmadi" + (extra ? ` (${extra})` : "")
    });
  }

  try {
    if (req.method === "GET") {
      const scope = req.query?.scope;
      const profile = await findProfile(user);

      if (scope === "mine") {
        if (!profile) {
          return res.status(200).json({ success: true, loads: [] });
        }
        const rows = await db(
          `loads?owner_id=eq.${profile.id}&select=*&order=created_at.desc`
        );
        return res.status(200).json({
          success: true,
          loads: rows.map(r => ({ ...r, mine: true }))
        });
      }

      const rows = await db(
        "loads?status=eq.open&select=*&order=created_at.desc&limit=200"
      );

      // Telefon raqami boshqa f
