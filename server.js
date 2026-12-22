// 지각(Jigak) 광물 시뮬레이터 — 온라인 서버 (Render 웹 서비스용)
// 실행: npm install && npm start   (PORT 환경변수 자동 사용)
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');const {WebSocketServer}=require('ws');
const PORT=process.env.PORT||10000;const SEED=process.env.WORLD_SEED||'지각-온라인';const DATA=process.env.DATA_FILE||path.join(__dirname,'data.json');
var S={prices:{},hist:{},ore:{},lands:{},listings:[],galleries:{},credits:{},names:{},records:{},jail:{},pending:{}};let BOOT_FRESH=true;
try{S=Object.assign(S,JSON.parse(fs.readFileSync(DATA,'utf8')));BOOT_FRESH=false}catch(e){}
for(const k of['records','jail','pending'])S[k]=S[k]||{};if(!S.epoch)S.epoch='E'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
let save=()=>{S.savedAt=Date.now();try{fs.writeFileSync(DATA,JSON.stringify(S))}catch(e){console.error('save',e.message)}};setInterval(save,10000);
// ---- Supabase (optional): Google login check + the world state kept in a database, so a Render restart loses nothing ----
const zlib=require('zlib');
const SB_URL=(process.env.SUPABASE_URL||'').replace(/\/+$/,''),SB_ANON=process.env.SUPABASE_ANON_KEY||'',SB_SVC=process.env.SUPABASE_SERVICE_KEY||'';
const SB_ON=!!(SB_URL&&SB_ANON),SB_DB=!!(SB_URL&&SB_SVC);let sbDirty=false,sbBusy=false,sbLast=0,sbHash='',sbPend='';const SB_EVERY=+(process.env.WORLD_SAVE_MIN||10)*60000;
const sbHead=()=>({apikey:SB_SVC,Authorization:'Bearer '+SB_SVC,'Content-Type':'application/json'});
async function sbLoadWorld(){if(!SB_DB)return null;const r=await fetch(SB_URL+'/rest/v1/world?id=eq.main&select=data',{headers:sbHead()});if(!r.ok)throw new Error('world load '+r.status+' '+(await r.text()).slice(0,200));const a=await r.json();if(!a.length||!a[0].data)return null;
 return JSON.parse(zlib.gunzipSync(Buffer.from(a[0].data,'base64')).toString('utf8'))}
async function sbSaveWorld(){if(!SB_DB||sbBusy)return;sbBusy=true;sbDirty=false;try{const js=JSON.stringify(S);const h=crypto.createHash('sha1').update(js).digest('hex');if(h===sbHash){sbLast=Date.now();return}const data=zlib.gzipSync(js,{level:9}).toString('base64');sbPend=h;
  const r=await fetch(SB_URL+'/rest/v1/world?on_conflict=id',{method:'POST',headers:Object.assign(sbHead(),{Prefer:'resolution=merge-duplicates,return=minimal'}),body:JSON.stringify({id:'main',data,updated_at:new Date().toISOString()})});
  if(!r.ok){sbDirty=true;console.error('world save',r.status,(await r.text()).slice(0,200))}else{sbLast=Date.now();sbHash=sbPend}}catch(e){sbDirty=true;console.error('world save',e.message)}finally{sbBusy=false}}
{const _sv=save;save=()=>{_sv();sbDirty=true}}
setInterval(()=>{if(sbDirty&&Date.now()-sbLast>SB_EVERY)sbSaveWorld()},30000);
// Google login (via Supabase Auth): token -> user id, cached a few minutes
const sbTok=new Map();
async function sbUser(tok){if(!SB_ON||!tok)return null;const h=sbTok.get(tok);if(h&&h.t>Date.now())return h.u;try{const r=await fetch(SB_URL+'/auth/v1/user',{headers:{apikey:SB_ANON,Authorization:'Bearer '+tok}});if(!r.ok)return null;const u=await r.json();const v=u&&u.id?{id:u.id,email:u.email||''}:null;sbTok.set(tok,{u:v,t:Date.now()+5*60e3});if(sbTok.size>500)sbTok.clear();return v}catch(e){return null}}
const quit=async code=>{save();if(SB_DB){try{await Promise.race([sbSaveWorld(),new Promise(r=>setTimeout(r,8000))])}catch(e){}}process.exit(code)};
process.on('SIGINT',()=>quit(0));
const GZC=new Map();function sendGz(req,res,type,body,cache){const buf=Buffer.isBuffer(body)?body:Buffer.from(body);const tag='"'+crypto.createHash('sha1').update(buf).digest('base64').slice(0,20)+'"';
 if(req.headers['if-none-match']===tag){res.writeHead(304,{ETag:tag,'Cache-Control':cache});res.end();return}
 const h={'Content-Type':type,'Cache-Control':cache,ETag:tag,Vary:'Accept-Encoding'};if(/\bgzip\b/.test(req.headers['accept-encoding']||'')){let z=GZC.get(tag);if(!z){z=zlib.gzipSync(buf,{level:9});if(GZC.size>8)GZC.clear();GZC.set(tag,z)}h['Content-Encoding']='gzip';res.writeHead(200,h);res.end(z)}else{res.writeHead(200,h);res.end(buf)}}
