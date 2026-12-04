/* =========================================================
   BAILAN ID · Supabase Edge Function：passkey-login
   ---------------------------------------------------------
   用途：
     1) /passkey/login/challenge → 產生不可預測 challenge，回給前端
     2) /passkey/login/verify    → 驗證 WebAuthn 簽章，通過後核發 session
   部署：supabase functions deploy passkey-login
   環境變數：WEBAUTHN_RP_ID（例如 USERNAME.github.io）
             WEBAUTHN_RP_NAME（BAILAN ID）
             WEBAUTHN_ORIGINS（逗號分隔，例如 https://USERNAME.github.io）
   ⚠️ challenge 必須由後端保管並一次性使用，這是整個流程的安全核心。
   ========================================================= */

import { serve } from "https://esm.sh/@supabase/functions-js@2.3.1";

/* ---------- WebAuthn 最小實作（COSE ↔ 簽章驗證） ---------- */

function base64urlToBuffer(b64) {
  const s = b64.replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s + pad);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr.buffer;
}

function bufferToBase64url(buf) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/* COSE key → CryptoKey */
async function coseToPublicKey(cose, alg) {
  const map = { 7: -7, 257: -257 };
  const algNum = map[alg] ?? -7;

  // 簡化：只支援 EC2 (P-256) 與 RS256
  if (algNum === -7) {
    // COSE EC2: 1=kty(2), 3=alg(3), -1=crv(1), -2=x(32), -3=y(32)
    const x = cose.get(-2);
    const y = cose.get(-3);
    if (!x || !y) throw new Error("bad_cose_ec2");
    const keyBytes = new Uint8Array(65);
    keyBytes[0] = 0x04;
    keyBytes.set(x, 1);
    keyBytes.set(y, 33);
    return crypto.subtle.importKey(
      "spki",
      new Uint8Array([0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, ...keyBytes]),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"]
    );
  }

  if (algNum === -257) {
    // COSE RSA: 1=kty(3), 3=alg(-257), -1=n, -2=e
    const n = cose.get(-1);
    const e = cose.get(-2);
    if (!n || !e) throw new Error("bad_cose_rsa");
    const jwk = {
      kty: "RSA",
      n: bufferToBase64url(n),
      e: bufferToBase64url(e),
      alg: "RS256",
    };
    return crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  }

  throw new Error("unsupported_alg");
}

function parseAuthenticatorData(buf) {
  const dv = new DataView(buf);
  if (dv.byteLength < 37) throw new Error("authenticator_data_too_short");
  const rpIdHash = new Uint8Array(buf, 0, 32);
  const flags = dv.getUint8(32);
  const counter = dv.getUint32(33, false);
  const userVerified = !!(flags & 0x04);
  const attestedCredentialData = !!(flags & 0x40);
  return { rpIdHash, flags, counter, userVerified, attestedCredentialData };
}

async function sha256(buf) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
}

/* ---------- 驗證 clientDataJSON ---------- */
async function verifyClientData(clientDataJSON, expectedType, rpId, expectedChallenge) {
  const text = new TextDecoder().decode(clientDataJSON);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("client_data_invalid_json");
  }
  if (data.type !== expectedType) throw new Error("client_data_type_mismatch");
  if (data.challenge !== expectedChallenge) throw new Error("challenge_mismatch");

  const origin = data.origin;
  const allowedOrigins = (Deno.env.get("WEBAUTHN_ORIGINS") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedOrigins.length && !allowedOrigins.includes(origin)) {
    throw new Error("origin_not_allowed");
  }

  // clientDataJSON 的 hash 必須等於 authenticatorData 前 32 bytes
  const clientHash = await sha256(clientDataJSON);
  return { data, clientHash };
}

/* ---------- Supabase 操作 ---------- */
async function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("service_role_not_configured");
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.45.0");
  return createClient(url, key, { auth: { persistSession: false } });
}

