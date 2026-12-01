// 개요 화면: data/overview.json 을 받아 필터(주소 #overview?upper=&type=&acct=)에 따라 다시 집계한다.
const $ = (id) => document.getElementById(id);
const TYPES = ["광역", "시", "군", "구"];
const TYPE_COLOR = { 광역: "#003078", 시: "#6A9BC3", 군: "#B1B4B6", 구: "#a9b4c8" };
let D, charts = {}, sortKey = "fin", sortDir = 1; // sortDir 1 = 큰 순, -1 = 작은 순

const won = (v) => (v == null ? "-" : v.toLocaleString("ko-KR") + "원");
function short(v) {
  if (v == null) return "-";
  const a = Math.abs(v);
  if (a >= 9995e8) return (v / 1e12).toFixed(1) + "조"; // 9,999.5억 이상은 반올림하면 1조
  if (a >= 9995e4) return Math.round(v / 1e8).toLocaleString("ko-KR") + "억";
  if (a >= 1e4) return Math.round(v / 1e4).toLocaleString("ko-KR") + "만";
  return v.toLocaleString("ko-KR") + "원";
}
const r1 = (v) => Math.round(v * 1000) / 10; // 백분율 소수 한 자리로 반올림한 값(부호·색은 이것으로 정함)
const pct = (v, plus) => (v == null || !isFinite(v) ? "-" : (plus && r1(v) > 0 ? "+" : "") + (r1(v) === 0 ? 0 : r1(v)).toFixed(1) + "%");
const sign = (v) => (v == null || !isFinite(v) || r1(v) === 0 ? "" : v > 0 ? "pos" : "neg");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ACCTS = ["일반회계", "기타특별회계", "공기업특별회계", "기금"];
const ratio = (a, b) => (b ? a / b : null);

