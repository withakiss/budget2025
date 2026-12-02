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

// 자치단체 한눈에(재정공시 예산기준 형식). 모두 당초예산(본예산) 기준, 유형평균 = 비교 단체 값의 평균(비율은 비율의 평균).
function summarize(D, code, opt = {}) {
  const li = D.lafs.findIndex((l) => l[0] === code);
  if (li < 0) return null;
  const b = benchmark(D, code, { crit: opt.crit || ["type", "pop"], tol: opt.tol || 0.3 });
  const peers = b.rows.filter((r) => !r.isBase).map((r) => D.lafs.findIndex((l) => l[0] === r.code));
  const L = D.lafs.length, zero = (n) => Array.from({ length: L }, () => new Array(n).fill(0));
  const tot = new Array(L).fill(0), totF = new Array(L).fill(0), fld = zero(D.fields.length), fund = zero(D.funds.length), item = zero(D.items.length);
  const ACC = ["일반회계", "공기업특별회계", "기타특별회계", "기금"], acc = zero(4), accF = zero(4);
  for (const [l, a, f, bon, fin] of D.cells) { tot[l] += bon; totF[l] += fin; fld[l][f] += bon; acc[l][ACC.indexOf(a)] += bon; accF[l][ACC.indexOf(a)] += fin; }
  for (const [l, k, bon] of D.fundCells) fund[l][k] += bon;
  for (const [l, k, bon] of D.itemCells) item[l][k] += bon;
  const mean = (f) => (peers.length ? peers.reduce((x, p) => x + f(p), 0) / peers.length : null);
  const share = (m, k) => (l) => (tot[l] ? m[l][k] / tot[l] : 0);
  const [, upper, name, type, pop] = D.lafs[li];
  return {
    base: { code, upper, name, type, pop }, total: tot[li], totalFinal: totF[li],
    accts: ACC.map((n, k) => ({ name: n, bon: acc[li][k], fin: accF[li][k] })),
    fields: D.fields.map(([c, n], k) => ({ code: c, name: n, val: fld[li][k], share: share(fld, k)(li), peerShare: mean(share(fld, k)) })),
    funds: D.funds.map((n, k) => ({ name: n, val: fund[li][k], share: share(fund, k)(li), peerShare: mean(share(fund, k)) })),
    items: D.items.map(([n, codes], k) => ({ name: n, codes, val: item[li][k], ratio: share(item, k)(li), peerRatio: mean(share(item, k)),
      pc: pop ? item[li][k] / pop : null, peerPc: mean((l) => (D.lafs[l][4] ? item[l][k] / D.lafs[l][4] : 0)), peerVal: mean((l) => item[l][k]) })),
    peers: { rule: b.rule, n: peers.length, codes: peers.map((l) => D.lafs[l][0]) },
  };
}

// 단가 검색 답 문장: 표시 중인 단위 묶음의 중앙값과 자치단체 수
function answerUnit(u) {
  const g = u && (u.groups || []).find((x) => x.units === u.shown_units);
  if (!g) return "단가 산출식이 없습니다.";
  return `${(u.words_used || []).join(" ")} ${g.units}당 중앙값 ${Math.round(g.median).toLocaleString("ko-KR")}원(${g.governments}개 자치단체)`;
}

// 비교 답 문장: 기준 단체의 1인당 순위
function answerCompare(b) {
  if (!b || !b.peers) return "비교할 유사단체가 없습니다.";
  return `유사단체 ${b.peers}개 중 1인당 ${b.rank}위`;
}

// 두 자치단체 나란히: [구분, 항목, A 값, B 값, 차이 표시, 값 종류(won|pct|pc|num)] 행. 비율은 세출(본예산) 대비, 1인당은 원
function pairRows(D, a, b) {
  const A = summarize(D, a), B = summarize(D, b);
  if (!A || !B) return null;
  const fi = (c) => D.lafs.find((l) => l[0] === c)[5];
  const times = (x, y) => (x && y ? `${(y / x).toFixed(1)}배` : "-");
  const pp = (x, y) => `${(y - x) * 100 >= 0 ? "+" : ""}${((y - x) * 100).toFixed(1)}%p`;
  const rows = [
    ["규모", "인구(명)", A.base.pop, B.base.pop, times(A.base.pop, B.base.pop), "num"],
    ["규모", "재정자립도(%)", fi(a), fi(b), fi(a) != null && fi(b) != null ? `${(fi(b) - fi(a)).toFixed(1)}%p` : "-", "num"],
    ["규모", "당초예산", A.total, B.total, times(A.total, B.total), "won"],
    ["규모", "최종예산", A.totalFinal, B.totalFinal, times(A.totalFinal, B.totalFinal), "won"],
    ["규모", "1인당 최종예산", A.base.pop ? A.totalFinal / A.base.pop : null, B.base.pop ? B.totalFinal / B.base.pop : null, "", "pc"],
  ];
  rows[4][4] = times(rows[4][2], rows[4][3]);
  A.fields.forEach((f, i) => rows.push(["분야 비중", f.name, f.share, B.fields[i].share, pp(f.share, B.fields[i].share), "pct"]));
  A.funds.forEach((f, i) => rows.push(["재원 비중", f.name, f.share, B.funds[i].share, pp(f.share, B.funds[i].share), "pct"]));
  A.items.forEach((x, i) => rows.push(["공시항목 1인당", x.name, x.pc, B.items[i].pc, times(x.pc, B.items[i].pc), "pc"]));
  return { a: A.base, b: B.base, rows };
}

