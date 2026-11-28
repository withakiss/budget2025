// 벤치마킹 탭(#bench) · 단가 비교 탭(#unit) · 사업 상세 창 · CSV 내려받기
// 벤치마킹은 overview.json 으로 브라우저에서 계산, 상세·단가는 검색 서버 /api 를 부른다.

function csvText(rows) {
  const cell = (v) => {
    let s = v == null ? "" : String(v);
    if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // 엑셀 수식으로 읽히지 않게
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

// 주소의 ?api=·?api2= 는 이 컴퓨터(로컬 확인용)만 허용. 다른 서버로 바꿔 가짜 자료·스크립트를 끼워 넣지 못하게.
function safeApi(v, dflt) {
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(v || "") ? v : dflt;
}

// D = overview.json. opt = {crit: ['type','pop','size','fi'], tol: 0.3, fld: '080' | '', peers: [코드...]}
function benchmark(D, baseCode, opt = {}) {
  const fi = opt.fld ? D.fields.findIndex((f) => f[0] === opt.fld) : -1;
  const val = new Map(), size = new Map();
  for (const [li, , f, , fin] of D.cells) {
    size.set(li, (size.get(li) || 0) + fin);
    if (fi < 0 || f === fi) val.set(li, (val.get(li) || 0) + fin);
  }
  const L = D.lafs.map(([code, upper, name, type, pop, fis], i) => ({ code, upper, name, type, pop, fi: fis, size: size.get(i) || 0, val: val.get(i) || 0 }));
  const base = L.find((l) => l.code === baseCode);
  if (!base) return null;
  let peers, rule, tol = opt.tol || 0.3;
  if (opt.peers && opt.peers.length) {
    peers = L.filter((l) => opt.peers.includes(l.code) && l.code !== base.code); rule = "직접 지정";
  } else {
    const want = opt.crit && opt.crit.length ? opt.crit : ["type", "pop"];
    const skipped = want.filter((k) => k !== "type" && base[k] == null); // 기준 단체 값이 없으면 그 기준은 뺌
    const crit = want.filter((k) => !skipped.includes(k));
    const near = (k, l, t) => base[k] != null && l[k] != null && Math.abs(l[k] - base[k]) <= base[k] * t + 1e-9;
    for (const t of [tol, Math.min(1, tol + 0.2)]) {
      tol = t;
      peers = L.filter((l) => l.code !== base.code && (!crit.includes("type") || l.type === base.type) && ["pop", "size", "fi"].every((k) => !crit.includes(k) || near(k, l, t)));
      if (peers.length >= 3) break;
    }
    const nm = (k) => ({ type: "같은 유형", pop: "인구", size: "재정규모", fi: "재정자립도" })[k];
    rule = `${crit.map(nm).join("·") || "전체"} ±${Math.round(tol * 100)}%` + (skipped.length ? ` (기준 단체에 ${skipped.map(nm).join("·")} 값이 없어 그 기준은 뺌)` : "");
  }
  const rows = [base, ...peers].map((l) => ({ ...l, isBase: l === base, pc: l.pop ? Math.round(l.val / l.pop) : null }));
  const xs = rows.filter((r) => !r.isBase && r.pc != null).map((r) => r.pc).sort((a, b) => a - b);
  const at = (p) => xs[Math.min(xs.length - 1, Math.round(p * (xs.length - 1)))];
  const stats = xs.length ? { n: xs.length, min: xs[0], q1: at(0.25), median: at(0.5), q3: at(0.75), max: xs[xs.length - 1] } : null;
  rows.sort((a, b) => (b.pc ?? -1) - (a.pc ?? -1));
  rows.forEach((r, k) => { r.rank = k + 1; r.above = !!(stats && r.pc != null && r.pc > stats.q3); });
  return { base, rows, stats, rule, tol };
}

if (typeof module !== "undefined") module.exports = { benchmark, csvText, safeApi };
else (() => {
  const API = safeApi(new URLSearchParams(location.search).get("api2"), "https://budget.tail792642.ts.net");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fmt = (v) => (v == null || isNaN(Number(v)) ? "-" : Number(v).toLocaleString("ko-KR"));
  const N = (v) => (v == null || isNaN(Number(v)) ? null : Number(v)); // 서버 숫자는 숫자로만 쓴다
  let D = null, excluded = new Set(), added = [];

  window.downloadCsv = (name, rows) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csvText(rows)], { type: "text/csv;charset=utf-8" }));
    a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  async function api(path) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 8000);
    try { const r = await fetch(API + path, { signal: c.signal }); const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.error || `HTTP ${r.status}`); e.server = true; throw e; } return j; }
    finally { clearTimeout(t); }
  }

  // ── 사업 상세 창 ──
  window.openBiz = async (id) => {
    const dlg = $("biz-dlg"), box = $("biz-body");
    box.innerHTML = "불러오는 중…"; dlg.showModal();
    try {
      const d = await api(`/api/business?id=${id}`);
      const tbl = (head, rows) => `<table><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>${rows.join("") || `<tr>${head.map(() => "<td>-</td>").join("")}</tr>`}</table>`;
      box.innerHTML = `<h2>${esc(d.upper)} ${esc(d.government)} · ${esc(d.business)}</h2>
        <div class="m">${esc(d.field)} › ${esc(d.sector)} › ${esc(d.policy_business)} › ${esc(d.unit_business)}</div>
        <p class="a">당초 <b title="${won(N(d.original))}">${short(N(d.original))}</b> → 최종 <b title="${won(N(d.final))}">${short(N(d.final))}</b></p>
        <h3>차수별 (본예산은 금액, 그 밖은 증감액)</h3>${tbl(["차수", "확정일", "금액"], d.versions.map((v) => `<tr><td>${esc(v.version_name)}</td><td>${esc(v.confirmed ?? "-")}</td><td class="num" title="${won(N(v.amount))}">${short(N(v.amount))}</td></tr>`))}
        <h3>통계목</h3>${tbl(["통계목", "당초", "최종"], d.by_stat_item.map((s) => `<tr><td>${esc(s.stat_item_code)} ${esc(s.stat_item)}</td><td class="num">${short(N(s.original))}</td><td class="num">${short(N(s.final))}</td></tr>`))}
        <h3>재원</h3>${tbl(["재원", "당초", "최종"], d.by_fund.map((s) => `<tr><td>${esc(s.fund)}</td><td class="num">${short(N(s.original))}</td><td class="num">${short(N(s.final))}</td></tr>`))}
        <h3>산출근거 (본예산)</h3><pre class="calc">${esc(d.calculation_basis_original.join("\n") || "-")}</pre>
        <p class="m">결산(집행액)은 원천에 없어 보여 주지 않습니다.</p>
        <button type="button" class="chip" id="biz-similar">이 사업, 다른 곳은?</button>`;
      $("biz-similar").onclick = () => { dlg.close(); setParams({ q: d.business }); };
    } catch (e) {
      if (e.server) { box.innerHTML = `<p>${esc(e.message)}</p>`; return; }
      const B = window.BIZ, C = B && B.cols;
      box.innerHTML = C ? `<h2>${esc(B.names[C.name[id]])}</h2><p>당초 ${short(C.bon[id])} → 최종 ${short(C.fin[id])}</p><p class="m">검색 서버에 연결되지 않아 상세(차수·통계목·산출근거)를 보여 줄 수 없습니다.</p>`
        : "검색 서버에 연결되지 않아 상세를 보여 줄 수 없습니다.";
    }
  };

  // ── 벤치마킹 탭 ──
  function benchState() {
    const p = params();
    return { base: p.get("base") || "", crit: (p.get("crit") || "type,pop").split(",").filter(Boolean), tol: +(p.get("tol") || 0.3), fld: p.get("bfld") || "" };
  }
  function renderBench() {
    if (route() !== "bench" || !D) return;
    const s = benchState();
    if (!s.base) s.base = D.lafs.find((l) => l[2] === "곡성군")?.[0] || D.lafs[0][0];
    $("b-base").value = s.base; $("b-fld").value = s.fld; $("b-tol").value = String(s.tol);
    document.querySelectorAll("#b-crit input").forEach((c) => (c.checked = s.crit.includes(c.value)));
    if (!D.lafs.some((l) => l[0] === s.base)) s.base = D.lafs.find((l) => l[2] === "곡성군")?.[0] || D.lafs[0][0];
    if (s.fld && !D.fields.some((f) => f[0] === s.fld)) s.fld = "";
    $("b-base").value = s.base; $("b-fld").value = s.fld; // 바로잡은 값을 선택 상자에도
    let r = benchmark(D, s.base, { crit: s.crit, tol: s.tol, fld: s.fld });
    if (excluded.size || added.length) {
      const codes = r.rows.filter((x) => !x.isBase && !excluded.has(x.code)).map((x) => x.code).concat(added);
      r = codes.length ? benchmark(D, s.base, { peers: codes, fld: s.fld }) : { ...benchmark(D, s.base, { peers: ["-"], fld: s.fld }) };
      r.rule = (codes.length ? "직접 지정" : "비교 단체 없음") + " (조정함)";
    }
    const st = r.stats, fname = s.fld ? D.fields.find((f) => f[0] === s.fld)[1] : "전체";
    $("b-rule").textContent = `비교 기준: ${r.rule} · 비교 단체 ${r.rows.length - 1}곳 · 범위: ${fname}`;
    $("b-stats").innerHTML = st ? `1인당 최종 — 최소 ${fmt(st.min)}원 · 25% ${fmt(st.q1)}원 · 중앙값 <b>${fmt(st.median)}원</b> · 75% ${fmt(st.q3)}원 · 최대 ${fmt(st.max)}원 / 기준 단체 <b>${fmt(r.rows.find((x) => x.isBase).pc)}원</b> (${r.rows.find((x) => x.isBase).rank}위/${r.rows.length})` : "비교 단체가 없습니다. 기준을 넓혀 보세요.";
    $("b-table").innerHTML = `<tr><th>순위</th><th>광역</th><th>자치단체</th><th>인구</th><th>재정자립도</th><th>재정규모</th><th>${esc(fname)} 최종</th><th>1인당</th><th>비고</th><th></th></tr>` +
      r.rows.map((x) => `<tr${x.isBase ? ' class="base"' : ""}><td class="num">${x.rank}</td><td>${esc(x.upper)}</td><td>${esc(x.name)}</td><td class="num">${fmt(x.pop)}</td><td class="num">${x.fi ?? "-"}%</td>
        <td class="num" title="${won(x.size)}">${short(x.size)}</td><td class="num" title="${won(x.val)}">${short(x.val)}</td><td class="num">${fmt(x.pc)}원</td>
        <td>${x.isBase ? "기준" : x.above ? '<span class="w">75% 초과</span>' : "-"}</td><td>${x.isBase ? "" : `<button type="button" class="chip" data-x="${x.code}">빼기</button>`}</td></tr>`).join("");
    window._bench = { r, fname };
  }
  function initBench() {
    const opts = [...D.lafs].sort((a, b) => (a[1] + a[2]).localeCompare(b[1] + b[2], "ko"));
    opts.forEach((l) => { $("b-base").add(new Option(`${l[1]} ${l[2]}`, l[0])); $("b-add").add(new Option(`${l[1]} ${l[2]}`, l[0])); });
    D.fields.forEach(([c, n]) => $("b-fld").add(new Option(n, c)));
    const reset = () => { excluded = new Set(); added = []; };
    $("b-base").onchange = () => { reset(); setParams({ base: $("b-base").value }); };
    $("b-fld").onchange = () => setParams({ bfld: $("b-fld").value });
    $("b-tol").onchange = () => { reset(); setParams({ tol: $("b-tol").value }); };
    $("b-crit").onchange = () => { reset(); setParams({ crit: [...document.querySelectorAll("#b-crit input:checked")].map((c) => c.value).join(",") }); };
    $("b-add").onchange = () => { if ($("b-add").value) { added.push($("b-add").value); $("b-add").value = ""; renderBench(); } };
    $("b-table").onclick = (e) => { const c = e.target.dataset?.x; if (c) { excluded.add(c); added = added.filter((a) => a !== c); renderBench(); } };
    $("b-reset").onclick = () => { reset(); renderBench(); };
    $("b-csv").onclick = () => { const { r, fname } = window._bench;
      downloadCsv("벤치마킹.csv", [["순위", "광역", "자치단체", "인구", "재정자립도(%)", "재정규모(원)", `${fname} 최종(원)`, "1인당(원)", "비고"],
        ...r.rows.map((x) => [x.rank, x.upper, x.name, x.pop, x.fi, x.size, x.val, x.pc, x.isBase ? "기준" : x.above ? "75% 초과" : ""])]); };
  }

  // ── 단가 비교 탭 ──
  let unitLast = null;
  async function runUnit(units) {
    const q = $("u-q").value.trim();
    if (q.length < 2) { $("u-msg").textContent = "두 글자 이상 써 주세요."; return; }
    $("u-msg").textContent = "찾는 중…"; $("u-groups").innerHTML = ""; $("u-items").innerHTML = "";
    const qs = new URLSearchParams({ q, ...(units ? { units } : {}), ...($("u-type").value ? { type: $("u-type").value } : {}) });
    try { unitLast = await api(`/api/unit_costs?${qs}`); }
    catch (e) { $("u-msg").textContent = e.server ? e.message : "단가 서버에 연결하지 못했습니다. 잠시 후 다시 해 주세요."; return; }
    const u = unitLast;
    if (!u.items?.length) { $("u-msg").textContent = u.note || "결과 없음"; return; }
    $("u-msg").textContent = `'${q}' 단가 식 ${fmt(u.item_count)}건 (낱말 ${esc((u.words_used || []).join(' '))}) (단위: ${esc(u.shown_units)}) · ${esc(u.note)}`;
    $("u-groups").innerHTML = `<tr><th>단위 묶음</th><th>건수</th><th>25%</th><th>중앙값</th><th>75%</th><th>최대</th></tr>` +
      u.groups.map((g) => `<tr${g.units === u.shown_units ? ' class="base"' : ""}><td><button type="button" class="chip" data-u="${esc(g.units)}">${esc(g.units)}</button></td><td class="num">${fmt(g.n)}</td><td class="num">${fmt(g.q1)}</td><td class="num"><b>${fmt(g.median)}</b></td><td class="num">${fmt(g.q3)}</td><td class="num">${fmt(g.max)}</td></tr>`).join("");
    $("u-items").innerHTML = `<tr><th>자치단체</th><th>세부사업</th><th>계산식</th><th>단가(원)</th><th>비고</th></tr>` +
      u.items.map((i) => `<tr><td>${esc(i.upper)} ${esc(i.government)}</td><td><a href="#" data-b="${N(i.biz_id)}">${esc(i.business)}</a></td><td>${esc(i.detail)}</td><td class="num">${fmt(i.price)}</td><td>${i.above_q3 ? '<span class="w">75% 초과</span>' : "-"}</td></tr>`).join("");
  }
  function initUnit() {
    $("u-form").onsubmit = (e) => { e.preventDefault(); runUnit(); };
    $("u-groups").onclick = (e) => e.target.dataset?.u && runUnit(e.target.dataset.u);
    $("u-items").onclick = (e) => { if (e.target.dataset?.b) { e.preventDefault(); openBiz(+e.target.dataset.b); } };
    $("u-csv").onclick = () => unitLast?.items && downloadCsv("단가비교.csv", [["광역", "자치단체", "세부사업", "산출근거", "계산식", "단가(원)", "단위 묶음", "75% 초과"],
      ...unitLast.items.map((i) => [i.upper, i.government, i.business, i.text, i.detail, i.price, i.units, i.above_q3 ? "예" : ""])]);
  }

  fetch("data/overview.json").then((r) => r.json()).then((o) => { D = o; initBench(); initUnit(); renderBench(); });
  window.addEventListener("hashchange", renderBench);
  $("biz-close").onclick = () => $("biz-dlg").close();
})();
