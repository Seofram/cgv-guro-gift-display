import assert from "node:assert/strict";
import test from "node:test";
import { collect } from "../extension/catalog.js";
import { applyGuroSync } from "../src/guro-sync.mjs";
import { isArchived } from "../src/schedule.mjs";
import { validateAppData } from "../src/data-validation.mjs";
import { linkGift, mergeGuro, releaseField, setManualFields, validSource, scheduleDue } from "../src/guro.mjs";

const key = "0010:1:1234567890123456";
const latest = { movie: "테스트", gift: "TTT", format: "전체", startDate: "2026-12-25", endDate: "2027-01-03", status: "available" };
const source = { key, latest };
const seed = { settings: { location: "구로", title: "", notices: [], pageSeconds: 8, showSoldout: true },
  items: [linkGift(source)], updatedAt: new Date().toISOString() };
test("manual fields survive refresh, same-source values and selective release", () => {
  const item = setManualFields(seed.items[0], {gift:"수정", format:"IMAX", status:"soldout", visible:false, days:[1]});
  const doc = { ...seed, items:[item] };
  assert.equal(mergeGuro(doc,[source]),doc);
  const change = status => [{key, latest:{...latest,status,movie:"변경"}}];
  const next = mergeGuro(mergeGuro(doc,change("soldout")),change("depleting"));
  assert.equal(validateAppData(next),null);
  const row=next.items[0];
  assert.deepEqual(row.cgv.locks,["format","gift","status"]);
  assert.equal(row.movie,"변경");
  assert.equal(row.status,"soldout");
  assert.equal(row.visible,false);
  assert.deepEqual(row.days,[1]);
  const released=releaseField(row,"status");
  assert.equal(released.status,"depleting");
  assert.equal(released.gift,"수정");
  assert.equal(released.cgv.locks.includes("status"),false);
  assert.equal(validateAppData({...next,items:[row,{...row,id:"other"}]})!==null,true);
});
test("preserve legacy fields during linking and reject bad batches",()=>{
 const {cgv,...old}=seed.items[0];
 const row=linkGift(source,{...old,format:"IMAX",status:"soldout"});
 assert.deepEqual(row.cgv.locks,["format","status"]);
 assert.equal(row.id,old.id);
 assert.equal(mergeGuro(seed,[source,source]),seed);
 assert.equal(mergeGuro(seed,[]),seed);
 assert.equal(validSource({key,latest:{...latest,startDate:"2026-02-31"}}),false);
 assert.equal(validSource({key,latest:{...latest,status:"orange"}}),false);
 const other={...seed,settings:{...seed.settings,location:"여의도"}};
 assert.equal(mergeGuro(other,[{key,latest:{...latest,status:"soldout"}}]),other);
 assert.equal(scheduleDue(600000,1),false);
 assert.equal(scheduleDue(600001,1),true);
});
function stub(count, status="green") {
  const calls=[];
  const request=async (url,opts)=>{
    assert.equal(opts.credentials,"omit");
    const {pathname,searchParams:q}=new URL(url);
    calls.push(pathname);
    const ev=q.get("saprmEvntNo");
    const no=q.get("spmtlNo");
    let data;
    if(pathname.endsWith("ListForPage")){
      assert.equal(q.get("siteNo"),"0010");
      const first=Number(q.get("startRow"));
      data={totalCount:count,list:Array.from({length:Math.min(10,count-first)},(_,i)=>({
        coCd:"A420",saprmEvntNo:String(first+i+1),evntOnlnExpoNm:"[테스트] TTT",
        evntStartYmd:"20261225",evntEndYmd:"20270103"}))};
    } else if(pathname.endsWith("ProdList")){
      data=[{coCd:"A420",spmtlNo:ev+"234567890123456",onlnExpoNm:"[테스트] TTT"}];
      if(ev==="2")data.push({coCd:"A420",spmtlNo:"99",onlnExpoNm:"[테스트] SCREENX 포스터"});
    } else {
      const guro={coCd:"A420",siteNo:"0010",expoSiteNm:"구로",spmtlNo:no,inventStatus:status};
      data=[{...guro,siteNo:"0002",inventStatus:"gray"},guro];
      if(status==="duplicate")data.push(guro);
    }
    return Response.json({statusCode:0,data});
  };
  return {run:(cache)=>collect(request,new AbortController().signal,()=>{},0,cache),calls};
}
test("pages, multiple products, cache with fresh inventory and conservative errors",async()=>{
 const a=stub(11);
 const first=await a.run();
 assert.equal(first.calls,25);
 assert.equal(first.rows.length,12);
 assert.deepEqual(first.rows[0],source);
 assert.equal(first.rows[2].latest.format,"SCREENX");
 const again=await stub(11,"yellow").run();
 assert.equal(again.calls,14);
 assert.equal(again.rows[0].latest.status,"depleting");
 const red=await stub(1,"red").run();
 assert.equal(red.rows[0].latest.status,"low");
 assert.ok(validSource(red.rows[0]));
 await assert.rejects(stub(0).run(),/empty/);
 await assert.rejects(stub(1,"other").run(),/missing/);
 await assert.rejects(stub(1,"duplicate").run(),/missing/);
 for (const status of [403,429,500]) await assert.rejects(collect(async()=>new Response("",{status}),new AbortController().signal,()=>{},0),new RegExp("http-"+status));
});

