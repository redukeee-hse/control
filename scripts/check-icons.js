'use strict';
// Проверка штатных значков по двум локальным исполняемым файлам, без записи в основной профиль.
const {app}=require('electron');
const path=require('path'),fs=require('fs'),assert=require('node:assert/strict');
const {Store,newDay}=require('../src/store');
const {dateKey}=require('../src/tracker');
const temp=fs.mkdtempSync(path.join(app.getPath('temp'),'control-icon-test-'));
process.env.CONTROL_USER_DATA_DIR=temp;
process.env.CONTROL_DATA_DIR=path.join(temp,'data');
const data=new Store(process.env.CONTROL_DATA_DIR);
const registry=JSON.parse(fs.readFileSync(path.join(app.getPath('appData'),'control-tracker/data/apps.json'),'utf8'));
const day=newDay(dateKey(new Date()));
for(const meta of registry.filter(a=>['ChatGPT','ZCode'].includes(a.name))){
 const idx=data.ensureApp(meta.path);
 day.seconds.set(idx,(day.seconds.get(idx)||0)+60);
 day.total+=60;
}
data.saveRegistry();
data.saveDay(day);
require('../src/win').foreground=()=>null;
app.disableHardwareAcceleration();
app.on('browser-window-created',(_,win)=>{
 win.show=()=>{};
 win.webContents.once('did-finish-load',async()=>{
   try {
     const run=expr=>win.webContents.executeJavaScript(expr,true);
     await new Promise(r=>setTimeout(r,1500));
     const info=await run("Array.from(document.querySelectorAll('.app-row'),row=>[row.querySelector('.app-name').textContent,row.querySelector('img')?.naturalWidth])");
     console.log(info);
     assert.equal(info.length,2);
     assert.ok(info.every(([,w])=>w>0));
     const visible=()=>run("Array.from(document.querySelectorAll('.app-row img.icon-dark,.app-row img.icon-light')).filter(img=>getComputedStyle(img).display!=='none').map(img=>[img.className,img.naturalWidth])");
     assert.deepEqual(await visible(),[['icon-dark',64]]);
     await run("document.getElementById('theme').click()");
     await new Promise(r=>setTimeout(r,500));
     assert.deepEqual(await visible(),[['icon-light',64]]);
     console.log('Official theme icons OK');
     const snap=await run("control.getSnapshot('all')");
     for(const meta of Object.values(snap.apps)){
       assert.ok(['ChatGPT','ZCode'].includes(meta.name));
       fs.writeFileSync(path.join(app.getPath('temp'),'control-checked-'+meta.name+'.png'),Buffer.from(meta.icon.split(',')[1],'base64'));
     }
     app.quit();
   }catch(e){console.error(e);app.exit(1)}
 });
});
require('../main');
