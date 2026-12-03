import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { loadGames, settleRound, buildGame } from '../server/games/index.js';
import { Drbg } from '../server/rng.js';
import { sha256, canonical } from '../server/util.js';
import { normalizeRouletteBets } from '../server/engine/roulette.js';

const root=path.resolve(import.meta.dirname,'..'), games=loadGames(), game=games.get('fortunazoo');
assert.equal(game.math.wheel.length,40);assert.equal(new Set(game.math.wheel).size,40);assert.equal(game.par.rtp,96);
for(let i=0;i<40;i++){
  const number=game.math.wheel[i],stakes=[{id:`animal:${number}`,units:10000},{id:`animal:${number===40?1:number+1}`,units:2000}];
  const {result,win}=settleRound(game,{int:()=>i},12000,stakes);assert.equal(result.number,number);assert.equal(win,384000);assert.equal(result.bets[1].win,0);assert.equal(result.animal.id,number);
  assert.equal(settleRound(game,{int:()=>i},1,[{id:`animal:${number}`,units:1}]).win,38);
}
assert.throws(()=>normalizeRouletteBets(game.math,[{id:'animal:41',amount:1}]));
assert.throws(()=>normalizeRouletteBets(game.math,[{id:'animal:1',amount:1},{id:'animal:1',amount:1}]));
assert.throws(()=>buildGame({...game.def,zoo:{...game.def.zoo,wheel:Array(40).fill(1)}}));
for(let i=0;i<100;i++){const seed=sha256(`zoo-${i}`),stakes=[{id:'animal:1',units:10000}];assert.equal(canonical(game.play(new Drbg(seed),stakes)),canonical(game.play(new Drbg(seed),stakes)));}
const all=game.math.animals.map(a=>({id:`animal:${a.id}`,units:10000}));for(let i=0;i<40;i++)assert.equal(settleRound(game,{int:()=>i},400000,all).win,384000);
console.log('PASS model: forty unique animals, every winning pocket, 96% exact theoretical return, fractional-unit rounding, multi-animal settlement and deterministic replay.');

