const { verifyTelegramResult } = require("../lib/telegram");
const { db, findProfile, getOrCreateProfile } = require("../lib/db");

const VEHICLES = ["Labo", "Gazel", "Isuzu", "Fura", "Sprinter", "Hyundai", "Xakozo"];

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

function publicProfile(p) {
  return {
    phone: p?.phone || "",
    vehicle_type: p?.vehicle_type || "",
    plate_number: p?.plate_number || ""
  };
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

  if (!["GET", "PATCH"].includes(req.method)) {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const auth = verifyTelegramResult(req.headers["x-telegram-init-data"]);
  const user = auth.user;
  if (!user?.id) {
    return res.status(401).json({
      error: "Telegram foydalanuvchisi tekshirilmadi" + (auth.error ? ` (${auth.error})` : "")
    });
  }

  try {
    if (req.method === "GET") {
      const profile = await findProfile(user);
      return res.status(200).json({ success: true, profile: publicProfile(profile) });
    }

    // PATCH: profilni saqlash
    const body = parseBody(req);
    const phone = clean(body.phone, 40);
    const vehicle = clean(body.vehicle_type, 40);
    const plate = clean(body.plate_number, 15).toUpperCase();

    if (phone) {
      const digits = phone.replace(/\D/g, "");
      if (digits.length < 9 || digits.length > 15) {
        return res.status(400).json({ error: "Telefon raqamni to‘g‘ri kiriting" });
      }
    }
    if (vehicle && !VEHICLES.includes(vehicle)) {
      return res.status(400).json({ error: "Mashina turi noto‘g‘ri" });
    }

    const profile = await getOrCreateProfile(user);
    if (!profile) {
      return res.status(500).json({ error: "Profil yaratilmadi" });
    }

    const rows = await db(`profiles?id=eq.${profile.id}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        phone: phone || null,
        vehicle_type: vehicle || null,
        plate_number: plate || null
      })
    });

    return res.status(200).json({
      success: true,
      profile: publicProfile(rows && rows[0])
    });
  } catch (error) {
    console.error("profile API xatosi:", error.message);
    return res.status(error.status && error.status < 500 ? error.status : 500).json({
      error: error.status && error.status < 500
        ? error.message
        : "Serverda xatolik yuz berdi"
    });
  }
};
