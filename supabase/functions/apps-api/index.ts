/* =========================================================
   BAILAN · Edge Function：apps-api
   ---------------------------------------------------------
   路由（全部需要登入，user 由 Authorization token 決定）：
     POST /storage/upload     上傳檔案到 Supabase Storage + 寫入 cloud_files
     POST /storage/sign       取得下載連結
     POST /storage/delete     刪除檔案
     POST /store/checkout     建立訂單（含發票號與授權碼）
     POST /ai/chat            轉發訊息給 AI 供應商並記錄
     GET  /quota              取得目前會員配額
   環境變數：
     SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY（Deno.env 自動提供）
     AI_API_URL / AI_API_KEY / AI_MODEL（選用，未設定則回傳示範回覆）
   ========================================================= */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

/* ---------- 會員等級配額 ---------- */
const QUOTA: Record<string, { cloud_mb: number; notes: number; ai_calls: number }> = {
  free: { cloud_mb: 100, notes: 20, ai_calls: 50 },
  pro: { cloud_mb: 5120, notes: 500, ai_calls: 2000 },
  vip: { cloud_mb: 51200, notes: 10000, ai_calls: 20000 },
};

function tierOf(tier: string | null | undefined) {
  const t = (tier || "free").toLowerCase();
  return QUOTA[t] ? t : "free";
}

