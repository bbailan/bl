/* =========================================================
   BAILAN ID · Supabase Edge Function：captcha-verify
   ---------------------------------------------------------
   用途：後端呼叫 Cloudflare Turnstile siteverify 驗證 token
   部署：supabase functions deploy captcha-verify
   環境變數：TURNSTILE_SECRET_KEY（必填）
             CAPTCHA_PROVIDER（turnstile | recaptcha，預設 turnstile）
             RECAPTCHA_SECRET_KEY（用 recaptcha 時必填）
   ⚠️ secret 只放在這裡，永遠不要進前端。
   ========================================================= */

import { serve } from "https://esm.sh/@supabase/functions-js@2.3.1";

const TURNSTILE_VERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const RECAPTCHA_VERIFY = "https://www.google.com/recaptcha/api/siteverify";

const ALLOWED_ACTIONS = new Set(["login", "register", "forgot"]);

function json(res, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

serve(async (req) => {
  if (req.method !== "POST") {
    return json(res, 405, { error: "method_not_allowed" });
  }

  let payload;
  try {
    payload = await req.json();
  } catch {
    return json(res, 400, { error: "invalid_json" });
  }

  const { token, action } = payload || {};

  if (!token || typeof token !== "string") {
    return json(res, 400, { success: false, error: "missing_token" });
  }
  if (!ALLOWED_ACTIONS.has(action)) {
    return json(res, 400, { success: false, error: "invalid_action" });
  }

  // 取得呼叫者身份（token 有登入者則帶上，用於 Rate Limit / 稽核）
  const authHeader = req.headers.get("Authorization") || "";
  let callerId = null;
  if (authHeader.startsWith("Bearer ")) {
    try {
      const res = await fetch(
        `${Deno.env.get("SUPABASE_URL")}/auth/v1/user`,
        { headers: { Authorization: authHeader, apikey: Deno.env.get("SUPABASE_ANON_KEY") || "" } }
      );
      if (res.ok) {
        const user = await res.json();
        callerId = user && user.id ? user.id : null;
      }
    } catch {
      /* 忽略：身分查不到不影響驗證 */
    }
  }

  const provider = (Deno.env.get("CAPTCHA_PROVIDER") || "turnstile").toLowerCase();
  let verifyUrl;
  let secret;

  if (provider === "recaptcha") {
    verifyUrl = RECAPTCHA_VERIFY;
    secret = Deno.env.get("RECAPTCHA_SECRET_KEY");
  } else {
    verifyUrl = TURNSTILE_VERIFY;
    secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  }

  if (!secret) {
    return json(res, 500, { success: false, error: "secret_not_configured" });
  }

  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  // 這兩個欄位讓 siteverify 能檢查 hostname 與 action 一致性
  form.append("remoteip", req.headers.get("x-forwarded-for") || "");
  if (provider === "turnstile") {
    form.append("action", action);
  }

  let upstream;
  try {
    upstream = await fetch(verifyUrl, { method: "POST", body: form });
  } catch (err) {
    return json(res, 502, { success: false, error: "verify_unreachable" });
  }

  const result = await upstream.json().catch(() => ({}));

  // Turnstile: success / error-codes
  // reCAPTCHA: success / error-codes
  const ok = result && result.success === true;

  // action 一致性檢查（Turnstile 專有）
  if (ok && provider === "turnstile" && result.action && result.action !== action) {
    return json(res, 200, { success: false, error: "action_mismatch" });
  }

  // hostname 白名單檢查
  const allowed = (Deno.env.get("CAPTCHA_ALLOWED_HOSTNAMES") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (ok && allowed.length && result.hostname && !allowed.includes(result.hostname)) {
    return json(res, 200, { success: false, error: "hostname_not_allowed" });
  }

  return json(res, 200, {
    success: ok,
    action,
    hostname: result.hostname || null,
    cdata: result.cdata || null,
    "error-codes": result["error-codes"] || [],
    caller: callerId,
  });
});