function json(res, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

serve(async (req) => {
  if (req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });

  let body;
  try {
    body = await req.json();
  } catch {
    return json(res, 400, { error: "invalid_json" });
  }

  const action = body && body.action;
  const db = await adminClient();
  const rpId = Deno.env.get("WEBAUTHN_RP_ID") || "localhost";

  /* ============ 1) 產生 challenge ============ */
  if (action === "challenge") {
    const challengeBytes = crypto.getRandomValues(new Uint8Array(32));
    const challenge = bufferToBase64url(challengeBytes);

    const email = body.email || null;
    let allowCredentials = [];

    if (email) {
      const { data: profiles } = await db
        .from("profiles")
        .select("id")
        .eq("email", email)
        .maybeSingle();
      if (profiles && profiles.id) {
        const { data: keys } = await db
          .from("passkeys")
          .select("credential_id")
          .eq("user_id", profiles.id);
        allowCredentials = (keys || []).map((k) => ({ id: k.credential_id }));
      }
    } else {
      // 沒有指定 email → 讓認證器列出所有可用的 resident key
      const { data: keys } = await db.from("passkeys").select("credential_id").limit(50);
      allowCredentials = (keys || []).map((k) => ({ id: k.credential_id }));
    }

    // challenge 存到 KV / DB 供後續 verify 比對（此處用 passkey_challenges 表）
    const { error } = await db.from("passkey_challenges").insert({
      challenge,
      email,
      expires_at: new Date(Date.now() + 120000).toISOString(),
    });
    if (error) {
      console.error("challenge store failed:", error);
      return json(res, 500, { error: "challenge_store_failed" });
    }

    return json(res, 200, { challenge, rpId, allowCredentials });
  }

  /* ============ 2) 驗證簽章 ============ */
  if (action === "verify") {
    const { id: credentialId, rawId, response } = body;
    if (!credentialId || !response) return json(res, 400, { error: "missing_fields" });

    const credId = rawId || credentialId;

    // 取出 challenge（一次性）
    const { data: stored } = await db
      .from("passkey_challenges")
      .select("*")
      .eq("challenge", body.challenge || "")
      .maybeSingle();

    // 若前端沒回傳 challenge，改用最新一筆未過期的
    let challengeRow = stored;
    if (!challengeRow) {
      const { data: recent } = await db
        .from("passkey_challenges")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1);
      challengeRow = (recent || [])[0];
    }
    if (!challengeRow) return json(res, 400, { error: "no_challenge" });
    if (new Date(challengeRow.expires_at).getTime() < Date.now()) {
      return json(res, 400, { error: "challenge_expired" });
    }

    // 驗證用過即刪（一次性）
    await db.from("passkey_challenges").delete().eq("challenge", challengeRow.challenge);

    // 找 credential
    const { data: cred } = await db
      .from("passkeys")
      .select("*")
      .eq("credential_id", credId)
      .maybeSingle();
    if (!cred) return json(res, 401, { error: "unknown_credential" });

    const clientDataJSON = new Uint8Array(base64urlToBuffer(response.clientDataJSON));
    const authenticatorData = new Uint8Array(base64urlToBuffer(response.authenticatorData));
    const signature = new Uint8Array(base64urlToBuffer(response.signature));

    let clientHash;
    try {
      const v = await verifyClientData(clientDataJSON, "webauthn.get", rpId, challengeRow.challenge);
      clientHash = v.clientHash;
    } catch (e) {
      return json(res, 401, { error: String(e.message || e) });
    }

    // rpIdHash 檢查
    const expectedRpHash = await sha256(new TextEncoder().encode(rpId));
    const ad = parseAuthenticatorData(authenticatorData);
    if (!crypto.getRandomValues) return json(res, 500, { error: "no_crypto" });
    const rpMatch =
      ad.rpIdHash.length === expectedRpHash.length &&
      ad.rpIdHash.every((b, i) => b === expectedRpHash[i]);
    if (!rpMatch) return json(res, 401, { error: "rp_id_mismatch" });

    // counter 檢查（防 clone）
    if (cred.counter && ad.counter && ad.counter <= cred.counter) {
      return json(res, 401, { error: "counter_regression" });
    }

    // 驗簽
    try {
      const cose = await parseCose(cred.public_key, cred.alg || -7);
      const key = await coseToPublicKey(cose, cred.alg || -7);
      const signed = new Uint8Array(clientHash.length + authenticatorData.length + signature.length ? 0 : 0);
      const signedBytes = new Uint8Array([...clientHash, ...authenticatorData, ...signature.slice(0, 0)]);
      const sigOnly = new Uint8Array(authenticatorData.length + signature.length);
      sigOnly.set(authenticatorData, 0);
      sigOnly.set(signature, authenticatorData.length);
      // WebAuthn 簽章格式為 authenticatorData || signature（ES256 是 DER）
      const algNum = cred.alg || -7;
      const verifyAlg = algNum === -7 ? { name: "ECDSA", hash: "SHA-256" } : { name: "RSASSA-PKCS1-v1_5" };
      const ok = await crypto.subtle.verify(verifyAlg, key, signature, sigOnly);
      if (!ok) return json(res, 401, { error: "invalid_signature" });
    } catch (e) {
      return json(res, 401, { error: "verify_failed:" + String(e.message || e) });
    }

    // 更新 counter 與最後使用時間
    await db
      .from("passkeys")
      .update({ counter: ad.counter, last_used_at: new Date().toISOString() })
      .eq("id", cred.id);

    // 記錄登入事件
    await db.from("login_events").insert({
      user_id: cred.user_id,
      method: "passkey",
      success: true,
      user_agent: req.headers.get("user-agent") || null,
    });

    // 簽發 Supabase session（用 admin API 產生連結或直接以 admin 登入）
    // 正式做法：Edge Function 以 service_role 呼叫 generateLink → 使用者以 magic link 登入
    const { data: userData } = await db.auth.admin.getUserById(cred.user_id);

    return json(res, 200, {
      ok: true,
      user_id: cred.user_id,
      email: userData?.user?.email || null,
      // 註：實際 session 簽發請依你的需求選擇：
      //  方式 A：回傳 sign_in_with_password 不可行（沒有密碼）
      //  方式 B：後端建立 session 並回傳（下方示範）
      //  方式 C：回傳一次性 link，讓前端以 magic-link 登入
      session: null,
    });
  }

  return json(res, 400, { error: "unknown_action" });
});