const page=()=>{let h=fs.readFileSync(path.join(__dirname,'index.html'),'utf8').replace('<meta name="geo-server" content="0">','<meta name="geo-server" content="1">');if(GSV_META)h=h.replace('</head>','<meta name="google-site-verification" content="'+GSV_META.replace(/[^\w\-]/g,'')+'"></head>');if(SB_ON)h=h.replace('</head>','<script>window.SUPA='+JSON.stringify({url:SB_URL,anon:SB_ANON,google:process.env.SUPABASE_GOOGLE==='1'})+'</script></head>');return h};
// ---- public pages Google asks for (OAuth consent screen): privacy policy, terms, and site-ownership verification ----
const POLICY_MAIL=process.env.CONTACT_EMAIL||'';
const legal=(title,body)=>`<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · 지각</title><style>body{font-family:system-ui,sans-serif;max-width:720px;margin:32px auto;padding:0 18px;line-height:1.7;color:#222}h1{font-size:22px}h2{font-size:16px;margin-top:22px}a{color:#2a6}</style></head><body><h1>${title}</h1>${body}<p style="margin-top:28px"><a href="/">← 게임으로</a> · <a href="/privacy">개인정보처리방침</a> · <a href="/terms">이용약관</a></p></body></html>`;
const PRIVACY=legal('개인정보처리방침',`<p>「지각 · 광물 표본 시뮬레이터」(이하 "게임")는 아래와 같이 최소한의 정보만 처리합니다.</p>
<h2>1. 수집하는 정보</h2><p>계정 로그인(구글 또는 이메일)을 선택한 경우: 계정 식별자, 이메일 주소. 게임 진행 데이터(세이브, 닉네임, 보유 표본·재화, 온라인 기록). 로그인하지 않으면 세이브는 이용자의 브라우저에만 저장됩니다.</p>
<h2>2. 이용 목적</h2><p>여러 기기에서 같은 세이브를 이어서 하기, 온라인 기능(랭킹·거래·연합·토지) 제공, 캐릭터 도용 방지. 광고·마케팅·제3자 판매에 사용하지 않습니다.</p>
<h2>3. 보관 및 처리</h2><p>데이터는 Supabase(데이터베이스·인증)와 Render(게임 서버)에 저장·처리됩니다. 구글 로그인 시 구글로부터 받는 정보는 기본 프로필(이메일·식별자)뿐입니다.</p>
<h2>4. 삭제 요청</h2><p>계정과 세이브 삭제를 원하면 ${POLICY_MAIL?`<a href="mailto:${POLICY_MAIL}">${POLICY_MAIL}</a>로`:'운영자에게'} 요청하세요. 지체 없이 삭제합니다.</p>
<h2>5. 변경</h2><p>이 방침이 바뀌면 이 페이지에 게시합니다.</p>`);
const TERMS=legal('이용약관',`<p>게임은 무료로 제공되는 개인 제작 게임입니다. 게임 속 재화·표본은 현실의 가치가 없으며 현금으로 거래할 수 없습니다.</p><p>다른 이용자를 괴롭히거나 서버를 방해하는 행위, 버그를 악용하는 행위는 금지되며 운영자가 제재할 수 있습니다.</p><p>서비스는 예고 없이 변경·중단될 수 있으며, 데이터 손실에 대해 책임지지 않습니다.</p>`);
const RELAY=new Map();setInterval(()=>{const now=Date.now();for(const[k,v]of RELAY)if(now-v.t>180000)RELAY.delete(k)},30000);
const GSV_META=process.env.GOOGLE_SITE_VERIFICATION||'';// Search Console "HTML 태그" 방식의 content 값
const GSV_FILE=(process.env.GOOGLE_SITE_FILE||'').trim();// Search Console "HTML 파일" 방식의 파일 이름 (google1234abcd.html)
const srv=http.createServer((req,res)=>{if(req.url==='/healthz'){res.end('ok');return}
 const u=req.url.split('?')[0];if(u==='/privacy'||u==='/privacy.html'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(PRIVACY);return}
 if(u==='/terms'||u==='/terms.html'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(TERMS);return}
 // login relay: a game embedded in another site (iframe) signs in through a popup; the popup drops the refresh
 // token here under a random one-time code and the embedded game picks it up (each code: single use, 3 minutes)
 if(u==='/relay'){res.setHeader('Cache-Control','no-store');const n=(new URL(req.url,'http://x')).searchParams.get('n')||'';if(!/^[a-f0-9]{32,64}$/.test(n)){res.writeHead(400);res.end('{}');return}
  if(req.method==='POST'){let b='';req.on('data',d=>{b+=d;if(b.length>8000)req.destroy()});req.on('end',()=>{try{const o=JSON.parse(b);if(typeof o.rt!=='string'||o.rt.length>4000)throw 0;RELAY.set(n,{rt:o.rt,t:Date.now()});res.writeHead(200,{'Content-Type':'application/json'});res.end('{"ok":1}')}catch(e){res.writeHead(400);res.end('{}')}});return}
  const r=RELAY.get(n);if(r&&Date.now()-r.t<180000){RELAY.delete(n);res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({rt:r.rt}))}else{res.writeHead(200,{'Content-Type':'application/json'});res.end('{}')}return}
 if(GSV_FILE&&u==='/'+GSV_FILE){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('google-site-verification: '+GSV_FILE);return}if(req.url==='/'||req.url.startsWith('/index.html')||req.url.startsWith('/?')){sendGz(req,res,'text/html; charset=utf-8',page(),'no-cache');return}const nm=path.join(__dirname,decodeURIComponent(req.url.split('?')[0]));if(req.url.startsWith('/node_modules/three/')&&nm.startsWith(path.join(__dirname,'node_modules'))&&fs.existsSync(nm)){sendGz(req,res,'text/javascript',fs.readFileSync(nm),'public, max-age=604800');return}res.writeHead(404);res.end()});
const wss=new WebSocketServer({server:srv,path:'/ws',maxPayload:8*1024*1024,perMessageDeflate:{zlibDeflateOptions:{level:6},threshold:256,serverNoContextTakeover:false,clientNoContextTakeover:false,concurrencyLimit:4}});
const clients=new Map();// ws -> {id,name}
const send=(ws,o)=>{if(ws.readyState===1)ws.send(JSON.stringify(o))};
const all=(o,except)=>{const s=JSON.stringify(o);for(const[ws,c]of clients)if(ws!==except&&c.id&&ws.readyState===1)ws.send(s)};
const byId=id=>{for(const[ws,c]of clients)if(c.id===id)return ws;return null};
const playersList=()=>[...clients.values()].filter(c=>c.id).map(c=>({id:c.id,name:c.name}));
const credit=(pid,amount,msg)=>{const ws=byId(pid);if(ws)send(ws,{t:'paid',amount,msg});else{S.credits[pid]=(S.credits[pid]||[]);S.credits[pid].push({amount,msg})}};
const clean=s=>String(s||'').slice(0,40).replace(/[<>]/g,'');
// ---- admin & server events ----
const ADMIN_HASH=process.env.ADMIN_PW_HASH||'b6b5f25538e1cc71ead02b8a1172123ee04a2a6b818da6d1f6bbf66179ec7ce1';
const adminTry=new Map();
const gEvents=()=>{const E=S.events||{};const out={};for(const k in E){if(E[k].until>Date.now())out[k]=E[k]}return out};