const address=createServer();address.listen(0,'127.0.0.1');await once(address,'listening');const port=address.address().port;await new Promise(r=>address.close(r));
const origin=`http://127.0.0.1:${port}`,dir=await mkdtemp(path.join(tmpdir(),'vlt-zoo-')),output=path.join(root,'output/zoo-qa');await mkdir(output,{recursive:true});
let server,browser;
async function start(){server=spawn(process.execPath,['server/index.js', '--dev'],{cwd:root,env:{...process.env,PORT:String(port),DATA_DIR:dir,ADMIN_PASSWORD:'zoo-test-admin-only'},stdio:'ignore',windowsHide:true});for(let i=0;i<80;i++){try{if((await fetch(origin+'/api/site')).ok)return;}catch{}await delay(100);}throw Error('Test server unavailable');}
async function stop(){const exited=once(server,'exit');server.kill();await exited;}
try{
  await start();browser=await chromium.launch({channel:'msedge', args: ['--enable-unsafe-swiftshader'],headless:true});const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.url().includes('/assets/zoo/')&&r.status()>=400)errors.push(r.url());});
  let play, access;
  const headers=()=>access?{'X-Play-Session':access}:{};
  const get=async url=>(await context.request.get(origin+url,{headers:headers()})).json(),post=(url,data)=>context.request.post(origin+url,{data,headers:headers()});
  await page.goto(origin+'/play/fortunazoo');await page.waitForSelector('.animal-cell');await page.waitForFunction(()=>!document.querySelector('#demo').disabled);
  assert.equal(await page.locator('.animal-cell').count(),40);assert(await page.locator('#demo').isVisible());
  const viewports = [[1440,1000],[1920,932],[390,844],[320,568],[768,1024],[844,390],[640,360],[1366,768]];
  const inCabinet = locator => locator.evaluate(node => {
    const {top, bottom, left, right, width, height} = node.getBoundingClientRect();
    return width > 0 && height > 0 && top >= 0 && left >= 0 && bottom <= innerHeight && right <= innerWidth;
  });
  for (const [width, height] of viewports) {
    await page.setViewportSize({width, height});
    const pageSize = width <= 360 ? 12 : width <= 700 ? height <= 520 ? 10 : 20 : height <= 520 ? 20 : 40;
    await page.waitForFunction(count => document.querySelectorAll('.animal-cell:not([hidden])').length === count, pageSize);
    assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth && document.documentElement.scrollHeight === innerHeight));
    for (const selector of ['.animal-cell:not([hidden])', '#demo', '#chips', '#ticketBtn']) {
      for (const node of await page.locator(selector).all()) assert(await inCabinet(node), `${selector} fits at ${width}×${height}`);
    }
    assert(await page.locator('#wheelScene').isHidden());
    if (await page.locator('#nextAnimals').isVisible()) {
      await page.getByRole('button',{name:'Apostar a León',exact:true}).click();
      while (await page.locator('#nextAnimals').isEnabled()) await page.locator('#nextAnimals').click();
      assert(await page.getByRole('button',{name:'Apostar a Coatí',exact:true}).isVisible());
      await page.getByRole('button',{name:'Apostar a Coatí',exact:true}).click();
      assert.equal(await page.locator('#total').textContent(),'2,00');
      while (await page.locator('#prevAnimals').isEnabled()) await page.locator('#prevAnimals').click();
      assert.equal(await page.getByRole('button',{name:'Apostar a León',exact:true}).getAttribute('aria-pressed'),'true');
      await page.locator('#clear').click();
    }
    await page.screenshot({path:path.join(output,`betting-${width}x${height}.png`)});
  }
  const cashier=await browser.newContext();
  const adminPost=async (url,data)=>{const res=await cashier.request.post(origin+url,{data});assert.equal(res.status(),200,await res.text());return res.json();};
  const credentials={agency:'admin',name:'VLT-01',password:'zoo-test-terminal-only'};
  await adminPost('/admin/api/login',{username:'admin',password:'zoo-test-admin-only'});
  const terminal=await adminPost('/admin/api/terminals',credentials);
  const account=await adminPost('/admin/api/accounting/accounts',{name:'Caja',currency:'VES',methods:['Efectivo']});
  play=await adminPost(`/admin/api/terminals/${terminal.id}/sessions`,{accountId:account.id,method:'Efectivo',amount:2000});
  const unlock=async()=>{
    const response = await post('/api/terminal/unlock', { sessionId: play.id, pin: play.pin });
    assert.equal(response.status(), 200);
    access = (await response.json()).player.sessionId;
  };
  assert.equal((await post('/api/terminal/login',credentials)).status(),200);
  await unlock();await cashier.close();
  await page.reload();await page.waitForFunction(()=>document.querySelector('#balance').textContent.includes('000'));await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('button',{name:'Apostar a León',exact:true}).click();await page.getByRole('button',{name:'Apostar a León',exact:true}).click();await page.getByRole('button',{name:'Apostar a Tigre',exact:true}).click();assert.equal(await page.locator('#total').textContent(),'3,00');await page.locator('#ticketBtn').click();assert((await page.locator('#basket').textContent()).includes('76,80'));await page.getByRole('button',{name:'Cerrar boleto'}).click();
  await page.getByRole('button',{name:'Quitar ficha de León',exact:true}).click();assert.equal(await page.locator('#total').textContent(),'2,00');await page.getByRole('button',{name:'Apostar a León',exact:true}).click();
  const firstResponse=page.waitForResponse(r=>r.url().endsWith('/api/spin')&&r.request().method()==='POST');await page.getByRole('button',{name:'Girar ruleta',exact:true}).dblclick();const raw=await firstResponse,first=await raw.json(),firstPayload=raw.request().postDataJSON();await page.waitForSelector('#result:not([hidden])');
  assert.equal(first.bet,3);assert.equal(first.balance,2000-first.bet+first.win);assert.equal(await page.locator('#wheel').getAttribute('data-pocket'),String(first.result.number));assert.equal((await get('/api/history?game=fortunazoo')).length,1);
  await page.getByRole('button',{name:'Verificar giro',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.verification').textContent.includes('Verificado'));
  await page.getByRole('button',{name:'Repetición',exact:true}).click();await page.waitForSelector('#result:not([hidden])');assert.equal((await get('/api/history?game=fortunazoo')).length,1);
  for (const [width, height] of viewports) {
    await page.setViewportSize({width, height});
    assert(await inCabinet(page.locator('#newBet')));
    assert(await inCabinet(page.locator('#result')));
    const frame = await page.locator('.wheel-frame').boundingBox();
    assert(frame && frame.width > 80 && Math.abs(frame.width - frame.height) < 1);
    if (width >= 960 && width / height >= 1.2) {
      const result = await page.locator('#result').boundingBox();
      assert(frame.x + frame.width / 2 >= width * .4, 'The desktop wheel is closer to the center');
      assert(result.x - frame.x - frame.width <= 48, 'The result stays next to the wheel');
    }
    await page.waitForFunction(() => {
      const wheel = document.querySelector('#wheel').getBoundingClientRect();
      return Math.abs(wheel.width - document.querySelector('.wheel-frame').clientWidth) < 2;
    });
    assert(await inCabinet(page.locator('#wheel')));
    await page.screenshot({path:path.join(output,`result-${width}x${height}.png`)});
  }
  await page.reload();await page.waitForSelector('#result:not([hidden])');assert.equal(await page.locator('#wheel').getAttribute('data-pocket'),String(first.result.number));
  await page.locator('#edit').click();
  assert.equal(await page.locator('#total').textContent(),'3,00');
  assert(await page.getByRole('button',{name:'Apostar a León',exact:true}).isVisible());
  await page.locator('#historyBtn').click();
  await page.getByRole('button',{name:'Ver giro',exact:true}).click();
  await page.waitForSelector('#result:not([hidden])');
  await page.getByRole('button',{name:'Nueva jugada',exact:true}).click();await page.getByRole('button',{name:'Apostar a Guacamayo',exact:true}).click();
  let intercepted=0;await page.route('**/api/spin',async route=>{intercepted++;if(intercepted===1){await route.fetch();await route.abort('connectionfailed');}else await route.continue();});
  await page.getByRole('button',{name:'Girar ruleta',exact:true}).click();await page.waitForSelector('#result:not([hidden])');assert.equal(intercepted,2);await page.unroute('**/api/spin');assert.equal((await get('/api/history?game=fortunazoo')).length,2);
  await page.getByRole('button',{name:'Nueva jugada',exact:true}).click();await page.getByRole('button',{name:'Apostar a Cocodrilo',exact:true}).click();
  await page.route('**/api/spin',async route=>{await route.fetch();await route.abort('connectionfailed');});await page.getByRole('button',{name:'Girar ruleta',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('Recarga'));
  assert(await page.locator('#spin').isDisabled());assert(await page.locator('#clear').isDisabled());await page.unroute('**/api/spin');await page.reload();await page.waitForSelector('#result:not([hidden])');assert.equal((await get('/api/history?game=fortunazoo')).length,3);
  await page.getByRole('button',{name:'Nueva jugada',exact:true}).click();await page.emulateMedia({reducedMotion:'no-preference'});await page.getByRole('button',{name:'Apostar a Mariposa',exact:true}).click();await page.getByRole('button',{name:'Girar ruleta',exact:true}).click();await page.waitForSelector('#skip:not([hidden])');await delay(300);await page.getByRole('button',{name:'Ver resultado',exact:true}).click();await page.waitForSelector('#result:not([hidden])');
  assert.equal((await get('/api/history?game=fortunazoo')).length,4);
  // The same rendering formula must stop under the fixed pointer for every animal.
  const wheelPage=await context.newPage();await wheelPage.route('**/__wheel-test',r=>r.fulfill({contentType:'text/html',body:'<div id="testWheel" style="width:500px;height:500px"></div>'}));await wheelPage.goto(origin+'/__wheel-test');
  const pockets=await wheelPage.evaluate(async order=>{const {ZooWheel}=await import('/js/zoo-wheel.js');const wheel=new ZooWheel(document.querySelector('#testWheel'),order);await wheel.ready;const out=[];for(let n=1;n<=40;n++){await wheel.spin(n,{reduced:true});out.push(Number(wheel.canvas.dataset.pocket));}return out;},game.math.wheel);assert.deepEqual(pockets,Array.from({length:40},(_,i)=>i+1));
  const alphas=await wheelPage.evaluate(async()=>{const values=[];for(const suffix of ['a','b']){const i=new Image();i.src=`/assets/zoo/animals-${suffix}-v2.png`;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.drawImage(i,0,0);values.push(x.getImageData(0,0,1,1).data[3]);}return values;});assert.deepEqual(alphas,[0,0]);await wheelPage.close();
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  for (const [number, name, caption] of [[1,'León','Retorno 38,40'],[2,'Tigre','Sin premio']]) {
    await page.getByRole('button',{name:'Nueva jugada',exact:true}).click();
    await page.getByRole('button',{name:'Apostar a León',exact:true}).click();
    const {result, win} = settleRound(game,{int:()=>game.math.wheel.indexOf(number)},10000,[{id:'animal:1',units:10000}]);
    const balance = 1999 + win/10000;
    await page.route('**/api/spin',r=>r.fulfill({json:{roundId:'UI-ZOO',bet:1,win:win/10000,balance,result}}));
    await page.getByRole('button',{name:'Girar ruleta',exact:true}).click();
    await page.waitForSelector('#result:not([hidden])');
    assert.equal(await page.locator('#hubTitle').textContent(),name);
    assert.equal(await page.locator('#balance').textContent(),balance.toFixed(2).replace('.',','));
    assert.equal(await page.locator('#result > strong').textContent(),caption);
    assert.equal(await page.locator('#wheel').getAttribute('data-pocket'),String(number));
    await page.screenshot({path:path.join(output,number === 1 ? 'winning-ticket.png' : 'losing-ticket.png')});
    await page.unroute('**/api/spin');
  }
  await page.getByRole('link',{name:'Volver al lobby'}).click();await page.waitForURL('**/terminal');
  await page.goto(origin+'/');await page.waitForSelector('a[href="/play/fortunazoo"]');assert.equal(await page.locator('#grid .card').count(),games.size);
  await page.goto(origin+'/play/ruleta-eclipse');await page.waitForSelector('canvas');
  await page.goto(origin+'/play/panda-zen');await page.getByRole('button',{name:'GIRAR',exact:true}).waitFor();
  await page.getByRole('button',{name:'Volver al lobby'}).press('Enter',{noWaitAfter:true});await page.waitForURL('**/terminal');
  const beforeRestart=(await get('/api/me')).balance;
  await stop();await start();await unlock();const duplicate=await (await post('/api/spin',firstPayload)).json();assert.deepEqual(duplicate,first);assert.equal((await get('/api/me')).balance,beforeRestart);
  assert.equal((await post('/api/spin',{...firstPayload,bets:[{id:'animal:1',amount:1}]})).status(),409);
  const audit=spawnSync(process.execPath,['tools/verify-ledger.js',path.join(dir,'ledger.jsonl'),path.join(dir,'state.json')],{cwd:root,encoding:'utf8',windowsHide:true});assert.equal(audit.status,0,audit.stdout+audit.stderr);console.log(audit.stdout.trim());assert.deepEqual(errors,[]);
  console.log('PASS FortunaZoo: 40 animal choices, responsive art, betting chips, exact pointer on all 40 pockets, replay without charge, wallet, double click, lost responses, reload/restart recovery, audit, alpha and existing-game regression.');
}finally{await browser?.close();if(server?.exitCode===null)await stop();await rm(dir,{recursive:true,force:true});}
