const { verifyTelegramResult, getBotInfo, escapeHtml, formatMoney, sendMessage } = require("../lib/telegram");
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

function coord(v, min, max) {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

// "Farg‘ona, Oltiariq" ko'rinishida matn yasaydi (eski from_city/to_city bilan mos)
function composePlace(region, district, fallback) {
  if (!region) return fallback;
  return district ? `${region}, ${district}` : region;
}

function readLoadFields(b) {
  const negotiable = b.negotiable === true || b.negotiable === "true";
  const rawPrice = b.price === undefined || b.price === null || b.price === ""
    ? null
    : Number(b.price);
  const price = negotiable ? null : rawPrice;

  const from_region = clean(b.from_region, 60) || null;
  const from_district = clean(b.from_district, 60) || null;
  const to_region = clean(b.to_region, 60) || null;
  const to_district = clean(b.to_district, 60) || null;

  // Lokatsiya: ikkala koordinata ham bo'lsagina saqlanadi
  let pickup_lat = coord(b.pickup_lat, -90, 90);
  let pickup_lng = coord(b.pickup_lng, -180, 180);
  if (pickup_lat === null || pickup_lng === null) {
    pickup_lat = null;
    pickup_lng = null;
  }

  return {
    from_region,
    from_district,
    to_region,
    to_district,
    from_city: composePlace(from_region, from_district, clean(b.from_city, 80)),
    to_city: composePlace(to_region, to_district, clean(b.to_city, 80)),
    cargo_name: clean(b.cargo_name, 120),
    vehicle_type: clean(b.vehicle_type, 40) || "Gazel",
    load_date: clean(b.load_date, 10),
    phone: clean(b.phone, 40),
    cargo_weight: clean(b.cargo_weight, 40) || null,
    cargo_volume: clean(b.cargo_volume, 40) || null,
    description: clean(b.description, 1000) || null,
    pickup_lat,
    pickup_lng,
    negotiable,
    price
  };
}

const MAX_LOADS_PER_DAY = 5;   // bir kunda nechta e'lon berish mumkin
const MAX_OPEN_LOADS = 10;     // bir vaqtda nechta ochiq e'lon bo'lishi mumkin

// Yuklash sanasi o'tib ketgan ochiq e'lonlarni avtomatik yopadi (Toshkent vaqti, UTC+5)
let lastExpireRun = 0;
async function closeExpiredLoads() {
  const now = Date.now();
  if (now - lastExpireRun < 10 * 60 * 1000) return;
  lastExpireRun = now;
  const today = new Date(now + 5 * 3600 * 1000).toISOString().slice(0, 10);
  try {
    await db(`loads?status=eq.open&load_date=lt.${today}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "cancelled", updated_at: new Date().toISOString() })
    });
  } catch (e) {
    console.error("Eski e’lonlarni yopishda xato:", e.message);
  }
}

function validateLoadFields(f) {
  if (!f.from_city || !f.to_city || !f.cargo_name) {
    return "Qayerdan, qayerga va yuk nomini kiriting";
  }
  if (!f.phone) return "Telefon raqamni kiriting";
  const phoneDigits = f.phone.replace(/\D/g, "");
  if (phoneDigits.length < 9 || phoneDigits.length > 15) {
    return "Telefon raqamni to‘g‘ri kiriting";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.load_date)) return "Yuklash sanasini tanlang";
  if (!f.negotiable && (!Number.isFinite(f.price) || f.price <= 0)) {
    return "Narxni to‘g‘ri kiriting";
  }
  if (f.price !== null) f.price = Math.round(f.price);
  return null;
}

// Yangi e'lonni Telegram kanalga joylaydi (CHANNEL_ID o'rnatilgan bo'lsa)
async function postToChannel(load) {
  const channel = (process.env.CHANNEL_ID || "").trim();
  if (!channel) return;

  let bot = (process.env.BOT_USERNAME || "").trim().replace(/^@/, "");
  if (!bot) {
    const info = await getBotInfo();
    bot = info && info.username;
  }

  const weight = load.cargo_weight || load.cargo_volume || "";
  const price = load.negotiable || !load.price
    ? "Kelishiladi"
    : `${formatMoney(load.price)} so‘m`;

  const text =
    "🚚 <b>Yangi yuk</b>\n" +
    `📍 ${escapeHtml(load.from_city)} → ${escapeHtml(load.to_city)}\n` +
    `📦 ${escapeHtml(load.cargo_name)}${weight ? " · " + escapeHtml(weight) : ""}\n` +
    `🚛 ${escapeHtml(load.vehicle_type)}\n` +
    `📅 ${escapeHtml(load.load_date)}\n` +
    `💰 ${escapeHtml(price)}`;

  const extra = bot
    ? { reply_markup: { inline_keyboard: [[{ text: "📨 Taklif berish", url: `https://t.me/${bot}?start=load_${load.id}` }]] } }
    : {};

  await sendMessage(channel, text, extra);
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
      await closeExpiredLoads();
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
          loads: rows.map(r => ({ ...r, has_location: r.pickup_lat != null, mine: true }))
        });
      }

      let query = "loads?status=eq.open&select=*&order=created_at.desc&limit=200";

      // Filtrlar: ?from_region=...&from_district=...&to_region=...&to_district=...
      const filters = ["from_region", "from_district", "to_region", "to_district"];
      for (const key of filters) {
        const val = clean(req.query?.[key], 60);
        if (val) query += `&${key}=eq.${encodeURIComponent(val)}`;
      }

      const rows = await db(query);

      // Telefon va aniq lokatsiya boshqa foydalanuvchilarga ko'rsatilmaydi
      const loads = rows.map(r => {
        const { phone, pickup_lat, pickup_lng, ...rest } = r;
        return {
          ...rest,
          has_location: pickup_lat != null && pickup_lng != null,
          mine: !!(profile && r.owner_id === profile.id)
        };
      });

      return res.status(200).json({ success: true, loads });
    }

    if (req.method === "POST") {
      const fields = readLoadFields(parseBody(req));
      const error = validateLoadFields(fields);
      if (error) return res.status(400).json({ error });

      const profile = await getOrCreateProfile(user);
      if (!profile) {
        return res.status(500).json({ error: "Profil yaratilmadi" });
      }

      // Spamdan himoya: kunlik va ochiq e'lonlar soni chegarasi
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const recent = await db(
        `loads?owner_id=eq.${profile.id}&created_at=gte.${encodeURIComponent(since)}&select=id&limit=50`
      );
      if ((recent || []).length >= MAX_LOADS_PER_DAY) {
        return res.status(429).json({
          error: `Bir kunda ${MAX_LOADS_PER_DAY} tadan ortiq e’lon berib bo‘lmaydi. Ertaga urinib ko‘ring`
        });
      }
      const openRows = await db(
        `loads?owner_id=eq.${profile.id}&status=eq.open&select=id&limit=50`
      );
      if ((openRows || []).length >= MAX_OPEN_LOADS) {
        return res.status(429).json({
          error: `Bir vaqtda ${MAX_OPEN_LOADS} tadan ortiq ochiq e’lon bo‘lishi mumkin emas. Eskilarini yoping`
        });
      }

      const rows = await db("loads", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          owner_id: profile.id,
          ...fields,
          status: "open"
        })
      });

      // Profilda telefon bo'lmasa, keyingi e'lonlar uchun saqlab qo'yamiz
      if (!profile.phone && fields.phone) {
        try {
          await db(`profiles?id=eq.${profile.id}`, {
            method: "PATCH",
            body: JSON.stringify({ phone: fields.phone })
          });
        } catch (e) {}
      }

      try {
        await postToChannel(rows[0]);
      } catch (e) {
        console.error("Kanalga yuborishda xato:", e.message);
      }

      return res.status(201).json({
        success: true,
        load: { ...rows[0], has_location: rows[0].pickup_lat != null, mine: true }
      });
    }

    // PATCH: tahrirlash yoki yopish
    const body = parseBody(req);
    const id = clean(body.id, 64);
    if (!UUID_RE.test(id)) {
      return res.status(400).json({ error: "E’lon ID noto‘g‘ri" });
    }

    const existingRows = await db(`loads?id=eq.${id}&select=*&limit=1`);
    const load = existingRows && existingRows[0];
    if (!load) {
      return res.status(404).json({ error: "E’lon topilmadi" });
    }

    const profile = await getOrCreateProfile(user);
    if (!profile || load.owner_id !== profile.id) {
      return res.status(403).json({ error: "Bu e’lon sizga tegishli emas" });
    }

    let update;

    if (body.action === "close") {
      if (!["open", "in_progress"].includes(load.status)) {
        return res.status(400).json({ error: "Bu e’lon allaqachon yopilgan" });
      }
      update = {
        status: "cancelled",
        updated_at: new Date().toISOString()
      };
    } else {
      if (load.status !== "open") {
        return res.status(400).json({ error: "Faqat ochiq e’lonni tahrirlash mumkin" });
      }
      const fields = readLoadFields(body);
      const error = validateLoadFields(fields);
      if (error) return res.status(400).json({ error });
      update = {
        ...fields,
        updated_at: new Date().toISOString()
      };
    }

    const rows = await db(`loads?id=eq.${id}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(update)
    });

    return res.status(200).json({
      success: true,
      load: { ...rows[0], has_location: rows[0].pickup_lat != null, mine: true }
    });

  } catch (error) {
    console.error("loads API xatosi:", error.message);
    return res.status(error.status && error.status < 500 ? error.status : 500).json({
      error: error.status && error.status < 500
        ? error.message
        : "Serverda xatolik yuz berdi"
    });
  }
};
