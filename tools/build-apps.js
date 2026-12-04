#!/usr/bin/env node
/* =========================================================
   build-apps.js
   ---------------------------------------------------------
   從 app/apps.registry.json 產生每個產品線的子站 index.html
   用法：node tools/build-apps.js
   新增產品時：只要在 registry 加一筆，跑一次這個指令即可

   設計：
     - registry 欄位支援 {zh, en} 雙語物件，也支援純字串（自動視為 zh）
     - 產生的頁面自動含：i18n 雙語、SVG 圖示、語言切換器、safe-area
   ========================================================= */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const REGISTRY = path.join(ROOT, 'app', 'apps.registry.json');
const TEMPLATE = path.join(ROOT, 'apps', '_template.html');
const OUT_DIR = path.join(ROOT, 'apps');

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* registry 欄位可能是 {zh,en} 或純字串 → 拆成兩個語言版本 */
function bi(field) {
  if (field == null) return { zh: '', en: '' };
  if (typeof field === 'string') return { zh: field, en: field };
  return { zh: field.zh || '', en: field.en || field.zh || '' };
}

function main() {
  const reg = JSON.parse(fs.readFileSync(REGISTRY, 'utf8'));
  const tpl = fs.readFileSync(TEMPLATE, 'utf8');
  const apps = reg.apps || [];

  let made = 0;
  let skipped = 0;

  for (const app of apps) {
    // BAILAN ID 已有自己的成熟子站（id/），不覆蓋
    if (app.key === 'id') {
      console.log('  skip  ' + app.key + ' (沿用既有 /id/)');
      skipped++;
      continue;
    }
    // BAILAN TOOLS 已有實作內容（tools.js / tools.css），不覆蓋
    if (app.key === 'tools' && fs.existsSync(path.join(OUT_DIR, 'tools', 'tools.js'))) {
      console.log('  skip  ' + app.key + ' (已有實作 tools.js，保留)');
      skipped++;
      continue;
    }
    // BAILAN CLOUD 已有完整工作區實作（cloud.js / cloud.css），不覆蓋
    if (app.key === 'cloud' && fs.existsSync(path.join(OUT_DIR, 'cloud', 'cloud.js'))) {
      console.log('  skip  ' + app.key + ' (已有實作 cloud.js，保留)');
      skipped++;
      continue;
    }

    const dir = path.join(OUT_DIR, app.key);
    fs.mkdirSync(dir, { recursive: true });

    const tagline = bi(app.tagline);
    const desc = bi(app.desc);
    const statusLabel = bi(app.statusLabel);

    const html = tpl
      .replace(/__KEY__/g, esc(app.key))
      .replace(/__NAME__/g, esc(app.name))
      .replace(/__ICON__/g, esc(app.icon || 'tools'))
      .replace(/__TAGLINE_ZH__/g, esc(tagline.zh))
      .replace(/__TAGLINE_EN__/g, esc(tagline.en))
      .replace(/__DESC_ZH__/g, esc(desc.zh))
      .replace(/__DESC_EN__/g, esc(desc.en))
      .replace(/__STATUS_ZH__/g, esc(statusLabel.zh || '已啟用'))
      .replace(/__STATUS_EN__/g, esc(statusLabel.en || 'Live'))
      .replace(/__REQUIRES_LOGIN__/g, app.requiresLogin ? '1' : '0');

    const out = path.join(dir, 'index.html');
    fs.writeFileSync(out, html, 'utf8');
    console.log('  build ' + app.key + ' → apps/' + app.key + '/index.html');
    made++;
  }

  // 清掉 registry 已移除的舊目錄
  const keys = new Set(apps.map(a => a.key));
  for (const d of fs.readdirSync(OUT_DIR)) {
    const full = path.join(OUT_DIR, d);
    if (!fs.statSync(full).isDirectory()) continue;
    if (d === '_shared') continue;
    if (!keys.has(d)) {
      fs.rmSync(full, { recursive: true, force: true });
      console.log('  clean ' + d + '/ (registry 已移除)');
    }
  }

  console.log('\n完成：' + made + ' 個子站已產生，' + skipped + ' 個沿用既有實作。');
}

main();