// ---- guild helpers ----
const GPERKS={sell:{ko:'판매 협상력',max:5,cost:l=>2e8*l*l,req:l=>l},cap:{ko:'연합 숙소 확장',max:4,cost:l=>3e8*l*l,req:l=>l*2},daily:{ko:'연합 배당금',max:5,cost:l=>2.5e8*l*l,req:l=>l+1}};
const gLevel=g=>Math.min(20,1+Math.floor(Math.log10(1+(g.xp||0)/1e7)*3));
const gCap=g=>10+5*((g.perks||{}).cap||0);
const gMine=pid=>{const id=(S.gmem||{})[pid];return id&&S.guilds&&S.guilds[id]};
const gStaff=(g,pid)=>g.leader===pid||g.officers.includes(pid);
const gLog=(g,t)=>{g.log=[{t:Date.now(),m:t}].concat(g.log||[]).slice(0,50)};
const gWorth=g=>Object.keys(g.members).reduce((a,pid)=>a+(((S.ranks||{})[pid]||{}).worth||0),0);
const gSummary=g=>({id:g.id,name:g.name,tag:g.tag,lv:gLevel(g),n:Object.keys(g.members).length,cap:gCap(g),leader:(g.members[g.leader]||{}).name||'',open:g.open,worth:gWorth(g),treasury:g.treasury,made:g.made});
const gNotify=(g,o,staffOnly)=>{for(const pid of Object.keys(g.members)){if(staffOnly&&!gStaff(g,pid))continue;const w=byId(pid);if(w)send(w,o)}};
const gFull=g=>Object.assign(gSummary(g),{leaderId:g.leader,officers:g.officers,members:Object.entries(g.members).map(([id,v])=>Object.assign({id,on:!!byId(id),worth:((S.ranks||{})[id]||{}).worth||0},v)),apps:Object.entries(g.apps||{}).map(([id,v])=>Object.assign({id},v)),perks:g.perks,xp:g.xp,notice:g.notice,log:(g.log||[]).slice(0,30),chat:(g.chat||[]).slice(-30)});
const gPush=(pid,ws)=>{const g=gMine(pid);send(ws,{t:'gInfo',g:g?gFull(g):null,perkDefs:Object.fromEntries(Object.entries(GPERKS).map(([k,P])=>[k,{ko:P.ko,max:P.max,costs:[1,2,3,4,5].slice(0,P.max).map(P.cost),reqs:[1,2,3,4,5].slice(0,P.max).map(P.req)}]))})};
const gPushAll=g=>{for(const pid of Object.keys(g.members)){const w=byId(pid);if(w)gPush(pid,w)}};
const gJoin=(g,pid,name)=>{S.gmem[pid]=g.id;g.members[pid]={name,joined:Date.now(),contrib:0};delete g.apps[pid];for(const o of Object.values(S.guilds))if(o.apps)delete o.apps[pid];gLog(g,`${name}님이 연합에 가입했습니다`);save();gPushAll(g)};
const gRemove=(g,pid,msg)=>{try{ggReturn(g,pid,'연합을 떠나 연합 전시장에 출품했던 표본이 돌아왔습니다')}catch(e){}delete g.members[pid];delete S.gmem[pid];g.officers=g.officers.filter(x=>x!==pid);gLog(g,msg);if(!Object.keys(g.members).length){delete S.guilds[g.id];S.gdead=S.gdead||{};S.gdead[g.id]=1}save();gPushAll(g)};
const gTagOf=pid=>{const g=gMine(pid);return g?g.tag:''};
// ---- 연합 전시장: a shared hall per guild. Members lend specimens (the full specimen travels with the item and goes back
// to them when they take it out, leave the guild, or the guild disbands); furniture is bought by whoever places it.
const GG_MAXI=150,GG_MAXF=90;
const ggOf=g=>{g.gal=g.gal||{items:[],furn:[]};return g.gal};
const ggLv=g=>Math.min(5,1+Math.floor((gLevel(g)-1)/3)+(Object.keys(g.members).length>=8?1:0));
const ggData=g=>{const G=ggOf(g);return{items:G.items,furn:G.furn,lv:ggLv(g),theme:g.galTheme||'marble'}};
const ggCast=(g,except)=>{const o=JSON.stringify({t:'ggalUpd',gid:g.id,data:ggData(g)});for(const[w,c2]of clients)if(w!==except&&c2.ggal===g.id&&w.readyState===1)w.send(o)};
const ggReturn=(g,pid,why)=>{const G=ggOf(g);const mine=G.items.filter(i=>i.by===pid);if(!mine.length)return;G.items=G.items.filter(i=>i.by!==pid);for(const it of mine)penalize(pid,{t:'ggalBack',gen:it.gen,msg:why});ggCast(g)};
// ---- guild recovery: Render's free plan wipes data.json when the server sleeps or redeploys, which deleted every guild.
// Each member's game keeps a copy of its guild (and of the specimens it lent to the guild hall); when the server no longer
// knows a guild, the first member to reconnect rebuilds it and every lent specimen is put back by its owner.
// Guilds that were really disbanded are remembered in S.gdead so they are never rebuilt.
const gRestore=(c,snap,lent)=>{S.guilds=S.guilds||{};S.gmem=S.gmem||{};S.gdead=S.gdead||{};
 if(snap&&snap.id&&typeof snap.id==='string'&&!S.gdead[snap.id]&&snap.members&&snap.members[c.id]){let g=S.guilds[snap.id];
  if(!g){const name=clean(snap.name).slice(0,16),tag=clean(snap.tag).slice(0,4);if(name&&tag&&!Object.values(S.guilds).some(o=>o.name===name||o.tag===tag)){
    const members={};for(const[pid,v]of Object.entries(snap.members).slice(0,60)){if(S.gmem[pid]&&S.gmem[pid]!==snap.id)continue;members[clean(pid)]={name:clean(v&&v.name)||'탐사자',joined:+(v&&v.joined)||Date.now(),contrib:Math.max(0,+(v&&v.contrib)||0)}}
    const leader=members[snap.leader]?snap.leader:c.id;const perks={};for(const k of Object.keys(GPERKS))perks[k]=Math.max(0,Math.min(GPERKS[k].max,(snap.perks||{})[k]|0));
    g=S.guilds[snap.id]={id:snap.id,name,tag,leader,officers:(snap.officers||[]).filter(x=>members[x]&&x!==leader),members,apps:{},treasury:Math.max(0,Math.min(1e13,+snap.treasury||0)),xp:Math.max(0,Math.min(1e14,+snap.xp||0)),perks,open:!!snap.open,notice:String(snap.notice||'').slice(0,200),made:+snap.made||Date.now(),log:[],galTheme:clean(snap.galTheme)||undefined};
    for(const pid of Object.keys(members))if(!S.gmem[pid])S.gmem[pid]=g.id;gLog(g,'서버가 다시 시작되어 연합을 복구했습니다');save()}}
  else if(g.members[c.id]&&!S.gmem[c.id])S.gmem[c.id]=g.id;
  if(g&&snap.gal&&Array.isArray(snap.gal.furn)&&g.members[c.id]){const G=ggOf(g);if(!G.furn.length&&snap.gal.furn.length){G.furn=snap.gal.furn.slice(0,GG_MAXF).map(f=>({id:clean(f&&f.id)||('f'+Math.random().toString(36).slice(2,9)),t:clean(f&&f.t),p:ggPos(f&&f.p),ry:+(f&&f.ry)||0,by:clean(f&&f.by)||c.id,byName:clean(f&&f.byName)||c.name})).filter(f=>f.t);if(!g.galTheme&&snap.gal.theme)g.galTheme=clean(snap.gal.theme);gLog(g,'연합 전시장 가구를 복구했습니다');save()}}}
 const g=gMine(c.id);if(g&&Array.isArray(lent)&&lent.length){const G=ggOf(g);let n=0;for(const it of lent.slice(0,GG_MAXI)){if(!it||it.guild!==g.id||!it.gen||!it.gid)continue;const gid=clean(it.gid);if(G.items.some(i=>i.gid===gid)||G.items.length>=GG_MAXI)continue;if(JSON.stringify(it.gen).length>120000)continue;G.items.push({gid,p:ggPos(it.p),q:ggPos(it.q),gen:it.gen,by:c.id,byName:c.name,t:Date.now()});n++}if(n){save();ggCast(g)}}};
// ---- 경도 대결 PvP: the server runs the match (both decks, the queues, whose turn, a 35 s pick clock) ----
const CGI=new Map(),CGM=new Map(),CG_KS=['h','sg','ri','rar','size'];
const cgCard=c=>{if(!c||typeof c!=='object'||!c.g||!c.v)return null;const v={};for(const k of CG_KS)v[k]=Math.max(0,Math.min(1e7,+c.v[k]||0));if(JSON.stringify(c.g).length>40000)return null;return{g:c.g,v}};
const cgDeck=d=>{if(!Array.isArray(d)||d.length!==6)return null;const o=d.map(cgCard);return o.every(Boolean)?o:null};
const cgTo=(pid,o)=>{const w=byId(pid);if(w)send(w,o)};
const cgBusy=pid=>[...CGM.values()].some(M=>M.a===pid||M.b===pid);
const cgEnd=(M,w,why)=>{if(M.done)return;M.done=true;clearTimeout(M.tm);CGM.delete(M.id);for(const sd of['a','b'])cgTo(M[sd],{t:'cgEnd',id:M.id,win:w===sd,draw:w==='draw',stake:M.stake,why});
 if(w!=='draw'&&M.stake>=1e7)feed({k:'cg',text:`⚔️ ${M.n[w]}님이 경도 대결에서 ${M.n[w==='a'?'b':'a']}님을 이겼습니다 (판돈 ${Math.round(M.stake/1e4).toLocaleString()}만)`})};
const cgArm=M=>{clearTimeout(M.tm);M.tm=setTimeout(()=>cgDo(M,M.turn,CG_KS[Math.floor(Math.random()*5)],true),35000)};
const cgDo=(M,side,s,auto)=>{if(!M||M.done||side!==M.turn||!CG_KS.includes(s))return;const A=M.cards[M.qa[0]],B=M.cards[M.qb[0]];const va=A.v[s],vb=B.v[s];let res;
 if(va>vb){res='a';M.qa.push(M.qa.shift(),M.qb.shift());M.turn='a'}else if(vb>va){res='b';M.qb.push(M.qb.shift(),M.qa.shift());M.turn='b'}else{res='tie';M.qa.push(M.qa.shift());M.qb.push(M.qb.shift())}
 M.round++;const o={t:'cgRes',id:M.id,s,picker:side,auto:!!auto,res,qa:M.qa,qb:M.qb,turn:M.turn,round:M.round};cgTo(M.a,o);cgTo(M.b,o);
 if(!M.qa.length||!M.qb.length||M.round>30){clearTimeout(M.tm);const w=M.qa.length>M.qb.length?'a':M.qb.length>M.qa.length?'b':'draw';setTimeout(()=>cgEnd(M,w,'end'),1500)}else cgArm(M)};
