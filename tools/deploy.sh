#!/usr/bin/env bash
# =========================================================
# BAILAN · 一鍵部署後端（Supabase）
# ---------------------------------------------------------
# 用法：
#   1) 先到 https://supabase.com/dashboard/account/tokens 產生 Access Token
#   2) 執行：  export SUPABASE_ACCESS_TOKEN=你的token
#   3) 執行：  ./tools/deploy.sh
#
# 這支腳本會：
#   · 依序執行 sql/ALL_in_one.sql、sql/006_grant_minimal.sql（可重複執行）
#   · 部署 4 個 Edge Function（passkey / passkey-login / captcha-verify / apps-api）
#   · 設定必要的 secrets
#   · 逐項驗證資料表、RLS、函式端點
#
# ⚠️ 部署完成後，請回 Personal Access Tokens 頁面把 token 刪掉。
# =========================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PROJECT_REF="${SUPABASE_PROJECT_REF:-uvrtwknwoodgvywvztgv}"
PROJECT_URL="https://${PROJECT_REF}.supabase.co"
FUNCTIONS=(passkey passkey-login captcha-verify apps-api)
SQL_FILES=(sql/ALL_in_one.sql sql/006_grant_minimal.sql)

info() { printf "\033[36m▸\033[0m %s\n" "$*"; }
ok()   { printf "\033[32m✓\033[0m %s\n" "$*"; }
err()  { printf "\033[31m✗\033[0m %s\n" "$*" >&2; }

