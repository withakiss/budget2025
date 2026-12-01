// 예산서 분석 탭: /api/lines 가 준 산출근거 1단계 줄로 행 묶기·재원 열·필터·정렬·소계·CSV 를 브라우저에서 한다.
const A_DIMS = [["upper", "광역"], ["gov", "자치단체"], ["dept", "부서"], ["acct", "회계"], ["fld", "분야"], ["sect", "부문"], ["pbiz", "정책사업"],
  ["ubiz", "단위사업"], ["biz", "세부사업"], ["dgr", "차수"], ["aid", "자체·보조"], ["pyeon", "편성목"], ["stmk", "통계목"], ["text", "산출근거"]];
const A_DEFAULT = ["upper", "gov", "pbiz", "ubiz", "biz", "dgr", "aid", "pyeon", "stmk", "text"];
const A_COLS = [["fund", "재원"], ["acct", "회계"], ["aid", "자체·보조"], ["", "없음"]];
// 편성목(통계목 앞 3자리). 출처: 지방자치단체 예산편성 운영기준 별표 11(훈령 449, 2027 기준) — 2025 원천 통계목과 대조함
const PYEON = { 101: "인건비", 201: "일반운영비", 202: "여비", 203: "업무추진비", 204: "직무수행경비", 205: "의회비", 206: "재료비", 207: "연구개발비",
  301: "일반보전금", 302: "이주및재해보상금", 303: "포상금", 304: "연금부담금등", 305: "배상금등", 306: "출연금", 307: "민간이전", 308: "자치단체등이전",
  309: "전출금", 310: "국외이전", 311: "차입금이자상환", 401: "시설비및부대비", 402: "민간자본이전", 403: "자치단체등자본이전", 404: "공사공단자본전출금",
  405: "자산취득비", 406: "기타자본이전", 407: "국외자본이전", 501: "융자금", 502: "출자금", 601: "차입금원금상환", 602: "예치금", 701: "기타회계등전출금",
  702: "기금전출금", 703: "교육비특별회계전출금", 704: "예탁금", 705: "예수금원리금상환", 706: "기타내부거래", 801: "예비비", 802: "반환금기타" };
// res.biz: [번호, 광역, 자치단체, 코드, 부서, 정책사업, 단위사업, 세부사업, 분야, 부문] / res.lines: [biz 위치, 차수, 자체·보조, 통계목코드, 통계목, 재원, 회계, 산출근거, 금액]
const A_GET = { upper: (b) => b[1], gov: (b) => `${b[1]} ${b[2]}`, // 본청·중구처럼 이름이 같은 곳이 많아 광역을 붙인다 dept: (b) => b[4] || "", acct: (b, l) => l[6], fld: (b) => b[8] || "", sect: (b) => b[9] || "",
  pbiz: (b) => b[5] || "", ubiz: (b) => b[6] || "", biz: (b) => b[7], dgr: (b, l) => l[1], aid: (b, l) => l[2] || "",
  pyeon: (b, l) => PYEON[l[3].slice(0, 3)] || l[3].slice(0, 3), stmk: (b, l) => l[4], text: (b, l) => l[7] || "" };
const A_COL_GET = { fund: (l) => l[5], acct: (l) => l[6], aid: (l) => l[2] || "" };

function buildRows(res, dims, col) {
  const m = new Map(), cg = A_COL_GET[col];
  for (const l of res.lines) {
    const b = res.biz[l[0]], v = {};
    for (const d of dims) v[d] = A_GET[d](b, l);
    const key = JSON.stringify([dims.includes("biz") ? b[0] : 0, ...dims.map((d) => v[d])]); // 이름이 같은 다른 세부사업은 따로
    let r = m.get(key);
    if (!r) m.set(key, (r = { v, amt: 0, cols: {}, biz: b[0], ord: m.size }));
    else if (r.biz !== b[0]) r.biz = null;
    r.amt += l[8];
    if (cg) r.cols[cg(l)] = (r.cols[cg(l)] || 0) + l[8];
  }
  return [...m.values()];
}