if (typeof module !== "undefined") module.exports = { benchmark, csvText, safeApi, summarize, answerUnit, answerCompare, pairRows };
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
      box.innerHTML = `<h2>${esc(d.upper)} ${esc(d.government)}, ${esc(d.business)}</h2>
        <div class="m">${esc(d.field)} › ${esc(d.sector)} › ${esc(d.policy_business)} › ${esc(d.unit_business)}</div>
        <p class="a">당초 <b title="${won(N(d.original))}">${short(N(d.original))}</b> → 최종 <b title="${won(N(d.final))}">${short(N(d.final))}</b></p>
        <h3>차수별</h3>${tbl(["차수", "확정일", "금액·증감액"], d.versions.map((v) => `<tr><td>${esc(v.version_name)}</td><td>${esc(v.confirmed ?? "-")}</td><td class="num" title="${won(N(v.amount))}">${short(N(v.amount))}</td></tr>`))}
        <h3>통계목</h3>${tbl(["통계목", "당초", "최종"], d.by_stat_item.map((s) => `<tr><td>${esc(s.stat_item_code)} ${esc(s.stat_item)}</td><td class="num">${short(N(s.original))}</td><td class="num">${short(N(s.final))}</td></tr>`))}
        <h3>재원</h3>${tbl(["재원", "당초", "최종"], d.by_fund.map((s) => `<tr><td>${esc(s.fund)}</td><td class="num">${short(N(s.original))}</td><td class="num">${short(N(s.final))}</td></tr>`))}
        <h3>산출근거 (본예산)</h3><pre class="calc">${esc(d.calculation_basis_original.join("\n") || "-")}</pre>
        <button type="button" class="chip" id="biz-similar">비슷한 사업 찾기</button>`;
      $("biz-similar").onclick = () => { dlg.close(); location.hash = "#cases?c_q=" + encodeURIComponent(d.business); };
    } catch (e) {
      if (e.server) { box.innerHTML = `<p>${esc(e.message)}</p>`; return; }
      const B = window.BIZ, C = B && B.cols;
      box.innerHTML = C ? `<h2>${esc(B.names[C.name[id]])}</h2><p>당초 ${short(C.bon[id])} → 최종 ${short(C.fin[id])}</p><p class="m">상세를 불러오지 못했습니다.</p>`
        : "상세를 불러오지 못했습니다.";
    }
  };

  // ── 벤치마킹 탭 ──
  let benchBase = null;
  function benchState() {
    const p = params();
    return { base: p.get("s_gov") || p.get("base") || "", crit: (p.get("crit") || "type,pop").split(",").filter(Boolean), tol: +(p.get("tol") || 0.3), fld: p.get("bfld") || "" };
  }
  function renderBench() {
    if (route() !== "compare" || !D) return;
    const s = benchState();
    if (s.base !== benchBase) { excluded.clear(); added.length = 0; benchBase = s.base; }  // 기준 단체가 바뀌면 빼기, 더하기 조정을 초기화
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
    $("b-rule").textContent = `비교 기준: ${r.rule}, 비교 단체 ${r.rows.length - 1}개, 범위: ${fname}`;
    $("b-stats").innerHTML = st ? `1인당 최종: 최소 ${fmt(st.min)}원, 25% ${fmt(st.q1)}원, 중앙값 <b>${fmt(st.median)}원</b>, 75% ${fmt(st.q3)}원, 최대 ${fmt(st.max)}원 / 기준 단체 <b>${fmt(r.rows.find((x) => x.isBase).pc)}원</b> (${r.rows.find((x) => x.isBase).rank}위/${r.rows.length})` : "비교 단체가 없습니다. 기준을 넓혀 보세요.";
    $("b-table").innerHTML = `<tr><th>순위</th><th>광역</th><th>자치단체</th><th>인구</th><th>재정자립도</th><th>재정규모</th><th>${esc(fname)} 최종</th><th>1인당</th><th>비고</th><th></th></tr>` +
      r.rows.map((x) => `<tr${x.isBase ? ' class="base"' : ""}><td class="num">${x.rank}</td><td>${esc(x.upper)}</td><td>${esc(x.name)}</td><td class="num">${fmt(x.pop)}</td><td class="num">${x.fi ?? "-"}%</td>
        <td class="num" title="${won(x.size)}">${short(x.size)}</td><td class="num" title="${won(x.val)}">${short(x.val)}</td><td class="num">${fmt(x.pc)}원</td>
        <td>${x.isBase ? "기준" : x.above ? '<span class="w">75% 초과</span>' : "-"}</td><td>${x.isBase ? "" : `<button type="button" class="chip" data-x="${x.code}">빼기</button>`}</td></tr>`).join("");
    window._bench = { r, fname };
    const me = r.rows.find((x) => x.isBase);
    $("cmp-ans").textContent = `${me.upper} ${me.name} ${fname}: ` + answerCompare({ peers: r.rows.length - 1, rank: me.rank });
    renderVersions(s.base);
  }
  let verKey = "";
  async function renderVersions(code) {  // 차수별 증감(본예산 → 추경 등), 확정일 순
    if (code === verKey) return;
    verKey = code; $("cmp-ver").innerHTML = '<tr><td class="empty-cell">조회 중…</td></tr>';
    let d;
    try { const r = await fetch(API + "/api/versions", { method: "POST", body: JSON.stringify({ filters: { governments: [code] } }) }); d = await r.json(); }
    catch (e) { d = { error: "검색 서버에 연결하지 못했습니다." }; }
    if (code !== verKey) return;
    if (d.error || !d.versions) { $("cmp-ver").innerHTML = `<tr><td class="empty-cell">${esc(d.error || "조회하지 못했습니다.")}</td></tr>`; return; }
    $("cmp-ver").innerHTML = `<tr><th>차수</th><th>구분</th><th>확정일</th><th>증감액</th><th>누적 금액</th></tr>` +
      d.versions.map((v) => `<tr><td>${esc(v.version_name)}</td><td>${esc(v.kind)}</td><td>${esc(v.confirmed)}</td><td class="num ${v.amount < 0 ? "neg" : ""}" title="${won(v.amount)}">${short(v.amount)}</td><td class="num" title="${won(v.cumulative)}">${short(v.cumulative)}</td></tr>`).join("");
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
    if (q.length < 2) { $("u-ans").textContent = "품목을 두 글자 이상 입력해 주세요. 예: 강사료, 위원회 수당, 기념품"; return; }
    $("u-ans").textContent = "조회 중…"; $("u-msg").textContent = ""; $("u-groups").innerHTML = ""; $("u-items").innerHTML = "";
    const qs = new URLSearchParams({ q, ...(units ? { units } : {}), ...($("u-type").value ? { type: $("u-type").value } : {}) });
    try { unitLast = await api(`/api/unit_costs?${qs}`); }
    catch (e) { $("u-msg").textContent = e.server ? e.message : "단가 서버에 연결하지 못했습니다. 잠시 후 다시 해 주세요."; return; }
    const u = unitLast;
    $("u-ans").textContent = answerUnit(u);
    if (!u.items?.length) return;
    $("u-msg").textContent = `산출식 ${fmt(u.item_count)}건, 단위 ${u.shown_units}`;
    $("u-groups").innerHTML = `<tr><th>단위 묶음</th><th>건수</th><th>자치단체</th><th>25%</th><th>중앙값</th><th>75%</th><th>최대</th></tr>` +
      u.groups.map((g) => `<tr${g.units === u.shown_units ? ' class="base"' : ""}><td><button type="button" class="chip" data-u="${esc(g.units)}">${esc(g.units)}</button></td><td class="num">${fmt(g.n)}</td><td class="num">${fmt(g.governments)}</td><td class="num">${fmt(g.q1)}</td><td class="num"><b>${fmt(g.median)}</b></td><td class="num">${fmt(g.q3)}</td><td class="num">${fmt(g.max)}</td></tr>`).join("");
    $("u-items").innerHTML = `<tr><th>자치단체</th><th>세부사업</th><th>산출식</th><th>단가(원)</th><th>비고</th></tr>` +
      u.items.map((i) => `<tr><td>${esc(i.upper)} ${esc(i.government)}</td><td><a href="#" data-b="${N(i.biz_id)}">${esc(i.business)}</a></td><td>${esc(i.detail)}</td><td class="num">${fmt(i.price)}</td><td>${i.above_q3 ? '<span class="w">75% 초과</span>' : "-"}</td></tr>`).join("");
  }
  function initUnit() {
    $("u-form").onsubmit = (e) => { e.preventDefault(); setParams({ u_q: $("u-q").value.trim() }); };
    $("u-groups").onclick = (e) => e.target.dataset?.u && runUnit(e.target.dataset.u);
    $("u-items").onclick = (e) => { if (e.target.dataset?.b) { e.preventDefault(); openBiz(+e.target.dataset.b); } };
    $("u-csv").onclick = () => unitLast?.items && downloadCsv("단가검색.csv", [["광역", "자치단체", "세부사업", "산출근거", "산출식", "단가(원)", "단위 묶음", "75% 초과"],
      ...unitLast.items.map((i) => [i.upper, i.government, i.business, i.text, i.detail, i.price, i.units, i.above_q3 ? "예" : ""])]);
  }

  let unitKey = "";
  function renderUnit() {  // 주소의 u_q 로 조회(상단 검색창·홈 예시에서 들어옴)
    if (route() !== "unit") return;
    const q = params().get("u_q") || "";
    if (q === unitKey) return;
    unitKey = q; $("u-q").value = q;
    if (q) runUnit(); else $("u-ans").textContent = "품목을 입력하세요. 예: 강사료, 위원회 수당, 기념품";
  }

  // ── 요약 탭 ──
  let sumLast = null;
  function renderSummary() {
    if (route() !== "compare" || !D) return;
    let code = params().get("s_gov") || params().get("base");  // 기존 #bench?base= 주소도 같은 자치단체로
    if (!D.lafs.some((l) => l[0] === code)) code = D.lafs.find((l) => l[2] === "곡성군")?.[0] || D.lafs[0][0];
    $("s-gov").value = code;
    const m = (sumLast = summarize(D, code)), b = m.base;
    $("s-rule").innerHTML = `${esc(b.upper)} ${esc(b.name)}, ${esc(b.type)}, 인구 ${fmt(b.pop)}명, 유형평균 ${m.peers.n}개 자치단체`;
    const box = (k, v, cls = "") => `<div class="box ${cls}"><div class="k">${esc(k)}</div><div class="v" title="${won(v)}">${short(v)}</div></div>`;
    $("s-sizes").innerHTML = box("예산규모(통합회계)", m.total, "total") + '<span class="op">=</span>' + m.accts.map((a) => box(a.name, a.bon)).join('<span class="op">+</span>')
      + `<span class="note" style="margin-left:8px">최종예산 ${short(m.totalFinal)}</span>`;
    const pair = (id, rows, label) => {
      const top = rows.filter((r) => r.share > 0 || r.peerShare > 0).sort((x, y) => y.share - x.share).slice(0, 10);
      bar(id, { type: "bar", data: { labels: top.map((r) => r[label]), datasets: [
        { label: "우리", data: top.map((r) => +(r.share * 100).toFixed(1)), backgroundColor: "#003078" },
        { label: "유형평균", data: top.map((r) => r.peerShare == null ? null : +(r.peerShare * 100).toFixed(1)), backgroundColor: "#a9b4c8" }] },
        options: { indexAxis: "y", maintainAspectRatio: false, scales: { x: { ticks: { callback: (v) => v + "%" } }, y: { ticks: { autoSkip: false, font: { size: 12 } } } },
          plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label} ${c.raw}%` } }, legend: { labels: { font: { size: 12 } } } } } });
    };
    pair("s-field", m.fields, "name"); pair("s-fund", m.funds, "name");
    renderPair(code, m.peers.codes);
    const cmp = (x) => { if (x.peerRatio == null || !x.peerRatio) return "-"; const d = x.ratio / x.peerRatio - 1;
      return Math.abs(d) < 0.05 ? "비슷" : `<span class="${d > 0 ? "pos" : "neg"}">유형평균보다 ${d > 0 ? "높음" : "낮음"} ${pct(Math.abs(d))}</span>`; };
    $("s-items").innerHTML = `<tr><th>공시항목</th><th>통계목</th><th>금액</th><th>세출 대비</th><th>유형평균 비율</th><th>1인당</th><th>유형평균 1인당</th><th>비교(세출 대비 비율)</th></tr>` +
      m.items.map((x) => `<tr><td>${esc(x.name)}</td><td style="font-size:12px">${esc(x.codes.join(", "))}</td><td class="num" title="${won(x.val)}">${short(x.val)}</td>
        <td class="num">${(x.ratio * 100).toFixed(2)}%</td><td class="num">${x.peerRatio == null ? "-" : (x.peerRatio * 100).toFixed(2) + "%"}</td>
        <td class="num">${x.pc == null ? "-" : fmt(Math.round(x.pc)) + "원"}</td><td class="num">${x.peerPc == null ? "-" : fmt(Math.round(x.peerPc)) + "원"}</td><td>${cmp(x)}</td></tr>`).join("");
  }
  // ── 두 자치단체 나란히 (A = 요약의 자치단체, B = s_vs, 없으면 유사단체 첫째) ──
  let pairLast = null;
  function renderPair(a, peers) {
    let b = params().get("s_vs");
    if (!D.lafs.some((l) => l[0] === b) || b === a) b = peers.find((c) => c !== a) || D.lafs.find((l) => l[0] !== a)[0];
    $("v-a").value = a; $("v-b").value = b;
    const p = (pairLast = pairRows(D, a, b)); if (!p) return;
    const show = (v, k) => (v == null ? "-" : k === "won" ? `<span title="${won(v)}">${short(v)}</span>` : k === "pct" ? `${(v * 100).toFixed(1)}%` : k === "pc" ? `${fmt(Math.round(v))}원` : fmt(v));
    let prev = "";
    $("v-table").innerHTML = `<tr><th>구분</th><th>항목</th><th>${esc(p.a.upper)} ${esc(p.a.name)}</th><th>${esc(p.b.upper)} ${esc(p.b.name)}</th><th>차이(B 대 A)</th></tr>` +
      p.rows.map(([g, n, x, y, d, k]) => { const h = g === prev ? "" : esc(g); prev = g; return `<tr><td>${h}</td><td>${esc(n)}</td><td class="num">${show(x, k)}</td><td class="num">${show(y, k)}</td><td class="num">${esc(d)}</td></tr>`; }).join("");
  }
  function initSummary() {
    [...D.lafs].sort((a, b) => (a[1] + a[2]).localeCompare(b[1] + b[2], "ko")).forEach((l) => $("s-gov").add(new Option(`${l[1]} ${l[2]}`, l[0])));
    [...D.lafs].sort((a, b) => (a[1] + a[2]).localeCompare(b[1] + b[2], "ko")).forEach((l) => { $("v-a").add(new Option(`${l[1]} ${l[2]}`, l[0])); $("v-b").add(new Option(`${l[1]} ${l[2]}`, l[0])); });
    $("s-gov").onchange = () => setParams({ s_gov: $("s-gov").value, base: "" });
    $("v-a").onchange = () => setParams({ s_gov: $("v-a").value, base: "" });
    $("v-b").onchange = () => setParams({ s_vs: $("v-b").value });
    $("v-csv").onclick = () => { const p = pairLast; if (!p) return;
      downloadCsv(`나란히_${p.a.name}_${p.b.name}.csv`, [["구분", "항목", `${p.a.upper} ${p.a.name}`, `${p.b.upper} ${p.b.name}`, "차이"], ...p.rows.map((r) => r.slice(0, 5))]); };
    $("s-csv").onclick = () => { const m = sumLast; if (!m) return;
      downloadCsv(`요약_${m.base.name}.csv`, [["구분", "항목", "금액(원)", "우리 비율", "유형평균 비율", "1인당(원)", "유형평균 1인당(원)"],
        ...m.accts.map((a) => ["예산규모", a.name, a.bon, "", "", "", ""]),
        ...m.fields.map((f) => ["분야", f.name, f.val, f.share, f.peerShare, "", ""]),
        ...m.funds.map((f) => ["세출 재원", f.name, f.val, f.share, f.peerShare, "", ""]),
        ...m.items.map((x) => ["공시항목", x.name, x.val, x.ratio, x.peerRatio, x.pc == null ? "" : Math.round(x.pc), x.peerPc == null ? "" : Math.round(x.peerPc)])]); };
  }

  fetch("data/overview.json").then((r) => r.json()).then((o) => { D = o; initBench(); initUnit(); initSummary(); renderBench(); renderSummary(); renderUnit(); });
  window.addEventListener("hashchange", () => { renderBench(); renderSummary(); renderUnit(); });
  $("biz-close").onclick = () => $("biz-dlg").close();
})();