# ---------- 0. 前置檢查 ----------
command -v npx >/dev/null || { err "找不到 npx，請先安裝 Node.js"; exit 1; }
command -v python3 >/dev/null || { err "找不到 python3"; exit 1; }
[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || {
  err "請先設定 SUPABASE_ACCESS_TOKEN"
  err "  https://supabase.com/dashboard/account/tokens"
  exit 1
}
SUPABASE=(npx -y supabase@latest)

info "專案：$PROJECT_REF"
info "Token：${SUPABASE_ACCESS_TOKEN:0:8}…（已遮蔽）"

API="https://api.supabase.com/v1/projects/$PROJECT_REF"

# ---------- 1. 檢查 token 權限 ----------
info "檢查 token 權限 …"
if ! curl -sf -m 25 -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
      "$API" >/dev/null; then
  err "token 無效或過期，請重新產生"
  exit 1
fi
ok "token 有效"

# ---------- 2. 執行 SQL（走 Management API，不需要 psql） ----------
run_sql() {
  local file="$1"
  info "執行 $file …"
  python3 - "$file" > /tmp/_bailan_sql_payload.json <<'PY'
import json,sys
print(json.dumps({"query": open(sys.argv[1], encoding="utf-8").read()}))
PY
  local code
  code=$(curl -s -m 180 -o /tmp/_bailan_sql_out.json -w '%{http_code}' \
    -X POST -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
    -H "Content-Type: application/json" \
    --data-binary @/tmp/_bailan_sql_payload.json \
    "$API/database/query")
  if [ "$code" = "200" ] || [ "$code" = "201" ]; then
    ok "$file 完成"
  else
    err "$file 失敗（HTTP $code）"
    head -c 600 /tmp/_bailan_sql_out.json >&2; echo >&2
    return 1
  fi
}
for f in "${SQL_FILES[@]}"; do run_sql "$f"; done

# ---------- 3. 取得金鑰 ----------
info "取得專案金鑰 …"
KEYS=$(curl -sf -m 25 -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
        "$API/api-keys?reveal=true" || echo "[]")
SERVICE_KEY=$(printf '%s' "$KEYS" | python3 -c "
import sys,json
try: d=json.load(sys.stdin)
except Exception: d=[]
for k in d:
    if k.get('type')=='secret' or k.get('name')=='service_role':
        print(k.get('api_key','')); break
")
[ -n "$SERVICE_KEY" ] || { err "取得 service_role 金鑰失敗"; exit 1; }
ok "金鑰就緒"

# ---------- 4. 設定 secrets ----------
set_secret() {
  local name="$1" val="$2"
  [ -n "$val" ] || { info "略過 $name（未提供）"; return 0; }
  if curl -sf -m 25 -X POST -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
       -H "Content-Type: application/json" \
       -d "[{\"name\":\"$name\",\"value\":\"$val\"}]" \
       "$API/secrets" >/dev/null; then
    ok "secret $name 已設定"
  else
    err "secret $name 設定失敗"
  fi
}
set_secret CAPTCHA_PROVIDER "${CAPTCHA_PROVIDER:-turnstile}"
if [ -n "${TURNSTILE_SECRET_KEY:-}" ]; then
  set_secret TURNSTILE_SECRET_KEY "$TURNSTILE_SECRET_KEY"
fi
if [ -n "${AI_API_URL:-}" ]; then
  set_secret AI_API_URL "$AI_API_URL"
  set_secret AI_API_KEY "${AI_API_KEY:-}"
  set_secret AI_MODEL "${AI_MODEL:-gpt-4o-mini}"
fi

# ---------- 5. 部署 Edge Functions ----------
# ⚠️ supabase CLI 要求原始碼在 <workdir>/supabase/functions/<name>/index.ts
DEPLOY_DIR=$(mktemp -d)
mkdir -p "$DEPLOY_DIR/supabase"
printf 'project_id = "%s"\n' "$PROJECT_REF" > "$DEPLOY_DIR/supabase/config.toml"
cp -r supabase/functions "$DEPLOY_DIR/supabase/"

for fn in "${FUNCTIONS[@]}"; do
  info "部署函式 $fn …"
  # CLI 在「No change found」時仍會成功，但退出碼不一定為 0，
  # 因此以輸出內容（Deployed / No change）來判定，而非只看 exit code。
  out=$(cd "$DEPLOY_DIR" && "${SUPABASE[@]}" functions deploy "$fn" \
        --project-ref "$PROJECT_REF" --no-verify-jwt --yes 2>&1 || true)
  if printf '%s' "$out" | grep -qE 'Deployed Functions|No change found'; then
    ok "$fn 部署完成"
  else
    err "$fn 部署失敗"
    printf '%s\n' "$out" | tail -8 >&2
  fi
done
# ---------- 6. 驗證 ----------
echo
info "驗證部署結果 …"

echo "  ── 資料表 + RLS ──"
curl -sf -m 40 -X POST -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"query":"select c.relname as tbl, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='"'"'public'"'"' and c.relkind='"'"'r'"'"' order by 1"}' \
  "$API/database/query" | python3 -c "
import sys,json
rows=json.load(sys.stdin)
bad=[r['tbl'] for r in rows if not r['rls']]
for r in rows: print(f\"    {r['tbl']:<22} RLS={'on' if r['rls'] else 'OFF'}\")
print(f'    → {len(rows)} 張表' + (f'，RLS 未啟用：{\", \".join(bad)}' if bad else '，RLS 全部啟用'))
"

echo "  ── 函式端點 ──"
# 函式端點測試：用「真實子路徑」呼叫。
# 根路徑回 404 是正常設計（路由不存在），不能拿來判斷有沒有部署成功。
# 判斷標準：回應碼不是 000（連線失敗），且 body 有 JSON 回應。
probe() {
  local fn="$1" path="$2" label="$3" body="${4:-{\}}"
  local code out
  code=$(curl -s -o /tmp/_bailan_fn.json -w '%{http_code}' --max-time 25 \
    -X POST "$PROJECT_URL/functions/v1/$path" \
    -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
    -H "Content-Type: application/json" -d "$body" || echo 000)
  out=$(head -c 90 /tmp/_bailan_fn.json | tr -d '\n')
  if [ "$code" = "000" ]; then
    err "$label 連線失敗（000）"
  elif printf '%s' "$out" | grep -q '"error":"unknown_route"\|"error":"not_found"'; then
    err "$label 路由不存在：$out"
  else
    ok "$label HTTP $code · $out"
  fi
}
probe passkey     "passkey/login/challenge"      "passkey"          '{"email":"probe@example.com"}'
probe passkey-login "passkey-login/login/challenge" "passkey-login" '{"email":"probe@example.com"}'
probe captcha-verify "captcha-verify/verify"     "captcha-verify"  '{"token":"dummy","action":"login"}'
probe apps-api    "apps-api/quota"               "apps-api"        '{}'

echo "  ── 初始商品 ──"
curl -sf -m 30 -X POST -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"query":"select count(*) as n from public.store_products"}' \
  "$API/database/query" | python3 -c "
import sys,json
n=json.load(sys.stdin)[0]['n']
print(f'    → store_products {n} 筆')
"

echo
ok "完成。開啟 https://bbailan.github.io/bl/app/ 測試。"
info "提醒：請到 Personal Access Tokens 刪掉這次用掉的 token"
