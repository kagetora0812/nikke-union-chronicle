
import {categories,subtypeLabels,loadArchive} from "./archive-data.js?v=20261217-startup";
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function officialSourceLabel(value){
 if(typeof value!=='string')return null;
 if(/^https:\/\/(?:www\.)?nikke-jp\.com(?:\/[^\\\s]*)?$/i.test(value))return 'NIKKE公式サイト';
 if(/^https:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/NIKKE_japan(?:\/status\/[0-9]+)?\/?(?:\?[^\\\s#]*)?$/i.test(value))return 'NIKKE公式X';
 return null;
}
async function loadArtwork(){
 const artwork=Object.create(null);
 try{
  const catalog=await readChronicleJson('./data/artwork.json');
  const validArt=url=>typeof url==="string"&&(/^https:\/\//i.test(url)||/^\.\/assets\/anniversary-2026\/[a-z0-9-]+\.webp$/.test(url));
  for(const [id,a] of Object.entries(catalog.assets||{})){
   if(!validArt(a.url)||!Array.isArray(a.crop)||a.crop.length!==2||a.crop.some(v=>!Number.isFinite(v)||v<0||v>1))continue;
   if(a.secondaryUrl!==undefined&&(!validArt(a.secondaryUrl)))continue;
   if(a.detailUrl!==undefined&&(!validArt(a.detailUrl)))delete a.detailUrl;
   artwork[id]=a;
  }
 }catch(error){console.warn('CHRONICLE artwork:',error);throw error}
 return artwork;
}
// The installed-app shell can remain unchanged when the publisher starts a new year.
// Existing listed archives must still pass the original strict validation.
// Only a not-yet-published current year is allowed to return HTTP 404.
async function loadChronicleArchive(){
 const presentYear=Number(today.slice(0,4)),lastYear=archiveYears[archiveYears.length-1];
 const extraYears=Array.from({length:Math.max(0,presentYear-lastYear)},(_,i)=>lastYear+i+1);
 const published=await Promise.all(extraYears.map(async year=>{
  try{await readChronicleJson('./data/'+year+'.json');return year}
  catch(error){if(year===presentYear&&error.status===404)return null;throw error}
 }));
 archiveYears.push(...published.filter(year=>year!==null));
 return loadArchive(archiveYears,today,readChronicleJson);
}
const [rows,artwork]=await Promise.all([loadChronicleArchive(),loadArtwork()]).catch(error=>{
 clearTimeout(chronicleStartupDeadline);
 document.getElementById('legend').textContent='年表データの読込に失敗しました。ページを再読込してください。';
 console.error('CHRONICLE data:',error);
 throw error;
});
chronicleJsonJobs.clear();
const $=s=>document.querySelector(s),cv=$('#canvas'),ctx=cv.getContext('2d'),stage=$('#stage');let W,H,showcaseWidth=0,mode='3d',filter='all',yearFilter='all',monthFilter='all',order='latest',pos=0,target=0,hits=[],active=null,raf=0;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
const mini=$('#timeline-mini'),miniToolbar=$('#mini-toolbar');
const miniCharacters=[
 {name:'rapi',idle:5,left:3,right:4,front:1,back:2},
 {name:'anisu',idle:5,left:2,right:1,front:3,back:4},
 {name:'neon',idle:1,left:3,right:2,front:4,back:5},
 {name:'marian',idle:1,left:4,right:5,front:2,back:3},
];
// The approved artwork shares a transparent canvas and a common point on the floor.
const miniFrame={width:448,height:500,center:224,sole:406,pixelsPerUnit:310};
const miniEnlargement=1.3,mini3DEnlargement=1.39;
// Opaque bounds across the frames are used only to leave room for the visible artwork.
const miniBounds={
 rapi:[[132,121,358,413],[84,124,308,406],[131,118,330,407],[87,117,300,409],[101,120,290,407]],
 anisu:[[48,79,337,411],[93,74,397,408],[66,79,338,409],[56,94,400,422],[43,98,416,408]],
 neon:[[34,112,366,413],[63,118,322,418],[98,113,347,406],[84,111,306,407],[112,114,346,407]],
 marian:[[101,92,338,448],[112,94,309,436],[94,117,349,430],[128,87,354,436],[71,109,289,457]],
};
const maxExtents=actors=>[0,1,2,3].map(i=>Math.max(...actors.map(extents=>extents[i])));
function miniExtents(character,poses){
 const {center,sole,pixelsPerUnit}=miniFrame;
 return maxExtents(poses.map(pose=>{
  const [left,top,right,bottom]=miniBounds[character.name][character[pose]-1];
  return [center-left,right-center,sole-top,bottom-sole].map(value=>value/pixelsPerUnit);
 }));
}
const miniActorExtents=miniCharacters.map(character=>miniExtents(character,['idle','left','right','front','back']));
const desktopSingleExtents=maxExtents(miniActorExtents);
const depthMiniExtents=maxExtents(miniCharacters.map(character=>miniExtents(character,['idle','front','back'])));
const normalMiniExtents=miniCharacters.map(character=>miniExtents(character,['idle','left','right']));
const [normalMiniLeft,normalMiniRight,normalMiniAbove,normalMiniBelow]=maxExtents(normalMiniExtents);
const normalMiniWidth=normalMiniLeft+normalMiniRight;
// Preserve the existing slot for the date and navigation arrows.
const miniSlotLeft=.6453731343283582,miniSlotWidth=1.3524101713653953;
const miniSlotAbove=1.1116666666666668,miniSlotBelow=.207;
function nextMiniSelection(){
 const choices=[...miniCharacters.map(character=>character.name),'squad'];
 const key='chronicle.mini-rotation.auto';
 let state={};
 try{state=JSON.parse(sessionStorage.getItem(key))||{}}catch{}
 let remaining=Array.isArray(state.remaining)?choices.filter(name=>state.remaining.includes(name)):[];
 let candidates=remaining.filter(name=>name!==state.last);
 if(!candidates.length){
  remaining=choices;
  candidates=choices.filter(name=>name!==state.last);
 }
 const selected=candidates[Math.floor(Math.random()*candidates.length)];
 try{sessionStorage.setItem(key,JSON.stringify({
  last:selected,remaining:remaining.filter(name=>name!==selected)
 }))}catch{}
 return selected;
}
const miniSelection=nextMiniSelection(),miniSquad=miniSelection==='squad';
const miniCharacter=miniCharacters.find(character=>character.name===miniSelection);
let miniDirection=0,miniAnchor=null,miniArtworkReady=false,miniArtworkTimer=0;
const miniImages=[mini];
mini.addEventListener('load',updateMiniMotion);
const squadGap=.08;
let squadWidth=-squadGap;
const squadSlots=miniActorExtents.map(([left,right])=>{
 const center=squadWidth+squadGap+left;
 squadWidth=center+right;
 return center;
});
function miniImageAt(i,host){
 if(!miniImages[i]){
  const img=document.createElement('img');
  img.className='timeline-mini';img.alt='';img.draggable=false;img.hidden=true;img.fetchPriority='low';
  img.addEventListener('load',updateMiniMotion);
  miniImages[i]=img;
 }
 const img=miniImages[i];
 if(img.parentElement!==host)host.insertBefore(img,host===stage?rowArrowLayer:null);
 return img;
}
let desktopMiniX=null,miniWalkAt=null,miniWalkDirection=0;
const priority={event:0,story:1,collab:2,nikke:3,union:4,solo:5,coop:6,costume:7,rerun:8,arena:9,mini:10,update:11,favorite:12};
const portrait=new Set(['nikke','costume','rerun']);
const squareCards=new Set(['union','solo','coop','arena']);
function primary(r){return ['new_character','temporary_character','launch','story_event','special_event','main_story','side_story','collab','union','solo','coop'].includes(r.subtype)}
const pairedDates=new Set(['2026-11-05','2026-12-08']);
function pairedGroup(g){return pairedDates.has(g.date)&&g.members.length===2}
function groupRows(input){
 const map=new Map();for(const r of input){if(!map.has(r.date))map.set(r.date,[]);map.get(r.date).push(r)}
 return [...map].sort(([a],[b])=>order==='latest'?b.localeCompare(a):a.localeCompare(b)).map(([date,items])=>{
  const dayPriority=r=>date==='2026-08-13'&&r.subtype==='collab'?-1:(priority[r.cat]??99);
  items.sort((a,b)=>Number(b.major)-Number(a.major)||dayPriority(a)-dayPriority(b)||a.i-b.i);
  const core=items.filter(primary),extras=items.filter(r=>!primary(r));
  // Put the event and the first newly implemented Nikke side by side, even on a busy day.
  const firstNikke=core.findIndex(r=>r.cat==='nikke'),eventFirst=core[0]&&['event','story','collab'].includes(core[0].cat);
  if(eventFirst&&firstNikke>1)core.splice(1,0,...core.splice(firstNikke,1));
  if(!core.length)core.push(extras.shift());
  return {date,members:items.map(r=>({r})),core,extras};
 });
}
function filterCategory(row){return row.subtype==='side_story'?'side_story':row.cat}
// Derive character names from the registered records, never from the artwork filename.
// Explicit spelling variants use the same character key; similarly named characters remain separate.
const nikkeNameAliases=new Map([
 ['エイダ','エイダ・ウォン'],['ジル','ジル・バレンタイン'],
 ['ベスティーTU','ベスティー'],['新島真（QUEEN）','新島真'],
 ['式波・アスカ・ラングレー','アスカ'],['ミサト','葛城ミサト']
]);
const nikkeReadings=new Map([
 ['紅蓮','ぐれん'],['井ノ上たきな','いのうえたきな'],['錦木千束','にしきぎちさと'],
 ['新島真','にいじままこと'],['天城雪子','あまぎゆきこ'],['姫野','ひめの'],
 ['葛城ミサト','かつらぎみさと'],['鈴原サクラ','すずはらさくら'],['式波・アスカ・ラングレー','しきなみあすからんぐれー']
]);
const nikkeCollator=new Intl.Collator('ja',{numeric:true});
function normalizeNikkeName(value){
 return String(value??'').normalize('NFKC').toLocaleLowerCase('ja').replace(/[ァ-ヶ]/g,ch=>String.fromCharCode(ch.charCodeAt(0)-0x60)).replace(/\s+/g,'');
}
function canonicalNikkeName(value){
 const name=value.trim();
 return nikkeNameAliases.get(name)||name;
}
function nikkeNamesFromRow(row){
 if(['nikke','costume','rerun'].includes(row.cat))return [row.name.split(/[:：]/,1)[0].trim()].filter(Boolean);
 if(row.subtype==='favorite_item'){
  const targets=row.detailNote?.match(/(?:初回)?実装対象[：:]\s*([^\r\n]+)/)?.[1];
  return targets?targets.split(/[、,，]/).map(n=>n.trim()).filter(Boolean):[];
 }
 return [];
}
function createNikkeIndex(records){
 const choices=new Map(),byId=new Map(),exact=new Map(),unitNames=new Map();
 function addTerm(terms,value){const key=normalizeNikkeName(value);if(key)terms.add(key)}
 // Only actual character/pickup records establish unit names. Costume titles are not names.
 for(const row of records){
  if(!['nikke','rerun'].includes(row.cat))continue;
  for(const raw of nikkeNamesFromRow(row)){
   const label=canonicalNikkeName(raw);
   if(!unitNames.has(label))unitNames.set(label,new Set());
   addTerm(unitNames.get(label),row.name);
  }
 }
 function nameTerms(label,raw){
  const terms=new Set();
  for(const name of [label,raw,...[...nikkeNameAliases].filter(([,canonical])=>canonical===label).map(([alias])=>alias)]){
   addTerm(terms,name);addTerm(terms,nikkeReadings.get(name));
  }
  return terms;
 }
 for(const row of records){
  const rawNames=nikkeNamesFromRow(row);
  if(!rawNames.length)continue;
  const names=new Set(),terms=new Set();
  for(const raw of rawNames){
   const label=canonicalNikkeName(raw);
   names.add(label);
   let choice=choices.get(label);
   if(!choice)choices.set(label,choice={label,terms:new Set()});
   for(const term of nameTerms(label,raw)){
    terms.add(term);choice.terms.add(term);
    if(!exact.has(term))exact.set(term,new Set());
    exact.get(term).add(label);
   }
   // Match registered unit names, including their variants, but never costume titles.
   // A costume can inherit a verified unit-name prefix (e.g. ラピ：レッドフード).
   if(row.subtype!=='favorite_item'){
    const title=normalizeNikkeName(row.name);
    for(const unit of unitNames.get(label)||[]){
     if(title===unit||title.startsWith(unit+':')){
      terms.add(unit);choice.terms.add(unit);
     }
    }
   }
  }
  byId.set(row.id,{names,terms});
 }
 const sorted=[...choices.values()].sort((a,b)=>{
  const A=nikkeReadings.get(a.label)||a.label,B=nikkeReadings.get(b.label)||b.label;
  const latin=value=>/^[0-9a-z]/i.test(value)?1:0;
  return latin(A)-latin(B)||nikkeCollator.compare(A,B)||nikkeCollator.compare(a.label,b.label);
 });
 return {choices:sorted,byId,exact};
}
const nikkeIndex=createNikkeIndex(rows.filter(r=>r.date<=today));
let nikkeFilter=null;
function nikkeNameSelection(label){return {kind:'name',value:label,label}}
function nikkeSearchSelection(text){
 const label=text.trim(),value=normalizeNikkeName(label);
 if(!value)return null;
 const exact=nikkeIndex.exact.get(value);
 return exact?.size===1?nikkeNameSelection([...exact][0]):{kind:'query',value,label};
}
function matchingNikkeChoices(text){
 const value=normalizeNikkeName(text);
 return nikkeIndex.choices.filter(c=>!value||[...c.terms].some(t=>t.includes(value)));
}
function matchesNikke(row,selection=nikkeFilter){
 if(!selection)return true;
 const record=nikkeIndex.byId.get(row.id);
 if(!record)return false;
 return selection.kind==='name'?record.names.has(selection.value):[...record.terms].some(t=>t.includes(selection.value));
}
function sourceRows(){return rows.filter(r=>r.date<=today&&(yearFilter==='all'||r.date.startsWith(yearFilter))&&(monthFilter==='all'||r.date.slice(5,7)===monthFilter)&&(filter==='all'||filterCategory(r)===filter)&&matchesNikke(r))}
let list=[];pos=target=0;const colors=['#b7a7ae','#a3b3b8','#c1b7a5','#a7aab9','#b0bbb1','#b7a9a0'];
function text(t,x,y,size=12,col='#555',align='left',weight=400,family='Arial, sans-serif'){ctx.font=`${weight} ${size}px ${family}`;ctx.fillStyle=col;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(t,x,y)}function line(x,y,X,Y,col='#aaa',w=1){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(X,Y);ctx.strokeStyle=col;ctx.lineWidth=w;ctx.stroke()}
function placeholder(r,x,y,w,h,opacity=1){ctx.save();ctx.globalAlpha*=opacity;ctx.fillStyle=colors[r.i%colors.length];ctx.fillRect(x,y,w,h);ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();ctx.fillStyle='#ffffff35';ctx.beginPath();ctx.arc(x+w*.69,y+h*.28,h*.32,0,Math.PI*2);ctx.fill();ctx.fillStyle='#64747d65';ctx.beginPath();ctx.moveTo(x,y+h);ctx.lineTo(x+w*.32,y+h*.28);ctx.lineTo(x+w*.57,y+h*.68);ctx.lineTo(x+w*.8,y+h*.17);ctx.lineTo(x+w,y+h);ctx.fill();ctx.restore()}
let openedRow=null;
const imageCache=new Map(),imageRatios=new Map();
let artworkRedraw=0,layoutVersion=0,normalCache=null;
function invalidateLayout(){layoutVersion++;normalCache=null}
const artKey=url=>{try{return url?new URL(url,document.baseURI).href:''}catch{return ''}};
const localArtPrefix=new URL('./assets/',document.baseURI).href;
const publishedArtPrefix='https://kagetora0812.github.io/nikke-union-chronicle/assets/';
const isLocalArt=url=>Boolean(url)&&(artKey(url).startsWith(localArtPrefix)||artKey(url).startsWith(publishedArtPrefix));
const visibleArt=new Set(),pendingVisibleArt=new Map(),loadingArt=new Map();
const warmedArt=new Set(),failedArtImages=new Map(),retriedArtUrls=new Set();
const artRatios=new Map(),layoutArt=new Set();
for(const a of Object.values(artwork)){
 layoutArt.add(artKey(a.url));if(a.secondaryUrl)layoutArt.add(artKey(a.secondaryUrl));
 if(a.dimensions?.length===2&&a.dimensions.every(n=>Number.isFinite(n)&&n>0))artRatios.set(artKey(a.url),a.dimensions[0]/a.dimensions[1]);
 if(a.secondaryDimensions?.length===2&&a.secondaryDimensions.every(n=>Number.isFinite(n)&&n>0))artRatios.set(artKey(a.secondaryUrl),a.secondaryDimensions[0]/a.secondaryDimensions[1]);
}
// All published artwork in an archive year, irrespective of the menu's category/month filters.
// Use the exact catalogue URL as the identity; shared images only have one request.
const annualArtByYear=new Map();
for(const row of rows){
 if(row.date>today)continue;
 const year=Number(row.date.slice(0,4)),a=artwork[row.id];
 if(!a)continue;
 let bucket=annualArtByYear.get(year);
 if(!bucket)annualArtByYear.set(year,bucket={main:new Map(),detail:new Map()});
 for(const url of [a.url,a.secondaryUrl])if(isLocalArt(url)&&!bucket.main.has(artKey(url)))bucket.main.set(artKey(url),{row,key:artKey(url)});
 if(isLocalArt(a.detailUrl)&&!bucket.detail.has(artKey(a.detailUrl)))bucket.detail.set(artKey(a.detailUrl),{row,key:artKey(a.detailUrl)});
}
let annualPlan=null,nearbyPlan=null,nearbyArt=new Map(),nearbyAttempted=new Set();
function artLimits(){
 const connection=navigator.connection,compact=compactDevice()||(navigator.deviceMemory>0&&navigator.deviceMemory<=2);
 const slow=connection?.effectiveType==='3g';
 return {foreground:compact?4:6,background:compact||slow?1:2,
  count:compact?24:48,bytes:(compact?64:128)*1024*1024,
  allow:!document.hidden&&navigator.onLine!==false&&!connection?.saveData&&!['slow-2g','2g'].includes(connection?.effectiveType),
  next:!slow&&connection?.type!=='cellular'};
}
function imageFinished(image){return image?.hasAttribute('src')&&image.complete}
function detailArtKeys(){
 const entry=!$('#sheet').hidden&&artwork[openedRow?.id];
 return entry?[entry.url,entry.secondaryUrl,entry.detailUrl].filter(Boolean).map(artKey):[];
}
function touchArt(key,image){imageCache.delete(key);imageCache.set(key,image)}
function trimArtCache(){
 const limits=artLimits(),protectedKeys=new Set([...visibleArt,...detailArtKeys()]);
 let count=0,bytes=0;
 for(const [key,im] of imageCache){
  if(!im.hasAttribute('src')&&!loadingArt.has(key)&&!protectedKeys.has(key)){
   imageCache.delete(key);pendingVisibleArt.delete(key);continue;
  }
  if(imageFinished(im)&&im.naturalWidth){count++;bytes+=im.naturalWidth*im.naturalHeight*4}
 }
 for(const [key,im] of imageCache){
  if(count<=limits.count&&bytes<=limits.bytes)break;
  if(protectedKeys.has(key)||loadingArt.has(key)||!imageFinished(im)||!im.naturalWidth)continue;
  imageCache.delete(key);count--;bytes-=im.naturalWidth*im.naturalHeight*4;
 }
}
function updateArtRatio(key,im){
 const ratio=im.naturalWidth/im.naturalHeight;
 if(Number.isFinite(ratio)&&Math.abs((imageRatios.get(key)||artRatios.get(key)||0)-ratio)>.001){
  imageRatios.set(key,ratio);
  if(layoutArt.has(key))invalidateLayout();
 }
}
function promoteArt(key,priority){
 const load=loadingArt.get(key);
 if(!load)return;
 const ranks={annual:0,nearby:1,auto:2,high:3};
 if(ranks[priority]>ranks[load.priority]){
  load.priority=priority;
  load.image.fetchPriority=priority==='nearby'?'low':priority;
 }
}
function startArtImage(key,image,priority){
 if(image.hasAttribute('src')){promoteArt(key,priority);return}
 const load={image,priority};loadingArt.set(key,load);
 image.fetchPriority=priority==='annual'||priority==='nearby'?'low':priority;
 const settled=ok=>{
  if(loadingArt.get(key)!==load)return;
  loadingArt.delete(key);pendingVisibleArt.delete(key);
  image.onload=image.onerror=null;
  if(ok){
   warmedArt.add(key);failedArtImages.delete(key);retriedArtUrls.delete(key);
   // Annual warming keeps only the network cache; nearby and displayed images retain their decoder.
   if(load.priority==='annual'&&!visibleArt.has(key)&&!nearbyArt.has(key)&&!detailArtKeys().includes(key))imageCache.delete(key);
   else updateArtRatio(key,image);
  }else{
   failedArtImages.set(key,image);imageCache.delete(key);
  }
  if(detailArtKeys().includes(key))paintDetail(openedRow);
  if(visibleArt.has(key)&&!raf&&!artworkRedraw)artworkRedraw=requestAnimationFrame(()=>{artworkRedraw=0;if(!raf)draw()});
  trimArtCache();flushArtLoads();
 };
 image.onload=()=>settled(Boolean(image.naturalWidth));
 image.onerror=()=>settled(false);
 image.src=key;
}
function getArtImage(r,url=artwork[r.id]?.url,priority='high'){
 const key=artKey(url);if(!key)return null;
 let im=imageCache.get(key)||failedArtImages.get(key);
 if(failedArtImages.has(key)&&priority!=='nearby'&&priority!=='annual'&&isLocalArt(key)&&!retriedArtUrls.has(key)){
  retriedArtUrls.add(key);failedArtImages.delete(key);imageCache.delete(key);im=null;
 }
 if(failedArtImages.has(key))return im;
 if(!im){im=new Image();im.decoding='async'}
 touchArt(key,im);
 if(priority==='high'||priority==='auto'){
  if(!im.hasAttribute('src'))pendingVisibleArt.set(key,{image:im,priority});
  else{pendingVisibleArt.delete(key);promoteArt(key,priority)}
 }else startArtImage(key,im,priority);
 return im;
}
function orderedYearArt(year,focusDate){
 const bucket=annualArtByYear.get(year);if(!bucket)return [];
 const focusTime=Date.parse(focusDate);
 // Compute each distance once instead of parsing dates repeatedly inside sort comparisons.
 const nearest=entries=>[...entries].map(entry=>({entry,distance:Math.abs(Date.parse(entry.row.date)-focusTime)}))
  .sort((a,b)=>a.distance-b.distance||(order==='latest'?b.entry.row.date.localeCompare(a.entry.row.date):a.entry.row.date.localeCompare(b.entry.row.date)))
  .map(({entry})=>entry);
 return [...nearest(bucket.main.values()),...nearest([...bucket.detail.values()].filter(e=>!bucket.main.has(e.key)))];
}
function planArtLoads(){
 if(!list.length){nearbyPlan=annualPlan=null;nearbyArt.clear();nearbyAttempted.clear();return}
 const index=clamp(Math.round(target),0,list.length-1),date=list[index].date,year=Number(date.slice(0,4));
 if(nearbyPlan?.list!==list||nearbyPlan.index!==index){
  nearbyPlan={list,index};nearbyArt=new Map();nearbyAttempted=new Set();
  for(const i of [index,index+1,index-1,index+2,index-2])if(i>=0&&i<list.length)for(const {r} of list[i].members){
   const a=artwork[r.id];
   for(const url of [a?.url,a?.secondaryUrl])if(isLocalArt(url)&&!nearbyArt.has(artKey(url)))nearbyArt.set(artKey(url),{row:r,key:artKey(url)});
  }
  for(const key of nearbyArt.keys())promoteArt(key,'nearby');
 }
 // Do not rebuild an annual work queue in the middle of normal-mode continuous scrolling.
 // Nearby/visible artwork stays prioritized, including across the year boundary.
 if(normalHoldActive())return;
 if(annualPlan?.year!==year||annualPlan.order!==order){
  const nextYear=archiveYears[archiveYears.indexOf(year)+(order==='latest'?-1:1)];
  const nextDate=nextYear+(order==='latest'?'-12-31':'-01-01');
  annualPlan={year,order,current:orderedYearArt(year,date),next:nextYear?orderedYearArt(nextYear,nextDate):[],currentAt:0,nextAt:0};
 }
}
function nextAnnualArt(allowNext){
 if(!annualPlan)return null;
 const p=annualPlan;
 const take=(items,at)=>{
  while(p[at]<items.length){
   const e=items[p[at]++];
   if(!warmedArt.has(e.key)&&!failedArtImages.has(e.key)&&!loadingArt.has(e.key))return e;
  }
  return null;
 };
 const current=take(p.current,'currentAt');if(current)return current;
 // The next archive cannot begin until all current-year requests have settled.
 if(!allowNext||p.current.some(e=>loadingArt.has(e.key)))return null;
 return take(p.next,'nextAt');
}
function flushArtLoads(){
 const limits=artLimits();
 const detailKeys=new Set(detailArtKeys());
 const wanted=key=>visibleArt.has(key)||detailKeys.has(key);
 const foregroundCount=()=>[...loadingArt.values()].filter(a=>a.priority==='high'||a.priority==='auto').length;
 // Both front cards and previews use the same bounded queue. Detail and front cards go first.
 for(const [key,{image}] of pendingVisibleArt)if(!wanted(key)||image.hasAttribute('src'))pendingVisibleArt.delete(key);
 const rank=([key,job])=>detailKeys.has(key)?2:job.priority==='high'?1:0;
 const queued=[...pendingVisibleArt].reverse().sort((a,b)=>rank(b)-rank(a));
 for(const [key,{image,priority}] of queued){
  if(loadingArt.size>=limits.foreground){
   if(!rank([key,{priority}]))break;
   // Release a superseded foreground request rather than stalling a newly selected card.
   // Do not cancel artwork that is still on screen or part of an open detail.
   const obsolete=[...loadingArt].find(([url,load])=>!wanted(url)&&(load.priority==='high'||load.priority==='auto'));
   if(!obsolete)break;
   const [url,load]=obsolete;loadingArt.delete(url);
   load.image.onload=load.image.onerror=null;load.image.removeAttribute('src');
   imageCache.delete(url);nearbyAttempted.delete(url);
   // A promoted annual request may have been superseded before it reached the cache.
   if(annualPlan){annualPlan.currentAt=0;annualPlan.nextAt=0}
  }
  pendingVisibleArt.delete(key);startArtImage(key,image,detailKeys.has(key)?'high':priority);
 }
 // Finish the first visible artwork before starting the optional mascot and annual warming.
 if(pendingVisibleArt.size||foregroundCount())return;
 if(miniAnchor)allowMiniArtwork();
 if(!limits.allow||(!annualPlan&&!nearbyArt.size))return;
 const backgroundCount=()=>[...loadingArt.values()].filter(a=>a.priority==='nearby'||a.priority==='annual').length;
 while(backgroundCount()<limits.background&&loadingArt.size<limits.foreground){
  let nearby=null;
  for(const e of nearbyArt.values()){
   if(nearbyAttempted.has(e.key))continue;
   nearbyAttempted.add(e.key);
   if(failedArtImages.has(e.key)||loadingArt.has(e.key)||imageFinished(imageCache.get(e.key)))continue;
   nearby=e;break;
  }
  if(nearby){getArtImage(nearby.row,nearby.key,'nearby');continue}
  if(normalHoldActive())break;
  const annual=nextAnnualArt(limits.next);if(!annual)break;
  getArtImage(annual.row,annual.key,'annual');
 }
}
function pic(r,x,y,w,h,focus){
 const art=artwork[r.id],priority=focus?'high':'auto';
 const urls=[art?.url,art?.secondaryUrl].filter(artKey);
 const pages=urls.map(url=>{visibleArt.add(artKey(url));return getArtImage(r,url,priority)});
 if(pages.length&&pages.every(p=>imageFinished(p)&&p.naturalWidth)){
  const ratios=pages.map(p=>p.naturalWidth/p.naturalHeight),ratio=ratios.reduce((a,b)=>a+b,0),ph=Math.min(h,w/ratio);
  let px=x+(w-ph*ratio)/2;const py=y+(h-ph)/2;
  ctx.fillStyle='#edf1f3';ctx.fillRect(x,y,w,h);
  pages.forEach((p,i)=>{const pw=ph*ratios[i];ctx.drawImage(p,px,py,pw,ph);px+=pw});return true
 }
 placeholder(r,x,y,w,h);text(art?(pages.some(p=>imageFinished(p)&&!p.naturalWidth)?'画像読込不可':'画像読込中…'):'素材未収集',x+w/2,y+h/2,Math.max(7,Math.min(10,w*.08)),'#fff','center',700);return false
}
function card(r,x,y,w,h,th,focus,opacity=1){const ht=h+th,rad=Math.max(3,Math.min(13,th*.24)),edge=cardEdge(th);ctx.save();ctx.globalAlpha=opacity;
 const rr=(a,b,c,d,r)=>{ctx.beginPath();ctx.roundRect(a,b,c,d,r)};
 ctx.shadowColor='#526b802b';ctx.shadowBlur=focus?17:6;ctx.shadowOffsetY=focus?7:3;rr(x,y,w,ht,rad);let g=ctx.createLinearGradient(x,y,x+w,y+ht);g.addColorStop(0,'#ffffffef');g.addColorStop(.42,'#ebf8ffc2');g.addColorStop(.59,'#dbedf6ad');g.addColorStop(1,'#b2cbdc99');ctx.fillStyle=g;ctx.fill();ctx.shadowColor='transparent';
 ctx.save();rr(x+edge,y+edge,w-edge*2,h-edge*2,Math.max(1,rad-edge));ctx.clip();pic(r,x+edge,y+edge,w-edge*2,h-edge*2,focus);ctx.restore();
 // The same glass surface continues beneath the image. Every card has a caption.
 const label=cardLabel(r),cx=x+w/2,usable=Math.max(1,w-edge*2-6);
 ctx.save();ctx.beginPath();ctx.rect(x+edge,y+h,w-edge*2,th);ctx.clip();
 const caption=(str,yy,fs,color,weight)=>{ctx.font=`${weight} ${fs}px Arial, sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color;let label=str;while(label.length>1&&ctx.measureText(label).width>usable)label=label.slice(0,-2)+'…';ctx.fillText(label,cx,yy,usable)};
 caption(label,y+h+th*.25,Math.max(6,Math.min(12,th*.24,usable/(label.length*.59))),'#60737e',400);
 caption(r.name,y+h+th*.67,Math.max(7,Math.min(19,th*.39)),'#273d49',700);ctx.restore();
 rr(x+.5,y+.5,w-1,ht-1,rad);ctx.lineWidth=1;ctx.strokeStyle='#a8c0cc';ctx.stroke();rr(x+edge*.48,y+edge*.48,w-edge*.96,ht-edge*.96,Math.max(1,rad-edge*.48));ctx.strokeStyle='#ffffffdb';ctx.stroke();ctx.restore();hits.push({x,y,w,h:ht,r})}
const anniversaryScale=1.30,upperScale=.8;
const anniversaryDates=new Set(rows.filter(r=>r.major&&['event','story','collab'].includes(r.cat)).map(r=>r.date));
function compactDevice(){return W<=1024||document.documentElement.classList.contains('tablet-device')||matchMedia('(pointer:coarse)').matches}
function compactHomeScreen(){
 return compactDevice()&&(document.documentElement.classList.contains('tablet-device')||matchMedia('(pointer:coarse)').matches)
  &&matchMedia('(orientation: portrait)').matches
  &&(navigator.standalone===true||matchMedia('(display-mode: standalone)').matches);
}
function splitDateTop(yearSize,daySize){
 const glyphHeight=(value,size,weight)=>{
  ctx.save();ctx.font=weight+' '+size+'px Teko, Arial, sans-serif';ctx.textBaseline='alphabetic';
  const m=ctx.measureText(value);ctx.restore();
  return (m.actualBoundingBoxAscent??size*.8)+(m.actualBoundingBoxDescent??0);
 };
 return bottomIndicatorEdge()-Math.max(glyphHeight('8888',yearSize,600),glyphHeight('88.88',daySize,500));
}
function lowerSquadMaxSize(stackLeft=Infinity){
 const [, ,above,below]=desktopSingleExtents;
 const halfWidth=Math.min(W/2-Math.max(8,menuInset),stackLeft-W/2-5);
 return Math.max(0,Math.min((settingsToggle.offsetHeight+8)/(above+below),2*halfWidth/squadWidth));
}
function homeScreenDeckLift(baseLift,liftRoom,baseFrontBottom,yearSize,daySize,layout){
 const [, ,above,below]=desktopSingleExtents;
 const dateTop=splitDateTop(yearSize,daySize);
 // Center the foreground deck in the space above the actual lower rail.
 const lowerEdge=miniSquad?dateTop-lowerSquadMaxSize(layout.stackLeft)*(above+below)-11
  :Math.min(dateTop,layout.useSide?Infinity:layout.miniBottom-depthMiniExtents[2]*layout.miniSize)-5;
 const gap=lowerEdge-baseFrontBottom;
 return Math.min(liftRoom,Math.max(baseLift,-gap,(liftRoom-gap)/2));
}
function cardFactor(r){return isAnniversary(r)&&!compactDevice()?anniversaryScale:1}
function cardLimit(){return Math.max(40,Math.min(W-12,showcaseWidth||W*.9))}
function arrowWidth(){return compactDevice()?32:30}
let menuInset=0;
const dotRadius=3.5,stackWidth=34,normalArrowWidth=40;
function dateArrowInset(){return compactDevice()?menuInset:clamp(W*.05,40,88)}
function depthMiniSize(){return miniEnlargement*Math.min(100,W*.14,H*.20)}
function desktopDateStackLeft(limit,wanted){
 return Math.min(W-stackWidth-12,(W+limit)/2+miniSlotWidth*wanted*1.2+12);
}
// MARKET's dots end 16 px above the controller's bottom edge (15 px from the footer on phones, 14 px elsewhere).
function bottomIndicatorEdge(){return H-(W<=600?31:30)}

function cardEdge(th){return Math.max(1,Math.min(4,th*.085))}
function isAnniversary(r){return r.major&&['event','story','collab'].includes(r.cat)}
function cardLabel(r){
 if(r.subtype==='side_story')return 'SIDE STORY';
 if(!isAnniversary(r))return categories[r.cat][0];
 const n=Number(r.anniversaryYear);
 if(!Number.isFinite(n)||n<=0)return 'ANNIVERSARY';
 const suffix=Number.isInteger(n)?(n%100>=11&&n%100<=13?'th':({1:'st',2:'nd',3:'rd'}[n%10]||'th')):'';
 return n+suffix+' ANNIVERSARY';
}
// Establish one design size per viewport, not per date or number of cards.
function maxCardHeight(limit,gap){
 return Math.max(8,(limit-gap-8)/(.8*(16/9+9/16)));
}
function ratioOf(r){
 const a=artwork[r.id];
 if(a?.secondaryUrl)return (imageRatios.get(artKey(a.url))||artRatios.get(artKey(a.url))||529/955)+(imageRatios.get(artKey(a.secondaryUrl))||artRatios.get(artKey(a.secondaryUrl))||428/954);
 const hint=a?.url?.match(/(\d{2,5})x(\d{2,5})\.(?:jpg|jpeg|png|webp)/i);
 return imageRatios.get(artKey(a?.url))||(a?.dimensions?.[0]/a?.dimensions?.[1])||(hint?+hint[1]/+hint[2]:portrait.has(r.cat)?9/16:squareCards.has(r.cat)?1:16/9);
}
function geometry(r,height,scale,limit,gap){
 const ratio=ratioOf(r);
 const bannerScale=ratio>2.35&&!isAnniversary(r)?0.6:1;
 const total=height*cardFactor(r)*scale*bannerScale,th=total*.20,edge=cardEdge(th);
 // Reserve the same width for a normal event + portrait pair on every day.
 // Use the real image aspect ratio: no internal letterboxing, no stretching.
 const maxWidth=(r.cat==='nikke'?(limit-gap)*.245:ratio>1.2?(limit-gap)*.755:limit)*bannerScale;
 const h=Math.max(2*edge+1,Math.min(total-th,(Math.max(2*edge+1,maxWidth)-2*edge)/ratio+2*edge));
 const w=Math.max(2*edge+1,(h-2*edge)*ratio+2*edge);
 return {r,w,h,th,total:h+th};
}
const rowPages=new Map(),rowAnimations=new Map(),rowZones=[];
const rowArrowLayer=$('#row-arrow-layer'),rowArrows=[];
let usedRowArrows=0;
function drawRowArrow(x,y,width,dir,key){
 if(x+width<=0||x>=W||y+38<=0||y>=H)return;
 const index=usedRowArrows++;
 let el=rowArrows[index];
 if(!el){
  el=document.createElement('span');
  el.className='row-arrow';
  el.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m14 5-7 7 7 7"/></svg>';
  rowArrows.push(el);
  rowArrowLayer.append(el);
 }
 el.hidden=false;
 el.style.width=width+'px';
 el.style.transform='translate('+x+'px,'+y+'px)';
 el.firstElementChild.style.transform=dir>0?'rotate(180deg)':'none';
 el.classList.toggle('pressed',down?.action==='arrow'&&down.arrow.key===key&&down.arrow.dir===dir);
}
function resetPages(){rowPages.clear();rowAnimations.clear()}
function keyFor(g,kind){return mode+':'+g.date+':'+kind}
function rowPack(g,kind,items,height,limit,gap,allowPage=true,scale=1){
 const key=keyFor(g,kind);
 const dims=items.map(r=>geometry(r,height,scale,limit,gap));
 if(!dims.length)return {cards:[],width:0,height:0,start:0,maxStart:0,key,extent:0};
 const compact=compactDevice();
 const fitByWidth=kind==='normalBottom'||(mode==='3d'&&allowPage);
 const fitsCount=(count,portraitsOnly)=>!compact||fitByWidth||count<=(portraitsOnly?3:2);
 const isPortrait=d=>d.w<d.h;
 const fullWidth=dims.reduce((sum,d)=>sum+d.w,0)+gap*(dims.length-1);
 const hasPager=compact&&(fullWidth>limit+.1||!fitsCount(dims.length,dims.every(isPortrait)));
 const pageLimit=hasPager?W-2*(menuInset+arrowWidth()+5):limit;
 const visibleLimit=Math.min(limit,pageLimit);
 // Use the same fit rule at both ends so paging keeps the last full window.
 const windowAt=(at,dir=1)=>{
  let width=0,portraitsOnly=true;
  const cards=[];
  for(let i=at;i>=0&&i<dims.length;i+=dir){
   const d=dims[i],nextWidth=width+d.w+(cards.length?gap:0);
   portraitsOnly=portraitsOnly&&isPortrait(d);
   if(cards.length&&(nextWidth>visibleLimit+.1||!fitsCount(cards.length+1,portraitsOnly)))break;
   cards.push(d);width=nextWidth;
  }
  return {cards,width};
 };
 const maxStart=dims.length-windowAt(dims.length-1,-1).cards.length;
 const start=allowPage?clamp(rowPages.get(key)||0,0,maxStart):0;
 const current=windowAt(start);
 // Keep date spacing and row height fixed as a carousel moves.
 const extent=maxStart?limit:current.width;
 return {...current,height:Math.max(...dims.map(d=>d.total)),start,maxStart,key,gap,limit,extent,windowAt};
}
function pageTo(zone,start,direction=Math.sign(start-zone.pack.start),duration=200){
 const {pack}=zone;
 if(start===pack.start)return;
 if(!reducedMotion)rowAnimations.set(pack.key,{old:pack.windowAt(pack.start),dir:direction,at:performance.now(),duration});
 rowPages.set(pack.key,start);
 Object.assign(pack,pack.windowAt(start),{start});
 requestDraw();
}
function pageBy(zone,direction,duration){
 const n=zone.pack.maxStart+1;
 pageTo(zone,(zone.pack.start+direction+n)%n,direction,duration);
}
function drawPack(pack,cx,bottom,options={}){
 if(!pack.cards.length)return;
 const {opacity=1,focus=false,interactive=false,pagerY=bottom+10}=options;
 const animation=interactive?rowAnimations.get(pack.key):null;
 const positions=row=>{let x=cx-row.width/2;const points=new Map();for(const d of row.cards){points.set(d.r.id,{d,x});x+=d.w+pack.gap}return points};
 const current=positions(pack);
 if(animation){
  const t=clamp((performance.now()-animation.at)/animation.duration,0,1),e=1-Math.pow(1-t,3),old=positions(animation.old),travel=Math.min(100,pack.limit*.27);
  if(t>=1)rowAnimations.delete(pack.key);
  ctx.save();ctx.beginPath();ctx.rect(cx-pack.limit/2,bottom-pack.height-20,pack.limit,pack.height+40);ctx.clip();
  for(const [id,p] of old)if(!current.has(id)){const d=p.d;card(d.r,p.x-animation.dir*travel*e,bottom-d.total,d.w,d.h,d.th,focus,opacity*(1-e));hits.pop()}
  for(const [id,p] of current){const d=p.d,prev=old.get(id);const x=prev?prev.x+(p.x-prev.x)*e:p.x+animation.dir*travel*(1-e);card(d.r,x,bottom-d.total,d.w,d.h,d.th,focus,opacity*(prev?1:e));}
  ctx.restore();
 }else for(const {d,x} of current.values())card(d.r,x,bottom-d.total,d.w,d.h,d.th,focus,opacity);
 if(!interactive||!pack.maxStart)return;
 const y=bottom-pack.height/2,aw=arrowWidth(),extent=pack.extent;
 const reach=compactDevice()?Math.max(0,W/2-aw/2-menuInset):Math.max(0,Math.min(W/2-aw/2-2,extent/2+aw/2+3));
 const zone={x:cx-reach-aw/2-1,y:bottom-pack.height,w:reach*2+aw+2,h:pack.height+(mode==='normal'?22:0),pack};
 rowZones.push(zone);
 for(const dir of [-1,1]){
  const x=Math.round(cx+dir*reach-aw/2),top=Math.round(y-19);
  drawRowArrow(x,top,aw,dir,pack.key);
  hits.push({x,y:top-3,w:aw,h:44,key:pack.key,dir});
 }
 if(mode==='3d')return;
 // Normal view uses MARKET's round dots, with the lower row aligned to its footer spacing.
 const count=pack.maxStart+1,cap=Math.max(3,Math.min(19,Math.floor((Math.min(W,pack.limit)-12)/23)));
 let indices=count<=cap?Array.from({length:count},(_,i)=>i):[0,...Array.from({length:cap-2},(_,i)=>clamp(pack.start-Math.floor((cap-2)/2),1,count-cap+1)+i),count-1];
 indices=[...new Set(indices)].sort((a,b)=>a-b);
 const step=23;let dx=cx-(indices.length-1)*step/2;
 const hitTop=Math.max(bottom,pagerY-12),hitHeight=pagerY+12-hitTop;
 for(const idx of indices){
  ctx.save();ctx.globalAlpha=idx===pack.start?1:.45;ctx.beginPath();ctx.arc(dx,pagerY,dotRadius,0,Math.PI*2);ctx.fillStyle=idx===pack.start?'#193c53':'#435965';ctx.fill();ctx.restore();
  hits.push({x:dx-11.5,y:hitTop,w:23,h:hitHeight,page:()=>pageTo(zone,idx)});dx+=step;
 }
}
function frontRows(g){
 const items=g.members.map(m=>m.r);
 if(pairedGroup(g))return {core:items,extras:[]};
 const event=g.core.find(r=>['event','story','collab'].includes(r.cat)),nikke=g.core.find(r=>r.cat==='nikke');
 const core=event?[event,...(nikke?[nikke]:[])]:nikke?g.core.filter(r=>r.cat==='nikke').slice(0,compactDevice()?3:2):[g.core[0]];
 const extras=items.filter(r=>!core.includes(r));
 if(event?.major)extras.sort((a,b)=>Number(b.subtype==='main_story')-Number(a.subtype==='main_story'));
 return {core,extras};
}
function project(depth){
 const f=clamp(1/(1+Math.max(-.4,depth)*.48),.12,1.18);
 return {x:W/2,y:H*(.065+.835*Math.pow(f,1.4)),s:f};
}
let expansion=1,desktopDeckCache=null;
function draw3(){
 const nearest=clamp(Math.round(pos),0,list.length-1),g=list[nearest];active=g;
 const compact=compactDevice(),limit=cardLimit(),gap=compact?7:13;
 const baseDateBottom=H-Math.min(30,H*.1),yearSize=Math.min(W*.13,H*.16,86),daySize=Math.min(W*.09,H*.12,60);
 const baseFrontBottom=Math.max(30,baseDateBottom-yearSize*.76-16);
 const topPad=Math.min(12,H*.025),baseGap=Math.min(31,H*.065);
 const frontSpace=Math.max(16,baseFrontBottom-topPad);
 const height=Math.max(8,Math.min(540,maxCardHeight(limit,gap),(frontSpace-baseGap)/(1+upperScale)));
 const between=compact?Math.min(baseGap,22):baseGap;
 const wanted=depthMiniSize();
 const liftRoom=Math.max(0,frontSpace-between-height*(1+upperScale));
 const preferredLift=Math.min(32,H*.055);
 const liftForMini=baseFrontBottom+3+wanted*miniSlotAbove-bottomIndicatorEdge();
 const baseLift=compact?Math.min(liftRoom,Math.max(preferredLift,Math.min(preferredLift+36,liftForMini))):0;
 const homeScreen=compact&&compactHomeScreen();
 const compactDate=compact?compact3DateLayout(yearSize,daySize,baseFrontBottom-baseLift,limit,wanted):null;
 const lift=homeScreen?homeScreenDeckLift(baseLift,liftRoom,baseFrontBottom,yearSize,daySize,compactDate):baseLift;
 const frontBottom=baseFrontBottom-lift;
 const metrics=depth=>{
  const p=project(depth),scale=Math.min(1,p.s);
  return {p,scale,span:limit*scale,spacing:gap*scale,bottom:frontBottom*scale};
 };
 // Anchor the previews to the full two-row stack, even on dates with one row.
 const depthCount=compact?1:4,stackTop=frontBottom-height*(1+upperScale)-between;
 const topRoom=Math.max(0,stackTop);
 // Tall portrait home-screen layouts reveal a larger part of the rear card,
 // while leaving the original card dimensions and depth scale unchanged.
 const firstPeek=homeScreen?Math.min(topRoom,Math.max(22,Math.min(64,topRoom*.58))):Math.min(22,topRoom*(compact?1:.6));
 const deeperStep=Math.min(22,(topRoom-firstPeek)/Math.max(1,depthCount-1));
 const sideways=compact&&W<=600?0:Math.min(10,W*.008);
 for(let i=Math.min(list.length-1,nearest+depthCount);i>nearest;i--){
  const distance=i-pos,depth=distance*1.6,behind=list[i],m=metrics(depth);
  const {core}=frontRows(behind);
  const pack=rowPack(behind,'core',core,height,m.span,m.spacing,false,m.scale);
  const previewTop=Math.max(0,stackTop-firstPeek-Math.max(0,distance-1)*deeperStep);
  const previewHeight=Math.max(...pack.cards.map(card=>card.total));
  // Blend back into the incoming position as the next date approaches.
  const reveal=clamp((distance-.5)*2,0,1);
  const bottom=m.bottom+(previewTop+previewHeight-m.bottom)*reveal;
  drawPack(pack,m.p.x+sideways*distance*reveal,bottom,{opacity:Math.max(.12,.43-depth*.065)});
 }
 const center=W/2,m=metrics((nearest-pos)*1.38),bottom=m.bottom;
 const {core,extras}=frontRows(g);
 const main=rowPack(g,'core',core,height,m.span,m.spacing,true,m.scale);
 const secondaryScale=anniversaryDates.has(g.date)&&!compactDevice()?upperScale-(anniversaryScale-1):upperScale;
 const upper=rowPack(g,'extra',extras,height*secondaryScale,m.span,m.spacing,true,m.scale);
 if(expansion>.001&&upper.cards.length){
  const anchor=bottom-main.height-between,lifted=anchor+(1-expansion)*(upper.height+between);
  drawPack(upper,center,lifted,{opacity:expansion,focus:true,interactive:expansion>.9});
 }
 // Center a lower-only row within the usual two-row area without resizing its cards.
 const mainBottom=upper.cards.length?bottom:bottom-Math.max(0,((height*(1+upperScale)+between)*m.scale-main.height)/2);
 drawPack(main,center,mainBottom,{focus:true,interactive:true});
 if(compact)drawCompact3Date(g.date,yearSize,daySize,compactDate,homeScreen);
 else drawDesktop3Date(g.date,yearSize,daySize,frontBottom,height,between,limit,gap,wanted);
}
function compact3DateLayout(yearSize,daySize,frontBottom,cardWidthLimit,wanted){
 const inset=Math.max(8,menuInset);
 const dateBottom=bottomIndicatorEdge();
 const yearGap=W<=600?10:17,miniGap=8,buttonGap=7;
 const yearWidth=dateText('8888',0,0,yearSize,'#536975','right',600,true);
 const dayWidth=dateText('88.88',0,0,daySize,'#536975','left',500,true);
 const textWidth=yearWidth+2*yearGap+dayWidth;
 const controlsWidth=textWidth+miniGap+buttonGap+stackWidth;
 const widthFit=(W-2*inset-controlsWidth)/miniSlotWidth;
 const heightFit=(dateBottom-frontBottom-3)/miniSlotAbove;
 const bottomFit=(H-dateBottom-2)/miniSlotBelow;
 let size=Math.max(0,Math.min(wanted,widthFit,heightFit,bottomFit));
 // Use the same space on every date. Only use the side if the widest deck leaves it clear.
 const besideDeck=(W+cardWidthLimit)/2+6;
 const sideFit=Math.max(0,Math.min(wanted,widthFit,bottomFit,(W-inset-stackWidth-buttonGap-besideDeck)/miniSlotWidth));
 const useSide=W>600&&sideFit>size;
 if(useSide)size=sideFit;
 const centeredLeft=(W-controlsWidth-miniSlotWidth*size)/2;
 const miniX=useSide?Math.max(besideDeck,centeredLeft+textWidth+miniGap):centeredLeft+textWidth+miniGap;
 const stackLeft=miniX+miniSlotWidth*size+buttonGap;
 const dateLeft=miniSquad?(W-textWidth)/2:centeredLeft;
 const dateCenter=dateLeft+yearWidth+yearGap;
 if(miniSquad)return {dateBottom,yearGap,dateCenter,stackLeft,useSide};
 const center=miniX+miniSlotLeft*size;
 const railLeft=useSide?besideDeck:centeredLeft+textWidth+2;
 const railRight=stackLeft-3;
 const [left,right,above,below]=depthMiniExtents;
 const railTop=useSide?2:frontBottom+3;
 const railBottom=H-2;
 const fit=Math.max(0,Math.min(size*1.2*mini3DEnlargement,
  (railRight-railLeft)/(left+right),(railBottom-railTop)/(above+below)));
 const miniCenter=clamp(center,railLeft+left*fit,railRight-right*fit);
 const miniBottom=clamp(dateBottom,railTop+above*fit,railBottom-below*fit);
 return {dateBottom,yearGap,dateCenter,stackLeft,useSide,miniCenter,miniBottom,miniSize:fit};
}
function drawCompact3Date(date,yearSize,daySize,layout,homeScreen){
 const {dateBottom,yearGap,dateCenter,stackLeft}=layout;
 const dateTop=paintSplitDate(date,dateCenter,dateBottom,yearSize,daySize,yearGap);
 placeTimeArrows(dateBottom,stackLeft);
 if(miniSquad){
  if(homeScreen||document.documentElement.classList.contains('tablet-device'))placeLowerSquad(dateTop,homeScreen?stackLeft:Infinity);
  else placeToolbarSquad();
  return;
 }
 placeMini(layout.miniCenter,layout.miniBottom,layout.miniSize);
}
function placeSquadRow(x,bottom,size,host=stage){
 placeMiniActors(miniCharacters.map((character,i)=>({
  character,center:x+squadSlots[i]*size,bottom,size
 })),host);
}
function placeLowerSquad(dateTop,stackLeft=Infinity){
 const [, ,above,below]=desktopSingleExtents;
 const cardBottom=hits.reduce((edge,hit)=>hit.r?Math.max(edge,hit.y+hit.h):edge,0);
 const lineBottom=dateTop-6;
 const size=Math.max(0,Math.min(lowerSquadMaxSize(stackLeft),(lineBottom-cardBottom-5)/(above+below)));
 placeSquadRow((W-squadWidth*size)/2,lineBottom-below*size,size);
}
function placeToolbarSquad(){
 const [, ,above,below]=desktopSingleExtents;
 const center=W/2-menuInset;
 const left=settingsToggle.offsetLeft+settingsToggle.offsetWidth+10;
 const top=settingsToggle.offsetTop-6,band=settingsToggle.offsetHeight+8;
 const size=Math.max(0,Math.min(band/(above+below),2*(center-left)/squadWidth));
 const x=center-squadWidth*size/2;
 const y=top+(band-(above+below)*size)/2+above*size;
 placeSquadRow(x,y,size,miniToolbar);
}
function desktopDeckWidth(height,frontBottom,between,limit,gap,miniTop,busy){
 const cache=desktopDeckCache;
 if(cache&&cache.W===W&&cache.H===H&&cache.limit===limit&&(busy||cache.version===layoutVersion))return cache.width;
 let width=0;
 const include=pack=>{
  width=Math.max(width,pack.width);
  for(let i=1;i<=pack.maxStart;i++)width=Math.max(width,pack.windowAt(i).width);
 };
 for(const g of list){
  const {core,extras}=frontRows(g);
  const main=rowPack(g,'core',core,height,limit,gap,false);
  include(main);
  if(extras.length&&frontBottom-main.height-between>miniTop){
   const secondaryScale=anniversaryDates.has(g.date)?upperScale-(anniversaryScale-1):upperScale;
   include(rowPack(g,'extra',extras,height*secondaryScale,limit,gap,false));
  }
 }
 desktopDeckCache={W,H,limit,version:layoutVersion,width};
 return width;
}
function drawDesktop3Date(date,yearSize,daySize,frontBottom,height,between,limit,gap,wanted){
 const dateBottom=bottomIndicatorEdge(),yearGap=17;
 const yearWidth=dateText('8888',0,0,yearSize,'#536975','right',600,true);
 const dayWidth=dateText('88.88',0,0,daySize,'#536975','left',500,true);
 const textWidth=yearWidth+2*yearGap+dayWidth;
 const dateLeft=(W-textWidth-miniSlotWidth*wanted-stackWidth-15)/2;
 paintSplitDate(date,dateLeft+yearWidth+yearGap,dateBottom,yearSize,daySize,yearGap);

 const stackLeft=desktopDateStackLeft(limit,wanted);
 const railLeft=dateLeft+textWidth+6,railRight=stackLeft-6;
 if(miniSquad){
  // Align the shared sole point with the bottom of the date text.
  placeSquadRow(railLeft,dateBottom,90);
  placeTimeArrows(dateBottom,stackLeft);
  return;
 }
 const [left,right,above,below]=desktopSingleExtents;
 const [actorLeft,actorRight,actorAbove,actorBelow]=miniActorExtents[miniCharacters.indexOf(miniCharacter)];
 const targetSize=wanted*1.2*mini3DEnlargement;
 const bottom=H-2;
 const busy=pos!==target||draggingTime||timeHold||pointers.size||expansion!==1||rowAnimations.size||!$('#sheet').hidden;
 let deckWidth=limit;
 if(stackLeft-(W+limit)/2-12<(left+right)*targetSize){
  const miniTop=Math.min(dateBottom,bottom-below*targetSize)-above*targetSize-3;
  deckWidth=desktopDeckWidth(height,frontBottom,between,limit,gap,miniTop,busy);
 }
 const sideFit=(railRight-(W+deckWidth)/2-6)/(left+right);
 const belowFit=(bottom-frontBottom-4)/(above+below);
 const room=Math.max(0,Math.min(targetSize,(railRight-railLeft)/(left+right),(H-4)/(above+below)));
 const placeAt=size=>{
  const fitsBelowDeck=(actorAbove+actorBelow)*size<=bottom-frontBottom-4;
  const footY=clamp(dateBottom,(fitsBelowDeck?frontBottom+4:2)+actorAbove*size,bottom-actorBelow*size);
  const home=railLeft+actorLeft*size,max=railRight-actorRight*size;
  const blocked=[];
  for(const card of hits){
   if(card.r&&card.y<footY+actorBelow*size&&card.y+card.h>footY-actorAbove*size-3){
    blocked.push([card.x-actorRight*size-6,card.x+card.w+actorLeft*size+6]);
   }
  }
  return {footY,home,max,goal:safeMiniX(home,blocked)};
 };
 const size=Math.max(0,Math.min(room,Math.max(sideFit,belowFit)));
 const {footY,home,max,goal}=placeAt(size);
 const x=moveDesktopMini(home,max,Math.min(goal,max));
 placeMini(x,footY,size);
 placeTimeArrows(dateBottom,stackLeft);
}
function safeMiniX(home,blocked){
 let position=home;
 blocked.sort((a,b)=>a[0]-b[0]);
 for(const [left,right] of blocked){
  if(position>left&&position<right)position=right;
 }
 return position;
}
function stopMiniWalk(){
 miniWalkAt=null;
 miniWalkDirection=0;
}
function moveDesktopMini(home,max,goal){
 if(desktopMiniX===null||reducedMotion||Math.abs(goal-desktopMiniX)<.5){
  stopMiniWalk();
  desktopMiniX=goal;
  return desktopMiniX;
 }
 const now=performance.now(),dt=miniWalkAt===null?16:clamp(now-miniWalkAt,0,50);
 miniWalkAt=now;
 miniWalkDirection=Math.sign(goal-desktopMiniX);
 desktopMiniX=clamp(desktopMiniX+(goal-desktopMiniX)*(1-Math.exp(-dt/85)),home,max);
 requestDraw();
 return desktopMiniX;
}
function paintSplitDate(date,center,bottom,yearSize,daySize,gap){
 line(center-gap*.53,bottom-daySize*.34,center+gap*.53,bottom-daySize*.34,'#90a9b9',1.5);
 const yearTop=dateBottomText(date.slice(0,4),center-gap,bottom,yearSize,'right',600);
 const dayTop=dateBottomText(date.slice(5).replace('-','.'),center+gap,bottom,daySize,'left',500);
 return Math.min(yearTop,dayTop);
}
function dateBottomText(value,x,bottom,size,align,weight){
 ctx.save();ctx.font=weight+' '+size+'px Teko, Arial, sans-serif';ctx.textBaseline='alphabetic';ctx.textAlign=align;ctx.fillStyle='#536975';
 const metrics=ctx.measureText(value),baseline=bottom-(metrics.actualBoundingBoxDescent??0);
 ctx.fillText(value,x,baseline);ctx.restore();
 return baseline-(metrics.actualBoundingBoxAscent??size*.8);
}
function dateText(value,x,y,size,color,align='center',weight=600,measureOnly=false){
 ctx.save();ctx.font=weight+' '+size+'px Teko, Arial, sans-serif';const width=ctx.measureText(value).width;
 if(!measureOnly){ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='alphabetic';ctx.fillText(value,x,y+size*.34)}
 ctx.restore();return width;
}
function normalRows(g,height,limit,gap){
 const pack=(top,bottom)=>({
  top:rowPack(g,'normalTop',top,height,limit,gap),
  bottom:rowPack(g,'normalBottom',bottom,height,limit,gap),
 });
 const items=g.members.map(({r})=>r);
 if(items.length===2){
  if(pairedGroup(g)){
   const paired=pack(items,[]);
   if(!paired.top.maxStart)return paired;
  }
  const [first]=g.core;
  return pack([first],items.filter(r=>r!==first));
 }

 let top=g.core,bottom=g.extras;
 if(top.some(r=>r.major)&&top.some(r=>r.subtype==='main_story')){
  top=top.filter(r=>r.subtype==='main_story');
  bottom=items.filter(r=>!top.includes(r));
 }
 const ordered=[...top,...bottom];
 const preferred=bottom.length||top.length<3?top.length:Math.ceil(top.length/2);
 let best=pack(ordered.slice(0,preferred),ordered.slice(preferred));
 const value=({top,bottom})=>{
  const paged=Number(top.maxStart>0)+Number(bottom.maxStart>0);
  if(!paged)return 0;
  const visible=(row)=>row.maxStart?row.windowAt(0).cards.length:row.cards.length;
  return paged*(items.length+1)+items.length-visible(top)-visible(bottom);
 };
 let bestValue=value(best);
 // Keep the category split when it fits. If it overflows, try the closest row breaks first.
 for(let shift=1;bestValue&&shift<items.length;shift++){
  for(const split of [preferred+shift,preferred-shift]){
   if(split<=0||split>=items.length)continue;
   const candidate=pack(ordered.slice(0,split),ordered.slice(split));
   const candidateValue=value(candidate);
   if(candidateValue<bestValue){best=candidate;bestValue=candidateValue}
   if(!bestValue)break;
  }
 }
 return best;
}
function normalLayout(){
 if(normalCache?.version===layoutVersion&&normalCache.list===list&&normalCache.W===W&&normalCache.H===H)return normalCache;
 const span=W,compact=compactDevice();
 const gap=compact?7:13,axisGap=compact?50:60,limit=cardLimit();
 const baseHeight=Math.max(8,Math.min((H/2-axisGap-24)/(compact?1:anniversaryScale),maxCardHeight(limit,gap),compact?360:300));
 const lift=compact?Math.min(28,H*.045,Math.max(0,H/2-axisGap-baseHeight-8)):0;
 const baseAxisY=H/2-lift;
 const labelWidth=dateText('8888.88.88',0,0,23,'#344e5e','center',600,true);
 const railInset=dateArrowInset()+normalArrowWidth+5;
 const wanted=miniEnlargement*Math.min(66,axisGap+4,W*.14,H*.15);
 const widthFit=(W/2-railInset-labelWidth/2-17)/normalMiniWidth;
 // Preserve the enlarged mascot's sizing budget independently of the timeline position.
 const maxHeight=baseHeight*(compact?1:anniversaryScale);
 const sizeGap=Math.min(baseAxisY+axisGap,bottomIndicatorEdge()-17-maxHeight)
  -Math.min(baseAxisY-axisGap,maxHeight+5);
 const landscapeTablet=document.documentElement.classList.contains('tablet-device')&&matchMedia('(orientation: landscape)').matches;
 const plannedLift=compact?(landscapeTablet?14:0):20;
 const contentLift=Math.min(plannedLift,Math.max(0,baseAxisY-axisGap-maxHeight-4));
 const axisY=baseAxisY-contentLift;
 const lowerLift=compact?Math.max(0,12-contentLift):0;
 const miniSize=Math.max(0,Math.min(wanted,widthFit,
  (sizeGap-6)/(normalMiniAbove+normalMiniBelow),
  (sizeGap-normalArrowWidth/2-2)/normalMiniAbove
 ));
 const miniStart=W/2+labelWidth/2+6;
 const miniCenter=miniStart+normalMiniLeft*miniSize;
 const pagerY=bottomIndicatorEdge()-dotRadius;
 let lowerEdge=H;
 const groups=list.map(g=>{
  const {top,bottom}=normalRows(g,baseHeight,limit,gap);
  const lowerBottom=baseAxisY+axisGap+bottom.height;
  const previousBottom=bottom.maxStart?Math.min(lowerBottom,pagerY-dotRadius-4):lowerBottom;
  const lowerClearance=Math.max(0,previousBottom-bottom.height-baseAxisY-24);
  const cardBottom=previousBottom-contentLift-Math.min(lowerLift,lowerClearance);
  if(bottom.cards.length)lowerEdge=Math.min(lowerEdge,cardBottom-bottom.height);
  const half=Math.max(156,top.extent,bottom.extent,menuInset&&(top.maxStart||bottom.maxStart)?W-2*menuInset:0)/2+40;
  const extent={before:half,after:half};
  return {g,top,bottom,cardBottom,...extent};
 });
 const centers=[0];for(let i=1;i<groups.length;i++)centers[i]=centers[i-1]+groups[i-1].after+groups[i].before+42;
 return normalCache={version:layoutVersion,list,W,H,span,groups,centers,axisY,axisGap,pagerY,lowerEdge,labelWidth,miniCenter,miniSize};
}
function drawNormal(){
 const layout=normalLayout(),{span,groups,centers,axisY,axisGap,pagerY,lowerEdge,labelWidth,miniCenter,miniSize}=layout;
 const mid=span/2,origin=normalOffset(pos,layout);
 line(0,axisY,W,axisY,'#a4b6c1',1.25);
 // Date groups cannot overlap: find the first one on screen in logarithmic time,
 // and stop at the right edge instead of scanning the entire archive on every frame.
 let lo=0,hi=groups.length;
 while(lo<hi){
  const i=(lo+hi)>>1;
  if(mid+centers[i]-origin+groups[i].after<0)lo=i+1;else hi=i;
 }
 for(let i=lo;i<groups.length;i++){
  const {g,top,bottom,cardBottom,before,after}=groups[i],a=mid+centers[i]-origin;
  if(a-before>span)break;
  const cx=a,cy=axisY,focus=i===Math.round(pos);
  drawPack(top,cx,cy-axisGap,{interactive:true,focus});
  drawPack(bottom,cx,cardBottom,{interactive:true,focus,pagerY});
  const date=g.date.replaceAll('-','.'),fs=23,width=labelWidth+22;
  ctx.fillStyle='#f6f9fa';ctx.fillRect(cx-width/2,cy-15,width,30);
  dateText(date,cx,cy,fs,'#344e5e');
 }
 active=list[clamp(Math.round(pos),0,list.length-1)];
 if(miniSquad)placeNormalSquad(axisY,miniSize,labelWidth,axisY-axisGap,lowerEdge);
 else placeMini(miniCenter,axisY,miniSize);
 placeTimeArrows(axisY);
}
function placeMini(center,bottom,size){
 placeMiniActors([{character:miniCharacter,center,bottom,size}]);
}
function placeNormalSquad(axisY,miniSize,labelWidth,upperEdge,lowerEdge){
 const inset=dateArrowInset()+normalArrowWidth+5;
 const dateEdge=labelWidth/2+11+5;
 const sideWidth=Math.max(0,W/2-dateEdge-inset),gap=2;
 const pairWidth=pair=>pair.reduce((sum,i)=>sum+normalMiniExtents[i][0]+normalMiniExtents[i][1],0);
 const pairs=[[0,1],[2,3]];
 const widthFit=(sideWidth-gap)/Math.max(...pairs.map(pairWidth));
 const heightFit=(lowerEdge-upperEdge-4)/(normalMiniAbove+normalMiniBelow);
 const size=Math.max(0,Math.min(miniSize,widthFit,heightFit));
 const baseline=clamp(axisY,upperEdge+2+normalMiniAbove*size,lowerEdge-2-normalMiniBelow*size);
 const actors=[];
 pairs.forEach((pair,i)=>{
  const width=pairWidth(pair)*size+gap;
  let x=i===0?W/2-dateEdge-width:W/2+dateEdge;
  for(const actor of pair){
   const [l,r]=normalMiniExtents[actor];
   actors.push({character:miniCharacters[actor],center:x+l*size,bottom:baseline,size});
   x+=(l+r)*size+gap;
  }
 });
 placeMiniActors(actors);
}
function hideMiniImage(img){
 img.hidden=true;
 if(img.hasAttribute('src'))img.removeAttribute('src');
}
function placeMiniActors(actors,host=stage){
 miniAnchor={actors:actors.filter(a=>a.size>0),host};
 updateMiniMotion();
}
function hideMini(){
 miniAnchor=null;
 miniImages.forEach(hideMiniImage);
}
const normalMiniStyle=new WeakMap();
function allowMiniArtwork(){
 if(miniArtworkReady)return;
 miniArtworkReady=true;clearTimeout(miniArtworkTimer);miniArtworkTimer=0;
 requestAnimationFrame(updateMiniMotion);
}
function updateMiniMotion(){
 if(!miniAnchor)return;
 if(!miniArtworkReady){
  // Reserve the approved geometry immediately; delay only the animated artwork.
  if(!miniArtworkTimer)miniArtworkTimer=setTimeout(allowMiniArtwork,2500);
  return;
 }
 const {actors,host}=miniAnchor;
 let pose='idle';
 if(!reducedMotion){
  if(miniWalkDirection)pose=miniWalkDirection>0?'right':'left';
  else if(miniDirection){
   if(mode==='normal')pose=miniDirection>0?'right':'left';
   else pose=(miniDirection>0)===(order==='origin')?'front':'back';
  }
 }
 actors.forEach(({character,center,bottom,size},i)=>{
  const img=miniImageAt(i,host),id=character[pose];
  const src='./assets/mini/'+character.name+id+(reducedMotion?'-still':'')+'.webp?v=20261210-aligned-v4';
  if(img.getAttribute('src')!==src)img.src=src;
  const scale=size/miniFrame.pixelsPerUnit;
  const width=miniFrame.width*scale+'px',height=miniFrame.height*scale+'px';
  const transform='translate('+(center-miniFrame.center*scale)+'px,'+(bottom-miniFrame.sole*scale)+'px)';
  // Normal-mode actors are anchored to the viewport, so their geometry usually does not change.
  const previous=mode==='normal'?normalMiniStyle.get(img):null;
  if(!previous||previous.width!==width||previous.height!==height||previous.transform!==transform){
   img.style.width=width;img.style.height=height;img.style.transform=transform;
   if(mode==='normal')normalMiniStyle.set(img,{width,height,transform});
  }
  if(mode!=='normal')normalMiniStyle.delete(img);
  if(img.hidden)img.hidden=false;
 });
 for(let i=actors.length;i<miniImages.length;i++)hideMiniImage(miniImages[i]);
}
function draw(){
 if(!W||!H)return;
 visibleArt.clear();
 ctx.setTransform(cv.width/W,0,0,cv.height/H,0,0);
 ctx.imageSmoothingQuality=pos===target&&!timeHold?.travel&&!draggingTime&&!rowAnimations.size?'high':'medium';
 ctx.clearRect(0,0,W,H);hits=[];rowZones.length=0;usedRowArrows=0;
 const legend=$('#legend');
 if(list.length){if(mode==='3d')draw3();else drawNormal();legend.hidden=true}
 else{active=null;desktopMiniX=null;stopMiniWalk();hideMini();timeControls.hidden=true;legend.textContent='条件に一致する記録がありません';legend.hidden=false}
 planArtLoads();
 trimArtCache();flushArtLoads();
 for(let i=usedRowArrows;i<rowArrows.length;i++)rowArrows[i].hidden=true;
}
const timeControls=$('#time-controls'),timeArrows=[...timeControls.querySelectorAll('.time-arrow')];
const normalHoldDatesPerSecond=2,depthHoldDatesPerSecond=1300/440;
let timeHold=null;
function normalHoldActive(){return mode==='normal'&&Boolean(timeHold)}
function timeDirection(button){
 const side=Number(button.dataset.timeDir);
 // In 3D, larger indices sit farther back in the preview stack, in either date order.
 return mode==='3d'?-side:side;
}
function stackHeight(){return Math.min(64,Math.max(36,H*.16))}
function stackTop(anchorY){
 const height=stackHeight();
 return Math.round(clamp(anchorY-height*.84,2,H-height-2));
}
function placeTimeArrows(anchorY,stackLeft){
 const normal=mode==='normal',inset=dateArrowInset(),width=normalArrowWidth;
 timeControls.hidden=false;
 timeControls.classList.toggle('stacked',!normal);
 if(normal){if(timeControls.style.cssText)timeControls.style.cssText=''}
 else{
  const height=stackHeight(),x=Math.round(stackLeft),y=stackTop(anchorY);
  timeControls.style.cssText='left:'+x+'px;top:'+y+'px;width:'+stackWidth+'px;height:'+height+'px';
 }
 for(const button of timeArrows){
  const side=Number(button.dataset.timeDir),direction=timeDirection(button);
  const x=Math.round(side<0?inset:W-width-inset),y=Math.round(anchorY-width/2);
  if(!normal||button.style.left!==x+'px'||button.style.top!==y+'px'||button.style.width!==width+'px'||button.style.height!==width+'px')
   button.style.cssText=normal?'left:'+x+'px;top:'+y+'px;width:'+width+'px;height:'+width+'px':'';
  const svg=button.querySelector('svg'),rotation='rotate('+(normal?(side<0?0:180):(side<0?90:-90))+'deg)';
  if(!normal||svg.style.transform!==rotation)svg.style.transform=rotation;
  const label=normal?(side<0?'前の日付へ移動':'次の日付へ移動'):(side<0?'奥の日付へ移動':'手前の日付へ移動');
  if(button.getAttribute('aria-label')!==label)button.setAttribute('aria-label',label);
  const unavailable=direction<0?pos<=0:pos>=list.length-1;
  // Keep the pressed button available until pointer capture is released.
  const disabled=unavailable&&timeHold?.button!==button;
  if(!normal||button.disabled!==disabled)button.disabled=disabled;
 }
}
function advanceTimeHold(now){
 const {direction,travel}=timeHold;
 const elapsed=Math.max(0,now-travel.at)/1000;
 if(mode==='normal'){
  // A fixed distance per second keeps narrow and wide date groups moving at the same speed.
  const layout=normalLayout();
  // A slow frame must not make the following frame jump ahead by the lost time.
  const step=Math.min(elapsed,.04);
  pos=target=normalPosition(normalOffset(pos,layout)+direction*travel.speed*step,layout);
  travel.at=Math.max(travel.at,now);
  return;
 }
 pos=target=clamp(travel.start+direction*depthHoldDatesPerSecond*elapsed,0,list.length-1);
}
function stopTimeHold(snap=false){
 if(!timeHold)return;
 const hold=timeHold;
 clearTimeout(hold.timer);
 if(snap&&hold.travel)advanceTimeHold(performance.now());
 timeHold=null;
 if(hold.button?.hasPointerCapture(hold.pointer))hold.button.releasePointerCapture(hold.pointer);
 if(snap&&hold.travel)snapTo(pos);
 else if(snap&&(mode==='normal'||!compactDevice()))requestDraw();
}
function beginTimeHold(button,pointer,direction){
 stopMotion();
 if(button)button.setPointerCapture(pointer);
 const hold=timeHold={button,pointer,direction};
 snapTo(Math.round(pos)+direction);
 hold.timer=setTimeout(()=>{
  if(timeHold!==hold)return;
  hold.travel={start:pos,at:performance.now()};
  if(mode==='normal')hold.travel.speed=normalHoldDatesPerSecond*normalLayout().centers.at(-1)/Math.max(1,list.length-1);
  requestDraw();
 },300);
}
for(const button of timeArrows){
 button.addEventListener('pointerdown',e=>{
  if(e.button!==0||!$('#sheet').hidden||!list.length||timeHold||pointers.size)return;
  e.preventDefault();
  beginTimeHold(button,e.pointerId,timeDirection(button));
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,e=>{if(timeHold?.button===button&&timeHold.pointer===e.pointerId)stopTimeHold(true)});
 button.addEventListener('click',e=>{
  // Pointer input was handled on pointerdown. A touch click can also report detail=0.
  if(e.detail!==0||e.pointerType||e.sourceCapabilities?.firesTouchEvents)return;
  if($('#sheet').hidden&&!timeHold)snapTo(Math.round(target)+timeDirection(button));
 });
}
let lastFrame=0,draggingTime=false;
function stopMotion(){stopTimeHold();stopMiniWalk();miniDirection=0;updateMiniMotion();rowAnimations.clear();if(raf){cancelAnimationFrame(raf);raf=0}lastFrame=0}
function requestDraw(){if(!raf)raf=requestAnimationFrame(frame)}
function frame(now){
 raf=0;for(const [key,a] of rowAnimations)if(now-a.at>=a.duration)rowAnimations.delete(key);const dt=lastFrame?Math.min(50,now-lastFrame):16;lastFrame=now;
 const previousPos=pos,holding=Boolean(timeHold?.travel);
 if(holding)advanceTimeHold(now);
 else if(reducedMotion||draggingTime)pos=target;
 else if(mode==='normal'&&list.length){
  const layout=normalLayout(),from=normalOffset(pos,layout),to=normalOffset(target,layout);
  pos=Math.abs(to-from)<.45?target:normalPosition(from+(to-from)*(1-Math.exp(-dt/38)),layout);
 }else{pos+=(target-pos)*(1-Math.exp(-dt/47));if(Math.abs(target-pos)<.012)pos=target}
 miniDirection=holding||draggingTime||pos!==target?Math.sign(pos-previousPos):0;
 const want=mode==='3d'&&!holding&&!draggingTime&&pos===target?1:0;
 expansion=reducedMotion?want:expansion+(want-expansion)*(1-Math.exp(-dt/(want?55:32)));
 if(Math.abs(expansion-want)<.015)expansion=want;
 const canContinue=holding&&(timeHold.direction>0?pos<list.length-1:pos>0);
 draw();if(canContinue||pos!==target||expansion!==want||rowAnimations.size)requestDraw();else lastFrame=0;
}
function snapTo(index){
 if(!list.length)return;
 target=clamp(Math.round(index),0,list.length-1);
 requestDraw();
}
let lastResizeCompact=null;
function resize(){
 const r=stage.getBoundingClientRect(),oldW=W,oldH=H,oldInset=menuInset,oldShowcase=showcaseWidth;
 if(W!==r.width||H!==r.height){desktopMiniX=null;stopMiniWalk()}
 W=r.width;H=r.height;
 if(W<1||H<1)return;
 const compact=compactDevice();
 menuInset=compact?Math.max(0,settingsToggle.getBoundingClientRect().left-r.left):0;
 showcaseWidth=$('#card-width-reference').getBoundingClientRect().width;
 const resolutionCap=compact?Math.max(2,Math.min(3,Math.sqrt(3500000/(W*H)))):2;
 const pixelRatio=Math.min(devicePixelRatio||1,resolutionCap);
 const width=Math.round(W*pixelRatio),height=Math.round(H*pixelRatio);
 if(oldW===W&&oldH===H&&oldInset===menuInset&&oldShowcase===showcaseWidth&&lastResizeCompact===compact&&cv.width===width&&cv.height===height)return;
 lastResizeCompact=compact;
 settingsBar.toggleAttribute('data-mirror',!compact);
 if(!compact){
  const right=W-Math.round(desktopDateStackLeft(cardLimit(),depthMiniSize()))-stackWidth;
  settingsBar.style.setProperty('--settings-inset',right+'px');
  settingsBar.style.setProperty('--settings-stack-width',stackWidth+'px');
  settingsBar.style.setProperty('--settings-stack-height',stackHeight()+'px');
 }
 if(cv.width!==width)cv.width=width;
 if(cv.height!==height)cv.height=height;
 invalidateLayout();draw()
}
new ResizeObserver(resize).observe(stage);
function setMode(m){
 if(!$('#sheet').hidden||!['3d','normal'].includes(m))return;
 stopMotion();desktopMiniX=null;pos=target=Math.round(pos);mode=m;cv.setAttribute('aria-label',m==='normal'?'NIKKE年表。縦横のスワイプまたは左右の長押しで日付移動、カードを選択して詳細表示':'NIKKE年表。縦スクロールまたは上下の長押しで日付移動、カードを選択して詳細表示');resetPages();invalidateLayout();expansion=1;
 for(const button of modeChoices)button.setAttribute('aria-pressed',String(button.dataset.mode===m));
 const toggle=$('#mode-toggle');
 toggle.textContent=m==='3d'?'3D':'通常';
 toggle.setAttribute('aria-label',m==='3d'?'現在3D表示。通常表示に切替':'現在通常表示。3D表示に切替');
 draw()
}
const settingsBar=$('.chronicle-bar'),settingsToggle=$('#settings-toggle'),settingsDialog=$('#chronicle-settings');
const optionList=$('#settings-options'),filterTabs=[...settingsDialog.querySelectorAll('[data-setting]')];
const modeChoices=[...settingsDialog.querySelectorAll('[data-mode]')];
let activeFilter=null;
const dateFilterKey='chronicle.date-filter';
const yearOptions=archiveYears.slice().reverse().map(year=>[String(year),year+'年']);
const categoryOptions=Object.entries(categories)
 .filter(([key])=>rows.some(row=>row.date<=today&&filterCategory(row)===key))
 .map(([key,[label]])=>[key,label]);

function monthOptions(){
 const months=[...new Set(rows.filter(row=>row.date<=today&&(yearFilter==='all'||row.date.startsWith(yearFilter)))
  .map(row=>row.date.slice(5,7)))].sort();
 return months.map(month=>[month,Number(month)+'月']);
}
try {
 const saved=JSON.parse(sessionStorage.getItem(dateFilterKey)||'{}');
 if(yearOptions.some(([year])=>year===saved.year))yearFilter=saved.year;
 if(monthOptions().some(([month])=>month===saved.month))monthFilter=saved.month;
}catch{}
function saveDateFilter(){
 try{sessionStorage.setItem(dateFilterKey,JSON.stringify({year:yearFilter,month:monthFilter}))}catch{}
}
function selectYear(value){
 yearFilter=value;
 monthFilter='all';
 saveDateFilter();
 rebuild();
}
function selectMonth(value){
 monthFilter=value;
 saveDateFilter();
 rebuild();
}
function selectCategory(value){
 filter=value;
 rebuild();
}
const filters={
 sort:{label:'表示順',options:()=>[['latest','新しい順'],['origin','古い順']],value:()=>order,select:value=>{order=value;rebuild();}},
 year:{label:'年',options:()=>yearOptions,value:()=>yearFilter,select:selectYear},
 month:{label:'月',options:monthOptions,value:()=>monthFilter,select:selectMonth},
 category:{label:'カテゴリ',options:()=>categoryOptions,value:()=>filter,select:selectCategory},
 nikke:{label:'ニケ名',display:()=>nikkeFilter?.label||'指定なし'}
};
function updateFilterTabs(){
 for(const tab of filterTabs){const f=filters[tab.dataset.setting];tab.querySelector('.settings-value').textContent=f.display?f.display():f.options().find(([v])=>v===f.value())?.[1]||'指定なし';}
 for(const tab of filterTabs)tab.setAttribute('aria-expanded',String(tab.dataset.setting===activeFilter));
}
function renderNikkeOptions(){
 const form=document.createElement('form'),input=document.createElement('input'),search=document.createElement('button'),choices=document.createElement('div');
 form.className='nikke-search-form';
 input.id='nikke-search-input';input.type='search';input.placeholder='名前を入力';input.autocomplete='off';input.enterKeyHint='search';input.setAttribute('aria-label','ニケ名を入力');
 search.type='submit';search.setAttribute('aria-label','入力した文字で検索');
 search.innerHTML='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>';
 form.append(search,input);
 choices.className='nikke-name-list';choices.setAttribute('aria-label','ニケ名一覧');
 optionList.append(form,choices);
 if(nikkeFilter?.kind==='query')input.value=nikkeFilter.label;
 let composing=false;
 function apply(selection){
  nikkeFilter=selection;rebuild();updateFilterTabs();renderChoices();
 }
 function addChoice(label,selected,click){
  const button=document.createElement('button');
  button.type='button';button.textContent=label;button.setAttribute('aria-pressed',String(selected));button.onclick=click;
  choices.append(button);return button;
 }
 function renderChoices(){
  const scroll=choices.scrollTop;
  choices.replaceChildren();
  if(nikkeFilter)addChoice('指定なし',false,()=>{input.value='';apply(null)});
  const results=matchingNikkeChoices(input.value);
  for(const {label} of results){
   const selected=nikkeFilter?.kind==='name'&&nikkeFilter.value===label;
   addChoice(label,selected,()=>{input.blur();apply(selected?null:nikkeNameSelection(label))});
  }
  if(!results.length){
   const empty=document.createElement('p');empty.className='nikke-name-empty';empty.textContent='一致する名前がありません';choices.append(empty);
  }
  choices.scrollTop=scroll;
 }
 input.addEventListener('compositionstart',()=>composing=true);
 input.addEventListener('compositionend',()=>{composing=false;choices.scrollTop=0;renderChoices()});
 input.addEventListener('input',e=>{if(!composing&&!e.isComposing){choices.scrollTop=0;renderChoices()}});
 form.addEventListener('submit',e=>{
  e.preventDefault();if(composing)return;
  input.blur();apply(nikkeSearchSelection(input.value));
 });
 renderChoices();
 // On reopening, leave the list at the selected name rather than resetting the timeline.
 if(nikkeFilter?.kind==='name'){
  const selected=choices.querySelector('[aria-pressed="true"]');
  if(selected)choices.scrollTop=Math.max(0,selected.offsetTop-choices.clientHeight*.25);
 }
}
function renderOptions(focusValue){
 optionList.replaceChildren();
 updateFilterTabs();
 const current=filters[activeFilter];
 optionList.setAttribute('aria-label',current?current.label+'の選択肢':'選択肢');
 $('#settings-option-heading').textContent=current?{sort:'ORDER',year:'YEAR',month:'MONTH',category:'CATEGORY',nikke:'NIKKE'}[activeFilter]:'';
 if(!current)return;
 if(activeFilter==='nikke'){renderNikkeOptions();return}
 const options=current.options();
 const selected=current.value();
 for(const [value,label] of options){
  const button=document.createElement('button');
  button.type='button';
  button.textContent=label;
  button.setAttribute('aria-pressed',String(value===selected));
  button.onclick=()=>{
   if(activeFilter!=='sort'&&current.value()===value)current.select('all');
   else if(current.value()!==value)current.select(value);
   renderOptions(value);
  };
  optionList.append(button);
  if(value===focusValue)button.focus();
 }

}
function openSettings(){
 if(!$('#sheet').hidden||settingsDialog.open)return;
 cancelInput();
 const bar=settingsToggle.parentElement.getBoundingClientRect();
 settingsDialog.style.setProperty('--settings-top',Math.round(bar.top)+'px');
 settingsDialog.style.setProperty('--settings-left',Math.round(bar.right+12)+'px');
 activeFilter=null;
 renderOptions();
 settingsDialog.showModal();
 settingsToggle.setAttribute('aria-expanded','true');
}
settingsToggle.onclick=openSettings;
$('#mode-toggle').onclick=()=>setMode(mode==='3d'?'normal':'3d');
for(const button of modeChoices)button.onclick=()=>setMode(button.dataset.mode);
settingsDialog.querySelector('.settings-close').onclick=()=>settingsDialog.close();
settingsDialog.addEventListener('close',()=>{
 settingsToggle.setAttribute('aria-expanded','false');
 settingsToggle.focus();
});
settingsDialog.addEventListener('click',e=>{
 if(e.target!==settingsDialog)return;
 const rect=settingsDialog.getBoundingClientRect();
 if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)settingsDialog.close();
});
for(const tab of filterTabs)tab.onclick=()=>{
 activeFilter=activeFilter===tab.dataset.setting?null:tab.dataset.setting;
 renderOptions();
};
list=groupRows(sourceRows());pos=target=0;
function rebuild(){
 stopMotion();resetPages();invalidateLayout();expansion=1;
 list=groupRows(sourceRows());
 pos=target=0;
 active=list[pos]||null;draw();
}
settingsDialog.querySelector('.settings-reset').onclick=()=>{
 order='latest';yearFilter=monthFilter=filter='all';nikkeFilter=null;saveDateFilter();
 activeFilter=null;renderOptions();rebuild();
};
$('#close').onclick=()=>$('#sheet').hidden=true;
function paintDetail(r){const art=$('#detail-art'),pair=$('#detail-pair'),entry=artwork[r.id],paired=Boolean(artKey(entry?.secondaryUrl)&&artKey(entry?.url));art.hidden=paired;pair.hidden=!paired;const inner=art.closest('.detail-inner');inner.classList.toggle('detail-paired',paired);if(paired){inner.classList.remove('detail-landscape');const urls=[entry.url,entry.secondaryUrl];const images=urls.map((url,i)=>{const img=getArtImage(r,url);img.alt=i===0?(entry.mainAlt||'ユニオンレイドの参加方法・遊び方'):(entry.secondaryAlt||'ユニオンレイドの戦闘方法・コツ');return img});if(pair.dataset.record!==r.id||images.some((img,i)=>pair.children[i]!==img)){pair.replaceChildren(...images);pair.dataset.record=r.id}return}if(pair.dataset.record){pair.replaceChildren();delete pair.dataset.record}const ac=art.getContext('2d');
 const detailUrl=[entry?.detailUrl,entry?.url,entry?.secondaryUrl].find(artKey);
 let im=detailUrl?getArtImage(r,detailUrl):null;
 if(imageFinished(im)&&!im.naturalWidth&&detailUrl!==entry?.url)im=getArtImage(r,entry?.url);if(im&&im.naturalWidth){const trimRight=im.src===artKey(entry?.detailUrl)&&Number.isInteger(entry.detailTrimRight)&&entry.detailTrimRight>0&&entry.detailTrimRight<im.naturalWidth?entry.detailTrimRight:0;const imageWidth=im.naturalWidth-trimRight;art.width=Math.min(1800,imageWidth);art.height=Math.round(art.width*im.naturalHeight/imageWidth);ac.drawImage(im,0,0,imageWidth,im.naturalHeight,0,0,art.width,art.height)}else{art.width=760;art.height=430;ac.fillStyle='#d8e1e7';ac.fillRect(0,0,art.width,art.height);ac.fillStyle='#586a78';ac.font='24px Arial';ac.textAlign='center';ac.fillText(entry?(im&&!imageFinished(im)?'画像読込中…':'画像を読み込めません'):'素材未収集',380,215)}inner.classList.toggle('detail-landscape',art.width>art.height);inner.style.setProperty('--detail-image-ratio',String(art.width/art.height))}
function formatTime(value){
 if(!value)return '';
 const date=value.slice(0,10).replaceAll('-','.');
 return value.length>=16?date+' '+value.slice(11,16)+' JST':date;
}
function open(r){
 stopMotion();target=pos;openedRow=r;
 $('#kind').textContent=r.subtype==='side_story'?cardLabel(r):cardLabel(r)+' / '+(subtypeLabels[r.subtype]||r.subtype);
 $('#name').textContent=r.name;
 const date=r.datePrecision==='month_only'?r.date.slice(0,7).replace('-','.'):r.date.replaceAll('-','.');
 const start=r.startAt?formatTime(r.startAt):date+(r.startRule==='after_maintenance'?' メンテナンス終了後':'');
 const end=formatTime(r.endAt||r.announcedEndAt);
 $('#date').textContent=(end?start+' 〜 '+end:start)+(r.detailNote?'\n'+r.detailNote:'');
 $('#date').style.whiteSpace=r.detailNote?'pre-line':'';
 const sourceBox=$('#detail-sources');
 sourceBox.replaceChildren();
 const url=[artwork[r.id]?.source,...r.sourceDetails.map(src=>src.url)].find(officialSourceLabel);
 sourceBox.hidden=!url;
 if(url){
  const a=document.createElement('a');
  a.href=url;a.target='_blank';a.rel='noopener noreferrer';
  a.textContent=officialSourceLabel(url)+' ↗';sourceBox.appendChild(a);
 }
 $('#sheet').hidden=false;paintDetail(r);flushArtLoads()
}
function normalOffset(p,layout=normalLayout()){
 const centers=layout.centers,at=clamp(p,0,centers.length-1),i=Math.floor(at);
 return centers[i]+((centers[i+1]??centers[i])-centers[i])*(at-i);
}
function normalPosition(offset,layout=normalLayout()){
 const c=layout.centers;if(c.length<2)return 0;const x=clamp(offset,0,c.at(-1));let lo=0,hi=c.length-1;
 while(hi-lo>1){const mid=(lo+hi)>>1;if(c[mid]<=x)lo=mid;else hi=mid}
 return lo+(x-c[lo])/(c[hi]-c[lo]);
}
let down=null,pointers=new Set(),multiTouch=false;
function localPoint(e){const b=cv.getBoundingClientRect();return {x:e.clientX-b.left,y:e.clientY-b.top}}
function containsPoint(rect,x,y){return x>=rect.x&&x<=rect.x+rect.w&&y>=rect.y&&y<=rect.y+rect.h}
function findZone(x,y){return rowZones.findLast(zone=>containsPoint(zone,x,y))}
function hitAt(x,y){return hits.findLast(hit=>containsPoint(hit,x,y))}
function heldArrow(gesture){
 return hits.find(hit=>hit.dir===gesture.arrow.dir&&hit.key===gesture.arrow.key);
}
function arrowZone(gesture){return rowZones.find(z=>z.pack.key===gesture.arrow.key)}
function repeatArrow(gesture){
 if(down!==gesture)return;
 const arrow=heldArrow(gesture),zone=arrowZone(gesture);
 if(!arrow||!zone||!containsPoint(arrow,gesture.point.x,gesture.point.y)){gesture.action='cancel';return}
 gesture.repeated=true;
 pageBy(zone,arrow.dir,110);
 gesture.timer=setTimeout(()=>repeatArrow(gesture),120);
}
function clearGesture(){
 if(down)clearTimeout(down.timer);
 down=null;draggingTime=false;
}
function detailAllowsCopy(e){
 const sheet=$('#sheet');
 if(sheet.hidden)return false;
 if(e.type==='copy'){
  const selection=window.getSelection();
  if(selection&&!selection.isCollapsed)return sheet.contains(selection.anchorNode)&&sheet.contains(selection.focusNode);
 }
 return sheet.contains(e.target);
}
for(const event of ['contextmenu','dragstart','selectstart','copy'])document.addEventListener(event,e=>{
 if(e.type==='selectstart'&&e.target.id==='nikke-search-input')return;
 if(!detailAllowsCopy(e))e.preventDefault();
},{capture:true});
function canvasHoldDirection(x,y){
 // Match the existing time-arrow directions, not the selected chronological order.
 return mode==='3d'?(y<H/2?1:-1):(x<W/2?-1:1);
}
function armCanvasHold(gesture,direction){
 gesture.timer=setTimeout(()=>{
  if(down!==gesture||pointers.size!==1||multiTouch||gesture.axis||!$('#sheet').hidden||settingsDialog.open||!list.length||timeHold)return;
  gesture.action='time-hold';
  beginTimeHold(null,gesture.pointer,direction);
 },340);
}
cv.addEventListener('pointerdown',e=>{
 if(!$('#sheet').hidden||settingsDialog.open||!list.length||timeHold?.button||(e.pointerType==='mouse'&&e.button!==0))return;
 cv.setPointerCapture(e.pointerId);pointers.add(e.pointerId);
 if(pointers.size>1){multiTouch=true;clearGesture();stopMotion();target=pos;return}
 const moving=target!==pos;
 if(moving){stopMotion();target=pos}
 const {x,y}=localPoint(e);
 down={pointer:e.pointerId,x:e.clientX,y:e.clientY,p:pos,anchor:Math.round(pos),axis:null,action:null,zone:findZone(x,y),stopOnly:moving};
 const hit=hitAt(x,y);
 if(hit?.dir&&!moving){
  const gesture=down;
  gesture.action='arrow';gesture.arrow=hit;gesture.point={x,y};
  gesture.timer=setTimeout(()=>repeatArrow(gesture),340);
  requestDraw();
 }else if(!hit?.dir)armCanvasHold(down,canvasHoldDirection(x,y));
});
cv.addEventListener('pointermove',e=>{
 if(!down||multiTouch||!pointers.has(e.pointerId)||!list.length)return;
 if(down.action==='cancel')return;
 if(down.action==='arrow'){
  down.point=localPoint(e);
  const arrow=heldArrow(down);
  if(!arrow||!containsPoint(arrow,down.point.x,down.point.y)){clearTimeout(down.timer);down.action='cancel';requestDraw()}
  return;
 }
 const dx=e.clientX-down.x,dy=e.clientY-down.y;
 if(down.action==='time-hold'){
  if(Math.hypot(dx,dy)>16){stopTimeHold(true);down.action='cancel';requestDraw()}
  return;
 }
 if(!down.axis&&Math.hypot(dx,dy)>8){
  clearTimeout(down.timer);
  down.axis=Math.abs(dx)>Math.abs(dy)?'x':'y';
  if(down.axis==='x'&&down.zone)down.action='cards';
  else if(mode==='normal'||down.axis==='y')down.action='time';
 }
 if(down.action!=='time')return;
 draggingTime=true;
 const delta=down.axis==='x'?dx:dy;
 const raw=mode==='normal'?normalPosition(normalOffset(down.p)-delta):down.p-delta/75;
 target=clamp(raw,Math.max(0,down.anchor-1),Math.min(list.length-1,down.anchor+1));
 requestDraw();
});
function release(e){
 if(!pointers.delete(e.pointerId))return;
 if(multiTouch){if(!pointers.size){multiTouch=false;snapTo(pos)}clearGesture();return}
 if(!down)return;
 const gesture=down;clearGesture();
 if(gesture.action==='time-hold'){
  if(timeHold?.pointer===e.pointerId)stopTimeHold(true);
  return;
 }
 if(gesture.action==='arrow'||gesture.action==='cancel')requestDraw();
 if(e.type!=='pointerup'){snapTo(pos);return}
 if(gesture.action==='cancel')return;
 if(gesture.action==='arrow'){
  const {x,y}=localPoint(e),arrow=heldArrow(gesture),zone=arrowZone(gesture);
  if(!gesture.repeated&&arrow&&zone&&containsPoint(arrow,x,y))pageBy(zone,arrow.dir);
  return;
 }
 if(!gesture.axis){
  if(gesture.stopOnly){snapTo(pos);return}
  const {x,y}=localPoint(e),hit=hitAt(x,y);
  if(hit){if(hit.page)hit.page();else if(hit.r)open(hit.r)}
  else snapTo(pos);
 }else if(gesture.action==='cards'){
  const dx=e.clientX-gesture.x;const zone=rowZones.find(z=>z.pack.key===gesture.zone.pack.key);
  if(zone&&Math.abs(dx)>22)pageBy(zone,dx<0?1:-1);
  snapTo(pos);
 }else if(gesture.action==='time'){
  const delta=gesture.axis==='x'?e.clientX-gesture.x:e.clientY-gesture.y;
  snapTo(gesture.anchor+(Math.abs(delta)>=26?-Math.sign(delta):0));
 }else snapTo(pos);
}
cv.addEventListener('pointerup',release);cv.addEventListener('pointercancel',release);
cv.addEventListener('lostpointercapture',release);
function cancelInput(){
 stopTimeHold(true);
 if(!pointers.size)return;
 clearGesture();pointers.clear();multiTouch=false;snapTo(pos);
}
window.addEventListener('blur',cancelInput);
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelInput();else flushArtLoads()});
window.addEventListener('online',flushArtLoads);
navigator.connection?.addEventListener?.('change',flushArtLoads);
let wheelAt=-Infinity,wheelDistance=0,wheelStepped=false;
cv.addEventListener('wheel',e=>{
 if(e.ctrlKey||e.metaKey||!$('#sheet').hidden||!list.length||pointers.size||timeHold)return;
 e.preventDefault();
 const horizontal=Math.abs(e.deltaX)>Math.abs(e.deltaY);
 const {x,y}=localPoint(e),zone=horizontal&&findZone(x,y);
 if(!zone&&horizontal&&mode==='3d')return;
 const now=performance.now();
 if(now-wheelAt>160){wheelDistance=0;wheelStepped=false}
 wheelAt=now;
 if(wheelStepped)return;
 wheelDistance+=(horizontal?e.deltaX:e.deltaY)*(e.deltaMode===1?16:e.deltaMode===2?H:1);
 if(Math.abs(wheelDistance)<24)return;
 wheelStepped=true;
 const direction=Math.sign(wheelDistance);
 if(zone)pageBy(zone,direction);else snapTo(target+direction);
},{passive:false});
window.addEventListener('keydown',e=>{
 if(settingsDialog.open)return;
 if(e.key==='Escape'){$('#sheet').hidden=true;return}
 if(e.target.matches('summary,select,input,button,a')||document.body.classList.contains('menu-open'))return;
 if(!$('#sheet').hidden&&e.key!=='Escape')return;
 if(['ArrowRight','ArrowDown','ArrowLeft','ArrowUp'].includes(e.key)){e.preventDefault();snapTo(Math.round(target)+(['ArrowRight','ArrowDown'].includes(e.key)?1:-1))}
});
resize();clearTimeout(chronicleStartupDeadline);
if(document.fonts){
 const refreshFonts=()=>document.fonts.load('600 48px Teko').then(()=>{invalidateLayout();draw()}).catch(()=>{});
 refreshFonts();
 window.addEventListener('um:fontstylesready',refreshFonts,{once:true});
}