const A_OPS = { "=": (a, b) => a === b, "!=": (a, b) => a !== b, ">": (a, b) => a > b, ">=": (a, b) => a >= b, "<": (a, b) => a < b, "<=": (a, b) => a <= b };
function filterRows(rows, f) {
  const dims = Object.entries((f && f.dims) || {}).filter(([, x]) => x && x.vals && x.vals.length);
  const conds = ((f && f.amt && f.amt.conds) || []).filter((c) => A_OPS[c.op] && c.v !== "" && c.v != null && !isNaN(+c.v));
  const or = f && f.amt && f.amt.join === "or";
  return rows.filter((r) => dims.every(([d, x]) => x.vals.includes(r.v[d]) === (x.op !== "out")) &&
    (!conds.length || (or ? conds.some((c) => A_OPS[c.op](r.amt, +c.v)) : conds.every((c) => A_OPS[c.op](r.amt, +c.v)))));
}

const subLevel = (dims) => ["biz", "ubiz", "pbiz", "gov", "upper"].find((d) => dims.includes(d)) || null;

// 위 단계부터 묶음 순서를 정해 같은 부모의 행이 늘 이어지게 한다. 기본은 처음 나온 순서(원천 순서).
function sortRows(rows, dims, sort) {
  const keyOf = (r, k) => JSON.stringify(dims.slice(0, k + 1).map((d) => (d === "biz" ? [r.v.biz, r.biz] : r.v[d]))); // 이름이 같은 다른 세부사업은 다른 묶음
  const first = dims.map(() => new Map()), sum = new Map();
  rows.forEach((r, i) => dims.forEach((d, k) => { const p = keyOf(r, k); if (!first[k].has(p)) first[k].set(p, i); }));
  if (sort && sort.key === "amt") rows.forEach((r) => dims.forEach((d, k) => { const p = keyOf(r, k); sum.set(p, (sum.get(p) || 0) + r.amt); })); // 모든 단계를 묶음 합계순으로
  const cmp = (a, b) => {
    for (let k = 0; k < dims.length; k++) {
      const pa = keyOf(a, k), pb = keyOf(b, k);
      if (pa === pb) continue;
      if (sort && sort.key === dims[k]) { const c = String(a.v[dims[k]]).localeCompare(String(b.v[dims[k]]), "ko") * sort.dir; if (c) return c; }
      if (sort && sort.key === "amt") { const c = (sum.get(pa) - sum.get(pb)) * sort.dir; if (c) return c; }
      return first[k].get(pa) - first[k].get(pb);
    }
    return a.ord - b.ord;
  };
  return rows.slice().sort(cmp);
}

const addCols = (to, from) => { for (const k in from) to[k] = (to[k] || 0) + from[k]; };
// 맨 위 합계 한 줄 + 소계 단계 묶음마다 소계 줄. rows 는 sortRows 를 거친 것.
function withSubtotals(rows, dims) {
  const total = { t: "total", label: "합계", amt: 0, cols: {} }, out = [total], sub = subLevel(dims), sk = dims.indexOf(sub);
  let cur = null, curKey;
  for (const r of rows) {
    total.amt += r.amt; addCols(total.cols, r.cols);
    if (sub) {
      const key = JSON.stringify([sub === "biz" ? r.biz : 0, ...dims.slice(0, sk + 1).map((d) => r.v[d])]);
      if (key !== curKey) { curKey = key; out.push((cur = { t: "sub", label: `${r.v[sub]} 소계`, amt: 0, cols: {}, row: r })); }
      cur.amt += r.amt; addCols(cur.cols, r.cols);
    }
    out.push({ t: "row", amt: r.amt, cols: r.cols, row: r });
  }
  return out;
}

function colValues(rows) {
  const s = {};
  for (const r of rows) addCols(s, r.cols);
  return Object.keys(s).sort((a, b) => s[b] - s[a]);
}

function analysisCsv(rows, dims, colVals) {
  const title = Object.fromEntries(A_DIMS);
  return [[...dims.map((d) => title[d]), "예산합계", ...colVals],
    ...rows.map((r) => [...dims.map((d) => r.v[d]), r.amt, ...colVals.map((c) => r.cols[c] || 0)])];
}