test("worker restart reuses session metadata but does not reuse stock",async()=>{
  const cache=new Map();
  await stub(1,"green").run(cache);
  const session=new Map(JSON.parse(JSON.stringify([...cache])));
  const result=await stub(1,"gray").run(session);
  assert.equal(result.calls,2);
  assert.equal(result.rows[0].latest.status,"soldout");
  session.get("1").until=0;
  assert.equal((await stub(1,"green").run(session)).calls,3);
});

test("an old blank format defaults to 전체 on import, refresh and release without overriding a manual format", () => {
  const empty = {key, latest: {...latest, format:"   "}};
  assert.equal(linkGift(empty).format, "전체");
  const legacy = {...seed.items[0], format:"IMAX", cgv:{...empty,locks:["format"]}};
  assert.equal(releaseField(legacy,"format").format,"전체");
  const doc = mergeGuro({...seed,items:[legacy]},[empty]);
  assert.equal(doc.items[0].format,"IMAX");
  assert.equal(doc.items[0].cgv.latest.format,"전체");
  const unlocked = linkGift({...source,latest:{...latest,format:"SCREENX"}});
  assert.equal(mergeGuro({...seed,items:[unlocked]},[empty]).items[0].format,"전체");
});

const today = new Date(2026,11,26,12);
const enabled = { ...seed, guroAutoRegister:true, items:[] };
test("auto registration defaults off, accepts valid batches and is idempotent", () => {
  const manual = {...seed, items:[]};
  assert.equal(applyGuroSync(manual,[source],today).data,manual);
  assert.ok(validateAppData({...manual,guroAutoRegister:"true"}));
  const result = applyGuroSync(enabled,[source],today);
  assert.equal(result.added,1);
  assert.equal(validateAppData(result.data),null);
  assert.equal(result.data.items[0].visible,true);
  assert.deepEqual(result.data.items[0].days,[0,1,2,3,4,5,6]);
  assert.equal(applyGuroSync(result.data,[source],today).data,result.data);
  for (const batch of [[],[source,source],[source,{key:"invalid"}]]) {
    assert.equal(applyGuroSync(enabled,batch,today).data,enabled);
  }
  const other={...enabled,settings:{...enabled.settings,location:"강남"}};
  assert.equal(applyGuroSync(other,[source],today).data,other);
});
test("ignore excluded keys, expired candidates and likely manual duplicates without losing other new gifts", () => {
  const {cgv,...row}=seed.items[0];
  const doc={...enabled,items:[{...row,movie:"테 스 트",status:"soldout"}],guroIgnored:["0010:1:2"]};
  const batch=[source,{key:"0010:1:2",latest:{...latest,gift:"제외"}},
    {key:"0010:1:3",latest:{...latest,gift:"종료",endDate:"2026-12-25"}},
    {key:"0010:1:4",latest:{...latest,gift:"신규",startDate:"2027-01-01"}}];
  const result=applyGuroSync(doc,batch,today);
  assert.equal(result.added,1);
  assert.equal(result.data.items[0],doc.items[0]);
  assert.equal(result.data.items[1].gift,"신규");
});
test("inventory limit keeps existing locked rows and still syncs the available fields", () => {
  const first=setManualFields(seed.items[0],{movie:"수동 영화"});
  const rows=Array.from({length:499},(_,i)=>({...latest,id:String(i),gift:"직접 입력",visible:true,days:[]}));
  const doc={...enabled,items:[first,...rows]};
  const result=applyGuroSync(doc,[{key,latest:{...latest,status:"soldout"}},{key:"0010:1:2",latest}],today);
  assert.equal(result.full,true);
  assert.equal(result.added,0);
  assert.equal(result.data.items.length,500);
  assert.equal(result.data.items[0].movie,"수동 영화");
  assert.equal(result.data.items[0].status,"soldout");
  assert.equal(validateAppData(result.data),null);
});
test("three full local days precede archival and a date extension can reactivate the same row", () => {
  const row=setManualFields(seed.items[0],{gift:"직접 수정",status:"low",visible:false,days:[2]});
  const archivedAt = new Date(2027,0,7);
  assert.equal(isArchived(row,new Date(2027,0,6,23,59,59)),false);
  assert.equal(isArchived(row,archivedAt),true);
  assert.equal(isArchived({...row,endDate:"invalid"},archivedAt),false);
  const leap={...row,startDate:"2024-02-20",endDate:"2024-02-28"};
  assert.equal(isArchived(leap,new Date(2024,2,2)),false);
  assert.equal(isArchived(leap,new Date(2024,2,3)),true);
  const batch=[{key,latest:{...latest,status:"soldout",endDate:"2027-01-12"}}];
  const result=applyGuroSync({...enabled,items:[row]},batch,archivedAt);
  const updated=result.data.items[0];
  assert.equal(result.added,0);
  assert.equal(isArchived(updated,archivedAt),false);
  assert.equal(updated.id,row.id);
  assert.equal(updated.gift,"직접 수정");
  assert.equal(updated.status,"low");
  assert.equal(updated.visible,false);
  assert.deepEqual(updated.days,[2]);
  const fixed=setManualFields(row,{endDate:"2027-01-02"});
  const locked=applyGuroSync({...enabled,items:[fixed]},batch,archivedAt).data.items[0];
  assert.equal(isArchived(locked,archivedAt),true);
  assert.equal(isArchived(releaseField(locked,"endDate"),archivedAt),false);
});
