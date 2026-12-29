// A copy with an offline CGV fixture and its own port and database.
import { chromium, expect } from "@playwright/test";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { once } from "node:events";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const root = mkdtempSync(join(tmpdir(), "CGV lookup "));
const app = join(root, "package");
cpSync(process.argv[2], app, { recursive:true });
const script = join(app,"scripts","local-server.ps1");
writeFileSync(script,readFileSync(script,"utf8").replaceAll("3210","14220"));
const api = "http://127.0.0.1:14220";
const fixture = createServer((req,res) => {
  const {pathname,searchParams} = new URL(req.url,api);
  const coCd = "A420";
  let data;
  if (pathname.endsWith("ListForPage")) {
    data = { totalCount:1, list:[{ coCd, saprmEvntNo:"1",
      evntOnlnExpoNm:"[Movie "+searchParams.get("siteNo")+"] Poster",
      evntStartYmd:"20250101", evntEndYmd:"20990101" }] };
  } else if (pathname.endsWith("ProdList")) {
    data = [{ coCd, spmtlNo:"2", onlnExpoNm:"Poster" }];
  } else if (pathname.endsWith("TgtsiteList")) {
    data = [{ coCd, siteNo:"0010", expoSiteNm:"구로", spmtlNo:"2", inventStatus:"green" },
      { coCd, siteNo:"0056", expoSiteNm:"강남", spmtlNo:"2", inventStatus:"red" }];
  }
  res.writeHead(200, {"Content-Type":"application/json"});
  res.end(JSON.stringify({statusCode:0, data}));
});
fixture.listen(0,"127.0.0.1");
await once(fixture,"listening");
fixture.unref();
const worker = join(app, "scripts", "catalog-worker.ps1");
const code = readFileSync(worker,"utf8");
assert.ok(code.includes("https://cgv.co.kr/"));
writeFileSync(worker,code.replace("https://cgv.co.kr/", "http://127.0.0.1:" + fixture.address().port + "/"));
const read = async () => (await (await fetch(api+"/data")).json()).data;
const seed = { settings:{location:"구로",title:"경품 안내",notices:[],showSoldout:true,pageSeconds:8},
  items:[], guroAuto:true, guroAutoRegister:true, updatedAt:new Date().toISOString() };
const post = async (path, data, extra={}) => fetch(api+path, {method:"POST",body:JSON.stringify(data),
  headers:{"Content-Type":"application/json", Origin:api, ...extra}});
for (let run=0;run<2;run++) {
  const proc = spawn("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",script,"-NoOpen"],
    {windowsHide:true, env:{...process.env,LOCALAPPDATA:root}});
  let browser;
  try {
    const pidFile = join(root,"CGVGiftDisplay","server.pid");
    await expect.poll(async () => existsSync(pidFile) && readFileSync(pidFile,"utf8").trim() === String(proc.pid)
      && proc.exitCode === null && await fetch(api+"/health").then(r=>r.ok).catch(()=>false),{timeout:10000}).toBe(true);
    if (!run) {
      assert.equal((await post("/data", seed, {"X-CGV-Base-Revision":"0"})).status,200);
      const headers={"X-CGV-Lookup":"a".repeat(32)};
      const other={siteNo:"0056",name:"강남"};
      assert.equal((await post("/catalog",other,{...headers,Origin:"https://example.org"})).status,403);
      assert.equal((await post("/catalog",other,headers)).status,409);
    }
    browser = await chromium.launchPersistentContext(join(root,"admin"),{channel:"msedge",headless:true});
    await browser.route("https://**/*", r=>r.abort());
    // A restored tab can win the cross-window lookup lock when the test clock advances.
    const page = await browser.newPage();
    for (const previous of browser.pages()) if (previous !== page) await previous.close();
    await page.addInitScript(() => localStorage.setItem("guro-sync-stop-v1","1"));
    if (run) await page.clock.install({time:new Date(Date.now()+610000)});
    const calls=[];
    page.on("response", async r=>{
      if(r.url()!==api+"/catalog")return;
      const msg=await r.json().catch(()=>null);
      if(msg && msg.kind!=="progress") calls.push(msg);
    });
    await page.goto(api);
    const waitLookup = async n => {
      await expect.poll(()=>calls.length,{timeout:30000}).toBe(n);
      assert.equal(calls[n-1].kind,"result",JSON.stringify(calls[n-1]));
    };
    await waitLookup(1);
    await expect.poll(async()=> (await read()).items[0]?.cgv?.key).toBe("0010:1:2");
    const button = name => page.getByRole("button",{name,exact:true});
    if (!run) {
      await page.locator(".status-select").selectOption("soldout");
      await expect.poll(async()=> (await read()).items[0]?.status).toBe("soldout");
      await button("지금 조회").click();
      await waitLookup(2);
      assert.equal(calls[1].calls,2);
    } else {
      assert.equal((await read()).items[0].status,"soldout");
      await button("지점 선택").click();
      await page.getByLabel("운영 지점").selectOption("0056");
      await button("지점 적용").click();
      await page.getByLabel("신규 경품 자동 등록").check();
      await page.getByLabel("10분 자동 연동").check();
      await waitLookup(2);
      await expect.poll(async()=> (await read()).items[0]?.status).toBe("low");
      const board=await read();
      assert.equal(board.items[0].cgv.key,"0056:1:2");
      assert.equal(board.profiles[0].items[0].status,"soldout");
    }
    console.log("HTTP offline lookups passed, server run",run+1,calls.map(r=>r.calls));
  } finally {
    if(browser)await browser.close();
    if(proc.exitCode===null){const closed=once(proc,"exit");proc.kill();await closed;}
    await delay(500);
  }
}
