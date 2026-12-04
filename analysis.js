// 예산서 분석 탭: /api/lines 가 준 산출근거 1단계 줄로 행 묶기·재원 열·필터·정렬·소계·CSV 를 브라우저에서 한다.
const A_DIMS = [["upper", "광역"], ["gov", "자치단체"], ["dept", "부서"], ["acct", "회계"], ["fld", "분야"], ["sect", "부문"], ["pbiz", "정책사업"],
  ["ubiz", "단위사업"], ["biz", "세부사업"], ["dgr", "차수"], ["aid", "자체·보조"], ["pyeon", "편성목"], ["stmk", "통계목"], ["text", "산출근거"]];
const A_DEFAULT = ["gov", "pbiz", "ubiz", "biz", "dgr", "aid", "pyeon", "stmk", "text"]; // 자치단체 칸에 광역이 붙어 광역 열은 기본으로 끔
const A_COLS = [["fund", "재원"], ["acct", "회계"], ["aid", "자체·보조"], ["", "없음"]];
// 편성목(통계목 앞 3자리). 출처: 지방자치단체 예산편성 운영기준 별표 11(훈령 449, 2027 기준) — 2025 원천 통계목과 대조함
const PYEON = { 101: "인건비", 201: "일반운영비", 202: "여비", 203: "업무추진비", 204: "직무수행경비", 205: "의회비", 206: "재료비", 207: "연구개발비",
  301: "일반보전금", 302: "이주및재해보상금", 303: "포상금", 304: "연금부담금등", 305: "배상금등", 306: "출연금", 307: "민간이전", 308: "자치단체등이전",
  309: "전출금", 310: "국외이전", 311: "차입금이자상환", 401: "시설비및부대비", 402: "민간자본이전", 403: "자치단체등자본이전", 404: "공사공단자본전출금",
  405: "자산취득비", 406: "기타자본이전", 407: "국외자본이전", 501: "융자금", 502: "출자금", 601: "차입금원금상환", 602: "예치금", 701: "기타회계등전출금",
  702: "기금전출금", 703: "교육비특별회계전출금", 704: "예탁금", 705: "예수금원리금상환", 706: "기타내부거래", 801: "예비비", 802: "반환금기타" };
