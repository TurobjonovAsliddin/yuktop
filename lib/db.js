function config() {
  const url = (process.env.SUPABASE_URL || "").trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!url || !key) {
    const err = new Error("Server sozlamalari to‘liq emas");
    err.status = 500;
    throw err;
  }
  return { url, key };
}

async function db(path, options = {}) {
  const { url, key } = config();

  // Eski kalit (eyJ...) JWT bo'lgani uchun Bearer headerida ham yuboriladi.
  // Yangi sb_secret_... kaliti JWT emas, faqat apikey headerida yuboriladi.
  const authHeaders = { apikey: key };
  if (key.startsWith("eyJ")) {
    authHeaders.Authorization = `Bearer ${key}`;
  }

  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers: {
      ...authHeaders,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!res.ok) {
    const err = new Error((data && data.message) || "Bazada xatolik");
    err.status = res.status;
    throw err;
  }

  return data;
}

async function findProfile(user) {
  const rows = await db(
    `profiles?telegram_id=eq.${encodeURIComponent(String(user.id))}&select=*&limit=1`
  );
  return rows && rows[0] ? rows[0] : null;
}

async function getOrCreateProfile(user) {
  const telegramId = String(user.id);
  const fullName = [user.first_name, user.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  const rows = await db("profiles?on_conflict=telegram_id", {
    method: "POST",
    headers: {
      Prefer: "resolution=merge-duplicates,return=representation"
    },
    body: JSON.stringify({
      telegram_id: telegramId,
      full_name: fullName || "Yukway foydalanuvchisi",
      role: "both"
    })
  });

  return rows && rows[0] ? rows[0] : null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = { db, findProfile, getOrCreateProfile, UUID_RE };
