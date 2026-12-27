import type { GiftItem } from "./App";
import { GURO_FIELDS, validLink } from "./guro.mjs";

type Status = GiftItem["status"];
export const stockLabel = {
  available: "제공 중", depleting: "제공 중", low: "소진 임박", soldout: "재고 소진", ready: "준비 중",
};
export const choiceLabel = { ...stockLabel, available: "제공 중 (파랑)", depleting: "제공 중 (주황)" };

const descriptions = { auto: "재고 자동 연동", locked: "재고 수동 고정", partial: "재고 외 항목 수동 고정" };
type Mode = keyof typeof descriptions;

function SyncIcon({ mode }: { mode: Mode }) {
  return <svg className={"sync-icon " + mode} aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    {mode === "auto" && <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>}
    {mode === "partial" && <path d="M3 21l5-1L21 7l-4-4L4 16zM14 6l4 4M13 21h8"/>}
    {mode === "locked" && <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v2"/></>}
  </svg>;
}

export function InventoryGuide() {
  return <div className="inventory-guide">
    <span>왼쪽 손잡이를 끌어 순서를 바꾸세요.</span>
    {(Object.keys(descriptions) as Mode[]).map(mode =>
      <span key={mode}><SyncIcon mode={mode}/>{descriptions[mode]}</span>)}
    <span>아이콘을 누르면 연동 관리가 열립니다.</span>
  </div>;
}

export function StockPicker({ item, change }: { item: GiftItem; change: (status: Status) => void }) {
  const locks = item.cgv && validLink(item.cgv) ? item.cgv.locks : null;
  const mode = locks?.includes("status") ? "locked" : "auto";
  const other = locks?.filter(key => key !== "status").map(key => GURO_FIELDS[key]);
  const info = [descriptions[mode], other?.length ? "수동 고정 항목 · " + other.join(", ") : "", "연동 관리 열기"]
    .filter(Boolean).join("\n");
  return <div className="stock-cell">
    {locks && <button type="button" className="guro-tag" title={info}
      aria-label={item.movie + " " + item.gift + " " + info}
      onClick={() => document.getElementById("guro-panel")?.dispatchEvent(new CustomEvent("guro:expand", { detail: item.id }))}>
      {!!other?.length && <SyncIcon mode="partial"/>}
      <SyncIcon mode={mode}/>
    </button>}
    <div className="stock-picker">
      <select className={"status-select " + item.status} aria-label={item.movie + " 재고 현황"}
        value={item.status} onChange={e => change(e.target.value as Status)}>
        {(Object.keys(stockLabel) as Status[]).map(value =>
          (value !== "ready" || item.status === "ready") &&
          <option key={value} value={value} className={value} aria-label={choiceLabel[value]}>{stockLabel[value]}</option>)}
      </select>
    </div>
  </div>;
}