function b64uToBytes(s: string): Uint8Array {
  if (!s) return new Uint8Array(0); // 0 byte 檔案（資料夾佔位）
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = t.length % 4 ? "=".repeat(4 - t.length % 4) : "";
  const bin = atob(t + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomKey(len = 24) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const buf = crypto.getRandomValues(new Uint8Array(len));
  let s = "";
  for (let i = 0; i < len; i++) s += chars[buf[i] % chars.length];
  return s;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/+/, "").replace(/^functions\/v1\/apps-api\/?/, "");

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return json(401, { error: "missing_token" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  if (!supabaseUrl || !serviceKey) return json(500, { error: "backend_not_configured" });

  const dbHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };
  const userHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };

  /* ---- 取得目前使用者 ---- */
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) return json(401, { error: "invalid_token" });
  const user = await userRes.json();
  const userId = user?.id;
  if (!userId) return json(401, { error: "invalid_token" });

  const profRes = await fetch(
    `${supabaseUrl}/rest/v1/profiles?id=eq.${userId}&select=tier`,
    { headers: userHeaders },
  );
  const profJson = await profRes.json();
  const tier = tierOf(Array.isArray(profJson) ? profJson[0]?.tier : null);
  const quota = QUOTA[tier];

  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};

  /* ================= QUOTA ================= */
  if (route === "quota") {
    const used = await fetch(
      `${supabaseUrl}/rest/v1/cloud_files?user_id=eq.${userId}&select=size`,
      { headers: userHeaders },
    ).then((r) => r.json()).catch(() => []);
    const usedBytes = Array.isArray(used)
      ? used.reduce((s: number, r: any) => s + Number(r.size || 0), 0)
      : 0;
    const notesCount = await fetch(
      `${supabaseUrl}/rest/v1/know_notes?user_id=eq.${userId}&select=id`,
      {
        headers: {
          ...userHeaders,
          Prefer: "count=exact",
          Range: "0-0",
        },
      },
    ).then((r) => Number(r.headers.get("content-range")?.split("/")[1] || 0)).catch(() => 0);
    return json(200, {
      tier,
      quota,
      used: { cloud_bytes: usedBytes, notes: notesCount },
      remain: {
        cloud_bytes: Math.max(0, quota.cloud_mb * 1024 * 1024 - usedBytes),
        notes: Math.max(0, quota.notes - notesCount),
        ai_calls: quota.ai_calls,
      },
    });
  }

  /* ================= STORAGE ================= */
  if (route === "storage/upload") {
    const path = String(body.path || "").trim();
    const name = String(body.name || "").trim();
    const b64 = String(body.content_b64 || "");
    // 允許 0 byte（建立資料夾佔位檔時需要），只檢查 name 與型別
    if (!name || typeof body.content_b64 !== "string") {
      return json(400, { error: "missing_name_or_content" });
    }

    const bytes = b64uToBytes(b64);
    const used = await fetch(
      `${supabaseUrl}/rest/v1/cloud_files?user_id=eq.${userId}&select=size`,
      { headers: userHeaders },
    ).then((r) => r.json()).catch(() => []);
    const usedBytes = Array.isArray(used)
      ? used.reduce((s: number, r: any) => s + Number(r.size || 0), 0)
      : 0;
    if (usedBytes + bytes.length > quota.cloud_mb * 1024 * 1024) {
      return json(413, { error: "quota_exceeded", tier, limit_mb: quota.cloud_mb });
    }

    const safePath = path || name;
    const storagePath = `${userId}/${Date.now()}-${safePath.replace(/[^\w.\-]/g, "_")}`;

    const up = await fetch(
      `${supabaseUrl}/storage/v1/object/cloud/${storagePath}`,
      {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": String(body.mime || "application/octet-stream"),
          "x-upsert": "true",
        },
        body: bytes as unknown as BodyInit,
      },
    );
    if (!up.ok) {
      const t = await up.text();
      return json(502, { error: "storage_upload_failed", detail: t.slice(0, 300) });
    }

    const ins = await fetch(`${supabaseUrl}/rest/v1/cloud_files`, {
      method: "POST",
      headers: { ...dbHeaders, Prefer: "return=representation" },
      body: JSON.stringify({
        user_id: userId,
        path: safePath,
        name,
        mime: String(body.mime || "application/octet-stream"),
        size: bytes.length,
        storage_path: storagePath,
      }),
    });
    if (!ins.ok) {
      const t = await ins.text();
      return json(502, { error: "db_insert_failed", detail: t.slice(0, 300) });
    }
    const row = await ins.json();
    return json(200, { ok: true, file: Array.isArray(row) ? row[0] : row });
  }

  if (route === "storage/sign") {
    const p = String(body.storage_path || "");
    if (!p || !p.startsWith(userId + "/")) return json(403, { error: "forbidden_path" });
    const res = await fetch(
      `${supabaseUrl}/storage/v1/object/sign/cloud/${p}`,
      { method: "POST", headers: { ...dbHeaders, "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: 3600 }) },
    );
    if (!res.ok) return json(502, { error: "sign_failed" });
    const data = await res.json();
    return json(200, { ok: true, url: `${supabaseUrl}/storage/v1/object/sign/cloud/${p}?token=${data.signedURL?.split("token=")[1] || ""}` });
  }

  if (route === "storage/delete") {
    const id = String(body.id || "");
    const row = await fetch(
      `${supabaseUrl}/rest/v1/cloud_files?id=eq.${id}&user_id=eq.${userId}&select=id,storage_path`,
      { headers: userHeaders },
    ).then((r) => r.json()).catch(() => []);
    if (!Array.isArray(row) || !row.length) return json(404, { error: "not_found" });
    const sp = row[0].storage_path;
    if (sp) {
      await fetch(`${supabaseUrl}/storage/v1/object/cloud/${sp}`, {
        method: "DELETE",
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
      });
    }
    await fetch(`${supabaseUrl}/rest/v1/cloud_files?id=eq.${id}&user_id=eq.${userId}`, {
      method: "DELETE",
      headers: dbHeaders,
    });
    return json(200, { ok: true });
  }

  /* ================= STORE ================= */
  if (route === "store/checkout") {
    const sku = String(body.sku || "");
    if (!sku) return json(400, { error: "missing_sku" });

    const prod = await fetch(
      `${supabaseUrl}/rest/v1/store_products?sku=eq.${sku}&active=eq.true&select=*`,
      { headers: userHeaders },
    ).then((r) => r.json()).catch(() => []);
    if (!Array.isArray(prod) || !prod.length) return json(404, { error: "product_not_found" });
    const p = prod[0];

    const invoice = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomKey(6)}`;
    const license = `BL-${randomKey(4)}-${randomKey(4)}-${randomKey(4)}-${randomKey(4)}`;

    const ins = await fetch(`${supabaseUrl}/rest/v1/store_orders`, {
      method: "POST",
      headers: { ...dbHeaders, Prefer: "return=representation" },
      body: JSON.stringify({
        user_id: userId,
        product_id: p.id,
        sku: p.sku,
        name: p.name,
        amount_cents: p.price_cents,
        currency: p.currency,
        status: "paid",
        license_key: license,
        invoice_no: invoice,
      }),
    });
    if (!ins.ok) {
      const t = await ins.text();
      return json(502, { error: "order_create_failed", detail: t.slice(0, 300) });
    }
    const row = await ins.json();
    return json(200, { ok: true, order: Array.isArray(row) ? row[0] : row });
  }

  /* ================= AI ================= */
  if (route === "ai/chat") {
    const convId = String(body.conversation_id || "");
    const content = String(body.content || "").trim();
    if (!content) return json(400, { error: "missing_content" });

    const conv = await fetch(
      `${supabaseUrl}/rest/v1/ai_conversations?id=eq.${convId}&user_id=eq.${userId}&select=*`,
      { headers: userHeaders },
    ).then((r) => r.json()).catch(() => []);
    if (!Array.isArray(conv) || !conv.length) return json(404, { error: "conversation_not_found" });

    // 記錄使用者訊息
    await fetch(`${supabaseUrl}/rest/v1/ai_messages`, {
      method: "POST",
      headers: dbHeaders,
      body: JSON.stringify({ conversation_id: convId, user_id: userId, role: "user", content }),
    });

    // 取得歷史
    const hist = await fetch(
      `${supabaseUrl}/rest/v1/ai_messages?conversation_id=eq.${convId}&order=created_at.asc&select=role,content&limit=20`,
      { headers: userHeaders },
    ).then((r) => r.json()).catch(() => []);

    const aiUrl = Deno.env.get("AI_API_URL");
    const aiKey = Deno.env.get("AI_API_KEY");
    const aiModel = Deno.env.get("AI_MODEL") || "gpt-4o-mini";

    let reply = "";
    if (aiUrl && aiKey) {
      try {
        const r = await fetch(aiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${aiKey}` },
          body: JSON.stringify({
            model: aiModel,
            messages: (Array.isArray(hist) ? hist : []).map((m: any) => ({ role: m.role, content: m.content })),
          }),
        });
        if (r.ok) {
          const j = await r.json();
          reply = j?.choices?.[0]?.message?.content || j?.message?.content || j?.content || "";
        }
      } catch (_) { /* fallback 示範回覆 */ }
    }
    if (!reply) {
      reply = `（示範模式）我已收到你的訊息：「${content.slice(0, 120)}」。\n\n` +
        `目前尚未設定 AI_API_URL / AI_API_KEY，因此這是本機示範回覆。` +
        `設定環境變數後即可接入實際模型。`;
    }

    const ins = await fetch(`${supabaseUrl}/rest/v1/ai_messages`, {
      method: "POST",
      headers: { ...dbHeaders, Prefer: "return=representation" },
      body: JSON.stringify({ conversation_id: convId, user_id: userId, role: "assistant", content: reply }),
    });
    const row = await ins.json();
    await fetch(`${supabaseUrl}/rest/v1/ai_conversations?id=eq.${convId}`, {
      method: "PATCH",
      headers: dbHeaders,
      body: JSON.stringify({ updated_at: new Date().toISOString() }),
    });

    return json(200, { ok: true, message: Array.isArray(row) ? row[0] : row, demo: !(aiUrl && aiKey) });
  }

  return json(404, { error: "unknown_route", route });
});
