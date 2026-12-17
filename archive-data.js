// Shared publication rules for the visual timeline and its accessible text archive.
export const categories={nikke:['NIKKE'],event:['EVENT'],costume:['COSTUME'],rerun:['復刻'],story:['STORY'],side_story:['SIDE STORY'],collab:['COLLAB'],union:['UNION RAID'],solo:['SOLO RAID'],coop:['CO-OP'],arena:['ARENA'],mini:['MINI GAME'],update:['UPDATE'],favorite:['宝もの']};
const catMap={launch:'event',new_character:'nikke',temporary_character:'nikke',standard_pickup:'nikke',new_costume:'costume',costume_rerun:'costume',rerun:'rerun',story_event:'event',special_event:'event',event_activity:'event',event_rerun:'event',main_story:'story',side_story:'story',collab:'collab',union:'union',solo:'solo',coop:'coop',event_minigame:'mini',collab_minigame:'mini',permanent_minigame:'mini',minigame_hub:'mini',arcade_addition:'mini',archive_addition:'update',system_update:'update',favorite_item:'favorite'};
export const subtypeLabels={launch:'サービス開始',new_character:'新規ニケ',temporary_character:'期間限定操作キャラクター',standard_pickup:'ピックアップ',new_costume:'新規衣装',costume_rerun:'衣装復刻',rerun:'復刻募集',story_event:'ストーリーイベント',special_event:'特別イベント',event_activity:'イベントコンテンツ',event_rerun:'イベント復刻',main_story:'メインストーリー',side_story:'SIDE STORY',collab:'コラボ',union:'ユニオンレイド',solo:'ソロレイド',coop:'協同作戦',event_minigame:'ミニゲーム',collab_minigame:'コラボミニゲーム',permanent_minigame:'常設ミニゲーム',minigame_hub:'ミニゲーム機能',arcade_addition:'アーケード追加',archive_addition:'アーカイブ追加',system_update:'システム更新',event_reward:'イベント報酬',favorite_item:'宝もの実装'};
function categoryFor(e){if(e.subtype==='event_reward')return e.category==='NIKKE'?'nikke':'event';if(e.subtype==='system_update'&&/アリーナ|ARENA/i.test(e.name))return 'arena';return catMap[e.subtype]}
async function fetchArchiveJson(path){
 const controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),20000);
 try{
  const res=await fetch(path,{cache:'no-cache',signal:controller.signal});
  if(!res.ok)throw Error(path+' HTTP '+res.status);
  return await res.json();
 }finally{clearTimeout(deadline)}
}
export async function loadArchive(archiveYears,today,readJson=fetchArchiveJson){
 const archives=await Promise.all(archiveYears.map(async year=>{const data=await readJson('./data/'+year+'.json');if(data.year!==year||!Array.isArray(data.entries)||!data.sources)throw Error(year+' invalid archive');return data}));
 const ids=new Set();let result=[];
 for(const data of archives)for(const e of data.entries){
  if(!e.id||ids.has(e.id)||!/^\d{4}-\d{2}-\d{2}$/.test(e.date)||typeof e.name!=='string'||!Array.isArray(e.sources)||e.sources.some(key=>!data.sources[key]))throw Error('Invalid archive entry '+e.id);
  ids.add(e.id);
  if(e.publishable===false||['needs_primary_verification','conflicting_source'].includes(e.verification))continue;
  const cat=categoryFor(e);if(!categories[cat])throw Error('Unknown subtype '+e.subtype);
  result.push({...e,cat,major:e.anniversary===true,sourceDetails:e.sources.map(key=>data.sources[key])});
 }
 result.sort((a,b)=>a.date.localeCompare(b.date));result=result.map((r,i)=>({...r,i}));
 if(!result.some(r=>r.date<=today))throw Error('No displayable entries');
 return result;
}