// ---- surviving a wiped disk (Render free plan): players' games keep a copy of the shared world ----
// Every few minutes a couple of connected players are sent a snapshot of the shared state — rankings, land ownership,
// mines, mine records, market listings, guilds, galleries, legends. If the server ever starts with an empty disk, it asks
// the first players who connect for their copy and fills back in everything it doesn't have, so nothing disappears just
// because its owner is offline.
const SNAP_KEYS=['ranks','lands','mines','mineTop','listings','guilds','gmem','gdead','galleries','legends','ptitle','records','names','terra','chests','wpick','novels','lc','bioFrozen','prices','hist','ore'];
const SNAP={fresh:BOOT_FRESH,until:Date.now()+45*60e3,merged:0};
const snapData=()=>{const o={epoch:S.epoch,t:Date.now()};for(const k of SNAP_KEYS)if(S[k]!=null)o[k]=S[k];let j=JSON.stringify(o);if(j.length>6.5e6){delete o.galleries;j=JSON.stringify(o)}if(j.length>6.5e6){delete o.mines;j=JSON.stringify(o)}return j};
const snapSend=ws=>{try{if(ws.readyState===1)ws.send('{"t":"srvSnap","data":'+snapData()+'}')}catch(e){}};
setInterval(()=>{const L=[...clients.entries()].filter(([w,c])=>c.id&&w.readyState===1);for(let i=0;i<Math.min(3,L.length);i++){const k=Math.floor(Math.random()*L.length);snapSend(L.splice(k,1)[0][0])}},4*60e3);
const snapMerge=d=>{if(!d||typeof d!=='object')return 0;let n=0;for(const k of SNAP_KEYS){const v=d[k];if(v==null)continue;
  if(Array.isArray(v)){S[k]=Array.isArray(S[k])?S[k]:[];const have=new Set(S[k].map(x=>x&&x.id).filter(Boolean));for(const x of v)if(x&&(!x.id||!have.has(x.id))&&!(x.id==null&&S[k].length)){S[k].push(x);n++}}
  else if(typeof v==='object'){S[k]=S[k]&&typeof S[k]==='object'&&!Array.isArray(S[k])?S[k]:{};for(const[kk,vv]of Object.entries(v))if(!(kk in S[k])){S[k][kk]=vv;n++}}}
 if(n&&d.epoch&&!SNAP.merged)S.epoch=d.epoch;SNAP.merged+=n;if(n){save();try{landsOut();all({t:'listings',listings:S.listings})}catch(e){}}return n};
const ggPos=a=>Array.isArray(a)?a.slice(0,4).map(v=>Math.max(-200,Math.min(200,+v||0))):[0,0,0];

