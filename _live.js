const puppeteer = require('puppeteer-core');
(async () => {
  const b = await puppeteer.launch({executablePath:'/usr/bin/chromium',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
  const p = await b.newPage();
  await p.setCacheEnabled(false);
  await p.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
  const errs=[], bad=[];
  p.on('pageerror', e=>errs.push('JS: '+e.message));
  p.on('console', m=>{ if(m.type()==='error') errs.push('C: '+m.text().slice(0,100)); });
  p.on('response', r=>{ if(r.status()>=400) bad.push(r.status()+' '+r.url()); });

  await p.goto('https://bbailan.github.io/bl/app/', {waitUntil:'networkidle2', timeout:40000});
  await new Promise(r=>setTimeout(r,1500));
  const info = await p.evaluate(()=>({
    title: document.title,
    cells: document.querySelectorAll('.app-cell').length,
    tabs: Array.from(document.querySelectorAll('.tab')).map(x=>x.dataset.tab),
    manifest: document.querySelector('link[rel=manifest]')?.href,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth+1
  }));
  console.log('線上 /app/ :', JSON.stringify(info,null,1));
  await p.screenshot({path:'/tmp/live-app.png'});

  // 切換分頁
  for (const t of ['tools','account','more','apps']) {
    await p.click(`.tab[data-tab="${t}"]`); await new Promise(r=>setTimeout(r,350));
    const ok = await p.$eval(`#page-${t}`, el=>!el.hidden);
    process.stdout.write(`${t}:${ok?'✅':'❌'} `);
  }
  console.log('');

  // 舊 hub 轉址
  await p.goto('https://bbailan.github.io/bl/hub/', {waitUntil:'networkidle2', timeout:30000});
  await new Promise(r=>setTimeout(r,800));
  console.log('舊 /hub/ →', p.url(), p.url().includes('/app/')?'✅':'❌');

  console.log('HTTP>=400:', bad.filter(x=>!x.includes('favicon')).join(', ') || '✅ 無');
  console.log('JS 錯誤:', errs.filter(x=>!x.includes('favicon')).join(' | ') || '✅ 無');
  await b.close();
})();
