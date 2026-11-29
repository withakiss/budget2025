// 예산서 검색 탭(#budget): 조건 검색 → 왼쪽 트리 · 예산서 목록 · 비정형 분석, 체크한 예산서 비교 · AI 질문 · CSV.
// 서버(/api/budget_search·budget_rows·pivot·compare·ask)는 조건 계산만 하고, 트리·정렬·페이지는 biz.json 으로 브라우저에서 한다.
const B_LEVELS = { fld: ["fld", "sect", "gov", "pbiz", "ubiz", "biz"], area: ["upper", "gov", "fld", "pbiz", "ubiz", "biz"] };
const B_PICK = 10, B_PAGE = 50, B_CSV_MAX = 20000;
const B_EXTRA_KEYS = ["biz_ids", "upper", "government", "type", "pop_band", "account", "field", "sector", "stat_item", "stat_group", "fund", "version_kind", "policy_business", "unit_business", "dept"];
const B_DIMS = [["government", "자치단체"], ["upper", "광역"], ["type", "자치단체 유형"], ["pop_band", "인구 구간"], ["account", "회계"], ["field", "분야"], ["sector", "부문"],
  ["policy_business", "정책사업"], ["unit_business", "단위사업"], ["dept", "부서"], ["stat_item", "통계목"], ["stat_group", "통계목 묶음"], ["fund", "재원"], ["version_kind", "차수 종류"]];
const B_VALS = [["final", "최종"], ["original", "당초"], ["change", "증감액"], ["change_rate", "증감률"], ["count", "세부사업 수"], ["share", "비중"], ["per_capita", "1인당"], ["budget_ratio", "전체 예산 대비"]];
const B_LINE_KEYS = ["account", "stat_item", "stat_group", "fund", "version_kind"]; // 줄 단위 조건 → 목록에 '조건 해당액'
const B_NODE_FILTER = { fld: "field", sect: "sector", gov: "government", upper: "upper", pbiz: "policy_business", ubiz: "unit_business" };
const B_ADD = ["original", "final", "change"]; // 더해서 만들 수 있는 값('그 밖' 묶음)

function bKey(B, k, i) {
  const C = B.cols;
  if (k === "fld") return B.fields[C.fld[i]][0];
  if (k === "sect") return B.sects[C.sect[i]][0];
  if (k === "gov") return B.lafs[C.laf[i]][0];
  if (k === "upper") return B.lafs[C.laf[i]][1];
  if (k === "pbiz") return B.pbizs[C.pbiz[i]];
  if (k === "ubiz") return B.ubiz[C.ubiz[i]];
  return i;
}
function bLabel(B, k, i) {
  const C = B.cols, l = B.lafs[C.laf[i]];
  return k === "fld" ? B.fields[C.fld[i]][1] : k === "sect" ? B.sects[C.sect[i]][1] : k === "gov" ? `${l[1]} ${l[2]}` : k === "biz" ? B.names[C.name[i]] : String(bKey(B, k, i));
}
const inPath = (B, i, path) => path.every((p) => bKey(B, p.k, i) === p.v);

// 트리 한 단계: path 아래 다음 단계 묶음(세부사업 수·당초·최종, 최종 큰 순)
function treeChildren(B, ids, path, mode) {
  const k = B_LEVELS[mode][path.length];
  if (!k) return [];
  const g = new Map();
  for (const i of ids) {
    if (!inPath(B, i, path)) continue;
    const v = bKey(B, k, i);
    let r = g.get(v);
    if (!r) g.set(v, (r = { k, v, label: bLabel(B, k, i), n: 0, bon: 0, fin: 0 }));
    r.n++; r.bon += B.cols.bon[i]; r.fin += B.cols.fin[i];
  }
  return [...g.values()].sort((a, b) => b.fin - a.fin);
}

function sortIds(B, ids, key) {
  if (key === "rel") return Array.from(ids); // 뜻 검색: 서버가 준 관련도 순
  const C = B.cols, a = Array.from(ids), by = (f) => (x, y) => f(y) - f(x) || x - y;
  if (key === "bon") return a.sort(by((i) => C.bon[i]));
  if (key === "chg") return a.sort(by((i) => (C.bon[i] ? (C.fin[i] - C.bon[i]) / C.bon[i] : -1e18)));
  if (key === "name") return a.sort((x, y) => C.name[x] - C.name[y] || C.fin[y] - C.fin[x]); // names 는 이미 가나다순
  if (key === "gov") {
    const rank = new Map([...B.lafs.keys()].sort((p, q) => (B.lafs[p][1] + B.lafs[p][2]).localeCompare(B.lafs[q][1] + B.lafs[q][2], "ko")).map((l, k) => [l, k]));
    return a.sort((x, y) => rank.get(C.laf[x]) - rank.get(C.laf[y]) || C.fin[y] - C.fin[x]);
  }
  return a.sort(by((i) => C.fin[i]));
}

// s = 탭 조건, g = 위쪽 공통 조건(광역·유형·회계·인구) → 서버 조건
function filtersOf(s, g = {}) {
  const f = {};
  if (g.upper) f.upper = g.upper;
  if (g.type) f.type = g.type;
  if (g.acct) f.account = g.acct;
  if (g.pop) f.pop_band = g.pop;
  if (s.gov && s.gov.length) f.governments = s.gov;
  if (s.fld) f.field = s.fld;
  if (s.sect) f.sector = s.sect;
  if (s.stat) f.stat_item = s.stat;
  if (s.name) f.name_contains = s.name;
  if (s.text) f[s.tmode === "meaning" ? "text_meaning" : "text_contains"] = s.text;
  const lo = s.min ? Math.round(s.min * 1e4) : null, hi = s.max ? Math.round(s.max * 1e4) : null; // 입력은 만원
  if (s.amt === "line") { if (lo != null || hi != null) f.line_amount = [lo, hi]; }
  else { const k = s.amt === "bon" ? "original" : "final"; if (lo != null) f["min_" + k] = lo; if (hi != null) f["max_" + k] = hi; }
  Object.assign(f, s.extra || {});
  if (typeof f.biz_ids === "string") f.biz_ids = f.biz_ids.split(",").map(Number).filter(Number.isInteger); // '체크한 예산서만' 에서 넘어온 범위
  return f;
}
const nodeFilters = (path) => Object.fromEntries(path.map((p) => [B_NODE_FILTER[p.k], p.v]));