// res.biz: [번호, 광역, 자치단체, 코드, 부서, 정책사업, 단위사업, 세부사업, 분야, 부문] / res.lines: [biz 위치, 차수, 자체·보조, 통계목코드, 통계목, 재원, 회계, 산출근거, 금액]
// gov: 본청·중구처럼 이름이 같은 곳이 많아 광역을 붙인다
const A_GET = { upper: (b) => b[1], gov: (b) => `${b[1]} ${b[2]}`, dept: (b) => b[4] || "", acct: (b, l) => l[6], fld: (b) => b[8] || "", sect: (b) => b[9] || "",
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

function analysisCsv(rows, dims, colVals, unit = 1) {
  const title = Object.fromEntries(A_DIMS), u = unit === 1000 ? "(천원)" : unit === 1000000 ? "(백만원)" : "", m = (v) => Math.round(v / unit);
  return [[...dims.map((d) => title[d]), "예산합계" + u, ...colVals.map((c) => c + u)],
    ...rows.map((r) => [...dims.map((d) => r.v[d]), m(r.amt), ...colVals.map((c) => m(r.cols[c] || 0))])];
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

  const CONDS = [["region", "지역"], ["dept", "부서"], ["acct", "회계"], ["fld", "분야"], ["sect", "부문"], ["pbiz", "정책사업"], ["ubiz", "단위사업"],
    ["biz", "세부사업"], ["dgr", "차수"], ["pyeon", "편성목"], ["stmk", "통계목"], ["text", "산출근거"]];
  // 조회 조건 칸 배치(정책도움e 순서를 따름). sel 은 기본 선택 상자, 나머지는 누르면 '전체 목록 / 선택된 목록' 팝업
  // '조건 추가' 메뉴에 둘 항목(트리가 맡은 항목과 세부사업 조회의 산출근거 단계 항목은 빠진다)
  const ADD = [["dept", "부서"], ["acct", "회계구분"], ["fld", "분야"], ["sect", "부문"], ["pbiz", "정책사업"], ["ubiz", "단위사업"], ["biz", "세부사업"],
    ["dgr", "차수"], ["aid", "자체, 보조"], ["pyeon", "편성목"], ["stmk", "통계목"], ["text", "산출근거내용"]];
  // 팝업 목록은 지역, 자체·보조, 그리고 같은 계열의 위 단계 조건만 반영한다. 아래 단계 조건에 묶이면 위 조건을 바꿀 수 없다.
  const UP = { pbiz: ["dept", "fld", "sect"], ubiz: ["dept", "fld", "sect", "pbiz"], biz: ["dept", "fld", "sect", "pbiz", "ubiz"], sect: ["fld"], stmk: ["pyeon"],
    text: ["dept", "acct", "fld", "sect", "pbiz", "ubiz", "biz", "dgr", "pyeon", "stmk"] };
  // 예산서 조회(bk=list)는 같은 조건 칸으로 세부사업 목록을 보여 준다(정책도움e '전국자치단체예산서'). 산출근거 단계 조건은 두지 않는다.
  const LIST_HIDE = ["pyeon", "stmk", "text"], LIST_DIMS = ["gov", "dept", "acct", "pbiz", "ubiz", "biz"];
  // 팝업 찾기 글자를 '포함' 조건으로 쓸 수 있는 칸(서버 where() 의 부분 일치 조건)
  const LIKE = { dept: "dept_contains", pbiz: "pbiz_contains", ubiz: "ubiz_contains", biz: "biz_contains", stmk: "stat_name_contains", text: "line_text" };
  const isList = () => bkMode() === "list";
  let draft = null, draftKey = "";
  const PICK_MAX = 100, CTITLE = Object.fromEntries(CONDS), pname = (d, v) => (d === "pyeon" ? `${v} ${PYEON[v] || ""}`.trim() : v || "(없음)");
  const govName = (c) => { const l = B && B.lafs.find((x) => x[0] === c); return l ? `${l[1]} ${l[2]}` : c; };

  function state() {
    const p = params();
    let gov = (p.get("a_gov") || "").split(",").filter((c) => /^\d{7}$/.test(c) && (!B || B.lafs.some((x) => x[0] === c))).slice(0, 300); // 없는 코드(옛 링크)는 버린다
    const uppers = (p.get("a_upper") || "").split(",").filter(Boolean).slice(0, 20), all = p.get("a_all") === "1";
    if (!gov.length && !uppers.length && !all && p.get("a_gov") !== "-") gov = [DEF_GOV];
    const raw = jsn(p.get("a_p"), {}), pick = {};
    for (const [d] of CONDS) if (d !== "region" && Array.isArray(raw[d])) { const v = raw[d].map(String).slice(0, PICK_MAX); if (v.length) pick[d] = v; }
    const rawL = jsn(p.get("a_l"), {}), like = {};
    for (const k in LIKE) if (typeof rawL[k] === "string" && rawL[k].trim()) like[k] = rawL[k].trim().slice(0, 50);
    if (isList()) LIST_HIDE.forEach((k) => { delete pick[k]; delete like[k]; });
    const on = new Set((isList() ? LIST_DIMS : (p.get("a_dims") || A_DEFAULT.join(",")).split(",")));
    const dims = A_DIMS.map((d) => d[0]).filter((d) => on.has(d));
    const sp = (p.get("a_sort") || "").split(":");
    return { gov: all ? [] : gov, uppers: all ? [] : uppers, all, pick, like, aid: ["자체", "보조"].includes(p.get("a_aid")) ? p.get("a_aid") : "",
      unit: [1000, 1000000].includes(+p.get("a_unit")) ? +p.get("a_unit") : 1, dims: dims.length ? dims : ["gov"],
      col: isList() || p.get("a_col") === "-" ? "" : A_COLS.some((c) => c[0] && c[0] === p.get("a_col")) ? p.get("a_col") : "fund",
      f: jsn(p.get("a_f"), { dims: {}, amt: { conds: [], join: "and" } }), sort: TITLE[sp[0]] || sp[0] === "amt" ? { key: sp[0], dir: sp[1] === "-1" ? -1 : 1 } : null,
      page: Math.max(0, (+p.get("a_page") || 1) - 1), upto: /^[0-6]$/.test(p.get("a_upto") || "") ? +p.get("a_upto") : null };
  }
  const filtersOf = (s) => ({ ...Object.fromEntries(Object.entries(s.like || {}).map(([k, v]) => [LIKE[k], v])), ...(s.all ? { nationwide: true } : {}), ...(s.gov.length ? { governments: s.gov } : {}), ...(s.uppers.length ? { upper: s.uppers } : {}),
    ...(Object.keys(s.pick).length ? { pick: s.pick } : {}), ...(s.aid ? { aid: s.aid } : {}), ...(s.upto != null ? { upto_supp: s.upto } : {}) });
  const fmt = (v, s) => (v ? Math.round(v / s.unit).toLocaleString("ko-KR") : v === 0 ? "0" : "");
  const ntd = (v, s, c = "n") => `<td class="${c}"${s.unit > 1 && v ? ` title="${won(v)}"` : ""}>${fmt(v, s)}</td>`;  // 천원, 백만원은 반올림이라 원 금액을 마우스로

  async function load() {
    B = window.OVERVIEW || (window.OVERVIEW = await (await fetch("data/overview.json")).json());  // 자치단체 목록만 쓴다(biz.json 36MB 대신)
    $("a-col").innerHTML = A_COLS.map(([k, t]) => `<option value="${k || "-"}">${t}</option>`).join("");
    $("a-tree").open = innerWidth >= 992;  // 휴대폰은 접어 둔다
    $("a-dims").innerHTML = A_DIMS.map(([k, t]) => `<label><input type="checkbox" value="${k}">${t}</label>`).join("");
  }
  let initP = null;
  const init = () => initP || (initP = load().catch((e) => { initP = null; throw e; }));

  const draftOf = (s) => ({ gov: [...s.gov], uppers: [...s.uppers], all: s.all, pick: JSON.parse(JSON.stringify(s.pick)), like: { ...s.like }, aid: s.aid });
  const more = (t, n) => (n > 1 ? `${t} 외 ${n - 1}` : t);
  function fieldText(d, k) {
    if (k === "region") return d.all ? "전국" : more(d.uppers.length ? `${d.uppers[0]} 전체` : d.gov.length ? govName(d.gov[0]) : "선택", d.uppers.length + d.gov.length);
    const v = d.pick[k] || [], l = d.like[k] ? `'${d.like[k]}' 포함` : "";
    return v.length ? more(pname(k, v[0]), v.length + !!l) : l || "전체";
  }
  const usable = (k) => !(isList() && LIST_HIDE.includes(k)) && !tlevels().includes(k);
  function drawFields() {  // 지역 + 고른 조건 꼬리표 + 조건 추가 메뉴. 트리가 맡은 항목은 오른쪽 상세에 보인다
    const chips = ADD.filter(([k]) => usable(k) && (k === "aid" ? draft.aid : (draft.pick[k] || []).length || draft.like[k])).map(([k, t]) => {
      const v = k === "aid" ? `${draft.aid}만` : fieldText(draft, k);
      return `<span class="qchip"><button type="button" class="qv" ${k === "aid" ? "" : `data-c="${k}"`} title="${esc(v)}">${esc(t)}: ${esc(v)}</button><button type="button" class="qx" data-x="${k}" aria-label="${esc(t)} 조건 빼기">✕</button></span>`;
    });
    $("aq-grid").innerHTML = `<button type="button" class="qchip" data-c="region">지역: ${esc(fieldText(draft, "region"))} ▾</button>` + chips.join("") +
      `<button type="button" class="chip" id="aq-add" aria-expanded="false">＋ 조건 추가</button><div class="qmenu" id="aq-menu" hidden>` +
      ADD.filter(([k]) => usable(k)).map(([k, t]) => (k === "aid" ? '<button type="button" data-aid="자체">자체만</button><button type="button" data-aid="보조">보조만</button>' : `<button type="button" data-c="${k}">${t}</button>`)).join("") + "</div>";
    $("aq-reset").hidden = !chips.length;
  }
  function fillForm(s) {
    const k = JSON.stringify(draftOf(s));
    if (k !== draftKey) { draftKey = k; draft = draftOf(s); } // 적용된 조건이 바뀌었을 때만 칸을 다시 채운다(정렬, 쪽 이동은 고치던 칸 유지)
    drawFields();
    $("aq-unit").value = String(s.unit); $("aq-upto").value = s.upto == null ? "" : String(s.upto); $("a-col").value = s.col || "-";
    $("a-dims").querySelectorAll("input").forEach((i) => (i.checked = s.dims.includes(i.value)));
  }

  async function render() {
    if (route() !== "book" || !["list", "analysis"].includes(bkMode())) return;
    $("a-title").textContent = isList() ? "세부사업 조회" : "산출근거 분석";
    $("layout").classList.add("wide"); // 표가 넓어 사례 검색 칸은 접는다(예산서 검색과 같음)
    try { await init(); } catch (e) { $("a-head").textContent = "자료를 불러오지 못했습니다."; return; }
    $("a-setbtn").hidden = isList(); if (isList()) $("a-set").hidden = true;
    const s = state(), f = filtersOf(s), key = JSON.stringify(f) + (isList() ? "|biz" : ""), my = ++token;
    fillForm(s);
    drawTree();
    if (got.key !== key) {
      $("a-head").textContent = "불러오는 중…"; $("a-table").innerHTML = ""; $("a-pager").innerHTML = ""; window._ana = null;
      try { got = { key, res: await post("/api/lines", { filters: f, ...(isList() ? { per_biz: true } : {}) }), err: "" }; } catch (e) { got = { key, res: null, err: e.message }; }
      if (my !== token) return;
      if (got.res && got.res.error) got = { key, res: null, err: got.res.error };
    }
    if (got.err) { window._ana = null; $("a-head").textContent = got.err; $("a-table").innerHTML = ""; $("a-pager").innerHTML = ""; return; }
    const bk = key + "|" + s.dims + "|" + s.col;
    if (built.key !== bk) built = { key: bk, rows: buildRows(got.res, s.dims, s.col) };
    const rows = sortRows(filterRows(built.rows, s.f), s.dims, s.sort), cols = colValues(rows), disp = withSubtotals(rows, isList() ? [] : s.dims); // 목록은 소계 없이
    window._ana = { rows, cols, dims: s.dims, unit: s.unit };
    const pages = Math.max(1, Math.ceil((disp.length - 1) / PAGE)), page = Math.min(s.page, pages - 1);
    $("a-head").textContent = `총 ${rows.length.toLocaleString("ko-KR")}행, 예산합계 ${short(disp[0].amt)}` + (s.upto != null ? `, 기준 ${s.upto ? s.upto + "차 추경까지" : "본예산"}` : "") + (s.unit > 1 ? `, 단위 ${s.unit === 1000 ? "천원" : "백만원"}(반올림이라 합계와 아래 행의 합이 다를 수 있음, 칸에 마우스를 올리면 원 단위)` : "");
    if (!rows.length) { $("a-head").textContent = "조건에 맞는 자료가 없습니다."; $("a-table").innerHTML = ""; $("a-pager").innerHTML = ""; return; }
    drawTable(s, [disp[0], ...disp.slice(1 + page * PAGE, 1 + (page + 1) * PAGE)], cols);
    requestAnimationFrame(fit); // 표를 그린 뒤 높이를 잰다
    $("a-pager").innerHTML = pages > 1 ? `<button type="button" class="btn" data-p="${page}" ${page ? "" : "disabled"} aria-label="이전 쪽">‹</button> ${page + 1} / ${pages} <button type="button" class="btn" data-p="${page + 2}" ${page + 1 < pages ? "" : "disabled"} aria-label="다음 쪽">›</button>` : "";
  }

  function drawTable(s, disp, cols) {
    const fd = s.f.dims || {}, am = s.f.amt || {}, sortMark = (k) => (s.sort && s.sort.key === k ? (s.sort.dir > 0 ? "▲" : "▼") : "↕");
    const hb = (k, t) => `<button type="button" class="${fd[k] && fd[k].vals && fd[k].vals.length ? "on" : ""}" data-f="${k}" aria-label="${t} 거르기">▽</button><button type="button" class="${s.sort && s.sort.key === k ? "on" : ""}" data-s="${k}" aria-label="${t} 정렬">${sortMark(k)}</button>`;
    const amtOn = (am.conds || []).some((c) => c.v !== "" && c.v != null);
    let h = "<thead><tr>" + s.dims.map((d) => `<th>${TITLE[d]} ${hb(d, TITLE[d])}</th>`).join("") +
      `<th class="sum">예산합계 <button type="button" class="${amtOn ? "on" : ""}" data-f="amt" aria-label="예산합계 거르기">▽</button><button type="button" class="${s.sort && s.sort.key === "amt" ? "on" : ""}" data-s="amt" aria-label="금액순 정렬">${sortMark("amt")}</button></th>` +
      cols.map((c) => `<th>${esc(c)}</th>`).join("") + "</tr></thead><tbody>";
    const sk = s.dims.indexOf(subLevel(s.dims)), money = (x) => `${cols.map((c) => ntd(x.cols[c] || 0, s)).join("")}`;
    let prev = null;
    disp.forEach((x, i) => {
      if (x.t === "total") { h += `<tr class="tot"><td colspan="${s.dims.length}">${x.label}</td>${ntd(x.amt, s, "n sum")}${money(x)}</tr>`; return; }
      const r = x.row, same = (k) => !isList() && prev && s.dims.slice(0, k + 1).every((d) => (d === "biz" ? prev.biz === r.biz && prev.v.biz === r.v.biz : prev.v[d] === r.v[d]));
      if (x.t === "sub") {
        h += `<tr class="sub${sub(r) ? " rl" : ""}" data-b="${sub(r) ? r.biz : ""}"${sub(r) ? ' tabindex="0"' : ""}>${s.dims.slice(0, sk).map((d, k) => `<td class="${same(k) ? "e" : ""}">${same(k) ? "" : esc(r.v[d])}</td>`).join("")}` +
          `<td colspan="${s.dims.length - sk}">${esc(x.label)}</td>${ntd(x.amt, s, "n sum")}${money(x)}</tr>`;
        prev = { v: Object.fromEntries(s.dims.slice(0, sk + 1).map((d) => [d, r.v[d]])), biz: r.biz };
        return;
      }
      h += `<tr${r.biz != null ? ` class="rl" data-b="${r.biz}" tabindex="0"` : ""}>${s.dims.map((d, k) => { const e = same(k); return `<td class="${WRAP[d] || ""}${e ? " e" : ""}">${e ? "" : esc(r.v[d])}</td>`; }).join("")}` +
        `${ntd(x.amt, s, "n sum")}${money(x)}</tr>`;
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

  // 조건 팝업: 왼쪽 전체 목록(찾기·체크), 오른쪽 고른 목록. 목록은 지금 지역·다른 조건 안의 값(금액 큰 순 500개)
  let pk = null, pyeonAll = null;
  async function openPick(dim) {
    const s = draft, sel = new Map();
    if (dim === "region") { if (s.all) sel.set("all", "전국"); s.uppers.forEach((u) => sel.set("u:" + u, `${u} 전체`)); s.gov.forEach((c) => sel.set(c, govName(c))); }
    else (s.pick[dim] || []).forEach((v) => sel.set(v, pname(dim, v)));
    if (s.like && s.like[dim]) sel.set("~like:" + s.like[dim], `'${s.like[dim]}' 포함 전체`);
    pk = { dim, sel, items: [], more: false, tok: 0 };
    $("a-pick-t").textContent = `${CTITLE[dim]} 고르기`; $("a-pq").value = "";
    drawSel(); $("a-pick").showModal(); $("a-pq").focus();
    await loadItems();
  }
  async function loadItems() {
    const q = $("a-pq").value.trim(), my = ++pk.tok, dim = pk.dim;
    let items = [], more = false, err = "";
    if (dim === "region") {
      const ups = [...new Set(B.lafs.map((l) => l[1]))];
      items = [["all", "전국"], ...ups.map((u) => ["u:" + u, `${u} 전체`]), ...[...B.lafs].sort((a, b) => (a[1] + a[2]).localeCompare(b[1] + b[2], "ko")).map((l) => [l[0], `${l[1]} ${l[2]}`])];
    } else {
      $("a-pl").innerHTML = '<div class="m">불러오는 중…</div>';
      try {
        const up = Object.fromEntries((UP[dim] || []).filter((k) => draft.pick[k]).map((k) => [k, draft.pick[k]]));
        const body = { dim, filters: filtersOf({ ...draft, pick: up, upto: null }), q: dim === "pyeon" ? "" : q };
        const r = dim === "pyeon" && pyeonAll && pyeonAll.key === JSON.stringify(body) ? pyeonAll.r : await post("/api/values", body, 30000);
        if (dim === "pyeon") pyeonAll = { key: JSON.stringify(body), r };
        if (r.error) throw new Error(r.error);
        items = r.values.map(([v, a]) => [v, pname(dim, v), a]); more = r.more;
      } catch (e) { err = e.message; }
    }
    if (my !== pk.tok) return;
    if (q && (dim === "region" || dim === "pyeon")) items = items.filter((x) => x[1].includes(q));
    if (q && LIKE[dim]) items.unshift(["~like:" + q, `'${q}' 포함 전체`]);  // 정책도움e 의 글자 입력 칸처럼 부분 일치로 거르기
    pk.items = items; pk.more = more;
    if (err) { $("a-pl").innerHTML = `<div class="m">${esc(err)}</div>`; $("a-pn").textContent = ""; $("a-pl-h").textContent = "전체 목록"; return; }
    $("a-pl-h").textContent = `전체 목록(${items.length.toLocaleString("ko-KR")}${more ? "+" : ""})`;
    $("a-pl").innerHTML = items.map(([v, t, a], i) => `<label><input type="checkbox" data-i="${i}" ${pk.sel.has(v) ? "checked" : ""}><span>${esc(t)}</span>${a != null ? `<span class="a">${short(a)}</span>` : ""}</label>`).join("") || '<div class="m">없음</div>';
    $("a-pn").textContent = more ? "금액 큰 500개만 보입니다. 찾기로 좁혀 주세요." : "";
  }
  function drawSel() {
    $("a-ps-h").textContent = `고른 목록(${pk.sel.size})`;
    $("a-ps").innerHTML = [...pk.sel].map(([v, t]) => `<button type="button" data-v="${esc(v)}" aria-label="${esc(t)} 빼기">${esc(t)}</button>`).join("") || '<div class="m">없음(전체)</div>';
  }
  $("a-pl").onchange = (e) => {
    const i = e.target.dataset.i; if (i == null) return;
    const [v, t] = pk.items[+i];
    if (!e.target.checked) pk.sel.delete(v);
    else if (pk.sel.size >= PICK_MAX) { e.target.checked = false; $("a-pn").textContent = `${PICK_MAX}개까지 고를 수 있습니다.`; return; }
    else {
      if (pk.dim === "region") { if (v === "all") pk.sel.clear(); else pk.sel.delete("all"); } // 전국은 다른 지역과 같이 고르지 않는다
      if (v.startsWith("~like:")) [...pk.sel.keys()].filter((x) => x.startsWith("~like:")).forEach((x) => pk.sel.delete(x)); // 포함 조건은 하나
      pk.sel.set(v, t);
      if (pk.dim === "region") $("a-pl").querySelectorAll("input").forEach((x) => (x.checked = pk.sel.has(pk.items[+x.dataset.i][0])));
    }
    drawSel();
  };
  $("a-ps").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    pk.sel.delete(b.dataset.v); drawSel();
    $("a-pl").querySelectorAll("input").forEach((x) => (x.checked = pk.sel.has(pk.items[+x.dataset.i][0])));
  };
  let qt = 0;
  $("a-pq").oninput = () => { clearTimeout(qt); qt = setTimeout(loadItems, 250); };
  $("a-pq").onkeydown = (e) => { if (e.key === "Enter") e.preventDefault(); };
  $("a-pclear").onclick = () => { pk.sel.clear(); drawSel(); $("a-pl").querySelectorAll("input").forEach((x) => (x.checked = false)); };
  function applyPick() {
    const keys = [...pk.sel.keys()];
    if (pk.dim === "region") {
      draft.all = keys.includes("all");
      draft.uppers = draft.all ? [] : keys.filter((k) => k.startsWith("u:")).map((k) => k.slice(2));
      draft.gov = draft.all ? [] : keys.filter((k) => /^\d{7}$/.test(k));
    } else {
      const lk = keys.find((x) => x.startsWith("~like:")), vs = keys.filter((x) => !x.startsWith("~like:"));
      if (vs.length) draft.pick[pk.dim] = vs; else delete draft.pick[pk.dim];
      if (lk) draft.like[pk.dim] = lk.slice(6); else delete draft.like[pk.dim];
    }
    drawFields();
    apply(draft);  // 고르면 바로 조회
  }
  function apply(d) {
    const none = !d.all && !d.uppers.length && !d.gov.length;
    setParams({ a_all: d.all ? "1" : "", a_upper: d.uppers.join(","), a_gov: d.gov.join(",") || (d.all || d.uppers.length ? "" : none ? "-" : ""),
      a_p: Object.keys(d.pick).length ? JSON.stringify(d.pick) : "", a_l: Object.keys(d.like || {}).length ? JSON.stringify(d.like) : "", a_aid: d.aid, a_f: "", a_page: "" });
  }
  $("a-pick").addEventListener("close", () => { if ($("a-pick").returnValue === "ok") applyPick(); $("a-pick").returnValue = ""; });
  $("aq-grid").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "aq-add") { const m = $("aq-menu"); m.hidden = !m.hidden; b.setAttribute("aria-expanded", String(!m.hidden)); return; }
    $("aq-menu").hidden = true;
    if (b.dataset.x) { const k = b.dataset.x; if (k === "aid") draft.aid = ""; else { delete draft.pick[k]; delete draft.like[k]; } apply(draft); return; }
    if (b.dataset.aid) { draft.aid = b.dataset.aid; apply(draft); return; }
    if (b.dataset.c) openPick(b.dataset.c);
  };
  document.addEventListener("click", (e) => { if (!e.target.closest("#aq-grid")) { const m = $("aq-menu"); if (m) m.hidden = true; } });
  $("aq-upto").onchange = (e) => setParams({ a_upto: e.target.value, a_page: "" }); // 차수 기준은 다시 조회
  $("aq-unit").onchange = (e) => setParams({ a_unit: e.target.value === "1" ? "" : e.target.value }); // 단위는 표시만 바꾸므로 바로 적용
  $("aq").onsubmit = (e) => e.preventDefault();
  $("aq-reset").onclick = () => { const d = draftOf(state()); d.pick = {}; d.like = {}; d.aid = ""; apply(d); };  // 지역은 둔다
  // 표 상자를 화면 아래 끝까지: 스크롤은 표 상자 하나만, 가로 스크롤바는 늘 화면 맨 아래
  const fit = () => {
    const w = $("a-wrap"); if (route() !== "book" || !["list", "analysis"].includes(bkMode()) || !w.offsetParent) return;
    const h = Math.max(320, innerHeight - (w.getBoundingClientRect().top + scrollY) - 64); // 카드 안쪽 16 + main 아래 48
    w.style.height = h + "px";
    const t = $("a-tree");  // PC: 분류 트리 아래 끝을 표 아래 끝에 맞춘다(트리가 길어 페이지가 넘치지 않게)
    t.style.maxHeight = innerWidth >= 992 ? Math.max(240, w.getBoundingClientRect().top + h - t.getBoundingClientRect().top) + "px" : "";
    const over = document.documentElement.scrollHeight - innerHeight; // 아래 여백 등으로 페이지가 아직 넘치면 그만큼 줄인다
    if (over > 0) w.style.height = Math.max(320, h - over) + "px";
  };
  addEventListener("resize", fit);
  $("a-setbtn").onclick = () => { const o = $("a-set").hidden; $("a-set").hidden = !o; $("a-setbtn").setAttribute("aria-expanded", String(o)); fit(); };
  $("a-dims").onchange = () => {
    const on = [...$("a-dims").querySelectorAll("input:checked")].map((i) => i.value);
    setParams({ a_dims: on.join(",") === A_DEFAULT.join(",") ? "" : on.join(",") || "gov", a_f: "", a_sort: "", a_page: "" });
  };
  $("a-col").onchange = () => setParams({ a_col: $("a-col").value === "fund" ? "" : $("a-col").value });
  $("a-reset").onclick = () => setParams({ a_f: "", a_sort: "", a_page: "" });
  $("a-csv").onclick = () => { const a = window._ana; if (a) downloadCsv(isList() ? "세부사업조회.csv" : "산출근거분석.csv", analysisCsv(a.rows, a.dims, a.cols, a.unit)); };
  $("a-table").onkeydown = (e) => { const tr = e.key === "Enter" && e.target.matches("tr[data-b]") && e.target; if (tr && tr.dataset.b !== "") openBiz(+tr.dataset.b); };
  $("a-pager").onclick = (e) => { const p = e.target.dataset.p; if (p) { setParams({ a_page: p === "1" ? "" : p }); $("a-wrap").scrollTop = 0; } };
  $("a-table").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) {  // 행을 한 번 누르면 세부사업 상세(글자를 끌어 고르는 중이면 열지 않음)
      const tr = e.target.closest("tr[data-b]");
      if (tr && tr.dataset.b !== "" && !String(window.getSelection())) openBiz(+tr.dataset.b);
      return;
    }
    if (b.dataset.f) openFilter(b.dataset.f);
    if (b.dataset.s) { const s = state(), k = b.dataset.s, dir = s.sort && s.sort.key === k ? -s.sort.dir : k === "amt" ? -1 : 1; setParams({ a_sort: `${k}:${dir}`, a_page: "" }); }
  };
  $("a-dlg").addEventListener("close", () => { if ($("a-dlg").returnValue === "ok") applyFilter(false); $("a-dlg").returnValue = ""; });
  $("a-dclear").onclick = () => { applyFilter(true); $("a-dlg").close(); };

  // 왼쪽 분류 트리(최대 3단계). 세부사업 조회: 기능별(분야>부문>정책사업), 부서별(부서>정책사업>단위사업). 산출근거 분석: 지역별(광역>자치단체), 과목별(편성목>통계목).
  // 위 단계 칸은 누르면 펼치고 접기만, 맨 아래 칸은 누르면 그것으로 조건을 정해 조회하고 오른쪽 상세에 보인다. 자료는 /api/tree 한 번(지역은 summary.json).
  const TREE = { list: { fld: ["fld", "sect", "pbiz"], dept: ["dept", "pbiz", "ubiz"] }, analysis: { area: ["region"], pyeon: ["pyeon", "stmk"] } };
  const TREE_T = { fld: "기능별", dept: "부서별", area: "지역별", pyeon: "과목별" };
  const LV_T = { fld: "분야", sect: "부문", pbiz: "정책사업", ubiz: "단위사업", dept: "부서", pyeon: "편성목", stmk: "통계목", upper: "광역", gov: "자치단체" };
  const tmode = { list: "fld", analysis: "area" }, topen = new Set(), tcache = new Map();
  let SUMM = null, ttok = 0, tkey = "", troot = null, tmore = false;
  function tlevels() { const m = TREE[bkMode()]; return m ? m[tmode[bkMode()]] : []; }
  const tq = () => $("a-tq").value.trim();
  const ARROW = '<svg class="arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  const tk = (path) => JSON.stringify(path);
  // 평평한 행 [값1, 값2, (값3), 금액, 행 수, 세부사업 수] → 칸 { v, label, lv, a, n, nb, code, kids }
  function nest(rows, dims) {
    const root = { kids: new Map(), a: 0 };
    for (const r of rows) {
      let node = root; root.a += r.amt;
      r.path.forEach((v, i) => {
        if (!node.kids.has(v)) node.kids.set(v, { v, label: r.labels ? r.labels[i] : pname(dims[i], v), lv: i, a: 0, n: 0, nb: 0, kids: i < r.path.length - 1 ? new Map() : null, code: i === r.path.length - 1 ? r.code : "" });
        node = node.kids.get(v); node.a += r.amt; node.n += r.n || 0; node.nb += r.nb || 0;
      });
    }
    return root;
  }
  async function tdata(s) {  // 지금 조건(트리 단계 조건은 뺀 것)의 트리 전체
    const dims = tlevels();
    if (dims[0] === "region") {
      SUMM = SUMM || (await (await fetch("data/summary.json")).json());
      const rows = Object.keys(SUMM.scopes).slice(1).flatMap((u) => SUMM.scopes[u].rows.map((r) => ({ path: [u, r[1]], labels: [u, r[0]], code: r[1], amt: r[6] })));
      return { root: nest(rows, ["upper", "gov"]), more: false };
    }
    const pick = { ...s.pick }, like = { ...s.like };
    dims.forEach((d) => { delete pick[d]; delete like[d]; });
    const body = { dims, filters: filtersOf({ ...s, pick, like }) }, k = JSON.stringify(body);
    if (!tcache.has(k)) tcache.set(k, post("/api/tree", body, 40000).then((r) => { if (r.error) throw new Error(r.error); return r; }).catch((e) => { tcache.delete(k); throw e; }));
    const r = await tcache.get(k);
    return { root: nest(r.rows.map((x) => ({ path: x.slice(0, dims.length), amt: x[dims.length], n: x[dims.length + 1], nb: x[dims.length + 2] })), dims), more: r.more };
  }
  function tselPath(s) {  // 지금 조건에서 고른 맨 아래 칸의 경로(없으면 null)
    const dims = tlevels();
    if (dims[0] === "region") {
      if (s.gov.length !== 1 || s.uppers.length || s.all) return null;
      const l = B.lafs.find((x) => x[0] === s.gov[0]); return l ? [l[1], l[0]] : null;
    }
    const p = dims.map((d) => ((s.pick[d] || []).length === 1 ? s.pick[d][0] : null));
    return p.every((v) => v != null) ? p : null;
  }
  function tnodeHtml(node, path, s, q, sel) {
    const p = [...path, node.v], key = tk(p), leaf = !node.kids, lv = p.length;
    const hit = (n) => n.label.includes(q) || (n.kids && [...n.kids.values()].some(hit));
    if (q && !hit(node)) return "";
    const open = !leaf && (!!q || topen.has(key));
    const name = q ? esc(node.label).split(esc(q)).join(`<mark>${esc(q)}</mark>`) : esc(node.label);
    const on = leaf && sel === key, cnt = node.nb ? `, 세부사업 ${node.nb.toLocaleString("ko-KR")}개` : "";
    const kids = open ? [...node.kids.values()].map((k) => tnodeHtml(k, p, s, q, sel)).join("") : "";
    return `<li class="${open ? "open" : ""}"><button type="button" class="node${on ? " sel" : ""}" data-k="${esc(key)}" role="treeitem" aria-level="${lv}" ${leaf ? `aria-selected="${on}"` : `aria-expanded="${open}"`}>` +
      `${leaf ? '<span class="arrow"></span>' : ARROW}<span class="name">${name}</span><span class="ta" title="${esc(won(node.a) + cnt)}">${short(node.a)}</span></button>` +
      (leaf ? "" : `<div class="kids"><ul role="group">${kids}</ul></div>`) + "</li>";
  }
  function tdraw() {
    const s = state(), q = tq(), sp = tselPath(s), sel = sp ? tk(sp) : "";
    if (sp) sp.slice(0, -1).forEach((_, i) => topen.add(tk(sp.slice(0, i + 1))));  // 고른 칸의 위 단계는 펼쳐 둔다
    const html = troot ? [...troot.kids.values()].map((n) => tnodeHtml(n, [], s, q, sel)).join("") : "";
    $("a-tbody").innerHTML = `<ul class="tree" role="tree">${html || '<li class="empty">일치하는 항목이 없습니다</li>'}</ul>` + (tmore ? '<div class="m">금액 큰 2만 개만 보입니다. 지역을 좁혀 주세요.</div>' : "");
    tdetail(s, sp);
    requestAnimationFrame(fit);
  }
  function tfind(path) { let n = troot; for (const v of path) { n = n && n.kids && n.kids.get(v); } return n; }
  function tdetail(s, sp) {  // 오른쪽 상세: 고른 칸의 제목, 경로, 단계, 금액
    const box = $("a-detail"), dims = tlevels(), n = sp && troot && tfind(sp);
    if (!n) { box.hidden = true; return; }
    const lvs = dims[0] === "region" ? ["upper", "gov"] : dims, crumbs = sp.map((_, i) => tfind(sp.slice(0, i + 1)).label);
    const share = troot.a ? ` 분류 전체의 ${pct(n.a / troot.a)}입니다.` : "";
    box.innerHTML = `<ol class="crumb" aria-label="경로">${crumbs.map((c) => `<li>${esc(c)}</li>`).join("")}</ol>` +
      `<div class="dt"><h3>${esc(n.label)}</h3><span class="badge">${LV_T[lvs[lvs.length - 1]]}</span>${dims[0] === "region" ? "" : '<button type="button" class="chip" id="a-tclear">선택 해제</button>'}</div>` +
      `<p class="m">${dims[0] !== "region" && s.upto != null ? (s.upto ? s.upto + "차 추경까지" : "본예산") : "최종예산"} ${short(n.a)}원${n.nb ? `, 세부사업 ${n.nb.toLocaleString("ko-KR")}개` : ""}.${share}</p>`;
    box.hidden = false;
  }
  async function drawTree(force) {
    const m = bkMode(), s = state();
    if (!TREE[m]) return;
    const k = JSON.stringify([m, tmode[m], tlevels()[0] === "region" ? "" : (() => { const p = { ...s.pick }, l = { ...s.like }; tlevels().forEach((d) => { delete p[d]; delete l[d]; }); return filtersOf({ ...s, pick: p, like: l }); })()]);
    $("a-tmodes").innerHTML = Object.keys(TREE[m]).map((t) => `<button type="button" class="chip${tmode[m] === t ? " on" : ""}" data-tm="${t}">${TREE_T[t]}</button>`).join("");
    if (!force && k === tkey && troot) { tdraw(); return; }  // 자료는 같고 고른 칸만 바뀜
    tkey = k; const my = ++ttok;
    $("a-tbody").innerHTML = '<div class="m">불러오는 중…</div>';
    try { const d = await tdata(s); if (my !== ttok) return; troot = d.root; tmore = d.more; }
    catch (e) { if (my === ttok) { troot = null; $("a-tbody").innerHTML = `<div class="m">${esc(e.message)}</div>`; $("a-detail").hidden = true; } return; }
    tdraw();
  }
  function ttoggle(li, on) {  // 다시 그리지 않고 class 만 바꿔 펼침 움직임이 보이게
    const b = li.querySelector(":scope > .node"), key = b.dataset.k, kids = li.querySelector(":scope > .kids > ul");
    if (on && !kids.children.length) { const node = tfind(JSON.parse(key)), s = state(), sp = tselPath(s); kids.innerHTML = [...node.kids.values()].map((n) => tnodeHtml(n, JSON.parse(key), s, "", sp ? tk(sp) : "")).join(""); }
    li.classList.toggle("open", on); b.setAttribute("aria-expanded", String(on));
    on ? topen.add(key) : topen.delete(key);
  }
  $("a-tree").addEventListener("toggle", () => requestAnimationFrame(fit));
  $("a-tq").oninput = () => { if (troot) tdraw(); };
  $("a-topen").onclick = () => {  // 전체 펼치기: 위 단계 칸을 모두 연다
    const walk = (n, p) => { if (!n.kids) return; if (p.length) topen.add(tk(p)); n.kids.forEach((k) => walk(k, [...p, k.v])); };
    if (troot) { walk(troot, []); tdraw(); }
  };
  $("a-tclose").onclick = () => { topen.clear(); if (troot) tdraw(); };
  $("a-detail").onclick = (e) => {
    if (e.target.id !== "a-tclear") return;
    const d = draftOf(state()); tlevels().forEach((x) => { delete d.pick[x]; delete d.like[x]; }); apply(d);
  };
  $("a-tree").onclick = (e) => {
    const m = bkMode(), b = e.target.closest("button"); if (!b) return;
    if (b.dataset.tm) { tmode[m] = b.dataset.tm; topen.clear(); $("a-tq").value = ""; troot = null; tkey = ""; render(); return; }
    if (!b.dataset.k) return;
    const p = JSON.parse(b.dataset.k), node = tfind(p); if (!node) return;
    if (node.kids) { ttoggle(b.parentElement, !b.parentElement.classList.contains("open")); return; }
    const s = state(), d = draftOf(s), dims = tlevels(), sp = tselPath(s);
    if (dims[0] === "region") { d.all = false; d.uppers = []; d.gov = [node.code]; }
    else {
      dims.forEach((x) => { delete d.pick[x]; delete d.like[x]; });
      if (!(sp && tk(sp) === b.dataset.k)) p.forEach((v, i) => (d.pick[dims[i]] = [v]));  // 고른 칸을 다시 누르면 해제
    }
    apply(d);
  };
  $("a-tbody").addEventListener("keydown", (e) => {  // 위아래 이동, 오른쪽 펼치기, 왼쪽 접기
    const nodes = [...$("a-tbody").querySelectorAll(".node")].filter((x) => x.offsetParent && !x.closest("li:not(.open) > .kids")), i = nodes.indexOf(document.activeElement);
    if (i < 0) return;
    const b = nodes[i], li = b.parentElement, parent = !!li.querySelector(":scope > .kids");
    if (e.key === "ArrowDown") nodes[Math.min(i + 1, nodes.length - 1)].focus();
    else if (e.key === "ArrowUp") nodes[Math.max(i - 1, 0)].focus();
    else if (e.key === "ArrowRight" && parent && !li.classList.contains("open")) ttoggle(li, true);
    else if (e.key === "ArrowLeft" && parent && li.classList.contains("open")) ttoggle(li, false);
    else return;
    e.preventDefault();
  });
  window.addEventListener("hashchange", render);
  render();
})();
