// 사례 검색 패널. 검색 서버(뜻 검색)를 부르고, 안 되면 biz.json 으로 사업명 낱말 검색.
// 로컬 확인: ?api=http://127.0.0.1:8790 를 주소 앞쪽(? 부분)에 붙이면 그 서버를 쓴다.
const P_POP = { lt5: [0, 5e4], "5to10": [5e4, 1e5], "10to50": [1e5, 5e5], ge50: [5e5, Infinity] };
const P_LIMIT = 200;

function lexical(q, B, f) {
  const words = q.trim().split(/\s+/).filter(Boolean);
  if (q.trim().length < 2) return { total: 0, items: [] };
  const hitName = new Uint8Array(B.names.length);
  B.names.forEach((n, i) => { if (words.every((w) => n.includes(w))) hitName[i] = 1; });
  const fld = f.fld ? B.fields.findIndex((x) => x[0] === f.fld) : -1;
  const pop = P_POP[f.pop];
  const C = B.cols, out = [];
  for (let i = 0; i < C.name.length; i++) {
    if (!hitName[C.name[i]] || (fld >= 0 && C.fld[i] !== fld)) continue;
    const l = B.lafs[C.laf[i]];
    if ((f.upper && l[1] !== f.upper) || (f.type && l[3] !== f.type) || (pop && !(l[4] >= pop[0] && l[4] < pop[1]))) continue;
    out.push(i);
  }
  out.sort((a, b) => C.fin[b] - C.fin[a]);
  return { total: out.length, items: out.slice(0, P_LIMIT).map((biz) => ({ biz, score: null, why: ["사업명"], lines: [] })) };
}

