// 유사사업 검색(#cases). 검색 서버(의미 검색)를 부르고, 안 되면 biz.json 으로 사업명 키워드 검색.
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

// 답 문장: 건수와 최종예산 중앙값. items: [{final}]
function answerCases(items, total) {
  if (!items || !items.length) return "유사 사업이 없습니다. 다른 표현으로 검색해 주세요.";
  const v = items.map((x) => x.final).sort((a, b) => a - b), m = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return `유사 사업 ${(total || items.length).toLocaleString("ko-KR")}건. 최종 예산 중앙값 ${(typeof short === "function" ? short : (x) => Math.round(x / 1e8) + "억")(m)}원`;
}

if (typeof module !== "undefined") module.exports = { lexical, answerCases };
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

  const status = (text) => { $("p-status").hidden = !text; $("p-status").className = "no"; $("p-status").textContent = text; };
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
      server = (await timed(API + "/health", {}, 4000)).ok;
    } catch { server = false; }
  }

  function filter() {
    const p = params();
    return { upper: p.get("c_up") || "", type: "", pop: "", fld: p.get("c_fld") || "" };
  }
  async function run() {
    if (route() !== "cases") return;
    const p = params(), q = (p.get("c_q") || "").trim(), f = filter();
    $("p-q").value = q; $("p-fld").value = f.fld;
    const key = JSON.stringify([q, f]);
    if (key === lastKey) return;
    lastKey = key;
    $("p-examples").hidden = !!q;
    if (q.length < 2) { $("p-head").hidden = true; $("c-ans").textContent = q ? "두 글자 이상 입력해 주세요." : "사업 설명을 입력하세요. 예: 청년 월세 지원, 산불 감시 드론"; $("p-list").innerHTML = ""; return; }
    $("p-head").hidden = false; $("p-total").textContent = ""; $("c-ans").textContent = "조회 중…"; $("p-list").innerHTML = "";
    await loadBiz();
    let r = null;
    if (server) {
      try {
        const res = await timed(API + "/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q, filter: f, k: P_LIMIT }) }, 20000); // 첫 의미 검색은 모델을 올리느라 10초 넘게 걸린다(2026-11-29 11.3초)
        const j = await res.json();
        if (res.ok) r = j;
      } catch { /* 아래에서 사업명 검색으로 */ }
    }
    if (key !== lastKey) return; // 그사이 새 검색
    last = r || lexical(q, B, f);
    status(r ? "" : "사업명으로 검색한 결과입니다");
    draw();
  }
  function draw() {
    const C = B.cols, F = B.fields;
    $("c-ans").textContent = answerCases(last.items.map((it) => ({ final: C.fin[it.biz] })), last.total);
    const items = $("p-sort").value === "fin" ? [...last.items].sort((a, b) => C.fin[b.biz] - C.fin[a.biz]) : last.items;
    $("p-total").textContent = last.total ? `${last.total.toLocaleString()}건${last.total > items.length ? ` 중 ${items.length}건` : ""}` : "결과 없음";
    $("p-list").innerHTML = items.map((it) => {
      const i = it.biz, l = B.lafs[C.laf[i]];
      return `<li data-b="${i}" tabindex="0" title="상세 조회"><label class="pick" onclick="event.stopPropagation()"><input type="checkbox" value="${i}" aria-label="비교 선택"></label><div class="t">${esc(l[1])} ${esc(l[2])} · ${esc(B.names[C.name[i]])}</div>
        <div class="m">단위 ${esc(B.ubiz[C.ubiz[i]])} · ${esc(F[C.fld[i]][1])}</div>
        <div class="a" title="당초 ${won(C.bon[i])} / 최종 ${won(C.fin[i])}">당초 ${short(C.bon[i])} → 최종 ${short(C.fin[i])}</div>
        ${it.lines.map((t) => `<div class="l">${esc(t)}</div>`).join("")}</li>`;
    }).join("");
  }

  // 예시 질문 탭
  const tabs = Object.keys(EX);
  const showEx = (k) => {
    $("p-ex-tabs").innerHTML = tabs.map((t) => `<button type="button" role="tab" class="chip${t === k ? " on" : ""}" aria-selected="${t === k}" data-t="${t}">${t}</button>`).join("");
    $("p-ex-list").innerHTML = EX[k].map((q) => `<button type="button" data-q="${esc(q)}">${esc(q)}</button>`).join("");
  };
  $("p-ex-tabs").onclick = (e) => e.target.dataset.t && showEx(e.target.dataset.t);
  $("p-ex-list").onclick = (e) => e.target.dataset.q && setParams({ c_q: e.target.dataset.q });
  showEx(tabs[0]);
  $("p-form").onsubmit = (e) => { e.preventDefault(); setParams({ c_q: $("p-q").value.trim() }); };
  $("p-fld").onchange = () => setParams({ c_fld: $("p-fld").value });
  $("c-cmp").onclick = () => { const ids = [...$("p-list").querySelectorAll("input:checked")].map((x) => x.value).slice(0, 10);
    if (!ids.length) { $("c-msg").textContent = "비교할 사업을 선택하세요."; return; }
    location.hash = "#book?bk=search&b_sel=" + ids.join(","); };
  $("p-sort").onchange = () => last && draw();
  $("p-list").onclick = (e) => { const li = e.target.closest("li[data-b]"); if (li) openBiz(+li.dataset.b); };
  $("p-list").onkeydown = (e) => { const li = e.target.closest("li[data-b]"); if (li && e.key === "Enter") openBiz(+li.dataset.b); };
  $("p-csv").onclick = () => last && downloadCsv("사례검색.csv", [["광역", "자치단체", "세부사업", "단위사업", "분야", "당초(원)", "최종(원)", "찾은 항목", "산출근거"],
    ...last.items.map((it) => { const C = B.cols, i = it.biz, l = B.lafs[C.laf[i]];
      return [l[1], l[2], B.names[C.name[i]], B.ubiz[C.ubiz[i]], B.fields[C.fld[i]][1], C.bon[i], C.fin[i], it.why.join(", "), it.lines.join(" / ")]; })]);
  fetch("data/overview.json").then((r) => r.json()).then((o) => o.fields.forEach(([c, n]) => $("p-fld").add(new Option(n, c))));
  window.addEventListener("hashchange", run);
  health().then(run);
})();
