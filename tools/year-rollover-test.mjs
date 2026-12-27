import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const app=read('chronicle-app.js'),html=read('index.html');
const listed=html.match(/const archiveYears=\[(\d{4}(?:,\d{4})*)\];/)?.[1].split(',').map(Number);
assert.ok(listed?.includes(2027));
const prepared=JSON.parse(read('data/2027.json'));
assert.equal(prepared.year,2027);
assert.equal(prepared.region,'JP');
assert.equal(prepared.timezone,'Asia/Tokyo');
assert.ok(prepared.sources&&Array.isArray(prepared.entries));
const {loadArchive}=await import('data:text/javascript;base64,'+Buffer.from(read('archive-data.js')).toString('base64'));
const start=app.indexOf('async function loadArtwork()'),end=app.indexOf('const [rows,artwork]=await');
assert.ok(start>=0&&end>start);
const yearExpression=app.split('\n').find(x=>x.startsWith('const yearOptions='));
const sourceFunction=app.split('\n').find(x=>x.startsWith('function sourceRows()'));
assert.ok(yearExpression&&sourceFunction);
const archive=(year,entries=[])=>({year,sources:{fixture:{kind:'official'}},entries});
const entry=(id,date)=>({id,date,name:id,category:'RAID',subtype:'coop',sources:['fixture'],verification:'date_supported'});
const previous=entry('previous','2026-12-18'),next=entry('next','2027-01-01');
const art=(url,extra={})=>({url,crop:[.5,.5],...extra});
const assets={
 old:art('./assets/anniversary-2026/previous.webp'),
 future:art('./assets/anniversary-2027/new.webp'),
 auto:art('./assets/chronicle/auto/2027-0101-auto-deadbeef-main-d4e5f6.webp',{detailUrl:'./assets/chronicle/auto/2027-0101-auto-deadbeef-detail-abcd.webp'}),
 absolute:art('https://kagetora0812.github.io/nikke-union-chronicle/assets/chronicle/auto/2027-0101-auto-test.webp'),
 invalid:art('./assets/chronicle/auto/../secret.webp'),
 invalidDetail:art('./assets/anniversary-2026/previous.webp',{detailUrl:'javascript:alert(1)'}),
};
async function scenario({today,years,include2027=true,withEntry=true,broken2027=false}){
 const files=new Map(years.filter(y=>y!==2027).map(y=>['./data/'+y+'.json',archive(y,y===2026?[previous]:[])]));
 if(include2027)files.set('./data/2027.json',broken2027?{year:2026,entries:[],sources:{}}:archive(2027,withEntry?[next]:[]));
 files.set('./data/artwork.json',{assets:structuredClone(assets)});
 const readChronicleJson=async path=>{if(!files.has(path))throw Object.assign(new Error(path+' HTTP 404'),{status:404});return files.get(path)};
 const ctx=vm.createContext({today,archiveYears:[...years],readChronicleJson,loadArchive,console,yearFilter:'all',monthFilter:'all',filter:'all',matchesNikke:()=>true});
 vm.runInContext(app.slice(start,end),ctx);
 const rows=await vm.runInContext('loadChronicleArchive()',ctx);
 ctx.rows=rows;
 vm.runInContext(yearExpression+'\n'+sourceFunction,ctx);
 return {rows,years:Array.from(ctx.archiveYears),visible:vm.runInContext('sourceRows()',ctx).map(x=>x.id),menu:Array.from(vm.runInContext('yearOptions',ctx),x=>x[0]),artwork:await vm.runInContext('loadArtwork()',ctx)};
}
const before=await scenario({today:'2026-12-31',years:listed});
assert.equal(before.years.at(-1),2027);
assert.equal(before.rows.length,2); // Announced future entries are published before their start.
assert.deepEqual(Array.from(before.visible),['previous','next']);
assert.equal(before.menu[0],'2027');
const emptyFuture=await scenario({today:'2026-12-31',years:listed,withEntry:false});
assert.deepEqual(Array.from(emptyFuture.visible),['previous']);
assert.equal(emptyFuture.menu.includes('2027'),false);
const atNewYear=await scenario({today:'2027-01-01',years:listed});
assert.deepEqual(Array.from(atNewYear.visible),['previous','next']);
assert.equal(atNewYear.menu[0],'2027');
const empty=await scenario({today:'2027-01-01',years:listed,withEntry:false});
assert.deepEqual(Array.from(empty.visible),['previous']);
assert.equal(empty.menu[0],'2027');
const staleYears=listed.filter(y=>y<2027);
const stale=await scenario({today:'2027-01-01',years:staleYears});
assert.equal(stale.years.at(-1),2027);
assert.deepEqual(Array.from(stale.visible),['previous','next']);
const missing=await scenario({today:'2027-01-01',years:staleYears,include2027:false});
assert.equal(missing.years.at(-1),2026);
assert.deepEqual(Array.from(missing.visible),['previous']);
await assert.rejects(scenario({today:'2027-01-01',years:listed,broken2027:true}),/2027 invalid archive/);
assert.ok(atNewYear.artwork.old&&atNewYear.artwork.future&&atNewYear.artwork.auto&&atNewYear.artwork.absolute);
assert.ok(atNewYear.artwork.auto.detailUrl);
assert.equal(atNewYear.artwork.invalid,undefined);
assert.equal(atNewYear.artwork.invalidDetail.detailUrl,undefined);
console.log('CHRONICLE_YEAR_ROLLOVER_OK: prepared archive, Dec31/Jan1, future visible, empty future hidden, cached shell, missing year 404, strict validation, relative/absolute artwork');