if (typeof module !== "undefined") module.exports = { lexical };
else (() => {
  const API = safeApi(new URLSearchParams(location.search).get("api"), "https://budget.tail792642.ts.net");
  const EX = {
    사회복지: ["청년 월세 지원", "경로당 냉난방비 지원", "출산 장려금"],
    공공질서및안전: ["산불 감시 드론", "어린이 통학로 안전"],
    농림해양수산: ["농산물 직거래 장터", "반려동물 중성화"],
    국토및지역개발: ["마을 공동체 활성화", "빈집 정비"],
    문화및관광: ["지역 축제 운영", "작은도서관 운영"],
    일반공공행정: ["공무원 역량 강화 교육", "민원실 환경 개선"],
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  let B = null, server = false, last = null, lastKey = "";

  const status = (ok, text) => { $("p-status").className = ok ? "ok" : "no"; $("p-status").textContent = text; };
  async function timed(url, opt, ms) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try { return await fetch(url, { ...opt, signal: c.signal }); } finally { clearTimeout(t); }
  }
  async function loadBiz() {
    if (!B) { $("p-total").textContent = "사업 목록 받는 중…"; B = await (await fetch("data/biz.json")).json(); window.BIZ = B; }
    return B;
  }
  async function health() {
    try {
      const h = await (await timed(API + "/health", {}, 4000)).json();
      server = true;
      status(true, `● 뜻 검색 연결됨 · 사업명 ${h.names.toLocaleString()}개${h.calc ? ` · 산출근거 ${h.calc.toLocaleString()}개` : " (산출근거 준비 중)"}`);
    } catch { server = false; status(false, "○ 뜻 검색 연결 안 됨 — 사업명에 낱말이 들어간 사업만 찾습니다"); }
  }

  function filter() {
    const p = params();
    return { upper: p.get("upper") || "", type: p.get("type") || "", pop: p.get("pop") || "", fld: p.get("fld") || "" };
  }
  async function run() {
    const p = params(), q = (p.get("q") || "").trim(), f = filter();
    $("p-q").value = q; $("p-fld").value = f.fld;
    const key = JSON.stringify([q, f]);
    if (key === lastKey) return;
    lastKey = key;
    $("p-examples").hidden = !!q;
    if (q.length < 2) { $("p-head").hidden = true; $("p-list").innerHTML = q ? "<li>두 글자 이상 써 주세요.</li>" : ""; return; }
    $("p-head").hidden = false; $("p-total").textContent = "찾는 중…"; $("p-list").innerHTML = "";
    await loadBiz();
    let r = null;
    if (server) {
      try {
        const res = await timed(API + "/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q, filter: f, k: P_LIMIT }) }, 5000);
        const j = await res.json();
        if (res.ok) r = j; else status(false, `○ ${j.error || "검색 서버 오류"} — 낱말 검색 결과를 보여 줍니다`);
      } catch { status(false, "○ 뜻 검색 응답 없음 — 사업명 낱말 검색 결과를 보여 줍니다"); }
    }
    if (key !== lastKey) return; // 그사이 새 검색
    last = r || lexical(q, B, f);
    draw();
  }
  function draw() {
    const C = B.cols, F = B.fields;
    const items = $("p-sort").value === "fin" ? [...last.items].sort((a, b) => C.fin[b.biz] - C.fin[a.biz]) : last.items;
    $("p-total").textContent = last.total ? `${last.total.toLocaleString()}건${last.total > items.length ? ` 중 ${items.length}건` : ""}` : "결과 없음";
    $("p-list").innerHTML = items.map((it) => {
      const i = it.biz, l = B.lafs[C.laf[i]];
      return `<li data-b="${i}" tabindex="0" title="눌러서 상세 보기"><div class="t">${esc(l[1])} ${esc(l[2])} · ${esc(B.names[C.name[i]])}</div>
        <div class="m">단위 ${esc(B.ubiz[C.ubiz[i]])} · ${esc(F[C.fld[i]][1])}</div>
        <div class="a" title="당초 ${won(C.bon[i])} / 최종 ${won(C.fin[i])}">당초 ${short(C.bon[i])} → 최종 ${short(C.fin[i])}</div>
        <div>${it.why.map((w) => `<span class="w">${esc(w)}에서 찾음</span>`).join("")}</div>
        ${it.lines.map((t) => `<div class="l">${esc(t)}</div>`).join("")}</li>`;
    }).join("");
  }

  // 예시 질문 탭
  const tabs = Object.keys(EX);
  const showEx = (k) => {
    $("p-ex-tabs").innerHTML = tabs.map((t) => `<button type="button" role="tab" class="chip${t === k ? " on" : ""}" aria-selected="${t === k}" data-t="${t}">${t}</button>`).join("");
    $("p-ex-list").innerHTML = EX[k].map((q) => `<button type="button" data-q="${esc(q)}">${esc(q)} 사례</button>`).join("");
  };
  $("p-ex-tabs").onclick = (e) => e.target.dataset.t && showEx(e.target.dataset.t);
  $("p-ex-list").onclick = (e) => e.target.dataset.q && setParams({ q: e.target.dataset.q });
  showEx(tabs[0]);
  $("p-form").onsubmit = (e) => { e.preventDefault(); setParams({ q: $("p-q").value.trim() }); };
  $("p-fld").onchange = () => setParams({ fld: $("p-fld").value });
  $("p-sort").onchange = () => last && draw();
  $("p-list").onclick = (e) => { const li = e.target.closest("li[data-b]"); if (li) openBiz(+li.dataset.b); };
  $("p-list").onkeydown = (e) => { const li = e.target.closest("li[data-b]"); if (li && e.key === "Enter") openBiz(+li.dataset.b); };
  $("p-csv").onclick = () => last && downloadCsv("사례검색.csv", [["광역", "자치단체", "세부사업", "단위사업", "분야", "당초(원)", "최종(원)", "찾은 곳", "산출근거"],
    ...last.items.map((it) => { const C = B.cols, i = it.biz, l = B.lafs[C.laf[i]];
      return [l[1], l[2], B.names[C.name[i]], B.ubiz[C.ubiz[i]], B.fields[C.fld[i]][1], C.bon[i], C.fin[i], it.why.join("·"), it.lines.join(" / ")]; })]);
  $("p-toggle").onclick = () => {
    const closed = $("layout").classList.toggle("closed");
    $("p-toggle").textContent = closed ? "사례 검색 열기" : "사례 검색 접기";
    $("p-toggle").setAttribute("aria-expanded", String(!closed));
  };
  fetch("data/overview.json").then((r) => r.json()).then((o) => o.fields.forEach(([c, n]) => $("p-fld").add(new Option(n, c))));
  window.addEventListener("hashchange", run);
  health().then(run);
})();
