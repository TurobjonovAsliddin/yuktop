
const crypto = require("crypto");

function verifyTelegram(initData) {
  if (!initData) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;

  const authDate = Number(params.get("auth_date"));
  if (!authDate || Date.now() / 1000 - authDate > 86400) return null;

  const dataCheckString = [...params.entries()]
    .filter(([key]) => key !== "hash" && key !== "signature")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(process.env.TELEGRAM_BOT_TOKEN)
    .digest();

  const calculatedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  if (hash.length !== calculatedHash.length) return null;

  if (!crypto.timingSafeEqual(
    Buffer.from(hash, "hex"),
    Buffer.from(calculatedHash, "hex")
  )) return null;

  try {
    return JSON.parse(params.get("user") || "{}");
  } catch {
    return null;
  }
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json");

  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const user = verifyTelegram(req.headers["x-telegram-init-data"]);

  if (!user?.id) {
    return res.status(401).json({
      error: "Telegram foydalanuvchisi tekshirilmadi"
    });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey || !process.env.TELEGRAM_BOT_TOKEN) {
    return res.status(500).json({
      error: "Server sozlamalari to‘liq emas"
    });
  }

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json"
  };

  try {
    if (req.method === "GET") {
      const response = await fetch(
        `${supabaseUrl}/rest/v1/loads?select=*&order=created_at.desc`,
        { headers }
      );

      const data = await response.json();

      if (!response.ok) {
        return res.status(500).json({ error: data.message || "Bazadan o‘qishda xato" });
      }

      return res.status(200).json({ success: true, loads: data });
    }

    const body = typeof req.body === "string"
      ? JSON.parse(req.body)
      : req.body || {};

    if (!body.from_city || !body.to_city || !body.cargo_name) {
      return res.status(400).json({
        error: "Qayerdan, qayerga va yuk nomini kiriting"
      });
    }

    const newLoad = {
      owner_id: String(user.id),
      from_city: String(body.from_city),
      to_city: String(body.to_city),
      cargo_name: String(body.cargo_name),
      vehicle_type: body.vehicle_type || null,
      phone: String(body.phone || ""),
      description: body.description || null,
      status: "open"
    };

    if (body.cargo_weight !== undefined && body.cargo_weight !== "") {
      newLoad.cargo_weight = Number(body.cargo_weight);
    }

    if (body.cargo_volume !== undefined && body.cargo_volume !== "") {
      newLoad.cargo_volume = Number(body.cargo_volume);
    }

    if (body.price !== undefined && body.price !== "") {
      newLoad.price = Number(body.price);
    }

    if (body.negotiable !== undefined) {
      newLoad.negotiable = Boolean(body.negotiable);
    }

    const response = await fetch(
      `${supabaseUrl}/rest/v1/loads`,
      {
        method: "POST",
        headers: {
          ...headers,
          Prefer: "return=representation"
        },
        body: JSON.stringify(newLoad)
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(500).json({
        error: data.message || "E’lonni saqlashda xato"
      });
    }

    return res.status(201).json({
      success: true,
      load: data[0]
    });

  } catch (error) {
    return res.status(500).json({ error: "Serverda xatolik yuz berdi" });
  }
};