// 비정형 분석 셀을 누르면 그 행·열 값을 검색 조건으로
function drill(dim, v) {
  if (v == null || v === "" || v === "그 밖") return {};
  const s = String(v);
  if (dim === "government" || dim === "stat_item") return { [dim]: s.split(" ")[0] };
  if (["policy_business", "unit_business", "dept"].includes(dim)) {
    const name = s.slice(s.indexOf(" · ") + 3);
    return name ? { government: s.split(" ")[0], [dim]: name } : {};
  }
  return { [dim]: s };
}
function dimLabel(dim, v) {
  if (v == null || v === "") return "(없음)";
  const s = String(v);
  if (dim === "government") return s.split(" ").slice(1).join(" ");
  if (["policy_business", "unit_business", "dept"].includes(dim)) return s.split(" ").slice(1).join(" ") || "(없음)";
  if (dim === "pop_band") return { lt5: "5만 미만", "5to10": "5만~10만", "10to50": "10만~50만", ge50: "50만 이상" }[s] || s;
  return s;
}

// 서버 피벗 결과 → 표(열은 상위 maxCols 개, 나머지는 '그 밖' — 당초·최종·증감액만 더함)
function pivotMatrix(res, maxCols = 30) {
  const R = res.row, Cc = res.col;
  if (!Cc) return { cols: [], rows: res.cells.map((c) => ({ key: c[R], cells: {}, total: c })), colTotals: {}, total: res.total, other: false };
  const order = res.col_totals.map((c) => c[Cc]), keep = order.slice(0, maxCols), keepSet = new Set(keep), other = order.length > maxCols;
  const add = (o, c) => { for (const k of B_ADD) if (k in c) o[k] = (o[k] || 0) + (c[k] || 0); return o; };
  const rows = new Map(res.row_totals.map((t) => [t[R], { key: t[R], cells: {}, total: t }]));
  for (const c of res.cells) {
    const r = rows.get(c[R]);
    if (!r) continue;
    if (keepSet.has(c[Cc])) r.cells[c[Cc]] = c;
    else add(r.cells["그 밖"] || (r.cells["그 밖"] = { other: true }), c);
  }
  const colTotals = Object.fromEntries(res.col_totals.filter((c) => keepSet.has(c[Cc])).map((c) => [c[Cc], c]));
  if (other) colTotals["그 밖"] = res.col_totals.filter((c) => !keepSet.has(c[Cc])).reduce(add, { other: true });
  return { cols: other ? [...keep, "그 밖"] : keep, rows: [...rows.values()], colTotals, total: res.total, other };
}

// ── CSV 행 ──
function listCsv(B, ids, max = B_CSV_MAX) {
  const C = B.cols;
  return [["biz_id", "광역", "자치단체", "분야", "부문", "정책사업", "단위사업", "세부사업", "회계", "당초(원)", "최종(원)"],
    ...ids.slice(0, max).map((i) => { const l = B.lafs[C.laf[i]];
      return [i, l[1], l[2], B.fields[C.fld[i]][1], B.sects[C.sect[i]][1], B.pbizs[C.pbiz[i]], B.ubiz[C.ubiz[i]], B.names[C.name[i]], B.accts[C.acct[i]], C.bon[i], C.fin[i]]; })];
}
function summaryCsv(cmp) {
  const out = [["biz_id", "광역", "자치단체", "세부사업", "구분", "항목", "당초(원)", "최종(원)"]];
  for (const d of cmp.items) {
    const head = [d.biz_id, d.upper, d.government, d.business];
    out.push([...head, "합계", "", d.original, d.final]);
    d.by_stat_item.forEach((s) => out.push([...head, "통계목", `${s.stat_item_code} ${s.stat_item}`, s.original, s.final]));
    d.by_fund.forEach((s) => out.push([...head, "재원", s.fund, s.original, s.final]));
  }
  return out;
}
function linesCsv(cmp) {
  const nm = Object.fromEntries(cmp.items.map((d) => [d.biz_id, [d.upper, d.government, d.business]]));
  return [["biz_id", "광역", "자치단체", "세부사업", "차수", "차수 종류", "확정일", "단계", "통계목 코드", "통계목", "재원", "회계", "산출내역", "계산식", "금액(원)"],
    ...cmp.lines.map((l) => [l.biz_id, ...(nm[l.biz_id] || ["", "", ""]), l.version, l.kind, l.confirmed, l.lvl, l.stmk_cd, l.stmk_nm, l.fund_nm, l.acct, l.text, l.detail, l.amt])];
}
function pivotCsv(m, res) {
  const vals = res.values, vl = (k) => (B_VALS.find((v) => v[0] === k) || [k, k])[1];
  const head = [(B_DIMS.find((d) => d[0] === res.row) || [res.row, res.row])[1]];
  for (const c of m.cols) for (const v of vals) head.push(`${dimLabel(res.col, c)} ${vl(v)}`);
  for (const v of vals) head.push(`합계 ${vl(v)}`);
  const cell = (o, v) => (o && o[v] != null ? o[v] : "");
  return [head, ...m.rows.map((r) => [dimLabel(res.row, r.key), ...m.cols.flatMap((c) => vals.map((v) => cell(r.cells[c], v))), ...vals.map((v) => cell(r.total, v))]),
    ...(m.cols.length ? [["합계", ...m.cols.flatMap((c) => vals.map((v) => cell(m.colTotals[c], v))), ...vals.map((v) => cell(m.total, v))]] : [])];
}

