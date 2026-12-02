// 공통: 탭 전환, 주소 상태, 금액 표시. 홈 첫 줄 요약은 data/overview.json 합계(개요 화면은 summary.js).
const $ = (id) => document.getElementById(id);
const TYPES = ["광역", "시", "군", "구"];
let D;
const charts = {};
function bar(id, cfg) {  // Chart.js 차트(사업 상세 창 등 views.js 가 쓴다). 같은 id 는 지우고 다시 그린다
  if (typeof Chart === "undefined") return;
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart($(id), cfg);
}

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
const ROUTE_ALIAS = { summary: ["compare"], bench: ["compare"], explore: ["book", "list"], budget: ["book", "search"], analysis: ["book", "analysis"] };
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

function render() {
  const h = aliasHash(location.hash), to = h.slice(1).split("?")[0];
  if (h !== location.hash && document.querySelector(`section[data-tab="${to}"]`)) { location.replace(h); return; }
  const r = route();
  document.documentElement.dataset.tab = r;  // 머리의 깜빡임 방지 CSS 와 맞춘다
  document.querySelectorAll("header a[data-tab]").forEach((a) => a.classList.toggle("on", a.dataset.tab === r && (!a.dataset.mode || a.dataset.mode.split(",").includes(bkMode()))));
  document.querySelectorAll("section[data-tab]").forEach((el) => (el.hidden = el.dataset.tab !== r));
  $("q-form").hidden = r !== "home";  // 상단 검색창은 홈에서만. 업무 화면은 그 화면의 조건 칸 하나만 둔다
  document.querySelectorAll("[data-bk]").forEach((el) => (el.hidden = !el.dataset.bk.split(" ").includes(bkMode())));
  const s = readState();
  $("f-upper").value = s.upper; $("f-type").value = s.type; $("f-acct").value = s.acct; $("f-pop").value = s.pop;
  if (r !== "home") return;
  $("home-sum").textContent = `전국 현황: 2025 세출 최종 ${short(D.cells.reduce((t, c) => t + c[4], 0))}원, 243개 자치단체, 세부사업 467,424개`;
}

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
  document.querySelectorAll("header a[data-tab]").forEach((a) => (a.onclick = (e) => { // 탭을 바꿔도 필터 유지
    e.preventDefault(); const q = params(), m = a.dataset.mode && a.dataset.mode.split(",");
    if (m && !m.includes(bkMode())) q.set("bk", m[0]);  // 예산서 조회와 예산서 분석은 같은 화면의 다른 방식
    const p = q.toString(); location.hash = "#" + a.dataset.tab + (p ? "?" + p : "");
  }));
  if (typeof Chart !== "undefined") { Chart.defaults.font.family = "Pretendard, Arial, sans-serif"; Chart.defaults.color = "#4C6272"; }
  window.addEventListener("hashchange", render);
  render();
}
if (typeof module !== "undefined") module.exports = { aliasHash };
else main();
