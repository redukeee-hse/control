'use strict';
// Synthetic Control and Comet profiles in a new temporary directory.
const {app}=require('electron');
const path=require('path'),fs=require('fs'),assert=require('node:assert/strict');
const {Store,newDay}=require('../src/store');
const {dateKey}=require('../src/tracker');
const temp=fs.mkdtempSync(path.join(app.getPath('temp'),'control-icon-test-'));
process.env.CONTROL_USER_DATA_DIR=temp;
process.env.CONTROL_DATA_DIR=path.join(temp,'data');
process.env.LOCALAPPDATA=temp;
const data=new Store(path.join(temp,'data'));
assert.equal(data.dir,path.join(temp,'data'));
require('../test/favicon-fixture')(path.join(temp,'Perplexity','Comet','User Data'));
const hosts=['one.test','two.test'];
const day=newDay(dateKey(new Date()));
const idx=data.ensureApp('C:\\Apps\\comet.exe');
day.total=(hosts.length+1)*60;
day.seconds.set(idx,day.total);
day.sites=[...hosts,'control-fallback.invalid'].map(h=>[idx,h,60]);
day.sessions=day.sites.map(([,h],i)=>[idx,h,i*60,60]);
data.saveRegistry();
data.saveDay(day);
require('../src/win').foreground=()=>null;
app.disableHardwareAcceleration();
app.on('browser-window-created',(_,win)=>{
 win.show=()=>{};
 win.webContents.once('did-finish-load',async()=>{
   try {
     const run=expr=>win.webContents.executeJavaScript(expr,true);
     const wait=ms=>new Promise(r=>setTimeout(r,ms));
     await wait(1500);
     const count=selector=>run("Array.from(document.querySelectorAll('"+selector+" img.site-icon')).filter(i=>i.naturalWidth && i.offsetWidth).length");
     console.log('Domains',hosts.length,'Icons',await count('#sites'),'Fallback',await run("document.querySelectorAll('#sites .site-fallback').length"));
     assert.ok(hosts.length>0);
     assert.equal(await count('#sites'),hosts.length);
     assert.equal(await run("document.querySelectorAll('#sites .site-fallback').length"),1);
     await run("document.getElementById('theme').click()");
     await wait(500);
     assert.equal(await count('#sites'),hosts.length);
     await run("document.querySelector('.site-link img').click()");
     await wait(500);
     assert.ok(await count('#reportTable')>0);
     await run("document.querySelector('[data-kind=site]').click()");
     await wait(500);
     assert.ok(await count('#reportTable')>0);
     console.log('Themes and reports OK');
     app.quit();
   }catch(e){console.error(e);app.exit(1)}
 });
});
require('../main');
