import { choiceLabel as label } from "./Stock";
import { useCallback, useEffect, useRef, useState } from "react";
import "./guro.css";
import { SitePicker } from "./SitePicker";
import { activeSite, profileId } from "./sites.mjs";
import type { AppData, GiftItem, Site } from "./App";
import { applyGuroSync, needsReview } from "./guro-sync.mjs";
import { localDateString, nextUpdatedAt } from "./schedule.mjs";
import { DATA_LIMITS, validateAppData } from "./data-validation.mjs";
import {
  GURO_FIELDS, linkGift, releaseField, scheduleDue, validLink, validSource,
} from "./guro.mjs";

type Field = keyof typeof GURO_FIELDS;
type Source = { key: string; latest: Pick<GiftItem, Field> };
export type Link = Source & { locks: Field[] };
type Result = { rows: Source[]; skipped: number; calls: number };
type Props = { data: AppData; edit: (update: (current: AppData) => AppData) => void; blocked: boolean; archivedIds: Set<string>; inArchive: boolean };
// Preserve existing pauses (including 403/429) until a successful manual retry.
const STOP = "cgv-webview-stop-v1";
function read(key: string) {
  try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; }
}
function write(key: string, value: number) {
  try { localStorage.setItem(key, String(value)); } catch { /* local timer remains active */ }
}

async function requestCatalog(site: Site, progress: (message: string) => void): Promise<Result> {
  const id = crypto.randomUUID().replaceAll("-", "");
  const deadline = Date.now() + 380000;
  for (let first = true; Date.now() < deadline; first = false) {
    const response = await fetch("/catalog", {
      method: first ? "POST" : "GET",
      headers: { "X-CGV-Lookup": id, ...(first && { "Content-Type": "application/json" }) },
      body: first ? JSON.stringify({ siteNo: site.siteNo, name: site.name }) : undefined,
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12000),
    });
    if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("controller");
    const message = await response.json();
    if (message.kind === "error") throw new CatalogError(message.reason, message.stage);
    if (!response.ok) throw new Error("controller");
    if (message.kind === "progress") {
      progress(message.total ? "재고 조회 중 · " + message.done + " / " + message.total : "목록 조회 중…");
      await new Promise(resolve => window.setTimeout(resolve, 750));
      continue;
    }
    const { rows, skipped, calls } = message;
    if (message.kind !== "result" || !Array.isArray(rows) || !rows.length ||
        !rows.every(row => validSource(row) && row.key.startsWith(site.siteNo + ":")) || rows.length > 150 ||
        new Set(rows.map(r => r.key)).size !== rows.length ||
        !Number.isInteger(skipped) || !Number.isInteger(calls)) throw new Error("schema");
    return { rows, skipped, calls };
  }
  throw new Error("timeout");
}

class CatalogError extends Error {
  readonly step: string;
  constructor(reason: string, stage?: string) {
    super(reason);
    const steps = new Map([["startup", "조회 준비"], ["ListForPage", "행사 목록"],
      ["ProdList", "상품 정보"], ["TgtsiteList", "지점 재고"]]);
    this.step = stage && steps.has(stage) ? steps.get(stage) + " · " : "";
  }
}

const errors: Record<string, string> = {
  worker: "조회 모듈을 실행할 수 없습니다. scripts 폴더를 포함해 새 ZIP을 모두 풀고 다시 실행하세요.",
  webview: "이전 서버가 실행 중입니다. 관리 창을 닫고 새 폴더의 start-local.bat을 실행하세요.",
  tls: "CGV 보안 연결에 실패했습니다. PC 시각과 인증서 설정을 확인하세요.",
  controller: "조회 서버에 연결할 수 없습니다. 새 버전의 start-local.bat을 실행하세요.",
  stale: "저장된 지점이나 서버가 변경되었습니다. 지점을 확인한 뒤 다시 조회하세요.",
  network: "CGV 서버에 연결할 수 없습니다. 인터넷 연결을 확인하세요.",
  empty: "선택한 지점의 행사 목록이 비어 있습니다.",
  missing: "선택한 지점의 재고를 확인할 수 없습니다.",
  schema: "응답이 불완전하거나 예상한 형식과 다릅니다.",
  busy: "다른 관리 창에서 조회 중입니다.",
  timeout: "응답 시간이 초과되었습니다.",
  limit: "한 번에 조회할 수 있는 상품 수를 초과했습니다.",
  "http-403": "CGV에서 접근을 거절했습니다 (403).",
  "http-429": "CGV 요청 한도에 도달했습니다 (429).",
};