if (typeof module !== "undefined") module.exports = { treeChildren, sortIds, filtersOf, nodeFilters, drill, dimLabel, pivotMatrix, listCsv, summaryCsv, linesCsv, pivotCsv, inPath, B_PICK };
else (() => {
  const API = safeApi(new URLSearchParams(location.search).get("api2"), "https://budget.tail792642.ts.net");
  let B = null, O = null, token = 0, found = { key: "", ids: [] }, sorted = { key: "", ids: [] }, extras = new Map(), piv = { key: "", res: null, err: "" };
  let cmp = { key: "", data: null }, showCmp = false, showAi = false, history = [], expanded = new Set(['[]']);
  const N = (v) => (v == null || isNaN(Number(v)) ? null : Number(v));
  const fmtV = (k, v) => (v == null ? "-" : ["original", "final", "change"].includes(k) ? short(v) : ["change_rate", "share", "budget_ratio"].includes(k) ? pct(v, k === "change_rate") : k === "per_capita" ? Number(v).toLocaleString("ko-KR") + "원" : Number(v).toLocaleString("ko-KR"));
  const msg = (t) => ($("b-msg").textContent = t);

  async function post(path, body, ms = 20000) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(API + path, { method: "POST", body: JSON.stringify(body), signal: c.signal }); // text/plain: 사전 확인 요청 없이
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      return j;
    } catch (e) { throw new Error(e.name === "AbortError" ? "서버 응답이 늦습니다. 잠시 후 다시 해 주세요." : e.message === "Failed to fetch" ? "검색 서버에 연결하지 못했습니다." : e.message); }
    finally { clearTimeout(t); }
  }

  function state() {
    const p = params(), js = (k, d) => { try { return JSON.parse(p.get(k) || "") ?? d; } catch { return d; } };
    const x = js("b_x", {}), extra = {};
    if (x && typeof x === "object") for (const k of B_EXTRA_KEYS) if (typeof x[k] === "string" && x[k]) extra[k] = x[k];
    const mode = p.get("b_tree") === "area" ? "area" : "fld", lv = B_LEVELS[mode];
    const node = (Array.isArray(js("b_node", [])) ? js("b_node", []) : []).slice(0, 5).filter((e, k) => Array.isArray(e) && e[0] === lv[k] && typeof e[1] === "string").map(([k, v]) => ({ k, v }));
    const ids = (p.get("b_sel") || "").split(",").filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && (!B || n < B.cols.name.length));
    const num = (k) => { const v = +p.get(k); return v > 0 ? v : null; };
    return { gov: (p.get("b_gov") || "").split(",").filter((c) => /^\d{7}$/.test(c)), fld: p.get("b_fld") || "", sect: p.get("b_sect") || "", stat: p.get("b_stat") || "",
      name: (p.get("b_name") || "").slice(0, 50), text: (p.get("b_text") || "").slice(0, 50), min: num("b_min"), max: num("b_max"), extra, mode, node,
      tmode: p.get("b_tmode") === "meaning" ? "meaning" : "word", amt: ["bon", "line"].includes(p.get("b_amt")) ? p.get("b_amt") : "fin",
      sel: [...new Set(ids)].slice(0, B_PICK), sort: p.get("b_sort") || (p.get("b_tmode") === "meaning" && p.get("b_text") ? "rel" : "fin"), page: Math.max(0, (+p.get("b_page") || 1) - 1), view: p.get("b_view") === "pivot" ? "pivot" : "list",
      row: B_DIMS.some((d) => d[0] === p.get("b_row")) ? p.get("b_row") : "government",
      col: p.get("b_col") === "-" ? "" : B_DIMS.some((d) => d[0] === p.get("b_col")) ? p.get("b_col") : "stat_group",
      vals: (p.get("b_vals") || "final").split(",").filter((v) => B_VALS.some((x) => x[0] === v)).slice(0, 4), onlySel: p.get("b_only") === "1" };
  }

  let initP = null;
  const init = () => initP || (initP = load().catch((e) => { initP = null; throw e; }));
  async function load() {
    msg("세부사업 표 받는 중…(처음 한 번, 약 9MB)");
    B = window.BIZ || (window.BIZ = await (await fetch("data/biz.json")).json());
    O = await (await fetch("data/overview.json")).json();
    [...B.lafs].sort((a, b) => (a[1] + a[2]).localeCompare(b[1] + b[2], "ko")).forEach((l) => $("bq-gov").add(new Option(`${l[1]} ${l[2]}`, l[0])));
    B.fields.forEach(([c, n]) => $("bq-fld").add(new Option(n, c)));
    $("bq-stats").innerHTML = O.stats.map(([c, n]) => `<option value="${esc(c)}">${esc(c)} ${esc(n)}</option>`).join("");
    $("bp-row").innerHTML = B_DIMS.map(([k, t]) => `<option value="${k}">${t}</option>`).join("");
    $("bp-col").innerHTML = '<option value="-">없음(한 줄 표)</option>' + B_DIMS.map(([k, t]) => `<option value="${k}">${t}</option>`).join("");
    $("bp-vals").innerHTML = B_VALS.map(([k, t]) => `<label><input type="checkbox" value="${k}">${t}</label>`).join("");
    if (matchMedia("(max-width: 900px)").matches) $("b-treebox").open = false;
  }

  const PH = { name: "사업명 검색 (예: 축제)", word: "산출근거 낱말 (예: 드론)", meaning: "산출근거 뜻 (예: 산불 감시용 드론 임차)" };
  const setPh = () => ($("bq-q").placeholder = PH[$("bq-scope").value]);
  const CLEAR_ALL = { b_gov: "", b_fld: "", b_sect: "", b_stat: "", b_name: "", b_text: "", b_min: "", b_max: "", b_x: "", b_node: "", b_page: "", b_tmode: "", b_amt: "", b_sort: "", upper: "", type: "", acct: "", pop: "" };
  function fillForm(s) {
    const g = readState(), find = (arr, v) => (arr.find((x) => x[0] === v) || [0, v])[1];
    $("bq-fld").value = s.fld;
    const sects = B.sects.filter(([c]) => !s.fld || c.slice(0, 2) === s.fld.slice(0, 2));
    $("bq-sect").innerHTML = '<option value="">전체</option>' + sects.map(([c, n]) => `<option value="${esc(c)}">${esc(n)}</option>`).join("");
    $("bq-sect").value = s.sect;
    $("bq-stat").value = s.stat;
    if (s.text) $("bq-scope").value = s.tmode; else if (s.name) $("bq-scope").value = "name";
    $("bq-q").value = $("bq-scope").value === "name" ? s.name : s.text; setPh();
    $("bq-min").value = s.min ?? ""; $("bq-max").value = s.max ?? ""; $("bq-amt").value = s.amt;
    const label = (k) => (k === "biz_ids" ? "체크한 예산서" : (B_DIMS.find((d) => d[0] === k) || [k, k])[1]);
    const shown = (k, v) => k === "biz_ids" ? `${v.split(",").length}건` : k === "field" ? find(B.fields, v)
      : k === "sector" ? find(B.sects, v) : dimLabel(k, k === "government" ? v + " " + (B.lafs.find((l) => l[0] === v) || []).slice(1, 3).join(" ") : v);
    const rest = (k) => { const x = { ...s.extra }; delete x[k]; return { b_x: Object.keys(x).length ? JSON.stringify(x) : "" }; };
    const AMT = { fin: "최종", bon: "당초", line: "산출근거 한 줄" }, man = (v) => (v ? short(v * 1e4) : "");
    // 건 조건을 모두 칩으로: 누르면 그 조건만 뺀다
    const chips = [
      ...s.gov.map((c) => { const l = B.lafs.find((x) => x[0] === c); return [l ? `${l[1]} ${l[2]}` : c, { b_gov: s.gov.filter((x) => x !== c).join(",") }]; }),
      s.name && [`사업명: ${s.name}`, { b_name: "" }],
      s.text && [`산출근거 ${s.tmode === "meaning" ? "뜻" : "낱말"}: ${s.text}`, { b_text: "", b_tmode: "", b_sort: "" }],
      s.fld && [`분야: ${find(B.fields, s.fld)}`, { b_fld: "", b_sect: "" }],
      s.sect && [`부문: ${find(B.sects, s.sect)}`, { b_sect: "" }],
      s.stat && [`통계목: ${s.stat} ${find(O.stats, s.stat) === s.stat ? "" : find(O.stats, s.stat)}`, { b_stat: "" }],
      (s.min || s.max) && [`${AMT[s.amt]} ${man(s.min)}~${man(s.max)}`, { b_min: "", b_max: "", b_amt: "" }],
      g.upper && [`광역: ${g.upper}`, { upper: "" }], g.type && [`유형: ${g.type}`, { type: "" }], g.acct && [`회계: ${g.acct}`, { acct: "" }],
      g.pop && [`인구: ${dimLabel("pop_band", g.pop)}`, { pop: "" }],
      ...Object.entries(s.extra).map(([k, v]) => [`${label(k)}: ${shown(k, v)}`, rest(k)]),
    ].filter(Boolean);
    const btn = (t, p, cls) => `<button type="button" class="chip ${cls}" data-clear='${esc(JSON.stringify(p))}'>${esc(t)}</button>`;
    $("b-extra").innerHTML = chips.map(([t, p]) => btn(t + " ×", { ...p, b_node: "", b_page: "" }, "on")).join("") + (chips.length ? btn("모두 지우기", CLEAR_ALL, "clear") : "");
    $("b-sort").value = s.sort;
    document.querySelectorAll("#b-views button").forEach((b) => b.classList.toggle("on", b.dataset.v === s.view));
    document.querySelectorAll("#b-modes button").forEach((b) => b.classList.toggle("on", b.dataset.m === s.mode));
    $("bp-row").value = s.row; $("bp-col").value = s.col || "-"; $("bp-only").checked = s.onlySel;
    document.querySelectorAll("#bp-vals input").forEach((c) => (c.checked = s.vals.includes(c.value)));
    $("b-list").hidden = s.view !== "list"; $("b-pivot").hidden = s.view !== "pivot";
  }

  async function render() {
    const on = route() === "budget";
    $("layout").classList.toggle("wide", on);
    $("p-toggle").hidden = on;
    const fb = document.querySelector(".filters"); // 위쪽 공통 조건을 이 탭에서는 '조건 더 보기' 안으로
    if (on) $("bq-global").append(fb); else if (fb.parentElement.id === "bq-global") $("layout").before(fb);
    if (!on) return;
    const my = ++token;
    try { await init(); } catch { msg("세부사업 표를 받지 못했습니다. 새로고침해 주세요."); return; }
    const s = state();
    fillForm(s);
    const f = filtersOf(s, readState()), key = JSON.stringify(f);
    const clear = (t) => { found = { key: "", ids: [] }; sorted = { key: "", ids: [] }; msg(t);
      ["b-tree", "bs-table", "b-pager", "b-head", "bp-table"].forEach((id) => ($(id).innerHTML = "")); renderBar(s); };
    if (!Object.keys(f).length) { if (found.key !== key) found = { key, ids: Array.from(B.cols.name, (_, i) => i), ranked: false }; } // 조건 없음 = 전국(서버 안 부름)
    else if (found.key !== key) {
      msg("검색 중…");
      try { const r = await post("/api/budget_search", { filters: f }, 40000); if (my !== token) return; found = { key, ids: r.ids, ranked: r.ranked }; }
      catch (e) { if (my === token) clear(e.message); return; }
    }
    const skey = key + JSON.stringify(s.node) + s.sort;
    if (sorted.key !== skey) sorted = { key: skey, ids: sortIds(B, s.node.length ? found.ids.filter((i) => inPath(B, i, s.node)) : found.ids, s.sort) };
    msg("");
    renderTree(s); renderHead(s); renderBar(s);
    if (s.view === "pivot") renderPivot(s, f); else renderList(s, f);
    renderCompare(s);
  }

  // ── 트리 ──
  function renderTree(s) {
    const P = (path) => JSON.stringify(path.map((p) => [p.k, p.v]));
    s.node.forEach((_, k) => expanded.add(P(s.node.slice(0, k + 1)))); // 고른 마디까지 펼침
    const cur = P(s.node), ids = found.ids;
    const li = (path, label, n, fin, leaf) => {
      const pk = P(path), open = expanded.has(pk), isBiz = path.length && path[path.length - 1].k === "biz";
      const kids = open && !isBiz ? treeChildren(B, ids, path, s.mode) : [];
      const head = isBiz ? `<span class="tw"></span><a href="#" data-b="${path[path.length - 1].v}">${esc(label)}</a>`
        : `<button type="button" class="tw" data-t='${esc(pk)}' aria-expanded="${open}">${open ? "▾" : "▸"}</button><a href="#" data-n='${esc(pk)}' class="${pk === cur ? "on" : ""}">${esc(label)}</a>`;
      return `<li>${head} <span class="m">${n.toLocaleString()} · ${short(fin)}</span>` + (kids.length ? `<ul>${kids.slice(0, 100).map((c) => li([...path, { k: c.k, v: c.v }], c.label, c.n, c.fin)).join("")}${kids.length > 100 ? `<li class="m">… 그 밖 ${(kids.length - 100).toLocaleString()}개는 목록에서 보세요</li>` : ""}</ul>` : "") + "</li>";
    };
    const tot = ids.reduce((a, i) => a + B.cols.fin[i], 0);
    $("b-tree").innerHTML = `<ul class="tree">${li([], "전체", ids.length, tot)}</ul>`;
  }

  function renderHead(s) {
    const ids = sorted.ids, fin = ids.reduce((a, i) => a + B.cols.fin[i], 0);
    const crumbs = s.node.map((p, k) => { const i = ids[0] ?? found.ids.find((x) => inPath(B, x, s.node.slice(0, k + 1)));
      return `<a href="#" data-n='${esc(JSON.stringify(s.node.slice(0, k + 1).map((q) => [q.k, q.v])))}'>${esc(i == null ? p.v : bLabel(B, p.k, i))}</a>`; });
    const rank = found.ranked ? ` <span class="m">· 산출근거 뜻 검색: 관련도 높은 최대 500건 안에서 다른 조건을 겁니다</span>` : "";
    $("b-head").innerHTML = `${found.key === "{}" ? "전국 세부사업" : "검색 결과"} <b>${found.ids.length.toLocaleString()}</b>건` + (s.node.length ? ` · 범위 <a href="#" data-n="[]">전체</a> › ${crumbs.join(" › ")} <b>${ids.length.toLocaleString()}</b>건` : "") + ` · 최종 합계 <b title="${won(fin)}">${short(fin)}</b> <span class="m">(세부사업 전체 금액)</span>` + rank;
  }

  // ── 목록 ──
  function renderList(s, f) {
    const ids = sorted.ids, pages = Math.max(1, Math.ceil(ids.length / B_PAGE)), page = Math.min(s.page, pages - 1);
    const pg = ids.slice(page * B_PAGE, page * B_PAGE + B_PAGE), C = B.cols, ek = JSON.stringify(f), lineCol = B_LINE_KEYS.some((k) => f[k]);
    const full = s.sel.length >= B_PICK, sel = new Set(s.sel);
    const draw = () => {
      $("bs-table").innerHTML = `<tr><th><input type="checkbox" id="bs-all" ${pg.length && pg.every((i) => sel.has(i)) ? "checked" : ""} title="이 페이지 모두 체크(최대 ${B_PICK}건)" aria-label="이 페이지 모두 체크"></th><th>자치단체</th><th>부서</th><th>세부사업</th><th>정책 › 단위사업</th><th>주요 통계목</th><th>당초</th><th>최종</th>${lineCol ? "<th>조건 해당액</th>" : ""}</tr>` +
        (pg.length ? pg.map((i) => { const l = B.lafs[C.laf[i]], x = extras.get(ek + ":" + i);
          return `<tr><td><input type="checkbox" data-c="${i}" aria-label="체크" ${sel.has(i) ? "checked" : full ? "disabled" : ""}></td><td>${esc(l[1])} ${esc(l[2])}</td><td>${esc(x ? x.dept || "-" : "…")}</td>
            <td><a href="#" data-b="${i}">${esc(B.names[C.name[i]])}</a>${x && x.hit_lines && x.hit_lines.length ? `<div class="m hit">산출근거: ${x.hit_lines.map(esc).join(" · ")}</div>` : ""}</td><td class="m">${esc(B.pbizs[C.pbiz[i]])} › ${esc(B.ubiz[C.ubiz[i]])}</td><td class="m">${esc(x ? x.stat_items.join(", ") || "-" : "…")}</td>
            <td class="num" title="${won(C.bon[i])}">${short(C.bon[i])}</td><td class="num" title="${won(C.fin[i])}">${short(C.fin[i])}</td>${lineCol ? `<td class="num">${x ? short(N(x.matched)) : "…"}</td>` : ""}</tr>`; }).join("")
          : `<tr><td colspan="9" class="empty-cell">이 범위에 해당하는 예산서가 없습니다</td></tr>`);
    };
    draw();
    $("b-pager").innerHTML = pages > 1 ? `<button type="button" class="btn" data-p="${page}" ${page ? "" : "disabled"}>‹ 이전</button> <span>${page + 1} / ${pages.toLocaleString()}</span> <button type="button" class="btn" data-p="${page + 2}" ${page + 1 < pages ? "" : "disabled"}>다음 ›</button>` : "";
    const need = pg.filter((i) => !extras.has(ek + ":" + i));
    const my = token;
    if (need.length) post("/api/budget_rows", { ids: need, filters: f }).then((r) => {
      r.rows.forEach((x) => extras.set(ek + ":" + x.biz_id, x));
      if (extras.size > 5000) extras = new Map([...extras].slice(-2000));
      if (my === token) draw(); // 그사이 쪽·체크가 바뀌었으면 새 render 가 그린다
    }).catch(() => need.forEach((i) => extras.set(ek + ":" + i, { dept: "", stat_items: [], matched: null })));
  }

  // ── 하단 막대 · 비교 · AI ──
  function renderBar(s) {
    $("b-bar").hidden = !s.sel.length || route() !== "budget";
    $("b-count").textContent = `${s.sel.length}건 선택 (최대 ${B_PICK}건)` + (capped ? ` — ${B_PICK}건을 넘는 것은 담지 않았습니다` : "");
    capped = false;
  }
  async function getCmp(s) {
    const key = s.sel.join(",");
    if (cmp.key !== key) cmp = { key, data: await post("/api/compare", { ids: s.sel }) };
    return cmp.data;
  }
  async function renderCompare(s) {
    $("b-compare").hidden = !showCmp || !s.sel.length;
    $("b-ai").hidden = !showAi || !s.sel.length;
    if (showAi) $("b-ai-scope").textContent = `체크한 ${s.sel.length}건만 근거로 답합니다`;
    if (!showCmp || !s.sel.length) return;
    $("b-cmp-body").innerHTML = "불러오는 중…";
    let d;
    const my = token;
    try { d = await getCmp(s); } catch (e) { if (my === token) $("b-cmp-body").innerHTML = `<p>${esc(e.message)}</p>`; return; }
    if (my !== token) return;
    const it = d.items, CIR = "①②③④⑤⑥⑦⑧⑨⑩";
    const head = `<tr><th>항목</th>${it.map((x, k) => `<th><a href="#" data-b="${N(x.biz_id)}">${CIR[k]} ${esc(x.business)}</a></th>`).join("")}</tr>`;
    const row = (t, f) => `<tr><td>${t}</td>${it.map((x) => `<td>${f(x)}</td>`).join("")}</tr>`;
    const share = (arr, k, fin) => arr.filter((a) => a.final).slice(0, 3).map((a) => `${esc(a[k])} ${pct(ratio(a.final, fin))}`).join("<br>") || "-";
    const sum = `<table>${head}${row("자치단체", (x) => `${esc(x.upper)} ${esc(x.government)}<br><span class="m">인구 ${(N(x.pop) || 0).toLocaleString()}명</span>`)}
      ${row("분류", (x) => `<span class="m">${esc(x.field)} › ${esc(x.sector)} › ${esc(x.policy_business)} › ${esc(x.unit_business)}</span>`)}${row("부서", (x) => esc(x.dept || "-"))}
      ${row("당초 → 최종", (x) => `${short(N(x.original))} → <b>${short(N(x.final))}</b>`)}${row("증감률", (x) => `<span class="${sign(ratio(x.final - x.original, x.original))}">${pct(ratio(x.final - x.original, x.original), true)}</span>`)}
      ${row("1인당 최종", (x) => (N(x.pop) ? Math.round(x.final / x.pop).toLocaleString("ko-KR") + "원" : "-"))}${row("재원 구성(최종)", (x) => share(x.by_fund, "fund", x.final))}</table>`;
    const st = new Map();
    it.forEach((x, k) => x.by_stat_item.forEach((a) => { const key = `${a.stat_item_code} ${a.stat_item}`; const r = st.get(key) || { t: 0, v: [] }; r.t += N(a.final) || 0; r.v[k] = N(a.final); st.set(key, r); }));
    const stat = `<table>${head.replace("항목", "통계목 (최종)")}${[...st].sort((a, b) => b[1].t - a[1].t).map(([k, r]) => `<tr><td>${esc(k)}</td>${it.map((_, j) => `<td class="num">${r.v[j] == null ? "-" : short(r.v[j])}</td>`).join("")}</tr>`).join("")}</table>`;
    const calc = `<div class="cmp-calc" style="grid-template-columns:repeat(${it.length},minmax(220px,1fr))">${it.map((x, k) => `<div><b>${CIR[k]}</b><pre class="calc">${esc(x.calculation_basis_original.join("\n") || "-")}</pre></div>`).join("")}</div>`;
    const ug = new Map();
    d.units.forEach((u) => { const g = ug.get(u.units) || new Map(); (g.get(u.biz_id) || g.set(u.biz_id, []).get(u.biz_id)).push(u); ug.set(u.units, g); });
    const shared = [...ug].filter(([, g]) => g.size >= 2).slice(0, 15);
    const unit = shared.length ? `<table><tr><th>단위</th>${it.map((x, k) => `<th>${CIR[k]}</th>`).join("")}</tr>${shared.map(([un, g]) => `<tr><td>원/${esc(un)}</td>${it.map((x) => `<td>${(g.get(x.biz_id) || []).slice(0, 3).map((u) => `${esc(u.text)} <b>${Number(u.price).toLocaleString("ko-KR")}원</b> <span class="m">[${esc(u.detail)}]</span>`).join("<br>") || "-"}</td>`).join("")}</tr>`).join("")}</table>`
      : '<p class="m">체크한 사업끼리 단위가 같은 단가 식이 없습니다.</p>';
    $("b-cmp-body").innerHTML = `<h3>① 요약</h3><div class="scroll">${sum}</div><h3>② 통계목별</h3><div class="scroll">${stat}</div><h3>③ 산출근거 (본예산)</h3>${calc}<h3>④ 같은 단위 단가</h3><div class="scroll">${unit}</div>`;
  }
  async function askAi(q) {
    const s = state();
    if (q.trim().length < 2) return;
    const box = document.createElement("div");
    box.className = "ai-a";
    box.innerHTML = `<p class="q">${esc(q)}</p><p class="m">답변 작성 중… (10~30초)</p>`;
    $("b-ai-out").prepend(box);
    try {
      const r = await post("/api/ask", { ids: s.sel, question: q, history }, 200000);
      history = [...history, { q, a: r.answer }].slice(-3);
      box.innerHTML = `<p class="q">${esc(q)}</p><div class="a">${esc(r.answer).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>")}</div>` +
        (r.unverified.length ? `<p class="w">근거 자료에서 찾지 못한 금액: ${r.unverified.map(esc).join(", ")} — 확인 필요</p>` : "") +
        `<p class="m">근거: ${r.sources.map((x) => `<a href="#" data-b="${N(x.biz_id)}">${esc(x.n)} ${esc(x.label)}</a>`).join(" · ")}</p>
        <button type="button" class="chip" data-copy>답변 복사</button>`;
      box.querySelector("[data-copy]").onclick = () => navigator.clipboard.writeText(`${q}\n\n${r.answer}\n\n근거: ${r.sources.map((x) => `${x.n} ${x.label}`).join(", ")}\n※ AI 답변은 틀릴 수 있습니다.`);
    } catch (e) { box.innerHTML = `<p class="q">${esc(q)}</p><p class="w">${esc(e.message)}</p>`; }
  }

  // ── 비정형 분석 ──
  async function renderPivot(s, f) {
    const pf = { ...f, ...nodeFilters(s.node), ...(s.onlySel && s.sel.length ? { biz_ids: s.sel } : {}) };
    const key = JSON.stringify([pf, s.row, s.col, s.vals]);
    $("bp-scope").textContent = s.onlySel && s.sel.length ? `범위: 체크한 예산서 ${s.sel.length}건` : `범위: ${s.node.length ? "트리에서 고른 범위" : "검색 결과"} ${sorted.ids.length.toLocaleString()}건`;
    if (piv.key !== key) {
      const my = token;
      $("bp-table").innerHTML = '<tr><td class="empty-cell">계산 중…</td></tr>';
      let res = null, err = "";
      try { res = await post("/api/pivot", { filters: pf, row: s.row, col: s.col || null, values: s.vals.length ? s.vals : ["final"] }, 30000); }
      catch (e) { err = e.message; }
      if (my !== token) return; // 늦게 온 옛 표는 버린다
      piv = { key, res, err };
    }
    if (!piv.res) { $("bp-table").innerHTML = `<tr><td class="empty-cell">${esc(piv.err)}</td></tr>`; return; }
    const res = piv.res, m = pivotMatrix(res), vals = res.values, v0 = vals[0];
    let max = 1;
    for (const r of m.rows) for (const o of m.cols.length ? m.cols.map((c) => r.cells[c]) : [r.total]) max = Math.max(max, Math.abs(o?.[v0] || 0));
    const cell = (o, a, heat) => { if (!o) return "<td class=\"num\">-</td>"; const t = vals.map((v) => fmtV(v, o[v])).join("<br>");
      const al = heat && B_ADD.includes(v0) && !o.other ? Math.min(0.6, Math.abs(o[v0] || 0) / max * 0.6) : 0;
      return `<td class="num${o.other ? "" : " click"}" ${a} style="background:rgba(63,111,232,${al.toFixed(2)})">${t}</td>`; };
    const rl = (B_DIMS.find((d) => d[0] === res.row) || [0, res.row])[1];
    $("bp-table").innerHTML = `<tr><th>${esc(rl)}</th>${m.cols.map((c) => `<th>${esc(dimLabel(res.col, c))}</th>`).join("")}<th>합계</th></tr>` +
      m.rows.slice(0, 2000).map((r, ri) => `<tr><td>${esc(dimLabel(res.row, r.key))}</td>${m.cols.map((c, ci) => cell(r.cells[c], c === "그 밖" ? "" : `data-r="${ri}" data-c="${ci}"`, true)).join("")}${cell(r.total, `data-r="${ri}"`, !m.cols.length)}</tr>`).join("") +
      (m.cols.length ? `<tr class="base"><td>합계</td>${m.cols.map((c, ci) => cell(m.colTotals[c], c === "그 밖" ? "" : `data-c="${ci}"`)).join("")}${cell(m.total, "")}</tr>` : "");
    $("bp-note").textContent = `${res.cell_count.toLocaleString()}칸${m.other ? " · 열이 30개를 넘어 나머지는 '그 밖'(당초·최종·증감액만 합산)" : ""} · 칸을 누르면 그 조건의 예산서 목록으로 갑니다. 세부사업 수·비율은 칸마다 따로 계산해 더하면 합계와 다를 수 있습니다.`;
    window._piv = { m, res };
    if (!$("bp-chartbox").hidden) drawPivotChart();
  }
  function drawPivotChart() {
    const p = window._piv; if (!p) return;
    const v0 = p.res.values[0], top = p.m.rows.slice(0, 20);
    $("bp-chartbox").style.height = Math.max(160, top.length * 24 + 40) + "px";
    bar("bp-chart", { type: "bar", data: { labels: top.map((r) => dimLabel(p.res.row, r.key).slice(0, 24)), datasets: [{ data: top.map((r) => r.total[v0]), backgroundColor: "#3f6fe8" }] },
      options: { indexAxis: "y", maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => fmtV(v0, c.raw) } } }, scales: { x: { ticks: { callback: (v) => fmtV(v0, v) } }, y: { ticks: { autoSkip: false, font: { size: 12 } } } } } });
  }

  // ── 이벤트 ──
  let capped = false;
  const setSel = (ids) => { history = []; capped = ids.length > B_PICK; setParams({ b_sel: ids.slice(0, B_PICK).join(",") }); };
  $("bq").onsubmit = (e) => {
    e.preventDefault();
    const gov = state().gov.concat($("bq-gov").value ? [$("bq-gov").value] : []), sc = $("bq-scope").value, q = $("bq-q").value.trim(), meaning = sc === "meaning";
    $("bq-gov").value = "";
    setParams({ b_gov: [...new Set(gov)].join(","), b_fld: $("bq-fld").value, b_sect: $("bq-sect").value, b_stat: $("bq-stat").value.trim().split(" ")[0],
      b_name: sc === "name" ? q : "", b_text: sc === "name" ? "" : q, b_min: $("bq-min").value, b_max: $("bq-max").value, b_node: "", b_page: "",
      b_tmode: meaning ? "meaning" : "", b_amt: $("bq-amt").value === "fin" ? "" : $("bq-amt").value, b_sort: meaning && q ? "rel" : state().sort === "rel" ? "" : state().sort });
  };
  $("bq-gov").onchange = () => { if ($("bq-gov").value) $("bq").requestSubmit(); };
  $("bq-fld").onchange = () => ($("bq-sect").value = "");
  $("bq-scope").onchange = setPh;
  $("b-extra").onclick = (e) => { const c = e.target.dataset.clear; if (c) setParams(JSON.parse(c)); };
  $("b-sort").onchange = () => setParams({ b_sort: $("b-sort").value, b_page: "" });
  $("b-views").onclick = (e) => { const v = e.target.dataset.v; if (v) setParams({ b_view: v === "pivot" ? "pivot" : "" }); };
  $("b-modes").onclick = (e) => { const m = e.target.dataset.m; if (m) { expanded = new Set(["[]"]); setParams({ b_tree: m === "area" ? "area" : "", b_node: "", b_page: "" }); } };
  $("b-tree").onclick = (e) => {
    const t = e.target.dataset.t, n = e.target.dataset.n, b = e.target.dataset.b;
    if (t) { expanded.has(t) ? expanded.delete(t) : expanded.add(t); renderTree(state()); }
    else if (n) { e.preventDefault(); setParams({ b_node: n === "[]" ? "" : n, b_page: "" }); }
    else if (b) { e.preventDefault(); openBiz(+b); }
  };
  $("b-head").onclick = (e) => { const n = e.target.dataset.n; if (n) { e.preventDefault(); setParams({ b_node: n === "[]" ? "" : n, b_page: "" }); } };
  $("b-pager").onclick = (e) => { const p = e.target.dataset.p; if (p) setParams({ b_page: p }); };
  $("bs-table").onclick = (e) => {
    const s = state(), c = e.target.dataset.c, b = e.target.dataset.b;
    if (b) { e.preventDefault(); openBiz(+b); }
    else if (c != null) setSel(e.target.checked ? [...s.sel, +c] : s.sel.filter((x) => x !== +c));
    else if (e.target.id === "bs-all") {
      const page = [...e.target.closest("table").querySelectorAll("input[data-c]")].map((x) => +x.dataset.c);
      setSel(e.target.checked ? [...new Set([...s.sel, ...page])] : s.sel.filter((x) => !page.includes(x)));
    }
  };
  $("bs-csv").onclick = () => { if (!sorted.ids.length) return; downloadCsv("예산서목록.csv", listCsv(B, sorted.ids)); if (sorted.ids.length > B_CSV_MAX) msg(`목록 CSV 는 지금 정렬 순서로 앞 ${B_CSV_MAX.toLocaleString()}건만 담았습니다.`); };
  $("b-clear").onclick = () => { showCmp = showAi = false; setSel([]); };
  $("b-cmp-open").onclick = () => { showCmp = true; renderCompare(state()); $("b-compare").scrollIntoView({ behavior: "smooth" }); };
  $("b-ai-open").onclick = () => { showAi = true; renderCompare(state()); $("b-ai").scrollIntoView({ behavior: "smooth" }); $("b-ai-q").focus(); };
  $("b-cmp-close").onclick = () => { showCmp = false; $("b-compare").hidden = true; };
  $("b-cmp-print").onclick = () => window.print();
  const dl = async (name, fn) => { try { downloadCsv(name, fn(await getCmp(state()))); } catch (e) { msg(e.message); } };
  $("b-csv-sum").onclick = () => dl("체크한예산서_요약.csv", summaryCsv);
  $("b-csv-lines").onclick = () => dl("체크한예산서_산출근거.csv", linesCsv);
  $("b-cmp-body").onclick = (e) => { const b = e.target.closest("[data-b]"); if (b) { e.preventDefault(); openBiz(+b.dataset.b); } };
  $("b-ai-form").onsubmit = (e) => { e.preventDefault(); const q = $("b-ai-q").value; $("b-ai-q").value = ""; askAi(q); };
  $("b-ai-ex").onclick = (e) => { const q = e.target.dataset.q; if (q) askAi(q); };
  $("b-ai-out").onclick = (e) => { const b = e.target.closest("[data-b]"); if (b) { e.preventDefault(); openBiz(+b.dataset.b); } };
  const pset = () => setParams({ b_row: $("bp-row").value, b_col: $("bp-col").value, b_vals: [...document.querySelectorAll("#bp-vals input:checked")].map((c) => c.value).join(",") || "final", b_only: $("bp-only").checked ? "1" : "" });
  ["bp-row", "bp-col", "bp-only"].forEach((id) => ($(id).onchange = pset));
  $("bp-vals").onchange = pset;
  $("bp-swap").onclick = () => { const s = state(); if (s.col) setParams({ b_row: s.col, b_col: s.row }); };
  $("bp-csv").onclick = () => window._piv && downloadCsv("비정형분석.csv", pivotCsv(window._piv.m, window._piv.res));
  $("bp-chartbtn").onclick = () => { $("bp-chartbox").hidden = !$("bp-chartbox").hidden; if (!$("bp-chartbox").hidden) drawPivotChart(); };
  $("bp-table").onclick = (e) => {
    const td = e.target.closest("td[data-r],td[data-c]"), p = window._piv;
    if (!td || !p) return;
    const r = td.dataset.r != null ? p.m.rows[+td.dataset.r] : null, c = td.dataset.c != null ? p.m.cols[+td.dataset.c] : null;
    const add = { ...(r ? drill(p.res.row, r.key) : {}), ...(c != null ? drill(p.res.col, c) : {}) };
    if (!Object.keys(add).length) return;
    const s = state(), node = Object.fromEntries(Object.entries(nodeFilters(s.node)).map(([k, v]) => [k, String(v)])); // 트리 범위·체크 범위도 함께 넘긴다
    setParams({ b_x: JSON.stringify({ ...s.extra, ...node, ...(s.onlySel && s.sel.length ? { biz_ids: s.sel.join(",") } : {}), ...add }), b_view: "", b_node: "", b_page: "" });
  };
  window.addEventListener("hashchange", render);
  render();
})();