// 주소 = #<탭>?upper=&type=&acct=&pop=&fld=&q= (패널과 함께 씀)
const POP = { lt5: [0, 5e4], "5to10": [5e4, 1e5], "10to50": [1e5, 5e5], ge50: [5e5, Infinity] };
// 기존 주소 → 새 화면. 대상 화면이 아직 없으면 이동하지 않는다(render 에서 확인)
const ROUTE_ALIAS = { overview: ["home"], summary: ["compare"], bench: ["compare"], explore: ["book", "list"], budget: ["book", "search"], analysis: ["book", "analysis"] };
function aliasHash(hash) {
  const [tab, q = ""] = String(hash || "").replace(/^#/, "").split("?");
  const to = ROUTE_ALIAS[tab];
  if (!to) return hash;
  const p = new URLSearchParams(q);
  if (to[1]) p.set("bk", to[1]);
  return "#" + to[0] + (p.toString() ? "?" + p : "");
}
const route = () => (location.hash.slice(1).split("?")[0] || "home");
const bkMode = () => { const m = params().get("bk"); return ["list", "search", "analysis"].includes(m) ? m : "list"; }; // 예산서 조회 방식
const params = () => new URLSearchParams(location.hash.split("?")[1] || "");
function setParams(obj) { // 주어진 값만 바꾸고 나머지는 둔다
  const p = params();
  for (const [k, v] of Object.entries(obj)) v ? p.set(k, v) : p.delete(k);
  const h = "#" + route() + (p.toString() ? "?" + p : "");
  if (location.hash !== h) location.hash = h; else window.dispatchEvent(new HashChangeEvent("hashchange"));
}
function readState() {
  const p = params(), ok = (v, list) => (v && list.includes(v) ? v : ""); // 주소에 없는 값은 '전체'로
  return { upper: D ? ok(p.get("upper"), D.lafs.map((l) => l[1])) : p.get("upper") || "", type: ok(p.get("type"), TYPES),
           acct: ok(p.get("acct"), ACCTS), pop: POP[p.get("pop")] ? p.get("pop") : "" };
}
const writeState = (s) => setParams(s);
const popOk = (n, key) => !key || (n != null && n >= POP[key][0] && n < POP[key][1]);

function aggregate(s) {
  const L = D.lafs, F = D.fields.length;
  const per = new Map(); // laf idx -> {bon, fin, fld[]}
  for (const [li, acct, fi, bon, fin] of D.cells) {
    const [, upper, , type, pop] = L[li];
    if ((s.upper && upper !== s.upper) || (s.type && type !== s.type) || (s.acct && acct !== s.acct) || !popOk(pop, s.pop)) continue;
    let r = per.get(li);
    if (!r) per.set(li, (r = { bon: 0, fin: 0, fld: new Array(F).fill(0) }));
    r.bon += bon; r.fin += fin; r.fld[fi] += fin;
  }
  let bon = 0, fin = 0, f365 = 0, s365 = 0;
  const byField = new Array(F).fill(0), heat = new Map(), scale = new Map(), rows = [];
  for (const [li, r] of per) {
    const [code, upper, name, type] = L[li];
    bon += r.bon; fin += r.fin;
    const [rf, rs] = D.ref365[code] || [];
    if (rf && rs != null) { f365 += rf; s365 += rs; }
    r.fld.forEach((v, i) => (byField[i] += v));
    const h = heat.get(upper) || new Array(F).fill(0);
    r.fld.forEach((v, i) => (h[i] += v)); heat.set(upper, h);
    const key = s.upper ? name : upper; // 광역을 고르면 그 안의 자치단체별로
    const sc = scale.get(key) || Object.fromEntries(TYPES.map((t) => [t, 0]));
    sc[type] += r.fin; scale.set(key, sc);
    rows.push({ code, upper, name, type, bon: r.bon, fin: r.fin, chg: ratio(r.fin - r.bon, r.bon), f365: s.acct ? null : rf ?? null, s365: s.acct ? null : rs ?? null, exe: s.acct || rf == null || rs == null ? null : ratio(rs, rf) });
  }
  const n = per.size;
  return {
    n,
    kpi: { bon: n ? bon : null, fin: n ? fin : null, chg: n ? ratio(fin - bon, bon) : null, exe: n && !s.acct ? ratio(s365, f365) : null, s365, f365 },
    byField, heat, scale, rows,
  };
}

function bar(id, cfg) {
  if (typeof Chart === "undefined") return;
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart($(id), cfg);
}
function setEmpty(canvasId, empty) {
  const box = $(canvasId).parentElement;
  box.style.display = empty ? "none" : "";
  box.nextElementSibling.style.display = empty ? "block" : "none";
}
const tip = { callbacks: { label: (c) => `${c.dataset.label || ""} ${won(c.raw)}`.trim() } };

function render() {
  const h = aliasHash(location.hash), to = h.slice(1).split("?")[0];
  if (h !== location.hash && document.querySelector(`section[data-tab="${to}"]`)) { location.replace(h); return; }
  const r = route();
  document.querySelectorAll("header a[data-tab]").forEach((a) => a.classList.toggle("on", a.dataset.tab === r && (!a.dataset.mode || a.dataset.mode.split(",").includes(bkMode()))));
  document.querySelectorAll("section[data-tab]").forEach((el) => (el.hidden = el.dataset.tab !== r));
  $("q-form").hidden = r !== "home";  // 상단 검색창은 홈에서만. 업무 화면은 그 화면의 조건 칸 하나만 둔다
  document.querySelector(".booktop").hidden = bkMode() === "analysis";  // 예산서 분석은 자기 조회 조건만 쓴다
  document.querySelectorAll("[data-bk]").forEach((el) => (el.hidden = el.dataset.bk !== bkMode()));
  document.querySelectorAll("#bk-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.v === bkMode()));
  const more = $("home-more").open;
  document.querySelector(".filters").hidden = !(r === "home" && more); // 공통 조건은 홈 차트에서만 쓴다
  const s = readState();
  $("f-upper").value = s.upper; $("f-type").value = s.type; $("f-acct").value = s.acct; $("f-pop").value = s.pop;
  if (r !== "home") return;
  $("home-sum").textContent = `전국 현황: 2025 세출 최종 ${short(aggregate({ upper: "", type: "", acct: "" }).kpi.fin)}원, 243개 자치단체, 세부사업 467,424개`;
  if (!more) return;
  const a = aggregate(s), k = a.kpi;
  $("k-bon").textContent = short(k.bon); $("k-bon").title = won(k.bon);
  $("k-bon-s").textContent = a.n ? `자치단체 ${a.n}개` : "해당 자치단체 없음";
  $("k-fin").textContent = short(k.fin); $("k-fin").title = won(k.fin);
  $("k-fin-s").textContent = k.fin == null ? "-" : `증감 ${short(k.fin - k.bon)}`;
  $("k-chg").textContent = pct(k.chg, true); $("k-chg").className = "v " + sign(k.chg);
  $("k-chg-s").textContent = "";
  $("k-exe").textContent = pct(k.exe);
  $("k-exe-s").textContent = s.acct ? "회계별 자료 없음" : k.exe == null ? "-" : `결산 ${short(k.s365)} / 최종 ${short(k.f365)}`;

  // 규모 차트
  const sc = [...a.scale.entries()].sort((x, y) => sum(y[1]) - sum(x[1]));
  $("t-scale").textContent = s.upper ? `${s.upper} 자치단체별 최종예산` : "시도별 최종예산 (유형별)";
  setEmpty("c-scale", !sc.length);
  if (sc.length) bar("c-scale", {
    type: "bar",
    data: { labels: sc.map((x) => x[0]), datasets: TYPES.map((t) => ({ label: t, data: sc.map((x) => x[1][t]), backgroundColor: TYPE_COLOR[t] })) },
    options: { indexAxis: "y", maintainAspectRatio: false, scales: { x: { stacked: true, ticks: { callback: short } }, y: { stacked: true, ticks: { autoSkip: false, font: { size: 12 } } } }, plugins: { tooltip: tip, legend: { labels: { font: { size: 12 } } } } },
  });

  // 분야 비중
  const tot = a.byField.reduce((x, y) => x + y, 0);
  const fo = D.fields.map((f, i) => [f[1], a.byField[i]]).sort((x, y) => y[1] - x[1]);
  setEmpty("c-field", !a.n);
  if (a.n) bar("c-field", {
    type: "bar",
    data: { labels: fo.map((x) => `${x[0]} ${pct(ratio(x[1], tot))}`), datasets: [{ data: fo.map((x) => x[1]), backgroundColor: "#1D5F91" }] },
    options: { indexAxis: "y", maintainAspectRatio: false, scales: { x: { ticks: { callback: short } }, y: { ticks: { autoSkip: false, font: { size: 12 } } } }, plugins: { legend: { display: false }, tooltip: tip } },
  });

  // 히트맵
  const hr = [...a.heat.entries()].sort((x, y) => sum(y[1]) - sum(x[1]));
  $("heat").innerHTML = !hr.length ? '<tr><td class="empty-cell">해당 자치단체 없음</td></tr>' :
    `<tr><th>시도</th>${D.fields.map((f) => `<th>${esc(f[1])}</th>`).join("")}</tr>` +
    hr.map(([u, v]) => {
      const t = sum(v);
      return `<tr><td style="white-space:nowrap">${esc(u)}</td>${v.map((x) => { const r = ratio(x, t); return `<td class="num" title="${won(x)}" style="background:rgba(29,95,145,${r ? Math.min(r * 2.5, 0.85).toFixed(2) : 0});color:${r > 0.25 ? "#fff" : "#0B0C0C"}">${r ? (r * 100).toFixed(1) : "-"}</td>`; }).join("")}</tr>`;
    }).join("");

  // 자치단체 표
  const rows = a.rows.sort((x, y) => sortDir * ((y[sortKey] ?? -Infinity) - (x[sortKey] ?? -Infinity)));
  $("t-table").textContent = `자치단체별 (${rows.length}개)`;
  const cols = [["upper", "광역"], ["name", "자치단체"], ["type", "유형"], ["bon", "당초", 1], ["fin", "최종", 1], ["chg", "증감률", 1], ["f365", "365 최종", 1], ["s365", "365 결산", 1], ["exe", "집행률", 1]];
  $("laf").innerHTML = `<tr>${cols.map(([k, t, n]) => (n ? `<th class="sort${k === sortKey ? " on" : ""}" aria-sort="${k === sortKey ? (sortDir > 0 ? "descending" : "ascending") : "none"}"><button type="button" data-k="${k}">${t}</button></th>` : `<th>${t}</th>`)).join("")}</tr>` +
    (rows.length ? rows.map((r) => `<tr><td>${esc(r.upper)}</td><td><a href="#compare?s_gov=${esc(r.code)}" title="이 자치단체 요약 조회">${esc(r.name)}</a></td><td>${esc(r.type)}</td><td class="num" title="${won(r.bon)}">${short(r.bon)}</td><td class="num" title="${won(r.fin)}">${short(r.fin)}</td><td class="num ${sign(r.chg)}">${pct(r.chg, true)}</td><td class="num" title="${won(r.f365)}">${short(r.f365)}</td><td class="num" title="${won(r.s365)}">${short(r.s365)}</td><td class="num">${pct(r.exe)}</td></tr>`).join("")
      : `<tr>${cols.map(() => "<td>-</td>").join("")}</tr>`);
}
const sum = (o) => (Array.isArray(o) ? o : Object.values(o)).reduce((x, y) => x + y, 0);

async function main() {
  const fail = (m) => { $("err").className = "show"; $("err").textContent = m; };
  if (typeof Chart === "undefined") fail("차트를 불러오지 못했습니다. 표와 검색은 그대로 쓸 수 있습니다.");
  try {
    const r = await fetch("data/overview.json");
    if (!r.ok) return fail("데이터를 불러오지 못했습니다. 새로고침해 주세요.");
    D = await r.json();
  } catch (e) {
    return fail("데이터를 불러오지 못했습니다. 새로고침해 주세요.");
  }
  $("meta").textContent = `${D.meta.year}년, 단위 ${D.meta.unit}`;
  [...new Set(D.lafs.map((l) => l[1]))].sort().forEach((u) => $("f-upper").add(new Option(u, u)));
  const onF = () => writeState({ upper: $("f-upper").value, type: $("f-type").value, acct: $("f-acct").value, pop: $("f-pop").value });
  ["f-upper", "f-type", "f-acct", "f-pop"].forEach((id) => $(id).addEventListener("change", onF));
  $("reset").onclick = () => writeState({ upper: "", type: "", acct: "", pop: "" });
  $("home-more").addEventListener("toggle", render);
  document.querySelectorAll("header a[data-tab]").forEach((a) => (a.onclick = (e) => { // 탭을 바꿔도 필터 유지
    e.preventDefault(); const q = params(), m = a.dataset.mode && a.dataset.mode.split(",");
    if (m && !m.includes(bkMode())) q.set("bk", m[0]);  // 예산서 조회와 예산서 분석은 같은 화면의 다른 방식
    const p = q.toString(); location.hash = "#" + a.dataset.tab + (p ? "?" + p : "");
  }));
  $("laf-csv").onclick = () => { const a = aggregate(readState());
    downloadCsv("자치단체별.csv", [["코드", "광역", "자치단체", "유형", "당초(원)", "최종(원)", "증감률", "365 최종(원)", "365 결산(원)", "집행률"],
      ...a.rows.sort((x, y) => y.fin - x.fin).map((r) => [r.code, r.upper, r.name, r.type, r.bon, r.fin, r.chg == null ? "" : r.chg.toFixed(4), r.f365, r.s365, r.exe == null ? "" : r.exe.toFixed(4)])]); };
  $("laf").addEventListener("click", (e) => { const k = e.target.dataset?.k; if (k) { sortDir = k === sortKey ? -sortDir : 1; sortKey = k; render(); } });
  if (typeof Chart !== "undefined") { Chart.defaults.font.family = "Pretendard, Arial, sans-serif"; Chart.defaults.color = "#4C6272"; }
  window.addEventListener("hashchange", render);
  render();
}
if (typeof module !== "undefined") module.exports = { aliasHash };
else main();
