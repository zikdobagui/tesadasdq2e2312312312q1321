const fs = require('fs');
const vm = require('vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const built = fs.readFileSync(require.resolve('../build/miniApp'), 'utf8');
const start = built.indexOf('function miniAppHtml()');
const end = built.indexOf('\nfunction registerMiniAppRoutes', start);
const html = new Function(built.slice(start,end) + '; return miniAppHtml();')();
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
function page(tg) {
  const elements = new Map();
  const messages = [];
  const root = { innerHTML:'', className:'' };
  const panel = { classList:{remove(){},add(){}}, innerHTML:'', focus(){}, scrollIntoView(){}, querySelector(){return null},querySelectorAll(){return []} };
  const context = vm.createContext({ window:tg ? {Telegram:{WebApp:tg}} : {}, alert:message=>messages.push(message), Intl, URLSearchParams, location:{search:'',origin:'https://example.test'}, document:{getElementById:id=>id==='app'?root:id==='workPanel'?panel:(elements.has(id)?elements.get(id):(elements.set(id,{addEventListener(){}}),elements.get(id))),querySelectorAll:()=>[]}, fetch:async()=>({ok:false,json:async()=>({message:'Abra pelo Telegram'})}), matchMedia:()=>({matches:true}) });
  vm.runInContext(script,context);
  return { root, panel, elements, messages, run:code=>vm.runInContext(code,context) };
}
const data = { user:{displayName:'Cliente <teste>',telegramId:123,termsAcceptedAt:'2026-01-01'}, balance:1450.75,summary:{feeDisplay:'R$ 0,50 + 3% (serviço mínimo R$ 0,70)'},totals:{deposits:200,withdraws:50},affiliate:{totalCommission:0,lastCommissions:[],percent:20,referralsCount:0},savedPixKeys:[], deposits:[{amount:200,status:'COMPLETO',statusLabel:'Aprovado',createdAt:'2026-12-10T12:00:00Z'}],withdraws:[{amount:50,status:'PENDENTE',statusLabel:'Pendente',createdAt:'2026-12-12T12:00:00Z'}] };
test('dashboard escapes user names, shows recent movements in date order and all actions',()=>{
 const p=page();p.run('render('+JSON.stringify(data)+')');
 assert.ok(p.root.innerHTML.includes('Cliente &lt;teste&gt;'));
 assert.ok(p.root.innerHTML.indexOf('Saque PIX')<p.root.innerHTML.indexOf('Depósito PIX'));
 for(const action of ['deposit','withdraw','extract','affiliates','api']) assert.ok(p.root.innerHTML.includes('data-action="'+action+'"'));
 assert.ok(p.root.innerHTML.includes('data-status="PENDENTE"'));
});
test('empty dashboard offers first deposit; extract stays empty and readable',()=>{
 const p=page();p.run('render('+JSON.stringify({...data,deposits:[],withdraws:[]})+')');
 assert.ok(p.root.innerHTML.includes('Fazer um depósito'));
 p.run('openExtract()');assert.ok(p.panel.innerHTML.includes('Nenhuma movimentação ainda'));
});
test('loading and permission failure offer recovery',async()=>{
 const p=page({initData:'test',ready(){},expand(){}});assert.ok(p.root.innerHTML.includes('skeleton'));
 await p.run('boot()');assert.ok(p.root.innerHTML.includes('Tentar novamente'));
 assert.ok(p.root.innerHTML.includes('Abra pelo Telegram'));
});
test('outside Telegram without a session shows the ID + password login form',async()=>{
 const p=page();
 assert.ok(p.root.innerHTML.includes('id="loginForm"'));
 assert.ok(p.root.innerHTML.includes('ID do usuário'));
 assert.ok(p.root.innerHTML.includes('type="password"'));
 assert.ok(p.root.innerHTML.includes('/senhaweb'));
});

test('shortcut uses Telegram native prompt and only confirms on success event',()=>{
 let calls=0; const events={};
 const tg={initData:'test',ready(){},expand(){},isVersionAtLeast:v=>v==='8.0',addToHomeScreen(){calls++},checkHomeScreenStatus:cb=>cb('missed'),onEvent:(name,cb)=>events[name]=cb};
 const p=page(tg);p.run('render('+JSON.stringify(data)+')');
 assert.ok(p.root.innerHTML.includes('data-action="home-screen"'));
 p.run('openAction("home-screen")');assert.equal(calls,1);
 assert.equal(p.elements.get('homeScreenButton').disabled,false);
 events.homeScreenAdded();assert.equal(p.elements.get('homeScreenButton').disabled,true);
 p.run('openAction("home-screen")');assert.equal(calls,1);
});
test('unsupported device and browser show guidance; unknown status allows request',()=>{
 const p=page();p.run('openAction("home-screen")');assert.match(p.messages[0],/Telegram atualizado/);
 for(const status of ['unknown','unsupported','added']) {
  let calls=0;
  const q=page({initData:'test',ready(){},expand(){},isVersionAtLeast:()=>true,addToHomeScreen(){calls++},checkHomeScreenStatus:cb=>cb(status)});
  q.run('render('+JSON.stringify(data)+')');q.run('openAction("home-screen")');
  assert.equal(calls,status==='unknown'?1:0);
 }
});
test('older Telegram and native prompt failure are handled without claiming success',()=>{
 let calls=0;
 const p=page({initData:'test',ready(){},expand(){},isVersionAtLeast:()=>false,addToHomeScreen(){calls++}});
 p.run('openAction("home-screen")');assert.equal(calls,0);assert.equal(p.messages.length,1);
 const q=page({initData:'test',ready(){},expand(){},isVersionAtLeast:()=>true,addToHomeScreen(){throw Error('unsupported')}});
 q.run('openAction("home-screen")');assert.match(q.messages[0],/Não foi possível/);
});