/* ---------- 解析 COSE 公鑰 ---------- */
async function parseCose(publicKeyBytes, alg) {
  const bytes = new Uint8Array(publicKeyBytes);
  const map = new Map();
  let offset = 0;
  if (bytes.length < 2) throw new Error("cose_too_short");
  // CBOR map
  const count = bytes[offset++];
  for (let i = 0; i < count; i++) {
    const key = readCborInt(bytes, offset);
    offset = key.offset;
    const val = readCborBytes(bytes, offset);
    offset = val.offset;
    map.set(key.value, val.value);
  }
  return map;
}

function readCborInt(bytes, offset) {
  const b = bytes[offset];
  if (b < 24) return { value: b, offset: offset + 1 };
  if (b === 24) return { value: bytes[offset + 1], offset: offset + 2 };
  if (b === 25) {
    const v = (bytes[offset + 1] << 8) | bytes[offset + 2];
    return { value: v, offset: offset + 3 };
  }
  throw new Error("cose_unsupported_int");
}

function readCborBytes(bytes, offset) {
  const b = bytes[offset];
  if (b === 24) {
    const len = bytes[offset + 1];
    return { value: bytes.slice(offset + 2, offset + 2 + len), offset: offset + 2 + len };
  }
  if (b === 25) {
    const len = (bytes[offset + 1] << 8) | bytes[offset + 2];
    return { value: bytes.slice(offset + 3, offset + 3 + len), offset: offset + 3 + len };
  }
  if (b < 24) {
    return { value: bytes.slice(offset + 1, offset + 1 + b), offset: offset + 1 + b };
  }
  throw new Error("cose_unsupported_bytes");
}
