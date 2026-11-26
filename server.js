// 지각(Jigak) 광물 시뮬레이터 — 온라인 서버 (Render 웹 서비스용)
// 실행: npm install && npm start   (PORT 환경변수 자동 사용)
const http=require('http'),fs=require('fs'),path=require('path');const {WebSocketServer}=require('ws');
const PORT=process.env.PORT||10000;const SEED=process.env.WORLD_SEED||'지각-온라인';const DATA=process.env.DATA_FILE||path.join(__dirname,'data.json');
let S={prices:{},hist:{},ore:{},lands:{},listings:[],galleries:{},credits:{},names:{}};
try{S=Object.assign(S,JSON.parse(fs.readFileSync(DATA,'utf8')))}catch(e){}
const save=()=>{try{fs.writeFileSync(DATA,JSON.stringify(S))}catch(e){console.error('save',e.message)}};setInterval(save,30000);
const page=()=>fs.readFileSync(path.join(__dirname,'index.html'),'utf8').replace('<meta name="geo-server" content="0">','<meta name="geo-server" content="1">');
const srv=http.createServer((req,res)=>{if(req.url==='/healthz'){res.end('ok');return}if(req.url==='/'||req.url.startsWith('/index.html')||req.url.startsWith('/?')){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'});res.end(page());return}const nm=path.join(__dirname,decodeURIComponent(req.url.split('?')[0]));if(req.url.startsWith('/node_modules/three/')&&nm.startsWith(path.join(__dirname,'node_modules'))&&fs.existsSync(nm)){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(fs.readFileSync(nm));return}res.writeHead(404);res.end()});
const wss=new WebSocketServer({server:srv,path:'/ws',maxPayload:8*1024*1024});
const clients=new Map();// ws -> {id,name}
const send=(ws,o)=>{if(ws.readyState===1)ws.send(JSON.stringify(o))};
const all=(o,except)=>{const s=JSON.stringify(o);for(const[ws,c]of clients)if(ws!==except&&c.id&&ws.readyState===1)ws.send(s)};
const byId=id=>{for(const[ws,c]of clients)if(c.id===id)return ws;return null};
const playersList=()=>[...clients.values()].filter(c=>c.id).map(c=>({id:c.id,name:c.name}));
const credit=(pid,amount,msg)=>{const ws=byId(pid);if(ws)send(ws,{t:'paid',amount,msg});else{S.credits[pid]=(S.credits[pid]||[]);S.credits[pid].push({amount,msg})}};
const clean=s=>String(s||'').slice(0,40).replace(/[<>]/g,'');
const offers=new Map();
wss.on('connection',ws=>{clients.set(ws,{});
 ws.on('message',raw=>{let m;try{m=JSON.parse(raw)}catch(e){return}const c=clients.get(ws);
  if(m.t==='bkput'){const code=String(m.code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');if(code.length!==8||typeof m.data!=='string'||m.data.length>6e6)return send(ws,{t:'bk',ok:false,msg:'invalid'});S.backups=S.backups||{};S.backups[code]={t:Date.now(),data:m.data};send(ws,{t:'bk',ok:true});save();return}
  if(m.t==='bkget'){const code=String(m.code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');const b=(S.backups||{})[code];send(ws,b?{t:'bk',ok:true,data:b.data}:{t:'bk',ok:false,msg:'해당 코드의 저장 기록이 없습니다'});return}
  if(m.t==='hello'){c.id=clean(m.pid)||('p'+Math.random().toString(36).slice(2));c.name=clean(m.name)||'탐사자';S.names[c.id]=c.name;if(m.gallery)S.galleries[c.id]={name:c.name,data:m.gallery};
   send(ws,{t:'welcome',id:c.id,seed:SEED,prices:S.prices,hist:S.hist,ore:S.ore,lands:S.lands,listings:S.listings,players:playersList()});
   for(const cr of S.credits[c.id]||[])send(ws,{t:'paid',amount:cr.amount,msg:cr.msg});delete S.credits[c.id];all({t:'players',list:playersList()});return}
  if(!c.id)return;
  switch(m.t){
   case 'pos':all({t:'pos',id:c.id,name:c.name,x:m.x,y:m.y,z:m.z,ry:m.ry,scene:m.scene,sp:m.sp},ws);break;
   case 'chat':all({t:'chat',name:c.name,text:String(m.text||'').slice(0,160).replace(/[<>]/g,'')});break;
   case 'trade':{const k=clean(m.en);const d=Math.max(-0.05,Math.min(0.05,+m.d||0));S.prices[k]=Math.max(0.25,Math.min(6,(S.prices[k]||1)*(1+d)));break}
   case 'ore':{const k=clean(m.ore);S.ore[k]=Math.max(0.4,Math.min(3,(S.ore[k]||1)*(1-0.002*(+m.kg||0)/100)));break}
   case 'list':{if(!m.gen||!(m.price>0))return;const l={id:'L'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),seller:c.id,sellerName:c.name,gen:m.gen,price:Math.round(+m.price)};S.listings.unshift(l);S.listings=S.listings.slice(0,300);all({t:'listings',list:S.listings});save();break}
   case 'unlist':{const i=S.listings.findIndex(l=>l.id===m.id&&l.seller===c.id);if(i<0)return;const[l]=S.listings.splice(i,1);send(ws,{t:'unlisted',gen:l.gen});all({t:'listings',list:S.listings});break}
   case 'buy':{const i=S.listings.findIndex(l=>l.id===m.id);if(i<0){send(ws,{t:'err',msg:'이미 팔린 표본입니다'});return}const l=S.listings[i];if(l.seller===c.id)return;S.listings.splice(i,1);send(ws,{t:'bought',gen:l.gen,price:l.price});credit(l.seller,l.price,`${c.name}님이 가판대 표본을 ₩${l.price.toLocaleString()}에 구매했습니다`);all({t:'listings',list:S.listings});save();break}
   case 'land':{const k=(m.cx|0)+','+(m.cz|0);if(S.lands[k]){send(ws,{t:'landfail',refund:+m.price||0,msg:'이미 다른 플레이어가 소유한 땅입니다 (환불)'});return}S.lands[k]={owner:c.id,ownerName:c.name,adit:null,perms:[]};all({t:'lands',lands:S.lands});save();break}
   case 'landsell':{const k=(m.cx|0)+','+(m.cz|0);if(S.lands[k]&&S.lands[k].owner===c.id){delete S.lands[k];all({t:'lands',lands:S.lands})}break}
   case 'adit':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];if(L&&(L.owner===c.id||L.perms.includes(c.id))){L.adit=m.adit;all({t:'lands',lands:S.lands})}break}
   case 'grant':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];if(L&&L.owner===c.id&&!L.perms.includes(m.to)){L.perms.push(clean(m.to));all({t:'lands',lands:S.lands});const tw=byId(m.to);if(tw)send(tw,{t:'paid',amount:0,msg:`${c.name}님이 [${k}] 광구 채굴권을 부여했습니다`})}break}
   case 'transfer':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];if(!L||L.owner!==c.id)return;const tw=byId(m.to);if(!tw){send(ws,{t:'err',msg:'상대가 접속 중이 아닙니다'});return}const oid='O'+Date.now();offers.set(oid,{k,from:c.id,to:m.to,price:Math.max(0,+m.price||0)});send(tw,{t:'offer',id:oid,k,fromName:c.name,price:Math.max(0,+m.price||0)});send(ws,{t:'err',msg:'소유권 이전 제안을 보냈습니다'});break}
   case 'accept':{const o=offers.get(m.id);if(!o||o.to!==c.id)return;offers.delete(m.id);const L=S.lands[o.k];if(!L||L.owner!==o.from)return;L.owner=c.id;L.ownerName=c.name;L.perms=[];if(o.price>0){send(ws,{t:'charge',amount:o.price,msg:`[${o.k}] 토지 대금 ₩${o.price.toLocaleString()} 지불`});credit(o.from,o.price,`[${o.k}] 토지 매각 대금 입금`)}all({t:'lands',lands:S.lands});save();break}
   case 'galsave':S.galleries[c.id]={name:c.name,data:m.data};break;
   case 'galget':{const g=S.galleries[m.id];send(ws,{t:'gallery',name:g?g.name:'',data:g?g.data:null});break}
  }});
 ws.on('close',()=>{const c=clients.get(ws);clients.delete(ws);if(c&&c.id){all({t:'leave',id:c.id});all({t:'players',list:playersList()})}})});
// market: mean reversion + noise, broadcast every 20 s
setInterval(()=>{const ch={};for(const k in S.prices){let v=S.prices[k];v+=(1-v)*0.012+(Math.random()-.5)*0.01*v;S.prices[k]=+Math.max(0.25,Math.min(6,v)).toFixed(4);ch[k]=S.prices[k];const h=S.hist[k]=S.hist[k]||[];h.push(S.prices[k]);if(h.length>60)h.shift()}for(const k in S.ore){S.ore[k]=+(S.ore[k]+(1-S.ore[k])*0.02).toFixed(4)}all({t:'prices',prices:ch,ore:S.ore})},20000);
srv.listen(PORT,()=>console.log('지각 서버 실행 중 :'+PORT+' seed='+SEED));
process.on('SIGTERM',()=>{save();process.exit(0)});
