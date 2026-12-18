const {
  verifyTelegramResult, getBotInfo, escapeHtml, formatMoney, sendMessage, sendLocation
} = require("../lib/telegram");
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

// Mini-app manzili (tugmalar shu manzilni ochadi)
function getAppUrl(req) {
  let u = (process.env.APP_URL || "").trim();
  if (!u && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    u = "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL;
  }
  if (!u && req && req.headers && req.headers.host) {
    u = "https://" + req.headers.host;
  }
  return u.replace(/\/+$/, "");
}

// Xabar ostidagi mini-app tugmasi
function appButton(req, label, query, topRows) {
  const base = getAppUrl(req);
  const rows = Array.isArray(topRows) ? [...topRows] : [];
  if (base) rows.push([{ text: label, web_app: { url: `${base}/?${query}` } }]);
  return rows.length ? { reply_markup: { inline_keyboard: rows } } : {};
}

async function notifyDriver(chatId, text, extra) {
  if (!chatId) return false;
  try {
    return await sendMessage(chatId, text, extra || {});
  } catch (e) {
    console.error("Bildirishnoma xatosi:", e.message);
    return false;
  }
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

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
    // ---------------- GET: takliflar ro'yxati ----------------
    if (req.method === "GET") {
      const scope = req.query?.scope;
      const loadId = clean(req.query?.load_id, 64);
      const profile = await findProfile(user);

      // Haydovchi o'z takliflarini ko'radi
      if (scope === "mine" || req.query?.mine === "1") {
        if (!profile) {
          return res.status(200).json({ success: true, offers: [] });
        }

        const rows = await db(
          `offers?driver_id=eq.${profile.id}&select=*&order=created_at.desc&limit=100`
        );

        if (!rows || !rows.length) {
          return res.status(200).json({ success: true, offers: [] });
        }

        const loadIds = [...new Set(rows.map(r => r.load_id))].filter(Boolean);
        const loads = loadIds.length
          ? await db(
              `loads?id=in.(${loadIds.join(",")})&select=id,from_city,to_city,cargo_name,load_date,status,phone,pickup_lat,pickup_lng`
            )
          : [];
        const loadMap = new Map((loads || []).map(l => [l.id, l]));

        const offers = rows.map(o => {
          const l = loadMap.get(o.load_id) || null;
          const accepted = o.status === "accepted";
          const hasPin = accepted && l && l.pickup_lat != null && l.pickup_lng != null;
          return {
            id: o.id,
            load_id: o.load_id,
            price: o.price,
            message: o.message,
            status: o.status,
            created_at: o.created_at,
            load: l
              ? {
                  id: l.id,
                  from_city: l.from_city,
                  to_city: l.to_city,
                  cargo_name: l.cargo_name,
                  load_date: l.load_date,
                  status: l.status
                }
              : null,
            // Telefon va yuklash joyi faqat taklif qabul qilingan bo'lsa ko'rinadi
            owner_phone: accepted && l ? l.phone || null : null,
            pickup: hasPin ? { lat: l.pickup_lat, lng: l.pickup_lng } : null
          };
        });

        return res.status(200).json({ success: true, offers });
      }

      // E'lon egasi o'z e'loniga kelgan takliflarni ko'radi
      if (!UUID_RE.test(loadId)) {
        return res.status(400).json({ error: "E’lon tanlanmadi" });
      }

      const loadRows = await db(`loads?id=eq.${loadId}&select=*&limit=1`);
      const load = loadRows && loadRows[0];
      if (!load) {
        return res.status(404).json({ error: "E’lon topilmadi" });
      }
      if (!profile || load.owner_id !== profile.id) {
        return res.status(403).json({ error: "Bu e’lon sizga tegishli emas" });
      }

      const rows = await db(
        `offers?load_id=eq.${loadId}&select=*&order=created_at.desc&limit=100`
      );

      if (!rows || !rows.length) {
        return res.status(200).json({ success: true, offers: [] });
      }

      const driverIds = [...new Set(rows.map(r => r.driver_id))].filter(Boolean);
      const profiles = driverIds.length
        ? await db(`profiles?id=in.(${driverIds.join(",")})&select=id,full_name,vehicle_type,plate_number,phone`)
        : [];
      const nameMap = new Map((profiles || []).map(p => [p.id, p.full_name]));
      const profMap = new Map((profiles || []).map(p => [p.id, p]));

      const offers = rows.map(o => ({
        id: o.id,
        load_id: o.load_id,
        driver_id: o.driver_id,
        driver_name: nameMap.get(o.driver_id) || "Haydovchi",
        vehicle_type: profMap.get(o.driver_id)?.vehicle_type || null,
        plate_number: profMap.get(o.driver_id)?.plate_number || null,
        // Haydovchi telefoni faqat taklif qabul qilingandan keyin ko'rinadi
        driver_phone: o.status === "accepted" ? (profMap.get(o.driver_id)?.phone || null) : null,
        price: o.price,
        message: o.message,
        status: o.status,
        created_at: o.created_at,
        driver_location:
          o.driver_lat != null && o.driver_lng != null
            ? { lat: o.driver_lat, lng: o.driver_lng }
            : null
      }));

      return res.status(200).json({ success: true, offers });
    }

    // ---------------- POST: yangi taklif ----------------
    if (req.method === "POST") {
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

      // Haydovchining joylashuvi (ixtiyoriy)
      let driverLat = coord(body.lat, -90, 90);
      let driverLng = coord(body.lng, -180, 180);
      if (driverLat === null || driverLng === null) {
        driverLat = null;
        driverLng = null;
      }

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

      // Spamdan himoya: bir kunda 30 tagacha taklif
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const recentOffers = await db(
        `offers?driver_id=eq.${profile.id}&created_at=gte.${encodeURIComponent(since)}&select=id&limit=100`
      );
      if ((recentOffers || []).length >= 30) {
        return res.status(429).json({ error: "Bir kunda 30 tadan ortiq taklif berib bo‘lmaydi" });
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
          driver_lat: driverLat,
          driver_lng: driverLng,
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
            (profile.vehicle_type
              ? `\nMashina: ${escapeHtml(profile.vehicle_type)}${profile.plate_number ? " · " + escapeHtml(profile.plate_number) : ""}`
              : "") +
            (message ? `\nIzoh: ${escapeHtml(message)}` : "") +
            (driverLat !== null ? "\n📍 Haydovchi joylashuvi pastda" : "") +
            "\n\nYukway.uz";

          // Webhook yoqilgan bo'lsa, Telegram'ning o'zida bir bosishda javob berish tugmalari
          const offerId = rows?.[0]?.id;
          const quick = (process.env.TELEGRAM_WEBHOOK_SECRET || "").trim() && offerId
            ? [[
                { text: "✅ Qabul qilish", callback_data: `oa:${offerId}` },
                { text: "❌ Rad etish", callback_data: `or:${offerId}` }
              ]]
            : [];
          notified = await sendMessage(
            chatId,
            text,
            appButton(req, "📋 Ko‘rish va javob berish", `offers=${loadId}`, quick)
          );
          if (notified && driverLat !== null) {
            await sendLocation(chatId, driverLat, driverLng);
          }
        }
      } catch (notifyError) {
        console.error("Bildirishnoma xatosi:", notifyError.message);
      }

      return res.status(201).json({
        success: true,
        offer: rows?.[0] || null,
        notified
      });
    }

    // ---------------- PATCH: qabul qilish yoki rad etish ----------------
    const body = parseBody(req);
    const id = clean(body.id, 64);
    const action = clean(body.action, 20);

    if (!UUID_RE.test(id) || !["accept", "reject"].includes(action)) {
      return res.status(400).json({ error: "So‘rov noto‘g‘ri" });
    }

    const offerRows = await db(`offers?id=eq.${id}&select=*&limit=1`);
    const offer = offerRows && offerRows[0];
    if (!offer) {
      return res.status(404).json({ error: "Taklif topilmadi" });
    }

    const loadRows = await db(`loads?id=eq.${offer.load_id}&select=*&limit=1`);
    const load = loadRows && loadRows[0];
    if (!load) {
      return res.status(404).json({ error: "E’lon topilmadi" });
    }

    const profile = await getOrCreateProfile(user);
    if (!profile || load.owner_id !== profile.id) {
      return res.status(403).json({ error: "Bu e’lon sizga tegishli emas" });
    }

    if (offer.status !== "pending") {
      return res.status(400).json({ error: "Bu taklif allaqachon ko‘rilgan" });
    }

    if (action === "reject") {
      const rows = await db(`offers?id=eq.${id}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "rejected" })
      });

      return res.status(200).json({ success: true, offer: rows?.[0] || null });
    }

    // accept
    if (load.status !== "open") {
      return res.status(400).json({ error: "Faqat ochiq e’longa taklifni qabul qilish mumkin" });
    }

    const rows = await db(`offers?id=eq.${id}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "accepted" })
    });

    // Qolgan kutilayotgan takliflarni rad etamiz
    await db(`offers?load_id=eq.${load.id}&id=neq.${id}&status=eq.pending`, {
      method: "PATCH",
      body: JSON.stringify({ status: "rejected" })
    });

    // E'lonni jarayondagi holatga o'tkazamiz
    await db(`loads?id=eq.${load.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        status: "in_progress",
        updated_at: new Date().toISOString()
      })
    });

    // Haydovchiga xabar: taklif qabul qilindi + telefon + yuklash joyi
    let notified = false;
    try {
      const driverRows = await db(
        `profiles?id=eq.${offer.driver_id}&select=telegram_id&limit=1`
      );
      const chatId = driverRows?.[0]?.telegram_id;
      if (chatId) {
        const hasPin = load.pickup_lat != null && load.pickup_lng != null;
        const text =
          "✅ <b>Taklifingiz qabul qilindi</b>\n" +
          `${escapeHtml(load.from_city)} → ${escapeHtml(load.to_city)}\n` +
          `Yuk: ${escapeHtml(load.cargo_name)}\n` +
          `Narx: ${formatMoney(offer.price)} so‘m\n` +
          (load.phone ? `Yuk egasi telefoni: ${escapeHtml(load.phone)}\n` : "") +
          (hasPin ? "📍 Yuklash joyi pastda\n" : "") +
          "\nYukway.uz";
        notified = await notifyDriver(
          chatId,
          text,
          appButton(req, "📋 Mening takliflarim", "page=offers")
        );
        if (notified && hasPin) {
          await sendLocation(chatId, load.pickup_lat, load.pickup_lng);
        }
      }
    } catch (notifyError) {
      console.error("Bildirishnoma xatosi:", notifyError.message);
    }

    return res.status(200).json({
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
