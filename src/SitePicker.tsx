import { useState } from "react";
import type { AppData, Site } from "./App";
import { siteName, validSite, GURO } from "../extension/site.js";
import { directory } from "./site-directory.mjs";
import { activeSite, matchesLocation, profileId, siteCode, switchSite } from "./sites.mjs";
import { validateAppData } from "./data-validation.mjs";

type Props = { data: AppData; disabled: boolean; apply: (next: AppData) => void };

export function SitePicker({ data, disabled, apply }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [custom, setCustom] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const toggle = <button type="button" aria-expanded={open} onClick={() => {
      setOpen(!open); setError(""); setSelected(""); setQuery(""); setCustom(false);
    }}>{open ? "선택 닫기" : "지점 선택"}</button>;
  if (!open) return toggle;
  const site = activeSite(data);
  const current = profileId(data);
  const boards = Array.isArray(data.profiles) ? data.profiles.filter(b =>
    b && Array.isArray(b.items) && typeof b.settings?.location === "string" && (!b.site || validSite(b.site))) : [];
  const known = new Map(directory.map(s => [s.siteNo, s]));
  for (const board of boards) if (board.site) known.set(board.site.siteNo, board.site);
  if (data.site && validSite(data.site)) known.set(data.site.siteNo, data.site);
  const search = siteName(query);
  const results = [...known.values()].filter(s =>
    siteName(s.name).includes(search) || matchesLocation(query, s) || s.siteNo.includes(search));
  const id = custom ? siteCode(code) : selected;
  const saved = boards.find(b => profileId(b) === id);
  const target = custom ? { siteNo: id, name: name.trim() } : known.get(id);
  const local = id === "local" && !!saved;
  const adopt = !saved && current === "local" && target && matchesLocation(data.settings.location, target);
  const conflict = custom && [...known.values()].some(s =>
    s.siteNo !== id && siteName(s.name) === siteName(name));
  const valid = local || (target && validSite(target) && !conflict &&
    (!saved?.site || saved.site.name === target.name));
  const same = id === current && !!site && site.name === target?.name;
  const submit = () => {
    if (disabled || !valid || same) return;
    const next = switchSite(data, local ? null : target);
    const issue = validateAppData(next);
    if (issue) return setError(issue);
    apply(next);
    setOpen(false);
  };
  return <div className="site-picker">
    {toggle}
    <div className="site-menu">
      <strong>운영 지점 선택{site && " · 현재 " + site.name + " (" + site.siteNo + ")"}</strong>
      <p>전시 화면도 함께 바뀝니다. 이전 지점의 경품, 공지, 연동 설정은 이 PC에 남습니다.</p>
      <div className="guro-actions">
        {custom ? <>
          <input aria-label="CGV 지점 코드 또는 주소" placeholder="4자리 코드 또는 영화관 상세 주소"
            value={code} onChange={e => setCode(e.target.value)} />
          <input aria-label="CGV 공식 지점명" placeholder="CGV에 표시되는 지점명" maxLength={80}
            value={name} onChange={e => setName(e.target.value)} />
        </> : <>
          <input type="search" aria-label="지점 검색" placeholder="지점명 또는 코드 검색"
            value={query} onChange={e => { setQuery(e.target.value); setSelected(""); }} />
          <select aria-label="운영 지점" value={selected} onChange={e => setSelected(e.target.value)}>
            <option value="">{results.length ? "지점을 선택하세요" : "검색 결과 없음"}</option>
            {boards.length > 0 && !search && <optgroup label="저장된 지점">
              {boards.map(b => <option key={profileId(b)} value={profileId(b)}>
                {b.site?.name ?? (profileId(b) === GURO.siteNo ? GURO.name : b.settings.location || "기존 수동 목록")} · {b.items.length}건
              </option>)}
            </optgroup>}
            <optgroup label="CGV 지점">
              {results.filter(s => search || !boards.some(b => profileId(b) === s.siteNo)).map(s =>
                <option key={s.siteNo} value={s.siteNo}>{s.name} · {s.siteNo}</option>)}
            </optgroup>
          </select>
        </>}
        <button type="button" className="guro-primary" disabled={disabled || !valid || same} onClick={submit}>지점 적용</button>
        <button type="button" onClick={() => { setCustom(!custom); setError(""); }}>{custom ? "목록에서 선택" : "직접 입력"}</button>
      </div>
      {custom && <p>CGV 찾기에서 영화관 상세 주소를 복사하세요. 예시 https://cgv.co.kr/cnm/bzplcCgv/0056001</p>}
      {custom && code && name && !valid && <p role="alert">코드와 공식 지점명을 확인하세요. 이미 저장한 지점은 목록에서 선택하세요.</p>}
      {valid && <p>{same ? "현재 운영 중인 지점입니다." :
        custom && site && id === current ? "현재 지점의 이름만 변경합니다. 경품과 공지 내용은 유지됩니다." :
        saved ? "저장된 목록을 불러옵니다. 경품 " + saved.items.length + "건" :
        adopt || id === current ? "현재 목록을 유지합니다." : "빈 목록으로 시작합니다. 자동 연동과 신규 등록은 꺼져 있습니다."}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  </div>;
}