const offers=new Map();const poffers=new Map();
const feed=it=>{S.feed=S.feed||[];it.t=Date.now();S.feed.unshift(it);S.feed=S.feed.slice(0,60);all({t:'feed',item:it})};
// expire buy requests after 7 days (refund escrow)
setInterval(()=>{if(!S.wtb)return;const now=Date.now();const keep=[];let ch=false;for(const w of S.wtb){if(now-w.t>7*864e5){credit(w.buyer,w.price,'구매 요청 기간(7일) 만료 — 에스크로 환불');ch=true}else keep.push(w)}if(ch){S.wtb=keep;all({t:'wtb',list:S.wtb});save()}for(const[k,o]of poffers)if(now-o.t>180e3){poffers.delete(k);const r={t:'offerRes',gid:o.gen.id,ok:false,msg:'직거래 제안이 응답 없이 만료되었습니다'};const fw=byId(o.from);if(fw)send(fw,r);else penalize(o.from,r)}},30000);
// --- law & order: fines / jail delivered now or on next login ---
const penalize=(pid,msg)=>{const ws=byId(pid);if(ws)send(ws,msg);else(S.pending[pid]=S.pending[pid]||[]).push(msg)};
const landsOut=()=>all({t:'lands',lands:S.lands});let _lt=0;const landsSoon=()=>{const n=Date.now();if(n-_lt>8000){_lt=n;landsOut()}};
const repCool=new Map();const CHK=64;
wss.on('connection',ws=>{clients.set(ws,{});
 ws.on('message',raw=>{let m;try{m=JSON.parse(raw)}catch(e){return}if(m&&m.t==='hello'&&ws._helloOK!==String(raw)){authHello(ws,m,String(raw));return}const c=clients.get(ws);
  if(m.t==='bkput'){const code=String(m.code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');if(code.length!==8||typeof m.data!=='string'||m.data.length>6e6)return send(ws,{t:'bk',ok:false,msg:'invalid'});S.backups=S.backups||{};S.backups[code]={t:Date.now(),data:m.data};send(ws,{t:'bk',ok:true});save();return}
  if(m.t==='bkget'){const code=String(m.code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');const b=(S.backups||{})[code];send(ws,b?{t:'bk',ok:true,data:b.data}:{t:'bk',ok:false,msg:'해당 코드의 저장 기록이 없습니다'});return}
  if(m.t==='hello'){c.id=clean(m.pid)||('p'+Math.random().toString(36).slice(2));c.name=clean(m.name)||'탐사자';S.names[c.id]=c.name;if(m.gallery)S.galleries[c.id]={name:c.name,data:m.gallery};
   try{gRestore(c,m.guild,m.lent)}catch(e){console.error('gRestore',e.message)}
   if(SNAP.fresh&&Date.now()<SNAP.until)send(ws,{t:'srvSnapReq'});setTimeout(()=>snapSend(ws),20000);
   send(ws,{t:'welcome',events:gEvents(),epoch:S.epoch,id:c.id,seed:SEED,prices:S.prices,hist:S.hist,ore:S.ore,lands:S.lands,terra:S.terra||{},wpick:S.wpick||{},listings:S.listings,players:playersList(),wtb:S.wtb||[],feed:(S.feed||[]).slice(0,40),novels:S.novels||[],legends:S.legends||{},chests:S.chests||{},bioFrozen:(S.bioFrozen||(S.bioFrozen=Object.keys(S.lands||{}))),gifts:(S.gifts&&S.gifts[c.id])||[]});if(S.gifts&&S.gifts[c.id]){delete S.gifts[c.id];save()}
   for(const cr of S.credits[c.id]||[])send(ws,{t:'paid',amount:cr.amount,msg:cr.msg});delete S.credits[c.id];for(const pm of S.pending[c.id]||[])send(ws,pm);delete S.pending[c.id];if((S.jail[c.id]||0)>Date.now())send(ws,{t:'jail',until:S.jail[c.id],msg:'수감 기간이 남아 있습니다.'});all({t:'players',list:playersList()});return}
  if(!c.id)return;
  switch(m.t){
   case 'pos':{c.scene=String(m.scene||'');all({t:'pos',id:c.id,name:c.name,gt:gTagOf(c.id),ti:c.title||((S.ptitle||{})[c.id])||'',x:m.x,y:m.y,z:m.z,ry:m.ry,scene:m.scene,sp:m.sp,rd:m.rd?1:0,tl:typeof m.tl==='string'?m.tl.slice(0,12):'hand',sw:(m.sw|0)%1000,md:m.md==='swim'||m.md==='carry'?m.md:'',pt:typeof m.pt==='string'?m.pt.slice(0,24):'',cs:typeof m.cs==='string'?m.cs.slice(0,48):'',sub:m.sub?1:0},ws);if(m.scene!=='world')break;const k=Math.floor(m.x/CHK)+','+Math.floor(m.z/CHK);const L=S.lands[k];if(L&&L.sec&&L.sec.camera&&L.owner!==c.id){L.visits=L.visits||[];const last=L.visits.filter(v=>v.id===c.id).pop();if(!last||Date.now()-last.t>120000){L.visits.push({id:c.id,name:c.name,t:Date.now()});if(L.visits.length>40)L.visits.shift();landsSoon()}}break}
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
   case 'lstructs':{const L=S.lands[(m.cx|0)+','+(m.cz|0)];if(L&&L.owner===c.id&&Array.isArray(m.list)){L.structs=m.list.slice(0,60).map(o=>{const r={type:clean(o.type).slice(0,12),x:+o.x||0,z:+o.z||0,ry:+o.ry||0};const cv=+o.cv;if(cv&&isFinite(cv))r.cv=Math.max(-1.6,Math.min(1.6,cv));return r});landsOut();save()}break}
   case 'illadit':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];if(!L||L.owner===c.id||(L.bans||[]).includes(c.id))return;L.illegal=L.illegal||{};const a=m.adit||{};L.illegal[c.id]={name:c.name,adit:{x:+a.x||0,z:+a.z||0,ry:+a.ry||0},t:Date.now(),digs:0,found:false};landsOut();save();break}
   case 'tdig':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];const I=L&&L.illegal&&L.illegal[c.id];if(!I)return;I.digs=(I.digs||0)+4;const R=S.records[c.id]=S.records[c.id]||[];if(!R.includes(k))R.push(k);
    if(L.sec&&L.sec.sensor&&!I.found){I.found=true;const ow=byId(L.owner);if(ow)send(ow,{t:'alert',msg:`진동 감지 센서: ${c.name}님이 ${L.name||'['+k+']'} 아래를 몰래 파고 있습니다! 지도에서 신고하세요.`,siren:!!L.sec.siren});if(L.sec.siren)send(ws,{t:'siren',k});landsOut()}save();break}
   case 'found':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];if(L&&L.owner===c.id&&L.illegal&&L.illegal[m.pid]&&!L.illegal[m.pid].found){L.illegal[m.pid].found=true;landsOut()}break}
   case 'bail':{if((S.jail[c.id]||0)>Date.now()){S.jail[c.id]=0;delete S.jail[c.id]}return}
   case 'report':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];const pid=clean(m.pid);const I=L&&L.owner===c.id&&L.illegal&&L.illegal[pid];if(!I||!I.found)return;
    delete L.illegal[pid];L.bans=L.bans||[];if(!L.bans.includes(pid))L.bans.push(pid);L.banNames=L.banNames||{};L.banNames[pid]=I.name;S.records[pid]=(S.records[pid]||[]).filter(x=>x!==k);
    penalize(pid,{t:'fine',pct:0.2,k,msg:`${c.name}님이 ${L.name||'['+k+']'}에서의 무단 채굴을 신고했습니다. 이 땅에는 주인이 풀어줄 때까지 들어갈 수 없습니다.`});send(ws,{t:'notice',msg:`${I.name}님에게 벌금(현금 20%)이 부과되고 출입이 금지되었습니다.`});landsOut();save();break}
   case 'unban':{const k=(m.cx|0)+','+(m.cz|0);const L=S.lands[k];if(L&&L.owner===c.id){L.bans=(L.bans||[]).filter(x=>x!==m.pid);const tw=byId(m.pid);if(tw)send(tw,{t:'notice',msg:`${L.name||'['+k+']'} 출입 금지가 풀렸습니다.`});landsOut();save()}break}
   case 'reportp':{const pid=clean(m.pid);if(pid===c.id)return;const last=repCool.get(c.id)||0;if(Date.now()-last<600000){send(ws,{t:'notice',msg:'신고는 10분에 한 번만 할 수 있습니다'});return}repCool.set(c.id,Date.now());const nm=S.names[pid]||'플레이어';
    if((S.records[pid]||[]).length){S.records[pid]=[];const until=Date.now()+3*3600e3;S.jail[pid]=until;penalize(pid,{t:'fine',pct:0.5,msg:`${c.name}님의 신고로 무단 채굴 전과가 드러났습니다.`});penalize(pid,{t:'jail',until,msg:'전과 신고로 3시간 수감됩니다. 출소하면 전과가 지워집니다.'});send(ws,{t:'notice',msg:`신고가 사실로 확인되어 ${nm}님이 벌금 50%와 3시간 수감 처분을 받았습니다.`});all({t:'chat',name:'경찰',text:`${nm}님이 무단 채굴 전과로 수감되었습니다.`});save()}
    else send(ws,{t:'notice',msg:`${nm}님은 전과 기록이 없습니다. 혐의 없음.`});break}
   case 'rank':{// player stats for the leaderboard (self-reported, clamped)
    S.ranks=S.ranks||{};const n=(v,mx)=>Math.max(0,Math.min(mx,+v||0));const b=m.best||{};
    S.ranks[c.id]={name:c.name,t:Date.now(),worth:n(m.worth,1e14),money:n(m.money,1e14),best:{name:clean(b.name),v:n(b.v,1e13),size:n(b.size,1e5),sp:clean(b.sp)},big:{name:clean((m.big||{}).name),size:n((m.big||{}).size,1e5)},species:n(m.species,5000)|0,legends:n(m.legends,999)|0,novels:n(m.novels,999)|0,ach:n(m.ach,200)|0,sets:n(m.sets,500)|0,lands:n(m.lands,999)|0,gal:n(m.gal,1e13)};break}
   case 'mfind':{// a specimen dug out of a claim's adit: per-mine records
    S.mineTop=S.mineTop||{};const k=String(m.k||'').slice(0,20);if(!/^-?\d+,-?\d+$/.test(k))break;const v=Math.max(0,Math.min(1e13,+m.v||0));
    const T=S.mineTop[k]=S.mineTop[k]||{land:'',adit:'',n:0,sum:0,top:[]};T.land=clean(m.land)||T.land;T.adit=clean(m.adit)||T.adit;T.n++;T.sum+=v;
    const gid=clean(m.gid);if(!T.top.some(x=>x.gid===gid)){T.top.push({gid,name:clean(m.name),v,size:Math.max(0,+m.size||0),who:c.name,t:Date.now(),lvl:m.lvl|0});T.top.sort((a,b)=>b.v-a.v);T.top=T.top.slice(0,30)}break}
   case 'rankGet':{const R=Object.values(S.ranks||{});const mines=Object.entries(S.mineTop||{}).map(([k,T])=>({k,land:T.land,adit:T.adit,n:T.n,sum:T.sum,top:T.top.slice(0,5),owner:(S.lands[k]&&(S.lands[k].ownerName||S.lands[k].oname))||''})).sort((a,b)=>(b.top[0]?b.top[0].v:0)-(a.top[0]?a.top[0].v:0)).slice(0,60);
    const mineSpecs=[];for(const[k,T]of Object.entries(S.mineTop||{}))for(const x of T.top)mineSpecs.push(Object.assign({k,land:T.land,adit:T.adit},x));mineSpecs.sort((a,b)=>b.v-a.v);
    const guilds=Object.values(S.guilds||{}).map(gSummary).sort((a,b)=>b.worth+b.treasury-(a.worth+a.treasury));
    send(ws,{t:'ranks',guilds,mineSpecs:mineSpecs.slice(0,100),me:c.id,list:R.map(r=>{const id=Object.keys(S.ranks).find(k=>S.ranks[k]===r);return Object.assign({id,gt:gTagOf(id),ti:(S.ptitle||{})[id]||''},r)}),mines});break}
   // ===================== 광부 연합 (guilds) =====================
   case 'setTitle':{c.title=clean(m.title).slice(0,16);S.ptitle=S.ptitle||{};S.ptitle[c.id]=c.title;break}
   case 'ggalGet':{const g=(m.gid&&S.guilds&&S.guilds[m.gid])||gMine(c.id);if(!g){send(ws,{t:'ggal',none:1});break}c.ggal=g.id;send(ws,{t:'ggal',gid:g.id,name:g.name,tag:g.tag,member:!!g.members[c.id],staff:gStaff(g,c.id),data:ggData(g)});break}
   case 'ggalLeave':{c.ggal=null;break}
   case 'ggalAdd':{const g=gMine(c.id);const it=m.item||{};if(!g||!it.gen||!it.gid)break;const G=ggOf(g);const raw=JSON.stringify(it.gen);if(raw.length>120000){send(ws,{t:'gRes',ok:false,msg:'표본 데이터가 너무 큽니다'});break}
    if(G.items.length>=GG_MAXI){send(ws,{t:'ggalBack',gen:it.gen,msg:`연합 전시장이 가득 찼습니다 (최대 ${GG_MAXI}점) — 표본을 돌려드립니다`});break}
    const gid=clean(it.gid);if(G.items.some(i=>i.gid===gid)){send(ws,{t:'ggalBack',gen:it.gen,msg:'이미 출품된 표본입니다'});break}
    G.items.push({gid,p:ggPos(it.p),q:ggPos(it.q),gen:it.gen,by:c.id,byName:c.name,t:Date.now()});gLog(g,`${c.name}님이 연합 전시장에 「${clean(it.gen.name||'표본')}」을(를) 출품했습니다`);save();ggCast(g);break}
   case 'ggalMove':{const g=gMine(c.id);if(!g)break;const G=ggOf(g);const o=m.kind==='f'?G.furn.find(f=>f.id===m.id):G.items.find(i=>i.gid===m.id);if(!o||(o.by!==c.id&&!gStaff(g,c.id)))break;
    o.p=ggPos(m.p);if(m.kind==='f')o.ry=+m.ry||0;else o.q=ggPos(m.q);save();ggCast(g,ws);break}
   case 'ggalTake':{const g=gMine(c.id);if(!g)break;const G=ggOf(g);const it=G.items.find(i=>i.gid===m.id);if(!it||it.by!==c.id)break;G.items=G.items.filter(i=>i!==it);send(ws,{t:'ggalBack',gen:it.gen,msg:'연합 전시장에서 표본을 회수했습니다'});save();ggCast(g);break}
   case 'ggalFurn':{const g=gMine(c.id);if(!g)break;const G=ggOf(g);
    if(m.op==='add'){const f=m.f||{};if(G.furn.length>=GG_MAXF)break;G.furn.push({id:clean(f.id),t:clean(f.t),p:ggPos(f.p),ry:+f.ry||0,by:c.id,byName:c.name})}
    else if(m.op==='del'){const f=G.furn.find(x=>x.id===m.id);if(!f||(f.by!==c.id&&!gStaff(g,c.id)))break;G.furn=G.furn.filter(x=>x!==f)}
    save();ggCast(g,ws);break}
   case 'ggalTheme':{const g=gMine(c.id);if(!g||!gStaff(g,c.id))break;g.galTheme=clean(m.theme);save();ggCast(g);break}
   case 'cgChal':{const deck=cgDeck(m.deck);const to=clean(m.to);const stake=Math.max(0,Math.min(1e9,Math.round(+m.stake||0)));
    if(!deck||!to||to===c.id||!byId(to)){send(ws,{t:'cgDecl',why:'상대가 접속 중이 아니거나 덱이 올바르지 않습니다',stake});break}
    if(cgBusy(c.id)||cgBusy(to)||[...CGI.values()].some(I=>I.b===to)){send(ws,{t:'cgDecl',why:'상대가 다른 대결 중입니다',stake});break}
    const id='cg'+Math.random().toString(36).slice(2,9);CGI.set(id,{id,a:c.id,b:to,stake,da:deck,na:c.name});cgTo(to,{t:'cgInv',id,from:c.id,fromName:c.name,stake});send(ws,{t:'cgSent',id,to});
    setTimeout(()=>{if(CGI.has(id)){CGI.delete(id);send(ws,{t:'cgDecl',id,why:'상대가 응답하지 않았습니다',stake});cgTo(to,{t:'cgInvGone',id})}},45000);break}
   case 'cgCancel':{const I=CGI.get(m.id);if(I&&I.a===c.id){CGI.delete(m.id);send(ws,{t:'cgDecl',id:m.id,why:'도전을 취소했습니다',stake:I.stake});cgTo(I.b,{t:'cgInvGone',id:m.id})}break}
   case 'cgAns':{const I=CGI.get(m.id);if(!I||I.b!==c.id)break;CGI.delete(m.id);
    if(!m.ok){cgTo(I.a,{t:'cgDecl',id:I.id,why:`${c.name}님이 도전을 거절했습니다`,stake:I.stake});break}
    const db=cgDeck(m.deck);if(!db||!byId(I.a)){cgTo(I.a,{t:'cgDecl',id:I.id,why:'대결을 시작하지 못했습니다',stake:I.stake});send(ws,{t:'cgDecl',id:I.id,why:'대결을 시작하지 못했습니다',stake:I.stake});break}
    const cards={};I.da.forEach((x,i)=>cards['a'+i]=x);db.forEach((x,i)=>cards['b'+i]=x);
    const M={id:I.id,a:I.a,b:c.id,n:{a:I.na,b:c.name},stake:I.stake,cards,qa:['a0','a1','a2','a3','a4','a5'],qb:['b0','b1','b2','b3','b4','b5'],turn:Math.random()<0.5?'a':'b',round:1};CGM.set(M.id,M);
    for(const sd of['a','b'])cgTo(M[sd],{t:'cgStart',id:M.id,side:sd,foe:M.n[sd==='a'?'b':'a'],stake:M.stake,cards,qa:M.qa,qb:M.qb,turn:M.turn,round:1});cgArm(M);break}
   case 'cgPick':{const M=CGM.get(m.id);if(!M)break;cgDo(M,M.a===c.id?'a':M.b===c.id?'b':null,m.s);break}
   case 'cgQuit':{const M=CGM.get(m.id);if(!M)break;const sd=M.a===c.id?'a':M.b===c.id?'b':null;if(sd)cgEnd(M,sd==='a'?'b':'a','quit');break}
   case 'srvSnapPut':{if(!SNAP.fresh||Date.now()>SNAP.until)break;const n=snapMerge(m.data);console.log('snapshot merge',n);break}
   case 'gList':{send(ws,{t:'gList',list:Object.values(S.guilds||{}).map(g=>gSummary(g))});break}
   case 'gGet':{gPush(c.id,ws);break}
   case 'gCreate':{S.guilds=S.guilds||{};S.gmem=S.gmem||{};if(S.gmem[c.id]){send(ws,{t:'gRes',ok:false,msg:'이미 연합에 소속되어 있습니다'});break}
    const name=clean(m.name).trim().slice(0,16),tag=clean(m.tag).trim().toUpperCase().replace(/[^A-Z0-9가-힣]/g,'').slice(0,4);
    if(name.length<2||tag.length<2){send(ws,{t:'gRes',ok:false,msg:'연합 이름은 2~16자, 태그는 2~4자(영문·숫자·한글)'});break}
    if(Object.values(S.guilds).some(g=>g.name===name||g.tag===tag)){send(ws,{t:'gRes',ok:false,msg:'같은 이름이나 태그의 연합이 이미 있습니다'});break}
    const id='G'+Date.now().toString(36);S.guilds[id]={id,name,tag,leader:c.id,officers:[],members:{[c.id]:{name:c.name,joined:Date.now(),contrib:0}},apps:{},treasury:0,xp:0,perks:{},open:!!m.open,notice:'',made:Date.now(),log:[]};S.gmem[c.id]=id;
    gLog(S.guilds[id],`${c.name}님이 연합을 창설했습니다`);save();send(ws,{t:'gRes',ok:true,act:'create',msg:`연합 「${name}」 [${tag}]을(를) 창설했습니다`});gPush(c.id,ws);all({t:'notice',msg:`🏰 새 광부 연합 「${name}」 [${tag}] 창설!`});break}
   case 'gApply':{S.guilds=S.guilds||{};S.gmem=S.gmem||{};const g=S.guilds[m.gid];if(!g||S.gmem[c.id]){send(ws,{t:'gRes',ok:false,msg:'가입할 수 없습니다'});break}
    if(Object.keys(g.members).length>=gCap(g)){send(ws,{t:'gRes',ok:false,msg:'연합 인원이 가득 찼습니다'});break}
    if(g.open){gJoin(g,c.id,c.name);send(ws,{t:'gRes',ok:true,act:'join',msg:`「${g.name}」에 가입했습니다`});break}
    g.apps[c.id]={name:c.name,t:Date.now()};save();send(ws,{t:'gRes',ok:true,msg:`「${g.name}」에 가입 신청을 보냈습니다`});gNotify(g,{t:'gPing',msg:`📨 ${c.name}님의 가입 신청이 왔습니다`},true);for(const pid of Object.keys(g.members))if(gStaff(g,pid)){const w=byId(pid);if(w)gPush(pid,w)}break}
   case 'gAccept':case 'gReject':{const g=gMine(c.id);if(!g||!gStaff(g,c.id))break;const pid=String(m.pid);const a=g.apps[pid];if(!a)break;delete g.apps[pid];
    if(m.t==='gAccept'){if(S.gmem[pid]||Object.keys(g.members).length>=gCap(g)){send(ws,{t:'gRes',ok:false,msg:'이미 다른 연합 소속이거나 인원이 가득 찼습니다'});gPush(c.id,ws);break}gJoin(g,pid,a.name);const w=byId(pid);if(w)send(w,{t:'gRes',ok:true,act:'join',msg:`🏰 「${g.name}」 가입이 승인되었습니다`})}
    save();gPushAll(g);break}
   case 'gLeave':{const g=gMine(c.id);if(!g)break;if(g.leader===c.id&&Object.keys(g.members).length>1){send(ws,{t:'gRes',ok:false,msg:'연합장은 먼저 다른 멤버에게 연합장을 넘기거나 연합을 해산해야 합니다'});break}
    gRemove(g,c.id,`${c.name}님이 연합을 떠났습니다`);send(ws,{t:'gRes',ok:true,act:'leave',msg:'연합을 떠났습니다'});send(ws,{t:'gInfo',g:null});break}
   case 'gKick':{const g=gMine(c.id);const pid=String(m.pid);if(!g||!gStaff(g,c.id)||pid===g.leader||pid===c.id||!g.members[pid])break;if(g.officers.includes(pid)&&g.leader!==c.id)break;
    const nm=g.members[pid].name;gRemove(g,pid,`${nm}님이 연합에서 추방되었습니다`);const w=byId(pid);if(w){send(w,{t:'gInfo',g:null});send(w,{t:'gRes',ok:true,act:'leave',msg:`「${g.name}」에서 추방되었습니다`})}break}
   case 'gRole':{const g=gMine(c.id);const pid=String(m.pid);if(!g||g.leader!==c.id||!g.members[pid]||pid===c.id)break;
    if(m.role==='leader'){g.leader=pid;g.officers=g.officers.filter(x=>x!==pid);if(!g.officers.includes(c.id))g.officers.push(c.id);gLog(g,`${g.members[pid].name}님이 새 연합장이 되었습니다`)}
    else if(m.role==='officer'){if(!g.officers.includes(pid))g.officers.push(pid);gLog(g,`${g.members[pid].name}님이 간부가 되었습니다`)}else{g.officers=g.officers.filter(x=>x!==pid)}save();gPushAll(g);break}
   case 'gDisband':{const g=gMine(c.id);if(!g||g.leader!==c.id)break;const ids=Object.keys(g.members);try{for(const it of ggOf(g).items)penalize(it.by,{t:'ggalBack',gen:it.gen,msg:'연합이 해산되어 연합 전시장에 출품했던 표본이 돌아왔습니다'});g.gal.items=[]}catch(e){}const refund=Math.floor(g.treasury*0.5);
    for(const pid of ids){delete S.gmem[pid];const w=byId(pid);if(w){send(w,{t:'gInfo',g:null});send(w,{t:'gRes',ok:true,act:'leave',msg:`연합 「${g.name}」이(가) 해산되었습니다`})}}
    delete S.guilds[g.id];S.gdead=S.gdead||{};S.gdead[g.id]=1;if(refund){send(ws,{t:'paid',amount:refund,msg:`연합 해산 — 금고의 절반 ${refund.toLocaleString()}원 반환`})}save();break}
   case 'gDonate':{const g=gMine(c.id);const a=Math.floor(+m.amount||0);if(!g||a<10000||a>1e12)break;g.treasury+=a;g.xp+=a;g.members[c.id].contrib=(g.members[c.id].contrib||0)+a;gLog(g,`${c.name}님이 금고에 ${a.toLocaleString()}원을 기부했습니다`);save();gPushAll(g);break}
   case 'gPerk':{const g=gMine(c.id);if(!g||!gStaff(g,c.id))break;const P=GPERKS[m.k];if(!P)break;const lv=(g.perks[m.k]||0);if(lv>=P.max){break}const cost=P.cost(lv+1);
    if(g.treasury<cost){send(ws,{t:'gRes',ok:false,msg:'금고 잔액이 부족합니다'});break}if(gLevel(g)<P.req(lv+1)){send(ws,{t:'gRes',ok:false,msg:`연합 레벨 ${P.req(lv+1)} 이상 필요`});break}
    g.treasury-=cost;g.perks[m.k]=lv+1;gLog(g,`${c.name}님이 「${P.ko}」을(를) ${lv+1}단계로 올렸습니다`);save();gPushAll(g);break}
   case 'gSet':{const g=gMine(c.id);if(!g||!gStaff(g,c.id))break;if(m.notice!=null)g.notice=String(m.notice).slice(0,200).replace(/[<>]/g,'');if(m.open!=null&&g.leader===c.id)g.open=!!m.open;save();gPushAll(g);break}
   case 'gDaily':{const g=gMine(c.id);if(!g)break;const lv=(g.perks||{}).daily||0;if(!lv){send(ws,{t:'gRes',ok:false,msg:'연합 배당금 강화가 필요합니다'});break}
    const day=new Date(Date.now()+9*3600e3).toISOString().slice(0,10);const me=g.members[c.id];if(me.daily===day){send(ws,{t:'gRes',ok:false,msg:'오늘 배당금은 이미 받았습니다'});break}
    me.daily=day;const amt=lv*3e6*(1+gLevel(g)*0.1);save();send(ws,{t:'paid',amount:Math.round(amt),msg:`🏰 「${g.name}」 연합 배당금`});gPush(c.id,ws);break}
   case 'gChat':{const g=gMine(c.id);if(!g)break;const msg={t:'gChat',name:c.name,text:String(m.text||'').slice(0,160).replace(/[<>]/g,''),at:Date.now()};g.chat=(g.chat||[]).concat(msg).slice(-40);gNotify(g,msg);break}
   case 'adminAuth':{const ip=(ws._socket&&ws._socket.remoteAddress)||'?';const a=adminTry.get(ip)||{n:0,t:0};if(Date.now()-a.t>600000){a.n=0}a.t=Date.now();a.n++;adminTry.set(ip,a);
    if(a.n>8){send(ws,{t:'adminRes',ok:false,msg:'시도가 너무 많습니다. 10분 뒤 다시 시도하세요'});break}
    const h=require('crypto').createHash('sha256').update(String(m.pw||'')).digest('hex');if(h===ADMIN_HASH){c.admin=true;a.n=0;send(ws,{t:'adminRes',ok:true})}else send(ws,{t:'adminRes',ok:false,msg:'관리자 인증 실패'});break}
   case 'adminLegendReset':{if(!c.admin)break;S.legends=S.legends||{};const mo=String(m.month||'').slice(0,16);if(!/^\d{4}-\d{2}(#\d+)?$/.test(mo))break;
    if(S.legends[mo]){S.legends[mo].t=Math.min(S.legends[mo].t,Date.now()-3600e3-1000)}else S.legends[mo]={finder:'(관리자 리셋)',fid:'admin',t:Date.now()-3600e3-1000,title:'(리셋됨)',sp:0,reset:1};
    save();all({t:'legends',map:S.legends});all({t:'notice',msg:'👑 관리자가 전설 표본을 새로 바꿨습니다! 도감에서 새 전설 조건을 확인하세요.'});send(ws,{t:'adminRes',ok:true,msg:'전설 표본을 리셋했습니다'});break}
   case 'adminEvent':{if(!c.admin)break;S.events=S.events||{};const kind=m.kind==='ghost'?'ghost':null;if(!kind)break;
    if(m.stop){delete S.events[kind];save();all({t:'events',events:gEvents()});all({t:'notice',msg:'👻 유령 광산 이벤트가 종료되었습니다.'});break}
    const min=Math.max(1,Math.min(24*60,Math.floor(+m.minutes||30)));const x=+m.x||0,z=+m.z||0;S.events[kind]={id:kind+Date.now().toString(36),start:Date.now(),until:Date.now()+min*60e3,x,z,by:c.name};save();
    all({t:'events',events:gEvents()});all({t:'notice',msg:`👻 유령 광산이 나타났습니다! ${min}분 동안 열립니다 — 좌표 (${Math.round(x)}, ${Math.round(z)})`});break}
   case 'lcScore':{S.lc=S.lc||{};const wk=String(m.wk||'').slice(0,10);if(!/^\d{4}-W\d{2}$/.test(wk))break;const sc=Math.max(0,Math.min(120,Math.round(+m.score||0)));const W=S.lc[wk]=S.lc[wk]||{};const cur=W[c.id];
    if(!cur||sc>cur.score){W[c.id]={name:c.name,score:sc,gem:clean(m.gem),facets:Math.min(200,m.facets|0),t:Date.now()};for(const k of Object.keys(S.lc))if(k<wk&&Object.keys(S.lc).length>8)delete S.lc[k];save();if(sc>=90)all({t:'notice',msg:`💎 세공 장인전 — ${c.name}님이 ${sc}점을 기록했습니다!`})}
    send(ws,{t:'lcTop',wk,list:Object.values(W).sort((a,b)=>b.score-a.score).slice(0,20)});break}
   case 'lcGet':{const wk=String(m.wk||'');const W=(S.lc||{})[wk]||{};send(ws,{t:'lcTop',wk,list:Object.values(W).sort((a,b)=>b.score-a.score).slice(0,20)});break}
   case 'chat':all({t:'chat',name:(gTagOf(c.id)?'['+gTagOf(c.id)+'] ':'')+c.name,text:String(m.text||'').slice(0,160).replace(/[<>]/g,'')});break;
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
    const n={code,name,finder:c.name,fid:c.id,t:Date.now(),base:m.base|0,hex:clean(m.hex).slice(0,7),cls:clean(m.cls).slice(0,16),formula:clean(m.formula).slice(0,30),loc:clean(m.loc).slice(0,16),meth:clean(m.meth).slice(0,8)};S.novels.push(n);all({t:'novels',list:S.novels});all({t:'notice',msg:`🎉 신종 광물 등재! ${c.name}님이 새로운 광물 「${name}」을(를) 발견했습니다.`});save();break}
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
    const k=String(m.k||'').slice(0,32);if(!/^-?\d+,-?\d+[botu]\d{1,4}$/.test(k))break;S.wpick=S.wpick||{};const now=Date.now();S.wpick[k]=now;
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
 ws.on('close',()=>{const c=clients.get(ws);clients.delete(ws);if(c&&c.id){for(const M of[...CGM.values()])if(M.a===c.id||M.b===c.id)cgEnd(M,M.a===c.id?'b':'a','disconnect');for(const I of[...CGI.values()])if(I.a===c.id||I.b===c.id){CGI.delete(I.id);cgTo(I.a===c.id?I.b:I.a,I.a===c.id?{t:'cgInvGone',id:I.id}:{t:'cgDecl',id:I.id,why:'상대가 접속을 끊었습니다',stake:I.stake})}}if(c&&c.id){all({t:'leave',id:c.id});all({t:'players',list:playersList()})}})});
