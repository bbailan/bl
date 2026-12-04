/* =========================================================
   BAILAN · 視口高度同步（共用）
   ---------------------------------------------------------
   解決 iOS Safari / PWA 獨立模式下的兩���問題：

   1) 「版面視口」vs「可視視口」
      iOS Safari 的版面視口高度 = 可視視口 + 網址列高度。
      因此 position:fixed 的元素若以 100% / 100vh 為基準，
      位置會比實際畫面低，捲動時整個框架（底欄）跟著跑。
      解法：改用 absolute + 固定外殼（見 app.css），
            並把真實可視高度寫進 --vh。

   2) 網址列收合 / 鍵盤彈出
      這兩個事件都會改變可視視口高度，
      必須即時同步 --vh，否則外殼高度與畫面不符，出現偏移。

   實作：
      · 優先用 visualViewport.height（真實可視高度）
      · 不支援時退回 innerHeight
      · 寫入 documentElement.style.setProperty('--vh', h + 'px')
      · 以 requestAnimationFrame 防抖，避免捲動時過度重繪

   使用方式：在 <head> 引入
     <script src="../assets/viewport.js"></script>
   ========================================================= */

(function () {
  'use strict';

  var root = document.documentElement;
  var last = 0;
  var ticking = false;

  /* ---- 鍵盤偵測 ------------------------------------------------
     iOS 鍵盤彈出時 visualViewport.height 會驟減，
     若直接同步會讓整個 App 外殼縮小、輸入框被鍵盤遮住。
     判斷方式：可視視口大幅縮小（>120px）且版面視口未變 → 視為鍵盤。
     鍵盤期間凍結 --vh，只在鍵盤收起後才重新量測。 */
  var kbTimer = null;
  var keyboardOpen = false;

  function looksLikeKeyboard(vvH) {
    if (!vvH) return false;
    var layoutH = window.innerHeight;
    // 可視視口比版面視口矮很多 → 鍵盤佔用了下半部
    return (layoutH - vvH) > 120;
  }

  function measure() {
    ticking = false;
    var vv = window.visualViewport;

    if (looksLikeKeyboard(vv && vv.height)) {
      keyboardOpen = true;
      return; // 凍結高度，等鍵盤收起
    }
    if (keyboardOpen) {
      keyboardOpen = false;
      if (kbTimer) { window.clearTimeout(kbTimer); kbTimer = null; }
    }

    // visualViewport.height 才是「當下真正看得到的高度」
    var h = vv && vv.height ? vv.height : window.innerHeight;

    // 避免小數造成的 sub-pixel 抖動
    h = Math.round(h);
    if (!h || h === last) return;
    last = h;

    root.style.setProperty('--vh', h + 'px');
    // 同步幾個常見別名，避免各頁 CSS 用到不同變數名
    root.style.setProperty('--vh-d', h + 'px');
    root.style.setProperty('--vvh', h + 'px');
  }

  function schedule() {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(measure);
  }

  // 初始
  measure();

  // 視口尺寸變化（旋轉、分割畫面、鍵盤）
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('orientationchange', schedule, { passive: true });

  // visualViewport：鍵盤彈出、網址列收合都會觸發
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', schedule, { passive: true });
    window.visualViewport.addEventListener('scroll', schedule, { passive: true });
  }

  // 鍵盤收起動畫約 250ms，收完再補量一次
  function delayedMeasure() {
    if (kbTimer) window.clearTimeout(kbTimer);
    kbTimer = window.setTimeout(function () {
      kbTimer = null;
      keyboardOpen = false;
      measure();
    }, 320);
  }
  document.addEventListener('focusout', delayedMeasure);
  window.addEventListener('blur', delayedMeasure);

  // 頁面從背景切回前景時（從 Safari 切回 App 等）重新量測
  window.addEventListener('pageshow', schedule, { passive: true });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) schedule();
  });

  // iOS 偶爾在轉場後尺寸才更新，延遲補一次
  window.setTimeout(measure, 300);
  window.setTimeout(measure, 1200);
})();
