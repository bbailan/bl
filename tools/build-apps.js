#!/usr/bin/env node
/* =========================================================
   build-apps.js
   ---------------------------------------------------------
   從 hub/apps.registry.json 產生每個產品線的子站 index.html
   用法：node tools/build-apps.js
   新增產品時：只要在 registry 加一筆，跑一次這個指令即可
   ========================================================= */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const REGISTRY = path.join(ROOT, 'hub', 'apps.registry.json');
const TEMPLATE = path.join(ROOT, 'apps', '_template.html');
const OUT_DIR = path.join(ROOT, 'apps');

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function main() {
  const reg = JSON.parse(fs.readFileSync(REGISTRY, 'utf8'));
  const tpl = fs.readFileSync(TEMPLATE, 'utf8');
  const apps = reg.apps || [];

  let made = 0;

  for (const app of apps) {
    // BAILAN ID 已有自己的成熟子站（id/），不覆蓋
    if (app.key === 'id') {
      console.log('  skip  ' + app.key + ' (沿用既有 /id/)');
      continue;
    }

    const dir = path.join(OUT_DIR, app.key);
    fs.mkdirSync(dir, { recursive: true });

    const html = tpl
      .replace(/__KEY__/g, esc(app.key))
      .replace(/__NAME__/g, esc(app.name))
      .replace(/__ICON__/g, esc(app.icon || '◆'))
      .replace(/__TAGLINE__/g, esc(app.tagline || ''))
      .replace(/__DESC__/g, esc(app.desc || ''))
      .replace(/__STATUS__/g, esc(app.statusLabel || '已啟用'))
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

  console.log('\n完成：' + made + ' 個子站已產生。');
}

main();
