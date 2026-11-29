'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || (fs.existsSync('/var/data') ? '/var/data' : __dirname);
const DATA_FILE = path.join(DATA_DIR, 'world-state.json');
const INDEX = path.join(__dirname, 'index.html');
const MAX_MESSAGE = 8 * 1024 * 1024;
const clients = new Map();
const state = {
  epoch: crypto.randomUUID(), seed: null, lands: {}, listings: [], prices: {}, hist: {}, ore: {},
  galleries: {}, mines: {}, terra: {}, players: {}, records: {}, backups: {}, offers: {}
};
function load() {
  try { const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); Object.assign(state, d); }
  catch (e) { if (e.code !== 'ENOENT') console.error('State load error:', e.message); }
}
let saveTimer;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.mkdirSync(DATA_DIR, { recursive: true }); const tmp = DATA_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(state)); fs.renameSync(tmp, DATA_FILE); }
    catch (e) { console.error('State save error:', e.message); }
  }, 250);
}
function send(ws, obj) { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj)); }
function broadcast(obj, except) { for (const ws of clients.keys()) if (ws !== except) send(ws, obj); }
function publicPlayers() { return [...clients.values()].map(p => ({ id:p.id, name:p.name, scene:p.scene || 'world' })); }
function landKey(m) { return `${Number(m.cx)},${Number(m.cz)}`; }
function safeName(s) { return String(s || '탐사자').replace(/[<>\u0000-\u001f]/g, '').slice(0, 18) || '탐사자'; }
function ownerLand(k, id) { const l = state.lands[k]; return l && l.owner === id ? l : null; }
function broadcastLands() { broadcast({ t:'lands', lands:state.lands }); }
function handle(ws, m) {
  const p = clients.get(ws); if (!p && m.t !== 'hello' && m.t !== 'bkget' && m.t !== 'bkput') return;
  switch (m.t) {
    case 'hello': {
      if (p) return;
      const pid = String(m.pid || '');
      const prior = pid ? Object.entries(state.players).find(([,v]) => v && v.pid === pid) : null;
      const id = prior ? prior[0] : crypto.randomUUID();
      const name = safeName(m.name);
      if (!state.seed) state.seed = String(m.seed || '지각-세계');
      const player = { id, pid, name, scene:'world', x:0,y:0,z:0,ry:0,sp:0,rd:0, gallery:m.gallery || {items:[],furn:[]} };
      clients.set(ws, player); state.players[id] = { name, pid:player.pid, lastSeen:Date.now() };
      send(ws, { t:'welcome', id, epoch:state.epoch, seed:state.seed, terra:state.terra, prices:state.prices, hist:state.hist, ore:state.ore, lands:state.lands, listings:state.listings, players:publicPlayers() });
      broadcast({ t:'players', list:publicPlayers() });
      persist(); break;
    }
    case 'pos': Object.assign(p, {x:+m.x||0,y:+m.y||0,z:+m.z||0,ry:+m.ry||0,sp:+m.sp||0,rd:m.rd?1:0,scene:String(m.scene||'world').slice(0,80)}); broadcast({ ...m, t:'pos', id:p.id, name:p.name }, ws); break;
    case 'chat': { const text = String(m.text||'').trim().slice(0,240); if(text) broadcast({t:'chat',id:p.id,name:p.name,text}); break; }
    case 'land': {
      const k=landKey(m); if(state.lands[k]) { send(ws,{t:'landfail',refund:+m.price||0,msg:'이미 소유자가 있는 토지입니다.'}); break; }
      state.lands[k]={owner:p.id,ownerName:p.name,adit:false,perms:[],structs:[],illegal:{},bans:[]}; broadcastLands(); persist(); break;
    }
    case 'landsell': { const k=landKey(m),l=ownerLand(k,p.id); if(!l){send(ws,{t:'err',msg:'토지 소유권이 확인되지 않습니다.'});break;} delete state.lands[k]; broadcastLands(); persist(); break; }
    case 'adit': case 'aditname': case 'landname': case 'landsec': case 'lstructs': case 'illadit': case 'found': case 'grant': case 'unban': case 'report': {
      const k=landKey(m),l=state.lands[k]; if(!l)break;
      if(m.t==='adit' && l.owner===p.id) l.adit=m.adit;
      else if(m.t==='aditname' && l.owner===p.id && l.adit) l.adit.name=String(m.name||'').slice(0,20);
      else if(m.t==='landname' && l.owner===p.id) l.name=String(m.name||'').slice(0,24);
      else if(m.t==='landsec' && l.owner===p.id) l.sec=m.sec;
      else if(m.t==='lstructs' && l.owner===p.id) l.structs=Array.isArray(m.list)?m.list.slice(0,100):[];
      else if(m.t==='illadit') { l.illegal=l.illegal||{};l.illegal[p.id]={...(l.illegal[p.id]||{}),adit:m.adit,name:p.name,found:false}; }
      else if(m.t==='grant' && l.owner===p.id) { const target=playerById(m.to); if(target){l.perms=l.perms||[];if(!l.perms.includes(m.to))l.perms.push(m.to);} }
      else if(m.t==='unban' && l.owner===p.id) l.bans=(l.bans||[]).filter(x=>x!==m.pid);
      else if(m.t==='found' && l.owner===p.id && l.illegal?.[m.pid]) l.illegal[m.pid].found=true;
      else if(m.t==='report' && l.owner===p.id) { l.bans=l.bans||[];if(!l.bans.includes(m.pid))l.bans.push(m.pid); }
      broadcastLands();persist();break;
    }
    case 'transfer': { const k=landKey(m),l=ownerLand(k,p.id),to=playerById(m.to); if(!l||!to)break; const id=crypto.randomUUID();state.offers[id]={k,to:m.to,from:p.id,fromName:p.name,price:Math.max(0,+m.price||0)};send(to.ws,{t:'offer',id,k,fromName:p.name,price:state.offers[id].price});break; }
    case 'accept': { const o=state.offers[m.id]; if(!o||o.to!==p.id)break; const l=ownerLand(o.k,o.from);if(l){l.owner=p.id;l.ownerName=p.name;l.perms=[];delete state.offers[m.id];broadcastLands();persist();}break; }
    case 'list': { if(!m.gen || !m.gen.id)break; state.listings=state.listings.filter(x=>!(x.seller===p.id&&x.gen?.id===m.gen.id));state.listings.push({id:crypto.randomUUID(),seller:p.id,sellerName:p.name,stall:String(m.stall||'').slice(0,32),gen:m.gen,price:Math.max(1000,+m.price||1000)});broadcast({t:'listings',list:state.listings});persist();break; }
    case 'unlist': { const i=state.listings.findIndex(x=>x.id===m.id&&x.seller===p.id);if(i>=0){const [it]=state.listings.splice(i,1);send(ws,{t:'unlisted',gen:it.gen});broadcast({t:'listings',list:state.listings});persist();}break; }
    case 'buy': { const i=state.listings.findIndex(x=>x.id===m.id);if(i<0)break;const it=state.listings[i];if(it.seller===p.id)break;state.listings.splice(i,1);send(ws,{t:'bought',gen:it.gen,price:it.price});const seller=playerById(it.seller);if(seller)send(seller.ws,{t:'sold',price:it.price,buyer:p.name});broadcast({t:'listings',list:state.listings});persist();break; }
    case 'galget': { const target=playerById(m.id);send(ws,{t:'gallery',name:target?.name||'탐사자',data:state.galleries[m.id]||target?.gallery||null});break; }
    case 'galsave': { p.gallery=m.data||{};state.galleries[p.id]=p.gallery;persist();break; }
    case 'mineget': send(ws,{t:'mine',k:m.k,data:state.mines[m.k]||null});break;
    case 'minesave': if(typeof m.k==='string'&&m.k.length<100) {state.mines[m.k]=m.data;persist();}break;
    case 'mineop': { const key=String(m.k||'');if(!key||key.length>100)break;const target=playerListExcept(ws);for(const c of target)send(c,{...m,t:'mineop'});break; }
    case 'terra': { const k=String(m.k||'');if(!k||k.length>50||!Array.isArray(m.d))break;state.terra[k]=m.d.slice(0,50000);broadcast({t:'terra',k,d:state.terra[k]},ws);persist();break; }
    case 'tdig': broadcast({...m,from:p.id},ws);break;
    case 'trade': { const en=String(m.en||'');const d=Math.max(-0.2,Math.min(0.2,+m.d||0));if(en){state.prices[en]=Math.max(.25,Math.min(6,(state.prices[en]||1)*(1+d)));state.hist[en]=state.hist[en]||[];state.hist[en].push(state.prices[en]);state.hist[en]=state.hist[en].slice(-60);broadcast({t:'prices',prices:{[en]:state.prices[en]},ore:state.ore});persist();}break; }
    case 'ore': {const k=String(m.ore||'');if(k){state.ore[k]=Math.max(.4,Math.min(3,(state.ore[k]||1)*(1-.002*(+m.kg||0)/100)));broadcast({t:'prices',prices:{},ore:state.ore});persist();}break;}
    case 'restore': { for(const [k,l] of Object.entries(m.lands||{}))if(!state.lands[k])state.lands[k]={...l,owner:p.id,ownerName:p.name}; if(Array.isArray(m.records))state.records[p.id]=m.records;broadcastLands();persist();break; }
    case 'reportp': { const target=playerById(m.pid);if(target)send(target.ws,{t:'alert',msg:`다른 플레이어(${p.name})가 신고했습니다.`});break; }
    case 'exp': { const target=playerById(m.to||m.id);if(target)send(target.ws,{...m,from:p.id,name:p.name});break; }
    case 'bkput': { const code=String(m.code||'').slice(0,32);if(!/^[A-Z0-9]{6,32}$/i.test(code)){send(ws,{t:'bk',ok:false,msg:'invalid'});break;}state.backups[code]=m.data;persist();send(ws,{t:'bk',ok:true,data:true});break; }
    case 'bkget': { const data=state.backups[String(m.code||'').slice(0,32)];send(ws,{t:'bk',ok:!!data,data:data||null,msg:data?'':'notfound'});break; }
    default: break;
  }
}
function playerById(id){for(const [ws,p] of clients)if(p.id===id)return {...p,ws};return null;}
function playerListExcept(except){return [...clients.keys()].filter(c=>c!==except);}
load();
const server=http.createServer((req,res)=>{
  if(req.url==='/health'){res.writeHead(200,{'content-type':'text/plain; charset=utf-8'});return res.end('ok');}
  if(req.url==='/'||req.url==='/index.html'){res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-cache'});return fs.createReadStream(INDEX).pipe(res);}
  res.writeHead(404,{'content-type':'text/plain; charset=utf-8'});res.end('Not found');
});
const wss=new WebSocketServer({noServer:true,maxPayload:MAX_MESSAGE});
server.on('upgrade',(req,socket,head)=>{if(req.url!=='/ws'){socket.destroy();return;}wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));});
wss.on('connection',ws=>{
  ws.on('message',buf=>{try{const m=JSON.parse(buf.toString());if(!m||typeof m.t!=='string')return;handle(ws,m);}catch(e){send(ws,{t:'err',msg:'잘못된 서버 메시지입니다.'});}});
  ws.on('close',()=>{const p=clients.get(ws);if(!p)return;clients.delete(ws);if(state.players[p.id])state.players[p.id].lastSeen=Date.now();broadcast({t:'leave',id:p.id});broadcast({t:'players',list:publicPlayers()});persist();});
  ws.on('error',()=>{});
});
server.listen(PORT,'0.0.0.0',()=>console.log(`Jigak server listening on ${PORT}`));
process.on('SIGTERM',()=>{persist();server.close(()=>process.exit(0));});