if (typeof module !== "undefined") module.exports = { A_DIMS, A_DEFAULT, A_COLS, PYEON, buildRows, filterRows, sortRows, subLevel, withSubtotals, colValues, analysisCsv };
else (() => {
  const API = safeApi(new URLSearchParams(location.search).get("api2"), "https://budget.tail792642.ts.net");
  const WRAP = { pbiz: "t", ubiz: "t", biz: "t", dept: "t", text: "t x" }; // 긴 이름 칸은 줄바꿈
  const PAGE = 500, TITLE = Object.fromEntries(A_DIMS), DEF_GOV = "1100000"; // 처음 열면 서울특별시 본청(빈 첫 화면 대신)
  const OPS = [["=", "="], ["!=", "≠"], [">", ">"], [">=", "≥"], ["<", "<"], ["<=", "≤"]];
  let B = null, got = { key: "", res: null, err: "" }, built = { key: "", rows: [] }, token = 0, dlg = null;
  const jsn = (s, d) => { try { const v = JSON.parse(s || ""); return v && typeof v === "object" ? v : d; } catch { return d; } };

  async function post(path, body, ms = 40000) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(API + path, { method: "POST", body: JSON.stringify(body), signal: c.signal });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      return j;
    } catch (e) { throw new Error(e.name === "AbortError" ? "서버 응답이 늦습니다. 잠시 후 다시 해 주세요." : e.message === "Failed to fetch" ? "검색 서버에 연결하지 못했습니다." : e.message); }
    finally { clearTimeout(t); }
  }

  function state() {
    const p = params(), g = (k) => (p.get(k) || "").slice(0, 50);
    let gov = (p.get("a_gov") || "").split(",").filter((c) => /^\d{7}$/.test(c)).slice(0, 300);
    const upper = g("a_upper");
    if (!gov.length && !upper && p.get("a_gov") !== "-") gov = [DEF_GOV];
    const on = new Set((p.get("a_dims") || A_DEFAULT.join(",")).split(","));
    const dims = A_DIMS.map((d) => d[0]).filter((d) => on.has(d));
    const sp = (p.get("a_sort") || "").split(":");
    return { gov, upper, acct: g("a_acct"), dept: g("a_dept"), pbiz: g("a_pbiz"), ubiz: g("a_ubiz"), biz: g("a_biz"), stat: g("a_stat"), aid: g("a_aid"), text: g("a_text"),
      unit: [1000, 1000000].includes(+p.get("a_unit")) ? +p.get("a_unit") : 1, dims: dims.length ? dims : ["gov"],
      col: p.get("a_col") === "-" ? "" : A_COLS.some((c) => c[0] && c[0] === p.get("a_col")) ? p.get("a_col") : "fund",
      f: jsn(p.get("a_f"), { dims: {}, amt: { conds: [], join: "and" } }), sort: TITLE[sp[0]] || sp[0] === "amt" ? { key: sp[0], dir: sp[1] === "-1" ? -1 : 1 } : null,
      page: Math.max(0, (+p.get("a_page") || 1) - 1) };
  }
  const filtersOf = (s) => {
    const f = { account: s.acct, dept_contains: s.dept, pbiz_contains: s.pbiz, ubiz_contains: s.ubiz, biz_contains: s.biz, stat_name_contains: s.stat, aid: s.aid, line_text: s.text };
    if (s.gov.length) f.governments = s.gov;
    if (s.upper) f.upper = s.upper;
    return Object.fromEntries(Object.entries(f).filter(([, v]) => v && v.length));
  };
  const fmt = (v, s) => (v ? Math.round(v / s.unit).toLocaleString("ko-KR") : v === 0 ? "0" : "");

  async function load() {
    B = window.BIZ || (window.BIZ = await (await fetch("data/biz.json")).json());
    const uppers = [...new Set(B.lafs.map((l) => l[1]))];
    uppers.forEach((u) => $("aq-gov").add(new Option(`${u} 전체`, "u:" + u)));
    [...B.lafs].sort((a, b) => (a[1] + a[2]).localeCompare(b[1] + b[2], "ko")).forEach((l) => $("aq-gov").add(new Option(`${l[1]} ${l[2]}`, l[0])));
    $("a-col").innerHTML = A_COLS.map(([k, t]) => `<option value="${k || "-"}">${t}</option>`).join("");
    $("a-dims").innerHTML = A_DIMS.map(([k, t]) => `<label><input type="checkbox" value="${k}">${t}</label>`).join("");
  }
  let initP = null;
  const init = () => initP || (initP = load().catch((e) => { initP = null; throw e; }));

  function fillForm(s) {
    for (const k of ["biz", "acct", "dept", "pbiz", "ubiz", "stat", "aid", "text"]) $("aq-" + k).value = s[k];
    $("aq-unit").value = String(s.unit); $("aq-gov").value = "";
    const name = (c) => { const l = B.lafs.find((x) => x[0] === c); return l ? `${l[1]} ${l[2]}` : c; };
    $("aq-govs").innerHTML = [...(s.upper ? [[`${s.upper} 전체`, "u"]] : []), ...s.gov.map((c) => [name(c), c])]
      .map(([t, v]) => `<button type="button" class="chip" data-g="${esc(v)}" aria-label="${esc(t)} 빼기">${esc(t)} ×</button>`).join("");
    $("a-col").value = s.col || "-";
    $("a-dims").querySelectorAll("input").forEach((i) => (i.checked = s.dims.includes(i.value)));
  }

  async function render() {
    if (route() !== "analysis") return;
    $("layout").classList.add("wide"); // 표가 넓어 사례 검색 칸은 접는다(예산서 검색과 같음)
    try { await init(); } catch (e) { $("a-head").textContent = "자료를 불러오지 못했습니다."; return; }
    const s = state(), f = filtersOf(s), key = JSON.stringify(f), my = ++token;
    fillForm(s);
    if (got.key !== key) {
      $("a-head").textContent = "불러오는 중…"; $("a-table").innerHTML = ""; $("a-pager").innerHTML = ""; window._ana = null;
      try { got = { key, res: await post("/api/lines", { filters: f }), err: "" }; } catch (e) { got = { key, res: null, err: e.message }; }
      if (my !== token) return;
      if (got.res && got.res.error) got = { key, res: null, err: got.res.error };
    }
    if (got.err) { window._ana = null; $("a-head").textContent = got.err; $("a-table").innerHTML = ""; $("a-pager").innerHTML = ""; return; }
    const bk = key + "|" + s.dims + "|" + s.col;
    if (built.key !== bk) built = { key: bk, rows: buildRows(got.res, s.dims, s.col) };
    const rows = sortRows(filterRows(built.rows, s.f), s.dims, s.sort), cols = colValues(rows), disp = withSubtotals(rows, s.dims);
    window._ana = { rows, cols, dims: s.dims };
    const pages = Math.max(1, Math.ceil((disp.length - 1) / PAGE)), page = Math.min(s.page, pages - 1);
    $("a-head").textContent = `총 ${rows.length.toLocaleString("ko-KR")}줄 · 예산합계 ${short(disp[0].amt)}` + (s.unit > 1 ? ` · 단위 ${s.unit === 1000 ? "천원" : "백만원"}` : "");
    drawTable(s, [disp[0], ...disp.slice(1 + page * PAGE, 1 + (page + 1) * PAGE)], cols);
    $("a-pager").innerHTML = pages > 1 ? `<button type="button" class="btn" data-p="${page}" ${page ? "" : "disabled"} aria-label="이전 쪽">‹</button> ${page + 1} / ${pages} <button type="button" class="btn" data-p="${page + 2}" ${page + 1 < pages ? "" : "disabled"} aria-label="다음 쪽">›</button>` : "";
  }

  function drawTable(s, disp, cols) {
    const fd = s.f.dims || {}, am = s.f.amt || {}, sortMark = (k) => (s.sort && s.sort.key === k ? (s.sort.dir > 0 ? "▲" : "▼") : "↕");
    const hb = (k, t) => `<button type="button" class="${fd[k] && fd[k].vals && fd[k].vals.length ? "on" : ""}" data-f="${k}" aria-label="${t} 거르기">▽</button><button type="button" class="${s.sort && s.sort.key === k ? "on" : ""}" data-s="${k}" aria-label="${t} 정렬">${sortMark(k)}</button>`;
    const amtOn = (am.conds || []).some((c) => c.v !== "" && c.v != null);
    let h = "<thead><tr>" + s.dims.map((d) => `<th>${TITLE[d]} ${hb(d, TITLE[d])}</th>`).join("") +
      `<th>예산합계 <button type="button" class="${amtOn ? "on" : ""}" data-f="amt" aria-label="예산합계 거르기">▽</button><button type="button" class="${s.sort && s.sort.key === "amt" ? "on" : ""}" data-s="amt" aria-label="금액순 정렬">${sortMark("amt")}</button></th>` +
      cols.map((c) => `<th>${esc(c)}</th>`).join("") + "</tr></thead><tbody>";
    const sk = s.dims.indexOf(subLevel(s.dims)), money = (x) => `${cols.map((c) => `<td class="n">${fmt(x.cols[c] || 0, s)}</td>`).join("")}`;
    let prev = null;
    disp.forEach((x, i) => {
      if (x.t === "total") { h += `<tr class="tot"><td colspan="${s.dims.length}">${x.label}</td><td class="n">${fmt(x.amt, s)}</td>${money(x)}</tr>`; return; }
      const r = x.row, same = (k) => prev && s.dims.slice(0, k + 1).every((d) => (d === "biz" ? prev.biz === r.biz && prev.v.biz === r.v.biz : prev.v[d] === r.v[d]));
      if (x.t === "sub") {
        h += `<tr class="sub">${s.dims.slice(0, sk).map((d, k) => `<td class="${same(k) ? "e" : ""}">${same(k) ? "" : esc(r.v[d])}</td>`).join("")}` +
          `<td colspan="${s.dims.length - sk}">${esc(x.label)}</td><td class="n${sub(r) ? " go" : ""}" data-b="${sub(r) ? r.biz : ""}">${fmt(x.amt, s)}</td>${money(x)}</tr>`;
        prev = { v: Object.fromEntries(s.dims.slice(0, sk + 1).map((d) => [d, r.v[d]])), biz: r.biz };
        return;
      }
      h += `<tr>${s.dims.map((d, k) => { const e = same(k); return `<td class="${WRAP[d] || ""}${e ? " e" : ""}">${e ? "" : esc(r.v[d])}</td>`; }).join("")}` +
        `<td class="n${r.biz != null ? " go" : ""}" data-b="${r.biz != null ? r.biz : ""}" title="${r.biz != null ? "두 번 누르면 상세" : ""}">${fmt(x.amt, s)}</td>${money(x)}</tr>`;
      prev = r;
    });
    $("a-table").innerHTML = h + "</tbody>";
    function sub(r) { return s.dims[sk] === "biz" && r.biz != null; }
  }

  // 열 머리 ▽ 창: 값 목록(포함·제외) 또는 금액 조건 두 개
  function openFilter(k) {
    const s = state(), body = $("a-dbody");
    if (k === "amt") {
      const a = s.f.amt || {}, c = (a.conds || []).concat([{}, {}]).slice(0, 2);
      $("a-dlg-t").textContent = "예산합계 거르기";
      body.innerHTML = c.map((x, i) => `<div class="row"><select data-op="${i}" aria-label="조건 ${i + 1}">${OPS.map(([v, t]) => `<option value="${v}" ${x.op === v ? "selected" : ""}>${t}</option>`).join("")}</select><input type="number" data-v="${i}" value="${esc(x.v ?? "")}" aria-label="금액(원) ${i + 1}" placeholder="금액(원)"></div>` +
        (i ? "" : `<div class="row"><label><input type="radio" name="aj" value="and" ${a.join !== "or" ? "checked" : ""}> 그리고</label><label><input type="radio" name="aj" value="or" ${a.join === "or" ? "checked" : ""}> 또는</label></div>`)).join("");
    } else {
      const cur = (s.f.dims || {})[k] || { op: "in", vals: [] }, sel = new Set(cur.vals);
      const vals = [...new Set(built.rows.map((r) => r.v[k]))].sort((a, b) => String(a).localeCompare(String(b), "ko"));
      $("a-dlg-t").textContent = `${TITLE[k]} 거르기`;
      body.innerHTML = `<div class="row"><select id="a-fop" aria-label="방식"><option value="in">포함</option><option value="out" ${cur.op === "out" ? "selected" : ""}>제외</option></select><input type="search" id="a-fq" placeholder="찾기" aria-label="값 찾기"></div><div class="list" id="a-flist"></div><div class="m" id="a-fn"></div>`;
      const draw = () => {
        const q = $("a-fq").value.trim(), hit = vals.filter((v) => !q || String(v).includes(q)), show = hit.slice(0, 500);
        $("a-flist").innerHTML = show.map((v) => `<label><input type="checkbox" value="${esc(v)}" ${sel.has(v) ? "checked" : ""}> ${esc(v) || "(없음)"}</label>`).join("");
        $("a-fn").textContent = hit.length > 500 ? `${hit.length.toLocaleString("ko-KR")}개 중 500개만 보입니다. 찾기로 좁혀 주세요.` : `${sel.size}개 고름`;
      };
      body.onchange = (e) => { if (e.target.type === "checkbox") { e.target.checked ? sel.add(e.target.value) : sel.delete(e.target.value); $("a-fn").textContent = `${sel.size}개 고름`; } };
      body.oninput = (e) => { if (e.target.id === "a-fq") draw(); };
      draw();
      dlg = { k, sel };
    }
    if (k === "amt") dlg = { k };
    $("a-dlg").showModal();
  }
  function applyFilter(clear) {
    const s = state(), f = { dims: { ...(s.f.dims || {}) }, amt: s.f.amt || { conds: [], join: "and" } };
    if (dlg.k === "amt") {
      const body = $("a-dbody");
      f.amt = clear ? { conds: [], join: "and" } : { conds: [0, 1].map((i) => ({ op: body.querySelector(`[data-op="${i}"]`).value, v: body.querySelector(`[data-v="${i}"]`).value })).filter((c) => c.v !== ""),
        join: (body.querySelector("input[name=aj]:checked") || {}).value === "or" ? "or" : "and" };
    } else if (clear || !dlg.sel.size) delete f.dims[dlg.k];
    else f.dims[dlg.k] = { op: $("a-fop").value, vals: [...dlg.sel] };
    const empty = !Object.keys(f.dims).length && !f.amt.conds.length;
    setParams({ a_f: empty ? "" : JSON.stringify(f), a_page: "" });
  }

  $("aq").onsubmit = (e) => {
    e.preventDefault();
    const s = state(), g = $("aq-gov").value;
    const gov = g && !g.startsWith("u:") && !s.gov.includes(g) ? [...s.gov, g] : s.gov, upper = g.startsWith("u:") ? g.slice(2) : s.upper;
    const v = (k) => $("aq-" + k).value.trim();
    setParams({ a_gov: gov.join(",") || (upper ? "" : "-"), a_upper: upper, a_biz: v("biz"), a_acct: v("acct"), a_dept: v("dept"), a_pbiz: v("pbiz"), a_ubiz: v("ubiz"),
      a_stat: v("stat"), a_aid: v("aid"), a_text: v("text"), a_unit: v("unit") === "1" ? "" : v("unit"), a_f: "", a_page: "" });
  };
  $("aq-gov").onchange = () => $("aq").requestSubmit();
  $("aq-govs").onclick = (e) => {
    const g = e.target.dataset.g; if (!g) return;
    const s = state(), gov = g === "u" ? s.gov : s.gov.filter((c) => c !== g), upper = g === "u" ? "" : s.upper;
    setParams({ a_gov: gov.join(",") || (upper ? "" : "-"), a_upper: upper, a_f: "", a_page: "" });
  };
  $("a-setbtn").onclick = () => { const o = $("a-set").hidden; $("a-set").hidden = !o; $("a-setbtn").setAttribute("aria-expanded", String(o)); };
  $("a-dims").onchange = () => {
    const on = [...$("a-dims").querySelectorAll("input:checked")].map((i) => i.value);
    setParams({ a_dims: on.join(",") === A_DEFAULT.join(",") ? "" : on.join(",") || "gov", a_f: "", a_sort: "", a_page: "" });
  };
  $("a-col").onchange = () => setParams({ a_col: $("a-col").value === "fund" ? "" : $("a-col").value });
  $("a-reset").onclick = () => setParams({ a_f: "", a_sort: "", a_page: "" });
  $("a-csv").onclick = () => { const a = window._ana; if (a) downloadCsv("예산서분석.csv", analysisCsv(a.rows, a.dims, a.cols)); };
  $("a-pager").onclick = (e) => { const p = e.target.dataset.p; if (p) { setParams({ a_page: p === "1" ? "" : p }); $("a-wrap").scrollTop = 0; } };
  $("a-table").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.f) openFilter(b.dataset.f);
    if (b.dataset.s) { const s = state(), k = b.dataset.s, dir = s.sort && s.sort.key === k ? -s.sort.dir : k === "amt" ? -1 : 1; setParams({ a_sort: `${k}:${dir}`, a_page: "" }); }
  };
  $("a-table").ondblclick = (e) => { const td = e.target.closest("td[data-b]"); if (td && td.dataset.b !== "") openBiz(+td.dataset.b); };
  $("a-dlg").addEventListener("close", () => { if ($("a-dlg").returnValue === "ok") applyFilter(false); $("a-dlg").returnValue = ""; });
  $("a-dclear").onclick = () => { applyFilter(true); $("a-dlg").close(); };
  window.addEventListener("hashchange", render);
  render();
})();
