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

      // Telefon raqami boshqa foydalanuvchilarga ko'rsatilmaydi
      const loads = rows.map(r => {
        const { phone, ...rest } = r;
        return { ...rest, mine: !!(profile && r.owner_id === profile.id) };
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

      const rows = await db("loads", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          owner_id: profile.id,
          ...fields,
          status: "open"
        })
      });

      return res.status(201).json({
        success: true,
        load: { ...rows[0], mine: true }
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
      load: { ...rows[0], mine: true }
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