// market: mean reversion + noise, broadcast every 20 s
setInterval(()=>{const ch={};for(const k in S.prices){let v=S.prices[k];v+=(1-v)*0.012+(Math.random()-.5)*0.01*v;S.prices[k]=+Math.max(0.25,Math.min(6,v)).toFixed(4);ch[k]=S.prices[k];const h=S.hist[k]=S.hist[k]||[];h.push(S.prices[k]);if(h.length>60)h.shift()}for(const k in S.ore){S.ore[k]=+(S.ore[k]+(1-S.ore[k])*0.02).toFixed(4)}all({t:'prices',prices:ch,ore:S.ore})},20000);
// a character linked to a Google account can only be played by that account
async function authHello(ws,m,raw){const pid=clean(m.pid);S.pidAuth=S.pidAuth||{};const bound=pid&&S.pidAuth[pid];let u=null;if(m.tok)u=await sbUser(String(m.tok));
 if(bound&&(!u||u.id!==bound)){send(ws,{t:'authFail',msg:u?'이 캐릭터는 다른 계정에 연결되어 있습니다.':'이 캐릭터는 계정에 연결되어 있습니다 — 그 계정으로 로그인해야 온라인에 접속할 수 있습니다.'});setTimeout(()=>{try{ws.close()}catch(e){}},300);return}
 if(u&&pid&&!bound){S.pidAuth[pid]=u.id;save()}ws._uid=u?u.id:null;ws._helloOK=raw;ws.emit('message',Buffer.from(raw))}
// boot: pull the world from Supabase first (when configured), then open the doors
(async()=>{if(SB_DB){try{const w=await Promise.race([sbLoadWorld(),new Promise((_,j)=>setTimeout(()=>j(new Error('timeout')),15000))]);
  if(w&&(BOOT_FRESH||(w.savedAt||0)>(S.savedAt||0))){for(const k of Object.keys(S))if(!(k in w))delete S[k];Object.assign(S,w);for(const k of['records','jail','pending'])S[k]=S[k]||{};BOOT_FRESH=false;SNAP.fresh=false;console.log('world restored from Supabase')}else console.log('Supabase world: '+(w?'local copy is newer':'empty'))}catch(e){console.error('Supabase load failed:',e.message)}}
 srv.listen(PORT,()=>console.log('지각 서버 실행 중 :'+PORT+' seed='+SEED+(SB_ON?' · 계정 로그인 사용':'')+(SB_DB?' · Supabase 저장 사용':'')))})();
process.on('SIGTERM',()=>quit(0));
