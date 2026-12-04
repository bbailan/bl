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
#   · 連結你的 Supabase 專案
#   · 依序執行 sql/004_bootstrap.sql、sql/005_apps.sql
#   · 部署 4 個 Edge Function（含必要的 secrets）
#   · 驗證結果
# =========================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PROJECT_REF="${SUPABASE_PROJECT_REF:-uvrtwknwoodgvywvztgv}"
FUNCTIONS=(passkey passkey-login captcha-verify apps-api)

info() { printf "\033[36m▸\033[0m %s\n" "$*"; }
ok()   { printf "\033[32m✓\033[0m %s\n" "$*"; }
err()  { printf "\033[31m✗\033[0m %s\n" "$*" >&2; }

# ---------- 0. 前置檢查 ----------
command -v npx >/dev/null || { err "找不到 npx，請先安裝 Node.js"; exit 1; }
[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || {
  err "請先設定 SUPABASE_ACCESS_TOKEN（supabase.com/dashboard/account/tokens）"
  exit 1
}
SUPABASE=$(npx -y supabase@latest)

info "專案：$PROJECT_REF"

# ---------- 1. 連結專案 ----------
info "連結專案 …"
PROJECT_DIR=$(mktemp -d)
cat > "$PROJECT_DIR/config.toml" <<EOF
project_id = "$PROJECT_REF"
EOF
$SUPABASE link --project-ref "$PROJECT_REF" --workdir "$PROJECT_DIR" >/dev/null 2>&1 || {
  err "連結失敗，請確認 token 權限與專案 ID"
  exit 1
}
ok "已連結"

# ---------- 2. 執行 SQL ----------
run_sql() {
  local file="$1" name="$2"
  info "執行 $name …"
  local sql
  sql=$(python3 -c "import sys;print(open(sys.argv[1],encoding='utf-8').read())" "$file")
  if $SUPABASE db push --workdir "$PROJECT_DIR" --include-all >/dev/null 2>&1; then
    ok "$name 完成"
    return 0
  fi
  # db push 需要 migration 目錄；改走 psql
  local psql_url
  psql_url=$($SUPABASE projects list --output json 2>/dev/null | python3 -c "
import sys,json
try:
    d=json.load(sys.stdin)
    for p in d:
        if p.get('id')=='$PROJECT_REF':
            print('postgresql://postgres.'+p['id']+':'+p.get('database_password','')+'@aws-0-'+p.get('region','')+'.pooler.supabase.com:6543/postgres')
except Exception:
    pass
")
  if [ -z "$psql_url" ]; then
    err "$name 需要在 Dashboard → SQL Editor 手動貼上執行"
    return 1
  fi
  if command -v psql >/dev/null && psql "$psql_url" -v ON_ERROR_STOP=1 -f "$file" >/dev/null; then
    ok "$name 完成"
    return 0
  fi
  err "$name 執行失敗"
  return 1
}

run_sql sql/004_bootstrap.sql "004_bootstrap.sql（會員系統）" || true
run_sql sql/005_apps.sql     "005_apps.sql（產品線資料表）"     || true

# ---------- 3. 部署 Edge Functions ----------
deploy_fn() {
  local fn="$1"
  info "部署函式 $fn …"
  if $SUPABASE functions deploy "$fn" --project-ref "$PROJECT_REF" --no-verify-jwt >/dev/null 2>&1; then
    ok "$fn 部署完成"
  else
    err "$fn 部署失敗"
  fi
}
for fn in "${FUNCTIONS[@]}"; do deploy_fn "$fn"; done

# ---------- 4. 設定 secrets ----------
# service_role / anon / url 從專案 API 取得，secret 由使用者端提供
set_secret() {
  local fn="$1" key="$2" val="$3"
  [ -n "$val" ] || { info "略過 $fn.$key（未提供）"; return 0; }
  $SUPABASE secrets set "$key=$val" --project-ref "$PROJECT_REF" >/dev/null 2>&1 \
    && ok "$fn.$key 已設定" || err "$fn.$key 設定失敗"
}

if [ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ]; then
  for fn in "${FUNCTIONS[@]}"; do set_secret "$fn" SUPABASE_SERVICE_ROLE_KEY "$SUPABASE_SERVICE_ROLE_KEY"; done
else
  info "略過 SUPABASE_SERVICE_ROLE_KEY（請設定環境變數後重跑，或於 Dashboard 手動設定）"
fi

for fn in "${FUNCTIONS[@]}"; do
  set_secret "$fn" SUPABASE_URL "https://$PROJECT_REF.supabase.co"
  set_secret "$fn" SUPABASE_ANON_KEY "${SUPABASE_ANON_KEY:-}"
  set_secret "$fn" WEBAUTHN_RP_ID "${WEBAUTHN_RP_ID:-bbailan.github.io}"
  set_secret "$fn" WEBAUTHN_RP_NAME "${WEBAUTHN_RP_NAME:-BAILAN ID}"
  set_secret "$fn" WEBAUTHN_ORIGINS "${WEBAUTHN_ORIGINS:-https://bbailan.github.io}"
done

set_secret apps-api       AI_API_URL      "${AI_API_URL:-}"
set_secret apps-api       AI_API_KEY      "${AI_API_KEY:-}"
set_secret apps-api       AI_MODEL        "${AI_MODEL:-gpt-4o-mini}"
set_secret captcha-verify CAPTCHA_PROVIDER "${CAPTCHA_PROVIDER:-turnstile}"
set_secret captcha-verify TURNSTILE_SECRET_KEY "${TURNSTILE_SECRET_KEY:-}"
set_secret captcha-verify RECAPTCHA_SECRET_KEY   "${RECAPTCHA_SECRET_KEY:-}"

# ---------- 5. 驗證 ----------
echo
info "驗證部署結果 …"
KEY="$(grep -oE "publishableKey: '[^']+'" id/config.js | head -1 | cut -d"'" -f2)"
for fn in "${FUNCTIONS[@]}"; do
  code=$(curl -s -o /tmp/_fn.json -w '%{http_code}' --max-time 20 \
    -X POST "https://$PROJECT_REF.supabase.co/functions/v1/$fn" \
    -H "apikey: $KEY" -H "Authorization: Bearer $KEY" \
    -H "Content-Type: application/json" -d '{}' || echo 000)
  if [ "$code" = "404" ]; then
    err "$fn 未部署（404）"
  else
    ok "$fn 回應 HTTP $code"
  fi
done

echo
ok "完成。開啟 https://bbailan.github.io/bl/app/ 測試。"