export function GuroSync(props: Props) {
  const { data, blocked, edit, archivedIds, inArchive } = props;
  const site = activeSite(data);
  const scope = profileId(data);
  const LAST = "guro-sync-attempt-v1" + (scope === "0010" ? "" : ":" + scope);
  const SUCCESS = "guro-sync-success-v1" + (scope === "0010" ? "" : ":" + scope);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const ref = useRef(props);
  ref.current = props;
  const panel = useRef<HTMLElement>(null);
  const running = useRef(false);
  const last = useRef(read(LAST));
  const [paused, setPaused] = useState(!!read(STOP));
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<Result & { added: number; full: boolean }>();
  const [lastSuccess, setLastSuccess] = useState(() => read(SUCCESS));
  const lastText = lastSuccess ? new Date(lastSuccess).toLocaleString("ko-KR", { hour12: false }) : "";
  useEffect(() => {
    function onOtherWindow(event: StorageEvent) {
      if (event.key === STOP) setPaused(!!read(STOP));
      if (event.key === SUCCESS) {
        setLastSuccess(read(SUCCESS));
        setSnapshot(undefined);
        setError("");
      }
    }
    window.addEventListener("storage", onOtherWindow);
    return () => window.removeEventListener("storage", onOtherWindow);
  }, []);
  const [selection, setSelection] = useState<Record<string, string>>({});
  const here = !!site;
  const auto = data.guroAuto === true;
  const autoRegister = data.guroAutoRegister === true;
  const allLinked = data.items.filter(i => validLink(i.cgv));
  const linked = allLinked.filter(i => archivedIds.has(i.id) === inArchive);
  const manual = data.items.filter(i => !i.cgv && !archivedIds.has(i.id));
  const keys = new Set(allLinked.map(i => i.cgv!.key));
  const pending = (snapshot?.rows ?? []).filter(r => !keys.has(r.key) && !data.guroIgnored?.includes(r.key));
  const unavailable = snapshot ? allLinked.filter(i => !archivedIds.has(i.id) &&
    i.endDate >= localDateString() && !snapshot.rows.some(r => r.key === i.cgv!.key)).length : 0;
  const inhibited = !here || blocked || !!progress;

  useEffect(() => {
    const el = panel.current!;
    const expand = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      setSelectedId(id);
      setOpen(true);
      requestAnimationFrame(() => {
        document.getElementById("guro-linked-" + id)?.scrollIntoView({ block: "center" });
      });
    };
    el.addEventListener("guro:expand", expand);
    return () => el.removeEventListener("guro:expand", expand);
  }, []);

  const sync = useCallback(async (manualRequest: boolean) => {
    if (running.current) return;
    const job = async () => {
      const current = ref.current;
      const requested = activeSite(current.data);
      if (!mounted.current || current.blocked || !requested) return;
      if (!manualRequest && (!current.data.guroAuto || read(STOP) ||
          !scheduleDue(Date.now(), Math.max(last.current, read(LAST))))) return;
      running.current = true;
      last.current = Date.now();
      write(LAST, last.current);
      setProgress("연결 중…");
      setError("");
      try {
        const result = await requestCatalog(requested, setProgress);
        const latest = ref.current;
        const selected = activeSite(latest.data);
        if (!mounted.current || selected?.siteNo !== requested.siteNo || selected.name !== requested.name ||
            (!manualRequest && !latest.data.guroAuto)) return;
        if (latest.blocked || document.activeElement?.closest(".date-range")) {
          setError("수정 중이라 반영을 보류했습니다. 저장 후 다시 조회하세요.");
          return;
        }
        const { data: merged, added, full } = applyGuroSync(latest.data, result.rows);
        if (validateAppData(merged)) throw new Error("schema");
        let applied = false;
        latest.edit(current => {
          applied = current === latest.data;
          return applied ? merged : current;
        });
        if (!applied) return;
        const at = Date.now();
        write(SUCCESS, at);
        setLastSuccess(at);
        setSnapshot({ ...result, added, full });
        setPaused(false);
        write(STOP, 0);
        if (manualRequest) setOpen(true);
      } catch (e) {
        setSnapshot(undefined);
        const reason = e instanceof TypeError ? "controller" :
          (e as Error).name === "TimeoutError" ? "timeout" : (e as Error).message;
        if (["worker", "webview", "http-403", "http-429"].includes(reason)) {
          write(STOP, 1);
          setPaused(true);
        }
        const prefix = e instanceof CatalogError ? e.step : "";
        const description = Object.hasOwn(errors, reason) ? errors[reason] :
          /^http-\d{3}$/.test(reason) ? "CGV 응답 오류 (HTTP " + reason.slice(5) + ")." : "CGV 조회에 실패했습니다.";
        setError(prefix + description + " 기존 값은 유지됩니다.");
      } finally {
        setProgress("");
        running.current = false;
      }
    };
    if (navigator.locks) {
      await navigator.locks.request("guro-sync", { ifAvailable: true }, async lock => {
        if (lock) await job();
        else if (manualRequest) setError(errors.busy);
      });
    } else await job();
  }, []);

  useEffect(() => {
    if (!auto || paused || !here || blocked) return;
    const tick = () => void sync(false);
    const first = window.setTimeout(tick, 350);
    const timer = window.setInterval(tick, 5000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [auto, paused, here, blocked, sync]);

  const change = (patch: Partial<AppData>) => {
    const next = { ...data, ...patch, updatedAt: nextUpdatedAt(data.updatedAt) };
    const problem = validateAppData(next);
    if (problem) return setError(problem);
    edit(current => current === data ? next : current);
  };
  const accept = (row: Source) => {
    if (inhibited || keys.has(row.key)) return;
    const id = manual.find(i => i.id === selection[row.key])?.id;

    change({ items: id ? data.items.map(i => i.id === id ? linkGift(row, i) : i) :
      [...data.items, linkGift(row)] });
  };
  const update = (item: GiftItem, next: GiftItem) => change({
    items: data.items.map(i => i.id === item.id ? next : i),
  });
  const ignoredWith = (key: string) => [...new Set([...(data.guroIgnored ?? []), key])].slice(-2000);
  const ignore = (key: string) => change({ guroIgnored: ignoredWith(key) });

  return <section id="guro-panel" className="panel guro" ref={panel} aria-label="CGV 경품 연동">
    <div className="guro-bar">
      <div className="guro-info">
        <h3><i className={error || paused || !here ? "warn" : auto ? "on" : ""}/>CGV {site?.name ?? "경품 연동"}
          <small>연동 {allLinked.length}건</small>
          {!!snapshot?.added && <b>자동 등록 {snapshot.added}건</b>}
          {!!pending.length && <b>검토 대기 {pending.length}건</b>}
        </h3>
        <p role="status">{!here ? (allLinked.length ? "전시 지점과 연결된 경품의 지점이 달라 연동 경품을 숨겼습니다. 지점 선택에서 확인하세요." :
          "지점 선택에서 운영 지점을 지정하면 조회할 수 있습니다.") :
          progress || (lastText ? "최근 조회 " + lastText + (snapshot ? " · " + snapshot.rows.length + "건" : "") :
          auto ? "관리 창이 열려 있을 때 10분마다 조회합니다." : "지금 조회를 눌러 경품을 확인하세요.")}</p>
      </div>
      <div className="guro-actions">
        <SitePicker data={data} disabled={blocked || !!progress}
          apply={next => edit(current => current === data ? next : current)} />
        <label><input type="checkbox" checked={auto} disabled={blocked || (!here && !auto)}
          onChange={() => {
            if (!auto && !snapshot && !paused) { last.current = 0; write(LAST, 0); }
            change({ guroAuto: !auto });
          }}/>10분 자동 연동</label>
        <label title="지금 조회와 10분 자동 연동 모두에 적용됩니다.">
          <input type="checkbox" checked={autoRegister} disabled={blocked || !!progress || (!here && !autoRegister)}
            onChange={() => change({ guroAutoRegister: !autoRegister })}/>신규 경품 자동 등록
        </label>
        <button className="guro-primary" disabled={inhibited} onClick={() => void sync(true)}>
          {progress ? "조회 중…" : "지금 조회"}</button>
        <button aria-expanded={open} onClick={() => { setSelectedId(undefined); setOpen(!open); }}>{open ? "접기" : "연동 관리"}</button>
      </div>
    </div>
    {snapshot?.full && pending.length > 0 && <p className="guro-warning" role="alert">
      저장 한도 때문에 자동 등록하지 못한 경품이 있습니다. 보관함을 포함해 최대 500개까지 저장할 수 있습니다.
    </p>}
    {(error || paused) && <p className="guro-warning" role="alert">{error} {paused && "자동 조회 일시 중지 · 지금 조회로 재시도하세요."}</p>}
    {!!(snapshot?.skipped || unavailable) && <p className="guro-warning">
      조회 보류 {snapshot?.skipped}건 · 최신 목록에서 확인되지 않은 연결 {unavailable}건은 직전 값을 유지합니다.</p>}
    {open && <div className="guro-body">
      <p>{autoRegister
        ? "다음 조회부터 신규 경품을 자동 등록합니다. 기간이 지났거나 직접 등록한 경품과 겹치면 검토 대기로 남깁니다."
        : "신규 경품은 등록하거나 기존 항목에 연결해야 반영됩니다."}
        {" "}연동 항목은 아래에서 선택한 {inArchive ? "보관함" : "관리 목록"} 기준입니다.</p>
      {pending.map(r => <div key={r.key} className="guro-row">
        <div><strong>{r.latest.movie} · {r.latest.gift}</strong>
          <p>{r.latest.startDate} ~ {r.latest.endDate} · {label[r.latest.status]} · {r.latest.format.trim() || "전체"}</p>
          {autoRegister && r.latest.endDate < localDateString() && <p className="review-hint">이미 종료된 행사입니다.</p>}
          {needsReview(manual, r.latest) && <p className="review-hint">기존 경품과 겹칩니다. 연결 대상을 확인하세요.</p>}</div>
        <div className="guro-actions">
          <select value={manual.some(i => i.id === selection[r.key]) ? selection[r.key] : ""} aria-label={r.latest.movie + " 연결 대상"}
            onChange={e => setSelection({ ...selection, [r.key]: e.target.value })}>
            <option value="">새 항목으로 등록</option>
            {manual.map(i => <option key={i.id} value={i.id}>{i.movie} · {i.gift}</option>)}
          </select>
          <button className="guro-primary" disabled={inhibited || (!manual.some(i => i.id === selection[r.key]) &&
            data.items.length >= DATA_LIMITS.items)}
            onClick={() => accept(r)}>{manual.some(i => i.id === selection[r.key]) ? "연결" : "등록"}</button>
          <button disabled={inhibited} onClick={() => ignore(r.key)}>제외</button>
        </div>
      </div>)}
      {linked.map(i => <div key={i.id} id={"guro-linked-" + i.id}
        className={"guro-row" + (selectedId === i.id ? " guro-selected" : "")}>
        <div><strong>{i.movie} · {i.gift}</strong>
          <p>CGV {label[i.cgv!.latest.status]} · {i.cgv!.locks.includes("status") ? "재고 수동 고정" : "재고 자동 연동"}
            {i.cgv!.locks.some(k => k !== "status") &&
              " · 추가 고정 항목 " + i.cgv!.locks.filter(k => k !== "status").map(k => GURO_FIELDS[k]).join(", ")}</p></div>
        <div className="guro-actions">
          {!i.cgv!.locks.includes("status") && <button disabled={inhibited} onClick={() =>
            update(i, { ...i, cgv: { ...i.cgv!, locks: [...i.cgv!.locks, "status"] } })}>현재 재고 고정</button>}
          {i.cgv!.locks.map(k => <button key={k} disabled={inhibited}
            title={"최근 원본 · " + (k === "status" ? label[i.cgv!.latest.status] : k === "format" ? i.cgv!.latest.format.trim() || "전체" : i.cgv!.latest[k])}
            onClick={() => update(i, releaseField(i, k))}>{GURO_FIELDS[k]} 자동 복귀</button>)}
          <button disabled={blocked || !!progress} onClick={() => {
            const { cgv, ...local } = i;
            change({ items: data.items.map(row => row.id === i.id ? local : row),
              guroIgnored: ignoredWith(cgv!.key) });
          }}>연결 해제</button>
        </div>
      </div>)}
      {!linked.length && !pending.length && <p>{snapshot ? "검토할 새 경품이 없습니다." : "지금 조회를 눌러 선택한 지점의 경품을 확인하세요."}</p>}
      {!!data.guroIgnored?.length && <div className="guro-actions">
        <button disabled={inhibited} onClick={() => change({ guroIgnored: [] })}>제외한 {data.guroIgnored.length}건 다시 보기</button>
        {autoRegister && <p>제외를 해제하면 다음 조회부터 자동 등록 대상에 포함됩니다.</p>}
      </div>}
    </div>}
  </section>;
}
