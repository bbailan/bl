/* =========================================================
   BAILAN ID · Supabase Edge Function：passkey
   ---------------------------------------------------------
   路由：
     POST /functions/v1/passkey/register/challenge  產生註冊 challenge
     POST /functions/v1/passkey/register/verify     驗證並儲存憑證
     POST /functions/v1/passkey/login/challenge     產生登入 challenge
     POST /functions/v1/passkey/login/verify        驗證簽章並核發 session
   環境變數：
     WEBAUTHN_RP_ID       例如 bbailan.github.io
     WEBAUTHN_RP_NAME     例如 BAILAN ID
     WEBAUTHN_ORIGINS     逗號分隔，例如 https://bbailan.github.io
   ⚠️ challenge 必須由後端保管並一次性使用，這是整個流程的安全核心。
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

/* ---------- base64url ---------- */
function b64uToBytes(s: string): Uint8Array {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = t.length % 4 ? "=".repeat(4 - (t.length % 4)) : "";
  const bin = atob(t + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64u(buf: ArrayBuffer | Uint8Array): string {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256(data: BufferSource): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}

/* ---------- CBOR 解析（只支援 COSE key 需要的子集） ---------- */
function cborDecode(bytes: Uint8Array): any {
  let off = 0;
  function readLen(ai: number): number {
    if (ai < 24) return ai;
    if (ai === 24) return bytes[off++];
    if (ai === 25) {
      const v = (bytes[off] << 8) | bytes[off + 1];
      off += 2;
      return v;
    }
    if (ai === 26) {
      const v = (bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3];
      off += 4;
      return v >>> 0;
    }
    throw new Error("cbor_len_unsupported");
  }
  function read(): any {
    const ib = bytes[off++];
    const major = ib >> 5;
    const ai = ib & 0x1f;
    switch (major) {
      case 0: return readLen(ai);                       // unsigned
      case 1: return -1 - readLen(ai);                  // negative
      case 2: {                                          // byte string
        const n = readLen(ai);
        const v = bytes.slice(off, off + n);
        off += n;
        return v;
      }
      case 3: {                                          // text string
        const n = readLen(ai);
        const v = new TextDecoder().decode(bytes.slice(off, off + n));
        off += n;
        return v;
      }
      case 5: {                                          // map
        const n = readLen(ai);
        const m = new Map<any, any>();
        for (let i = 0; i < n; i++) {
          const k = read();
          m.set(k, read());
        }
        return m;
      }
      case 6: readLen(ai); return read();                // tag → 略過
      default: throw new Error("cbor_major_unsupported:" + major);
    }
  }
  const val = read();
  return val;
}

/* ---------- COSE → CryptoKey ---------- */
async function coseToKey(cose: Map<number, any>, alg: number): Promise<CryptoKey> {
  // alg: -7 = ES256, -257 = RS256
  if (alg === -7) {
    const crv = cose.get(-1);
    const x = cose.get(-2);
    const y = cose.get(-3);
    if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array)) throw new Error("bad_cose_ec2");
    if (crv !== 1) throw new Error("unsupported_curve:" + crv); // 1 = P-256
    return crypto.subtle.importKey(
      "jwk",
      {
        kty: "EC",
        crv: "P-256",
        x: bytesToB64u(x),
        y: bytesToB64u(y),
        ext: true,
      },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
  }
  if (alg === -257) {
    const n = cose.get(-1);
    const e = cose.get(-2);
    if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array)) throw new Error("bad_cose_rsa");
    return crypto.subtle.importKey(
      "jwk",
      { kty: "RSA", n: bytesToB64u(n), e: bytesToB64u(e), alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
  }
  throw new Error("unsupported_alg:" + alg);
}

/* ---------- 管理員 client ---------- */
async function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("service_role_not_configured");
  const { createClient } = await import("npm:@supabase/supabase-js@2.45.4");
  return createClient(url, key, { auth: { persistSession: false } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  // 路徑前綴：/passkey-login（原本誤寫成 /passkey，會被 /passkey-login 吃掉不到）
  const route = new URL(req.url).pathname
    .replace(/^\/passkey-login\/?/, "")
    .replace(/^\/passkey\/?/, "")
    .replace(/\/+$/, "");
  let body: any;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid_json" });
  }

  const rpId = Deno.env.get("WEBAUTHN_RP_ID") || "localhost";
  const rpName = Deno.env.get("WEBAUTHN_RP_NAME") || "BAILAN ID";

  let db: any;
  try {
    db = await adminClient();
  } catch (e) {
    return json(500, { error: String((e as Error).message || e) });
  }

  /* ================= 註冊：challenge ================= */
  if (route === "register/challenge") {
    // 必須是已登入使用者才能註冊 passkey
    const authHeader = req.headers.get("Authorization") || "";
    let userId: string | null = null;
    if (authHeader.startsWith("Bearer ")) {
      const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
        headers: { Authorization: authHeader, apikey: Deno.env.get("SUPABASE_ANON_KEY") || "" },
      });
      if (r.ok) userId = (await r.json())?.id ?? null;
    }
    if (!userId) return json(401, { error: "login_required" });

    const challenge = bytesToB64u(crypto.getRandomValues(new Uint8Array(32)));
    const { error } = await db.from("passkey_challenges").insert({
      challenge,
      email: null,
      expires_at: new Date(Date.now() + 120_000).toISOString(),
    });
    if (error) return json(500, { error: "challenge_store_failed" });

    return json(200, {
      challenge,
      rp: { id: rpId, name: rpName },
      user: { id: userId, name: body?.email || userId },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
      timeout: 60_000,
      attestation: "none",
    });
  }

  /* ================= 註冊：verify ================= */
  if (route === "register/verify") {
    const authHeader = req.headers.get("Authorization") || "";
    let userId: string | null = null;
    if (authHeader.startsWith("Bearer ")) {
      const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
        headers: { Authorization: authHeader, apikey: Deno.env.get("SUPABASE_ANON_KEY") || "" },
      });
      if (r.ok) userId = (await r.json())?.id ?? null;
    }
    if (!userId) return json(401, { error: "login_required" });

    const b = body || {};
    const r = b.response || {};
    const credentialId = b.credentialId || b.rawId || b.id;
    const clientDataJSON = b.clientDataJSON || r.clientDataJSON;
    const attestationObject = b.attestationObject || r.attestationObject;
    const name = b.name;
    if (!credentialId || !clientDataJSON || !attestationObject) {
      return json(400, { error: "missing_fields" });
    }

    // 解析 attestationObject → authData
    let attestation: any;
    try {
      attestation = cborDecode(b64uToBytes(attestationObject));
    } catch {
      return json(400, { error: "bad_attestation" });
    }
    const authData = attestation.get("authData");
    if (!(authData instanceof Uint8Array) || authData.length < 55) {
      return json(400, { error: "bad_auth_data" });
    }

    // 驗證 challenge
    let cd: any;
    try {
      cd = JSON.parse(new TextDecoder().decode(b64uToBytes(clientDataJSON)));
    } catch {
      return json(400, { error: "bad_client_data" });
    }
    if (cd.type !== "webauthn.create") return json(400, { error: "wrong_type" });

    const { data: row } = await db
      .from("passkey_challenges")
      .select("*")
      .eq("challenge", cd.challenge || "")
      .maybeSingle();
    if (!row) return json(400, { error: "no_challenge" });
    if (new Date(row.expires_at).getTime() < Date.now()) return json(400, { error: "challenge_expired" });
    await db.from("passkey_challenges").delete().eq("id", row.id);

    const allowedOrigins = (Deno.env.get("WEBAUTHN_ORIGINS") || "")
      .split(",").map((s) => s.trim()).filter(Boolean);
    if (allowedOrigins.length && !allowedOrigins.includes(cd.origin)) {
      return json(400, { error: "origin_not_allowed" });
    }

    // rpIdHash 檢查
    const expectRp = await sha256(new TextEncoder().encode(rpId));
    const gotRp = authData.slice(0, 32);
    if (!expectRp.every((b, i) => b === gotRp[i])) return json(400, { error: "rp_id_mismatch" });

    // 取出 credentialPublicKey（authData 尾部）
    const flags = authData[32];
    if (!(flags & 0x40)) return json(400, { error: "no_attested_credential" });
    const counter = new DataView(authData.buffer, authData.byteOffset + 33, 4).getUint32(0, false);
    // aaguid(16) + credIdLen(2) + credId
    let p = 37 + 16;
    const credIdLen = (authData[p] << 8) | authData[p + 1];
    p += 2;
    const credIdBytes = authData.slice(p, p + credIdLen);
    p += credIdLen;
    const coseKeyBytes = authData.slice(p);

    let cose: Map<number, any>;
    try {
      cose = cborDecode(coseKeyBytes);
    } catch {
      return json(400, { error: "bad_cose_key" });
    }
    const alg = Number(cose.get(3) ?? -7);

    // 確認公鑰可用（能匯入即代表格式正確）
    try {
      await coseToKey(cose, alg);
    } catch (e) {
      return json(400, { error: "key_import_failed:" + String((e as Error).message || e) });
    }

    const credentialIdB64u = bytesToB64u(credIdBytes);
    const transports: string[] = Array.isArray(b.transports)
      ? b.transports.filter((t: any) => typeof t === "string")
      : [];
    const { error: insErr } = await db.from("passkeys").upsert(
      {
        user_id: userId,
        credential_id: credentialIdB64u,
        public_key: "\\x" + Array.from(coseKeyBytes).map((b) => b.toString(16).padStart(2, "0")).join(""),
        counter,
        device_name: (name || "Passkey").slice(0, 60),
        alg,
        // transports 補上（原本沒存，導致部分裝置無法自動帶出憑證）
        transports,
      },
      { onConflict: "credential_id" },
    );
    if (insErr) {
      return json(500, { error: "store_failed", detail: insErr.message });
    }

    await db.from("login_events").insert({
      user_id: userId,
      method: "passkey_register",
      success: true,
      user_agent: req.headers.get("user-agent") || null,
    });

    return json(200, { ok: true, credentialId: credentialIdB64u, alg });
  }

  /* ================= 登入：challenge ================= */
  if (route === "login/challenge") {
    const challenge = bytesToB64u(crypto.getRandomValues(new Uint8Array(32)));
    const email = body?.email ? String(body.email).trim().toLowerCase() : null;
    let allowCredentials: { id: string; type: string; transports?: string[] }[] = [];
    let resolvedUserId: string | null = null;
    let lookupError: string | null = null;

    if (email) {
      // 1) 先查 profiles（RLS 由 service_role 繞過）
      const { data: prof, error: profErr } = await db
        .from("profiles").select("id").eq("email", email).maybeSingle();
      if (profErr) lookupError = "profiles_lookup_failed:" + profErr.message;
      if (prof?.id) {
        resolvedUserId = prof.id;
      } else {
        // 2) profiles 沒有 → 回退到 auth.users（trigger 尚未建立 profile 的情況）
        try {
          const { data: list, error: authErr } = await db.auth.admin.listUsers({
            page: 1,
            perPage: 200,
          });
          if (authErr) {
            lookupError = "auth_list_failed:" + authErr.message;
          } else {
            const hit = (list?.users || []).find(
              (u: any) => String(u.email || "").toLowerCase() === email,
            );
            if (hit?.id) resolvedUserId = hit.id;
          }
        } catch (e) {
          lookupError = "auth_list_exception:" + String((e as Error).message || e);
        }
      }

      if (resolvedUserId) {
        const { data: keys, error: keyErr } = await db
          .from("passkeys").select("credential_id, transports").eq("user_id", resolvedUserId);
        if (keyErr) lookupError = "passkeys_lookup_failed:" + keyErr.message;
        allowCredentials = (keys || []).map((k: any) => ({
          id: k.credential_id,
          type: "public-key",
          transports: (k.transports && k.transports.length) ? k.transports : undefined,
        }));
      }
    }

    const { error } = await db.from("passkey_challenges").insert({
      challenge,
      email,
      expires_at: new Date(Date.now() + 120_000).toISOString(),
    });
    if (error) return json(500, { error: "challenge_store_failed", detail: error.message });

    return json(200, {
      challenge,
      rpId,
      allowCredentials,
      timeout: 60_000,
      // 前端用這兩個欄位判斷要顯示「尚未註冊 Passkey」還是「憑證不屬於此帳號」
      hasPasskey: allowCredentials.length > 0,
      userFound: !!resolvedUserId,
      ...(lookupError ? { lookupError } : {}),
    });
  }

  /* ================= 登入：verify ================= */
  if (route === "login/verify") {
    const { id, rawId, response } = body || {};
    if (!response?.clientDataJSON || !response?.authenticatorData || !response?.signature) {
      return json(400, { error: "missing_fields" });
    }
    const credId = rawId || id;
    if (!credId) return json(400, { error: "missing_credential_id" });

    let cd: any;
    try {
      cd = JSON.parse(new TextDecoder().decode(b64uToBytes(response.clientDataJSON)));
    } catch {
      return json(400, { error: "bad_client_data" });
    }
    if (cd.type !== "webauthn.get") return json(400, { error: "wrong_type" });

    // 一次性 challenge 檢查
    const { data: row } = await db
      .from("passkey_challenges").select("*").eq("challenge", cd.challenge || "").maybeSingle();
    if (!row) return json(400, { error: "no_challenge" });
    if (new Date(row.expires_at).getTime() < Date.now()) return json(400, { error: "challenge_expired" });
    await db.from("passkey_challenges").delete().eq("id", row.id);

    const allowedOrigins = (Deno.env.get("WEBAUTHN_ORIGINS") || "")
      .split(",").map((s) => s.trim()).filter(Boolean);
    if (allowedOrigins.length && !allowedOrigins.includes(cd.origin)) {
      return json(401, { error: "origin_not_allowed" });
    }

    const { data: cred } = await db
      .from("passkeys").select("*").eq("credential_id", credId).maybeSingle();
    if (!cred) return json(401, { error: "unknown_credential" });

    const authData = b64uToBytes(response.authenticatorData);
    const signature = b64uToBytes(response.signature);

    // rpIdHash
    const expectRp = await sha256(new TextEncoder().encode(rpId));
    const gotRp = authData.slice(0, 32);
    if (!expectRp.every((b, i) => b === gotRp[i])) return json(401, { error: "rp_id_mismatch" });

    const adCounter = new DataView(authData.buffer, authData.byteOffset + 33, 4).getUint32(0, false);

    // counter 防 clone（0 表示認證器不支援計數，跳過）
    if (adCounter !== 0 && cred.counter && adCounter <= Number(cred.counter)) {
      return json(401, { error: "counter_regression" });
    }

    // 驗簽：signed = authenticatorData || SHA256(clientDataJSON)
    const clientHash = await sha256(b64uToBytes(response.clientDataJSON));
    const signed = new Uint8Array(authData.length + clientHash.length);
    signed.set(authData, 0);
    signed.set(clientHash, authData.length);

    const alg = Number(cred.alg ?? -7);
    let key: CryptoKey;
    try {
      const raw = cred.public_key;
      let keyBytes: Uint8Array;
      if (typeof raw === "string") {
        // PostgREST 對 bytea 回傳 "\\x<hex>"
        if (raw.startsWith("\\x")) {
          const hex = raw.slice(2);
          keyBytes = new Uint8Array(hex.length / 2);
          for (let i = 0; i < keyBytes.length; i++) {
            keyBytes[i] = parseInt(hex.substr(i * 2, 2), 16);
          }
        } else {
          keyBytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
        }
      } else if (Array.isArray(raw)) {
        keyBytes = Uint8Array.from(raw);
      } else if (raw && typeof raw === "object" && typeof (raw as any).length === "number") {
        keyBytes = Uint8Array.from(raw as any);
      } else if (raw instanceof Uint8Array) {
        keyBytes = raw;
      } else {
        keyBytes = new Uint8Array(raw);
      }
      key = await coseToKey(cborDecode(keyBytes), alg);
    } catch (e) {
      return json(500, { error: "key_load_failed:" + String((e as Error).message || e) });
    }

    const verifyAlg: any = alg === -7
      ? { name: "ECDSA", hash: "SHA-256" }
      : { name: "RSASSA-PKCS1-v1_5" };

    let ok = false;
    try {
      ok = await crypto.subtle.verify(verifyAlg, key, signature, signed);
    } catch (e) {
      return json(401, { error: "verify_error:" + String((e as Error).message || e) });
    }
    if (!ok) {
      await db.from("login_events").insert({
        user_id: cred.user_id, method: "passkey", success: false,
        user_agent: req.headers.get("user-agent") || null,
      });
      return json(401, { error: "invalid_signature" });
    }

    await db.from("passkeys")
      .update({ counter: adCounter, last_used_at: new Date().toISOString() })
      .eq("id", cred.id);

    await db.from("login_events").insert({
      user_id: cred.user_id, method: "passkey", success: true,
      user_agent: req.headers.get("user-agent") || null,
    });

    // 核發 session：用 admin generateLink 產生一次性 magic link token_hash
    const { data: userData } = await db.auth.admin.getUserById(cred.user_id);
    const email = userData?.user?.email || null;
    let tokenHash: string | null = null;
    let linkError: string | null = null;
    if (email) {
      const { data: link, error: linkErr } = await db.auth.admin.generateLink({
        type: "magiclink",
        email,
      });
      if (linkErr) {
        linkError = linkErr.message;
      } else {
        tokenHash = link?.properties?.hashed_token ?? null;
      }
    }

    // ⚠️ 沒拿到 token_hash 就不能宣稱登入成功。
    //    寧可回傳明確錯誤讓前端改用密碼登入，也不要讓前端卡在「已驗證但沒登入」。
    if (!tokenHash) {
      await db.from("login_events").insert({
        user_id: cred.user_id, method: "passkey", success: false,
        user_agent: req.headers.get("user-agent") || null,
      });
      return json(500, {
        error: "session_issue_failed",
        detail: linkError || "generateLink 未回傳 hashed_token",
      });
    }

    return json(200, {
      ok: true,
      user_id: cred.user_id,
      email,
      token_hash: tokenHash,
      // 前端請用 supabase.auth.verifyOtp({ token_hash, type: 'magiclink' }) 完成登入
      verify_type: "magiclink",
    });
  }

  /* ================= 診斷：回報環境與資料狀態（不洩漏敏感資訊） ================= */
  if (route === "diagnose") {
    const envReport: Record<string, unknown> = {
      hasSupabaseUrl: !!Deno.env.get("SUPABASE_URL"),
      hasServiceRole: !!Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
      hasAnonKey: !!Deno.env.get("SUPABASE_ANON_KEY"),
      rpId,
      rpName,
      allowedOrigins: (Deno.env.get("WEBAUTHN_ORIGINS") || "").split(",").map((s: string) => s.trim()).filter(Boolean),
    };
    const tables: Record<string, unknown> = {};
    for (const t of ["profiles", "passkeys", "passkey_challenges", "login_events"]) {
      try {
        const { count, error } = await db.from(t).select("*", { count: "exact", head: true });
        tables[t] = error ? "error: " + error.message : count;
      } catch (e) {
        tables[t] = "exception: " + String((e as Error).message || e);
      }
    }
    return json(200, { ok: true, env: envReport, tableCounts: tables });
  }

  return json(404, { error: "unknown_route", route });
});
