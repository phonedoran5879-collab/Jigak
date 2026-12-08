// 지각(Jigak) 광물 시뮬레이터 — 온라인 서버 (Render 웹 서비스용)
// 실행: npm install && npm start   (PORT 환경변수 자동 사용)
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');const {WebSocketServer}=require('ws');
const PORT=process.env.PORT||10000;const SEED=process.env.WORLD_SEED||'지각-온라인';const DATA=process.env.DATA_FILE||path.join(__dirname,'data.json');
let S={prices:{},hist:{},ore:{},lands:{},listings:[],galleries:{},credits:{},names:{},records:{},jail:{},pending:{}};
try{S=Object.assign(S,JSON.parse(fs.readFileSync(DATA,'utf8')))}catch(e){}
for(const k of['records','jail','pending'])S[k]=S[k]||{};if(!S.epoch)S.epoch='E'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const save=()=>{try{fs.writeFileSync(DATA,JSON.stringify(S))}catch(e){console.error('save',e.message)}};setInterval(save,10000);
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
const offers=new Map();const poffers=new Map();
const feed=it=>{S.feed=S.feed||[];it.t=Date.now();S.feed.unshift(it);S.feed=S.feed.slice(0,60);all({t:'feed',item:it})};
// expire buy requests after 7 days (refund escrow)
setInterval(()=>{if(!S.wtb)return;const now=Date.now();const keep=[];let ch=false;for(const w of S.wtb){if(now-w.t>7*864e5){credit(w.buyer,w.price,'구매 요청 기간(7일) 만료 — 에스크로 환불');ch=true}else keep.push(w)}if(ch){S.wtb=keep;all({t:'wtb',list:S.wtb});save()}for(const[k,o]of poffers)if(now-o.t>180e3){poffers.delete(k);const r={t:'offerRes',gid:o.gen.id,ok:false,msg:'직거래 제안이 응답 없이 만료되었습니다'};const fw=byId(o.from);if(fw)send(fw,r);else penalize(o.from,r)}},30000);
// --- law & order: fines / jail delivered now or on next login ---
const penalize=(pid,msg)=>{const ws=byId(pid);if(ws)send(ws,msg);else(S.pending[pid]=S.pending[pid]||[]).push(msg)};
const landsOut=()=>all({t:'lands',lands:S.lands});let _lt=0;const landsSoon=()=>{const n=Date.now();if(n-_lt>8000){_lt=n;landsOut()}};
const repCool=new Map();const CHK=64;
wss.on('connection',ws=>{clients.set(ws,{});
 ws.on('message',raw=>{let m;try{m=JSON.parse(raw)}catch(e){return}const c=clients.get(ws);
  if(m.t==='bkput'){const code=String(m.code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');if(code.length!==8||typeof m.data!=='string'||m.data.length>6e6)return send(ws,{t:'bk',ok:false,msg:'invalid'});S.backups=S.backups||{};S.backups[code]={t:Date.now(),data:m.data};send(ws,{t:'bk',ok:true});save();return}
  // ---- accounts: id + password → one save that follows the player across devices ----
  if(m.t==='acReg'||m.t==='acLogin'||m.t==='acTok'){S.accounts=S.accounts||{};const id=String(m.id||'').trim().toLowerCase().slice(0,24);const fail=msg=>send(ws,{t:'ac',ok:false,msg});
   if(!/^[a-z0-9_가-힣]{3,24}$/.test(id))return fail('아이디는 3~24자 (영문 소문자·숫자·_·한글)');const A=S.accounts[id];const hash=(pw,salt)=>crypto.scryptSync(String(pw),salt,32).toString('hex');
   const issue=A=>{const tok=crypto.randomBytes(18).toString('hex');A.toks=(A.toks||[]).concat(tok).slice(-12);A.last=Date.now();save();const b=(S.backups||{})[A.code];send(ws,{t:'ac',ok:true,id,tok,code:A.code,data:b?b.data:null,bt:b?b.t:0})};
   if(m.t==='acReg'){if(A)return fail('이미 있는 아이디입니다');const pw=String(m.pw||'');if(pw.length<4||pw.length>64)return fail('비밀번호는 4자 이상');const code=String(m.code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');if(code.length!==8)return fail('저장 코드 오류');
    if(Object.values(S.accounts).some(a=>a.code===code))return fail('이 저장 데이터는 이미 다른 계정에 연결되어 있습니다');const salt=crypto.randomBytes(12).toString('hex');const N=S.accounts[id]={salt,hash:hash(pw,salt),code,made:Date.now()};
    if(typeof m.data==='string'&&m.data.length<6e6){S.backups=S.backups||{};S.backups[code]={t:Date.now(),data:m.data}}return issue(N)}
   if(!A)return fail('없는 아이디입니다');
   if(m.t==='acLogin'){const h=hash(m.pw||'',A.salt);if(!crypto.timingSafeEqual(Buffer.from(h),Buffer.from(A.hash)))return fail('비밀번호가 틀렸습니다');return issue(A)}
   if(!(A.toks||[]).includes(String(m.tok)))return fail('로그인이 만료되었습니다. 다시 로그인하세요');const b=(S.backups||{})[A.code];A.last=Date.now();return send(ws,{t:'ac',ok:true,id,tok:m.tok,code:A.code,data:b?b.data:null,bt:b?b.t:0})}
  if(m.t==='acOut'){const A=(S.accounts||{})[String(m.id||'').toLowerCase()];if(A&&A.toks){A.toks=A.toks.filter(t=>t!==m.tok);save()}return send(ws,{t:'ac',ok:true})}
  if(m.t==='bkget'){const code=String(m.code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');const b=(S.backups||{})[code];send(ws,b?{t:'bk',ok:true,data:b.data}:{t:'bk',ok:false,msg:'해당 코드의 저장 기록이 없습니다'});return}
  if(m.t==='hello'){c.id=clean(m.pid)||('p'+Math.random().toString(36).slice(2));c.name=clean(m.name)||'탐사자';S.names[c.id]=c.name;if(m.gallery)S.galleries[c.id]={name:c.name,data:m.gallery};
   send(ws,{t:'welcome',epoch:S.epoch,id:c.id,seed:SEED,prices:S.prices,hist:S.hist,ore:S.ore,lands:S.lands,terra:S.terra||{},wpick:S.wpick||{},listings:S.listings,players:playersList(),wtb:S.wtb||[],feed:(S.feed||[]).slice(0,40),novels:S.novels||[],legends:S.legends||{},chests:S.chests||{},bioFrozen:(S.bioFrozen||(S.bioFrozen=Object.keys(S.lands||{}))),gifts:(S.gifts&&S.gifts[c.id])||[]});if(S.gifts&&S.gifts[c.id]){delete S.gifts[c.id];save()}
   for(const cr of S.credits[c.id]||[])send(ws,{t:'paid',amount:cr.amount,msg:cr.msg});delete S.credits[c.id];for(const pm of S.pending[c.id]||[])send(ws,pm);delete S.pending[c.id];if((S.jail[c.id]||0)>Date.now())send(ws,{t:'jail',until:S.jail[c.id],msg:'수감 기간이 남아 있습니다.'});all({t:'players',list:playersList()});return}
  if(!c.id)return;
  switch(m.t){
   case 'pos':{c.scene=String(m.scene||'');all({t:'pos',id:c.id,name:c.name,x:m.x,y:m.y,z:m.z,ry:m.ry,scene:m.scene,sp:m.sp,rd:m.rd?1:0,tl:typeof m.tl==='string'?m.tl.slice(0,12):'hand',sw:(m.sw|0)%1000,md:m.md==='swim'||m.md==='carry'?m.md:'',pt:typeof m.pt==='string'?m.pt.slice(0,24):''},ws);if(m.scene!=='world')break;const k=Math.floor(m.x/CHK)+','+Math.floor(m.z/CHK);const L=S.lands[k];if(L&&L.sec&&L.sec.camera&&L.owner!==c.id){L.visits=L.visits||[];const last=L.visits.filter(v=>v.id===c.id).pop();if(!last||Date.now()-last.t>120000){L.visits.push({id:c.id,name:c.name,t:Date.now()});if(L.visits.length>40)L.visits.shift();landsSoon()}}break}
   case 'restore':{// server data was wiped (redeploy/sleep on an ephemeral disk): the player's device re-registers what it owned
    let n=0;for(const k in m.lands||{}){if(!/^-?\d+,-?\d+$/.test(k)||S.lands[k])continue;const L=m.lands[k]||{};const a=L.adit&&typeof L.adit==='object'?{x:+L.adit.x||0,z:+L.adit.z||0,ry:+L.adit.ry||0,name:clean(L.adit.name).slice(0,20)}:null;
     S.lands[k]={owner:c.id,ownerName:c.name,name:clean(L.name).slice(0,24),adit:a,perms:(L.perms||[]).map(clean).slice(0,20),bans:(L.bans||[]).map(clean).slice(0,50),banNames:L.banNames||{},illegal:{},sec:L.sec?{sensor:!!L.sec.sensor,siren:!!L.sec.siren,camera:!!L.sec.camera}:undefined,structs:Array.isArray(L.structs)?L.structs.slice(0,60):[]};n++}
    if(Array.isArray(m.records)&&m.records.length&&!(S.records[c.id]||[]).length)S.records[c.id]=m.records.map(clean).slice(0,50);if(+m.jail>Date.now()&&!(S.jail[c.id]>Date.now()))S.jail[c.id]=+m.jail;
    if(n){landsOut();save()}break}
   case 'mlv':{const L=S.lands[(m.cx|0)+','+(m.cz|0)];if(L&&L.owner===c.id){L.mlv=Math.max(L.mlv||0,Math.min(4,m.lv|0));landsOut();save()}break}
   case 'lmemo':{const L=S.lands[(m.cx|0)+','+(m.cz|0)];if(L&&L.owner===c.id){L.memo=String(m.text||'').slice(0,140).replace(/[<>]/g,'');L.memoT=Date.now();landsOut();save()}break}
   case 'landname':{const L=S.lands[(m.cx|0)+','+(m.cz|0)];if(L&&L.owner===c.id){L.name=clean(m.name).slice(0,24);landsOut();save()}break}
   case 'aditname':{const L=S.lands[(m.cx|0)+','+(m.cz|0)];if(L&&L.adit&&(L.owner===c.id||(L.perms||[]).includes(c.id))){L.adit.name=clean(m.name).slice(0,20);landsOut();save()}break}
   case 'landsec':{const L=S.lands[(m.cx|0)+','+(m.cz|0)];if(L&&L.owner===c.id){const q=m.sec||{};L.sec={sensor:!!q.sensor,siren:!!q.siren,camera:!!q.camera};landsOut()}break}
   case 'lstructs':{const L=S.lands[(m.cx|0)+','+(m.cz|0)];if(L&&L.owner===c.id&&Array.isArray(m.list)){L.structs=m.list.slice(0,60).map(o=>({type:clean(o.type).slice(0,12),x:+o.x||0,z:+o.z||0,ry:+o.ry||0}));landsOut();save()}break}
   case 'illadit':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];if(!L||L.owner===c.id||(L.bans||[]).includes(c.id))return;L.illegal=L.illegal||{};const a=m.adit||{};L.illegal[c.id]={name:c.name,adit:{x:+a.x||0,z:+a.z||0,ry:+a.ry||0},t:Date.now(),digs:0,found:false};landsOut();save();break}
   case 'tdig':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];const I=L&&L.illegal&&L.illegal[c.id];if(!I)return;I.digs=(I.digs||0)+4;const R=S.records[c.id]=S.records[c.id]||[];if(!R.includes(k))R.push(k);
    if(L.sec&&L.sec.sensor&&!I.found){I.found=true;const ow=byId(L.owner);if(ow)send(ow,{t:'alert',msg:`진동 감지 센서: ${c.name}님이 ${L.name||'['+k+']'} 아래를 몰래 파고 있습니다! 지도에서 신고하세요.`,siren:!!L.sec.siren});if(L.sec.siren)send(ws,{t:'siren',k});landsOut()}save();break}
   case 'found':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];if(L&&L.owner===c.id&&L.illegal&&L.illegal[m.pid]&&!L.illegal[m.pid].found){L.illegal[m.pid].found=true;landsOut()}break}
   case 'report':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];const pid=clean(m.pid);const I=L&&L.owner===c.id&&L.illegal&&L.illegal[pid];if(!I||!I.found)return;
    delete L.illegal[pid];L.bans=L.bans||[];if(!L.bans.includes(pid))L.bans.push(pid);L.banNames=L.banNames||{};L.banNames[pid]=I.name;S.records[pid]=(S.records[pid]||[]).filter(x=>x!==k);
    penalize(pid,{t:'fine',pct:0.2,k,msg:`${c.name}님이 ${L.name||'['+k+']'}에서의 무단 채굴을 신고했습니다. 이 땅에는 주인이 풀어줄 때까지 들어갈 수 없습니다.`});send(ws,{t:'notice',msg:`${I.name}님에게 벌금(현금 20%)이 부과되고 출입이 금지되었습니다.`});landsOut();save();break}
   case 'unban':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];if(L&&L.owner===c.id){L.bans=(L.bans||[]).filter(x=>x!==m.pid);const tw=byId(m.pid);if(tw)send(tw,{t:'notice',msg:`${L.name||'['+k+']'} 출입 금지가 풀렸습니다.`});landsOut();save()}break}
   case 'reportp':{const pid=clean(m.pid);if(pid===c.id)return;const last=repCool.get(c.id)||0;if(Date.now()-last<600000){send(ws,{t:'notice',msg:'신고는 10분에 한 번만 할 수 있습니다'});return}repCool.set(c.id,Date.now());const nm=S.names[pid]||'플레이어';
    if((S.records[pid]||[]).length){S.records[pid]=[];const until=Date.now()+3*3600e3;S.jail[pid]=until;penalize(pid,{t:'fine',pct:0.5,msg:`${c.name}님의 신고로 무단 채굴 전과가 드러났습니다.`});penalize(pid,{t:'jail',until,msg:'전과 신고로 3시간 수감됩니다. 출소하면 전과가 지워집니다.'});send(ws,{t:'notice',msg:`신고가 사실로 확인되어 ${nm}님이 벌금 50%와 3시간 수감 처분을 받았습니다.`});all({t:'chat',name:'경찰',text:`${nm}님이 무단 채굴 전과로 수감되었습니다.`});save()}
    else send(ws,{t:'notice',msg:`${nm}님은 전과 기록이 없습니다. 혐의 없음.`});break}
   case 'rank':{// player stats for the leaderboard (self-reported, clamped)
    S.ranks=S.ranks||{};const n=(v,mx)=>Math.max(0,Math.min(mx,+v||0));const b=m.best||{};
    S.ranks[c.id]={name:c.name,t:Date.now(),worth:n(m.worth,1e14),money:n(m.money,1e14),best:{name:clean(b.name),v:n(b.v,1e13),size:n(b.size,1e5),sp:clean(b.sp)},big:{name:clean((m.big||{}).name),size:n((m.big||{}).size,1e5)},species:n(m.species,5000)|0,legends:n(m.legends,999)|0,novels:n(m.novels,999)|0,ach:n(m.ach,200)|0,lands:n(m.lands,999)|0,gal:n(m.gal,1e13)};break}
   case 'mfind':{// a specimen dug out of a claim's adit: per-mine records
    S.mineTop=S.mineTop||{};const k=String(m.k||'').slice(0,20);if(!/^-?\d+,-?\d+$/.test(k))break;const v=Math.max(0,Math.min(1e13,+m.v||0));
    const T=S.mineTop[k]=S.mineTop[k]||{land:'',adit:'',n:0,sum:0,top:[]};T.land=clean(m.land)||T.land;T.adit=clean(m.adit)||T.adit;T.n++;T.sum+=v;
    const gid=clean(m.gid);if(!T.top.some(x=>x.gid===gid)){T.top.push({gid,name:clean(m.name),v,size:Math.max(0,+m.size||0),who:c.name,t:Date.now(),lvl:m.lvl|0});T.top.sort((a,b)=>b.v-a.v);T.top=T.top.slice(0,30)}break}
   case 'rankGet':{const R=Object.values(S.ranks||{}).filter(r=>Date.now()-r.t<60*864e5);const mines=Object.entries(S.mineTop||{}).map(([k,T])=>({k,land:T.land,adit:T.adit,n:T.n,sum:T.sum,top:T.top.slice(0,5),owner:(S.lands[k]&&(S.lands[k].ownerName||S.lands[k].oname))||''})).sort((a,b)=>(b.top[0]?b.top[0].v:0)-(a.top[0]?a.top[0].v:0)).slice(0,60);
    const mineSpecs=[];for(const[k,T]of Object.entries(S.mineTop||{}))for(const x of T.top)mineSpecs.push(Object.assign({k,land:T.land,adit:T.adit},x));mineSpecs.sort((a,b)=>b.v-a.v);
    send(ws,{t:'ranks',mineSpecs:mineSpecs.slice(0,100),me:c.id,list:R.map(r=>Object.assign({id:Object.keys(S.ranks).find(k=>S.ranks[k]===r)},r)),mines});break}
   case 'chat':all({t:'chat',name:c.name,text:String(m.text||'').slice(0,160).replace(/[<>]/g,'')});break;
   case 'trade':{const k=clean(m.en);const d=Math.max(-0.05,Math.min(0.05,+m.d||0));S.prices[k]=Math.max(0.25,Math.min(6,(S.prices[k]||1)*(1+d)));break}
   case 'ore':{const k=clean(m.ore);S.ore[k]=Math.max(0.4,Math.min(3,(S.ore[k]||1)*(1-0.002*(+m.kg||0)/100)));break}
   case 'list':{if(!m.gen||!(m.price>0))return;const l={id:'L'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),seller:c.id,sellerName:c.name,stall:clean(m.stall).slice(0,16),name:clean(m.name).slice(0,30),gen:m.gen,price:Math.round(+m.price)};S.listings.unshift(l);S.listings=S.listings.slice(0,300);all({t:'listings',list:S.listings});feed({k:'list',a:c.name,what:l.name||'',price:l.price});save();break}
   case 'unlist':{const i=S.listings.findIndex(l=>l.id===m.id&&l.seller===c.id);if(i<0)return;const[l]=S.listings.splice(i,1);send(ws,{t:'unlisted',gen:l.gen});all({t:'listings',list:S.listings});break}
   case 'buy':{const i=S.listings.findIndex(l=>l.id===m.id);if(i<0){send(ws,{t:'err',msg:'이미 팔린 표본입니다'});return}const l=S.listings[i];if(l.seller===c.id)return;S.listings.splice(i,1);send(ws,{t:'bought',gen:l.gen,price:l.price});credit(l.seller,l.price,`${c.name}님이 가판대 표본을 ₩${l.price.toLocaleString()}에 구매했습니다`);all({t:'listings',list:S.listings});feed({k:'buy',a:c.name,b:l.sellerName,what:l.name||'',price:l.price});save();break}
   case 'land':{const k=(m.cx|0)+','+(m.cz|0);if(S.lands[k]){send(ws,{t:'landfail',refund:+m.price||0,msg:'이미 다른 플레이어가 소유한 땅입니다 (환불)'});return}S.lands[k]={owner:c.id,ownerName:c.name,adit:null,perms:[],bans:[],illegal:{}};all({t:'lands',lands:S.lands});save();break}
   case 'landsell':{const k=(m.cx|0)+','+(m.cz|0);if(S.lands[k]&&S.lands[k].owner===c.id){delete S.lands[k];all({t:'lands',lands:S.lands})}break}
   case 'adit':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];if(L&&(L.owner===c.id||L.perms.includes(c.id))){L.adit=m.adit;all({t:'lands',lands:S.lands})}break}
   case 'grant':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];if(L&&L.owner===c.id&&!L.perms.includes(m.to)){L.perms.push(clean(m.to));all({t:'lands',lands:S.lands});const tw=byId(m.to);if(tw)send(tw,{t:'paid',amount:0,msg:`${c.name}님이 [${k}] 광구 채굴권을 부여했습니다`})}break}
   case 'transfer':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];if(!L||L.owner!==c.id)return;const tw=byId(m.to);if(!tw){send(ws,{t:'err',msg:'상대가 접속 중이 아닙니다'});return}const oid='O'+Date.now();offers.set(oid,{k,from:c.id,to:m.to,price:Math.max(0,+m.price||0)});send(tw,{t:'offer',id:oid,k,fromName:c.name,price:Math.max(0,+m.price||0)});send(ws,{t:'err',msg:'소유권 이전 제안을 보냈습니다'});break}
   case 'accept':{const o=offers.get(m.id);if(!o||o.to!==c.id)return;offers.delete(m.id);const L=S.lands[o.k];if(!L||L.owner!==o.from)return;L.owner=c.id;L.ownerName=c.name;L.perms=[];if(o.price>0){send(ws,{t:'charge',amount:o.price,msg:`[${o.k}] 토지 대금 ₩${o.price.toLocaleString()} 지불`});credit(o.from,o.price,`[${o.k}] 토지 매각 대금 입금`)}all({t:'lands',lands:S.lands});save();break}
   case 'mineget':case 'minesave':case 'mineop':{// shared adit: everyone allowed into a claim digs the same tunnels
    const k=String(m.k||'').slice(0,32);const pub=/^(cave|exp):/.test(k);const L=k&&S.lands[k.split('#')[0]];if(!pub&&(!L||(L.owner!==c.id&&!(L.perms||[]).includes(c.id))))break;S.mines=S.mines||{};
    if(m.t==='mineget'){send(ws,{t:'mine',k,data:S.mines[k]||null});break}
    if(m.t==='minesave'){if(m.data&&JSON.stringify(m.data).length<600000)S.mines[k]=m.data;break}
    const o=JSON.stringify({t:'mineop',k,from:c.id,c:Array.isArray(m.c)?m.c.slice(0,20000):[],p:m.p||null});const sc='mine:'+k;for(const[w2,c2]of clients)if(w2!==ws&&c2.scene===sc&&w2.readyState===1)w2.send(o);break}
   // ---------- trading: buy requests with escrow, direct offers between players, live trade feed ----------
   case 'wtbPost':{const price=Math.round(+m.price||0);if(!(price>=10000&&price<=5e10))break;S.wtb=S.wtb||[];if(S.wtb.filter(w=>w.buyer===c.id).length>=8){send(ws,{t:'err',msg:'구매 요청은 최대 8건까지 올릴 수 있습니다'});credit(c.id,price,'구매 요청 등록 실패 — 에스크로 환불');break}
    const w={id:'W'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),buyer:c.id,buyerName:c.name,sp:Number.isInteger(m.sp)?m.sp:-1,cls:clean(m.cls).slice(0,16),minSize:Math.max(0,+m.minSize||0),minQ:Math.max(0,Math.min(1,+m.minQ||0)),note:clean(m.note).slice(0,60),price,t:Date.now()};
    S.wtb.unshift(w);S.wtb=S.wtb.slice(0,400);all({t:'wtb',list:S.wtb});feed({k:'wtb',a:c.name,what:w.note||'',price});save();break}
   case 'wtbCancel':{S.wtb=S.wtb||[];const i=S.wtb.findIndex(w=>w.id===m.id&&w.buyer===c.id);if(i<0)break;const w=S.wtb.splice(i,1)[0];credit(c.id,w.price,'구매 요청 취소 — 에스크로 환불');all({t:'wtb',list:S.wtb});save();break}
   case 'wtbFill':{S.wtb=S.wtb||[];const i=S.wtb.findIndex(w=>w.id===m.id);if(i<0){send(ws,{t:'err',msg:'이미 마감된 구매 요청입니다'});send(ws,{t:'wtbFail',gid:m.gen&&m.gen.id});break}const w=S.wtb[i];if(w.buyer===c.id||!m.gen)break;
    S.wtb.splice(i,1);credit(c.id,w.price,`${w.buyerName}님의 구매 요청에 납품했습니다 (+₩${w.price.toLocaleString()})`);send(ws,{t:'wtbDone',gid:m.gen.id});
    penalize(w.buyer,{t:'wtbGot',gen:m.gen,price:w.price,from:c.name});all({t:'wtb',list:S.wtb});feed({k:'fill',a:c.name,b:w.buyerName,what:m.name||'',price:w.price});save();break}
   case 'offer':{const to=byId(m.to);if(!to||!m.gen||!(m.price>=0)){send(ws,{t:'offerRes',gid:m.gen&&m.gen.id,ok:false,msg:'상대가 접속해 있지 않습니다'});break}const id='O'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
    poffers.set(id,{id,from:c.id,fromName:c.name,to:m.to,gen:m.gen,price:Math.round(+m.price),name:clean(m.name),t:Date.now()});send(to,{t:'offer',id,fromName:c.name,gen:m.gen,price:Math.round(+m.price),name:clean(m.name)});send(ws,{t:'offerSent',id,gid:m.gen.id});break}
   case 'offerResp':{const o=poffers.get(m.id);if(!o||o.to!==c.id)break;poffers.delete(m.id);const fw=byId(o.from);
    if(m.ok){credit(o.from,o.price,`${c.name}님이 직거래 제안을 수락했습니다 (+₩${o.price.toLocaleString()})`);send(ws,{t:'offerGot',gen:o.gen,price:o.price,from:o.fromName});if(fw)send(fw,{t:'offerRes',gid:o.gen.id,ok:true});else penalize(o.from,{t:'offerRes',gid:o.gen.id,ok:true});feed({k:'p2p',a:o.fromName,b:c.name,what:o.name,price:o.price});save()}
    else{const r={t:'offerRes',gid:o.gen.id,ok:false,msg:`${c.name}님이 제안을 거절했습니다`};if(fw)send(fw,r);else penalize(o.from,r)}break}
   // ---------- discoveries: new species (permanent, server-wide), monthly legendary specimen (one per month) ----------
   case 'novel':{S.novels=S.novels||[];const code=clean(m.code).slice(0,16);if(!code||S.novels.some(n=>n.code===code))break;const name=clean(m.name).replace(/\s+/g,' ').trim().slice(0,14);if(name.length<2)break;
    if(S.novels.some(n=>n.name===name)){send(ws,{t:'err',msg:'이미 등록된 광물 이름입니다. 다른 이름을 정해 주세요'});send(ws,{t:'novelFail',code});break}
    const n={code,name,finder:c.name,fid:c.id,t:Date.now(),base:m.base|0,hex:clean(m.hex).slice(0,7),cls:clean(m.cls).slice(0,16),formula:clean(m.formula).slice(0,30)};S.novels.push(n);all({t:'novels',list:S.novels});all({t:'notice',msg:`🎉 신종 광물 등재! ${c.name}님이 새로운 광물 「${name}」을(를) 발견했습니다.`});save();break}
   case 'legend':{S.legends=S.legends||{};const mo=String(m.month||'').slice(0,14);if(!/^\d{4}-\d{2}(#\d{1,4})?$/.test(mo))break;let key=mo;if(S.legends[mo]){if(S.legends[mo].fid===c.id){send(ws,{t:'legendRes',ok:true,month:mo});break}// already recorded (the reply was lost)
     if(!m.late){send(ws,{t:'legendRes',ok:false,month:mo});break}key=mo+'@'+Date.now().toString(36)}// found while offline and someone else got this slot meanwhile: keep both
    else if(!m.late){const[b,n]=mo.split('#');if(n){const prev=+n>1?b+'#'+(+n-1):b;const P=S.legends[prev];if(!P||Date.now()<P.t+3600e3){send(ws,{t:'legendRes',ok:false,month:mo});break}}}
    const mo0=mo;{const mo=key;S.legends[mo]={finder:c.name,fid:c.id,t:Date.now(),title:clean(m.title).slice(0,24),sp:m.sp|0};send(ws,{t:'legendRes',ok:true,month:mo0});all({t:'legends',map:S.legends});all({t:'notice',msg:`👑 이달의 전설 표본 「${S.legends[mo].title}」이(가) ${c.name}님에게 발견되었습니다!${mo.includes('@')?'':' 1시간 뒤 새 전설 표본이 나타납니다.'}`});save()}break}
   case 'chestNew':case 'chestPut':case 'chestTake':case 'chestDel':{// shared storage boxes: anyone with mining rights on the land can put / take
    S.chests=S.chests||{};const okL=k=>{const L=S.lands[k];return L&&(L.owner===c.id||(L.perms||[]).includes(c.id))};
    if(m.t==='chestNew'){const k=String(m.k||'');if(!/^-?\d+,-?\d+$/.test(k)||!okL(k)){send(ws,{t:'err',msg:'채굴권이 있는 땅에만 보관함을 놓을 수 있습니다'});break}if(Object.values(S.chests).filter(q=>q.k===k).length>=12){send(ws,{t:'err',msg:'한 땅에 보관함은 12개까지입니다'});break}
     const id='C'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);const ch={id,k,w:String(m.w||'world').slice(0,40),x:+m.x||0,y:+m.y||0,z:+m.z||0,ry:+m.ry||0,by:c.id,byName:c.name,items:[]};S.chests[id]=ch;all({t:'chest',c:ch});save();break}
    const ch=S.chests[String(m.id||'')];if(!ch)break;if(!okL(ch.k)){send(ws,{t:'err',msg:'이 보관함을 쓸 채굴권이 없습니다'});if(m.t==='chestPut'&&m.gen)send(ws,{t:'chestRej',gen:m.gen});break}
    if(m.t==='chestPut'){const g=m.gen;const js=JSON.stringify(g||null);if(!g||!g.id||js.length>60000||ch.items.length>=20||ch.items.some(q=>q.id===g.id)){send(ws,{t:'chestRej',gen:g,msg:ch.items.length>=20?'보관함이 가득 찼습니다 (20점)':'넣을 수 없습니다'});break}g._put=c.name;ch.items.push(g);all({t:'chest',c:ch});save();break}
    if(m.t==='chestTake'){const i=ch.items.findIndex(q=>q.id===m.gid);if(i<0){send(ws,{t:'err',msg:'이미 누가 가져갔습니다'});break}const[g]=ch.items.splice(i,1);delete g._put;send(ws,{t:'chestGot',gen:g});all({t:'chest',c:ch});save();break}
    if(m.t==='chestDel'){const L=S.lands[ch.k];if(ch.items.length){send(ws,{t:'err',msg:'비어 있는 보관함만 철거할 수 있습니다'});break}if(ch.by!==c.id&&!(L&&L.owner===c.id))break;delete S.chests[ch.id];all({t:'chestDel',id:ch.id});save();break}
    break}
   case 'donate':{// a specimen given to another player's museum
    const to=clean(m.to);const g=m.gen;const js=JSON.stringify(g||null);if(!to||to===c.id||!g||!g.id||js.length>60000){send(ws,{t:'donateRes',ok:false,gen:g,msg:'기증할 수 없습니다'});break}
    const owner=S.galleries[to];const tname=owner?owner.name:'';g.donor=c.name;g.donorId=c.id;g.donorMsg=String(m.msg||'').slice(0,80).replace(/[<>]/g,'');g.donorT=Date.now();
    const tw=byId(to);if(tw)send(tw,{t:'donated',gifts:[g]});else{S.gifts=S.gifts||{};(S.gifts[to]=S.gifts[to]||[]).push(g);if(S.gifts[to].length>60)S.gifts[to].shift()}
    send(ws,{t:'donateRes',ok:true,gid:g.id,to:tname});feed({k:'donate',a:c.name,b:tname||'다른 탐사자',what:clean(m.what||'').slice(0,40)});save();break}
   case 'wpick':{// shared world props: a boulder broken / outcrop quarried out / tree felled by anyone is gone for everyone
    const k=String(m.k||'').slice(0,32);if(!/^-?\d+,-?\d+[bot]\d{1,4}$/.test(k))break;S.wpick=S.wpick||{};const now=Date.now();S.wpick[k]=now;
    const ks=Object.keys(S.wpick);if(ks.length>6000){for(const q of ks)if(now-S.wpick[q]>6*3600e3)delete S.wpick[q]}
    all({t:'wpick',p:{[k]:now}},ws);break}
   case 'terra':{// shovel edits: per-chunk vertex offsets, merged and relayed to everyone
    const k=String(m.k||'').slice(0,24);if(!/^-?\d+,-?\d+$/.test(k)||!Array.isArray(m.d))break;const L=S.lands[k];if(L&&L.owner!==c.id&&!(L.perms||[]).includes(c.id))break;S.terra=S.terra||{};const o=S.terra[k]||(S.terra[k]={});
    for(const e of m.d.slice(0,600)){const i=e[0]|0,v=+e[1];if(i<0||i>=4096||!isFinite(v))continue;if(Math.abs(v)<0.005)delete o[i];else o[i]=Math.max(-5,Math.min(4,Math.round(v*100)/100))}if(!Object.keys(o).length)delete S.terra[k];
    all({t:'terra',k,d:m.d.slice(0,600)},ws);break}
   case 'exp':all({t:'exp',id:c.id,name:c.name,k:String(m.k||'').slice(0,32),x:+m.x||0,z:+m.z||0},ws);break;
   case 'galsave':S.galleries[c.id]={name:c.name,data:m.data};break;
   case 'galget':{const g=S.galleries[m.id];send(ws,{t:'gallery',id:clean(m.id),name:g?g.name:'',data:g?g.data:null});break}
  }});
 ws.on('close',()=>{const c=clients.get(ws);clients.delete(ws);if(c&&c.id){all({t:'leave',id:c.id});all({t:'players',list:playersList()})}})});
// market: mean reversion + noise, broadcast every 20 s
setInterval(()=>{const ch={};for(const k in S.prices){let v=S.prices[k];v+=(1-v)*0.012+(Math.random()-.5)*0.01*v;S.prices[k]=+Math.max(0.25,Math.min(6,v)).toFixed(4);ch[k]=S.prices[k];const h=S.hist[k]=S.hist[k]||[];h.push(S.prices[k]);if(h.length>60)h.shift()}for(const k in S.ore){S.ore[k]=+(S.ore[k]+(1-S.ore[k])*0.02).toFixed(4)}all({t:'prices',prices:ch,ore:S.ore})},20000);
srv.listen(PORT,()=>console.log('지각 서버 실행 중 :'+PORT+' seed='+SEED));
process.on('SIGTERM',()=>{save();process.exit(0)});
