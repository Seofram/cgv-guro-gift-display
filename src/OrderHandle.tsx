import { useEffect, useRef, type PointerEvent } from "react";

type Props = { id: string; name: string; move: (id: string, target: string) => void };

export function OrderHandle({ id, name, move }: Props) {
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);

  function begin(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !event.isPrimary || cancel.current) return;
    const button = event.currentTarget;
    const source = button.closest("tr")!;
    const table = source.closest("table")!;
    const pointer = event.pointerId;
    let target: HTMLTableRowElement | null = null;
    let x = event.clientX, y = event.clientY, frame = 0;
    let moved = false;

    function indicate() {
      const row = document.elementFromPoint(x, y)?.closest<HTMLTableRowElement>("tr[data-gift-id]");
      target?.classList.remove("drop-before", "drop-after");
      target = row && row !== source && table.contains(row) ? row : null;
      if (target) target.classList.add(target.rowIndex < source.rowIndex ? "drop-before" : "drop-after");
    }
    function scroll() {
      const step = y < 48 ? -12 : y > window.innerHeight - 48 ? 12 : 0;
      if (step && moved) {
        window.scrollBy(0, step);
        indicate();
      }
      frame = requestAnimationFrame(scroll);
    }
    function track(e: globalThis.PointerEvent) {
      if (e.pointerId !== pointer) return;
      if (!moved && Math.hypot(e.clientX - x, e.clientY - y) < 4) return;
      moved = true;
      x = e.clientX;
      y = e.clientY;
      indicate();
    }
    function stop() {
      cancelAnimationFrame(frame);
      target?.classList.remove("drop-before", "drop-after");
      source.classList.remove("drag-source");
      table.classList.remove("reordering");
      button.removeEventListener("pointermove", track);
      button.removeEventListener("pointerup", drop);
      button.removeEventListener("lostpointercapture", stop);
      button.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", stop);
      if (button.hasPointerCapture(pointer)) button.releasePointerCapture(pointer);
      cancel.current = null;
    }
    function drop(e: globalThis.PointerEvent) {
      if (e.pointerId !== pointer) return;
      track(e);
      stop();
      if (target?.dataset.giftId) move(id, target.dataset.giftId);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") stop();
    }

    cancel.current = stop;
    button.setPointerCapture(pointer);
    source.classList.add("drag-source");
    table.classList.add("reordering");
    button.addEventListener("pointermove", track);
    button.addEventListener("pointerup", drop);
    button.addEventListener("lostpointercapture", stop);
    button.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", stop);
    frame = requestAnimationFrame(scroll);
  }

  return <button className="order-handle" type="button" aria-label={name + " 순서 변경"}
    title="끌어서 이동 · 키보드 위아래 방향키로 이동" onPointerDown={begin}
    onKeyDown={e => {
      if (cancel.current || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      const rows = Array.from(e.currentTarget.closest("table")!.querySelectorAll<HTMLElement>("tr[data-gift-id]"));
      const index = rows.findIndex(row => row.dataset.giftId === id);
      const target = rows[index + (e.key === "ArrowUp" ? -1 : 1)];
      if (target?.dataset.giftId) {
        const button = e.currentTarget;
        move(id, target.dataset.giftId);
        requestAnimationFrame(() => {
          button.focus({ preventScroll: true });
          button.scrollIntoView({ block: "nearest" });
        });
      }
    }}>
    <svg width="18" height="24" viewBox="0 0 18 24" fill="currentColor" aria-hidden="true">
      {[5, 12, 19].map(y => <g key={y}><circle cx="5" cy={y} r="2"/><circle cx="13" cy={y} r="2"/></g>)}
    </svg>
  </button>;
}
