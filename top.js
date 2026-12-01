// 공통 상단 검색창: 입력 중 업무별 추천(API 호출 없음), 검색 버튼으로 업무 화면 이동. 홈 업무 카드 예시 버튼도 여기서 처리한다.
const TASKS = { howothers: "통계목 검색", book: "예산서 조회", cases: "유사사업 검색", unit: "단가 검색", compare: "비교", terms: "예산서 용어" };
const OUT_OF_SCOPE = /(^|\s)(전용|이용|이월|결산)(\s|$)|집행\s?가능/;

// 업무 화면 주소. gov 는 자치단체 코드 목록
function taskHash(task, { text = "", gov = [], upto = "" } = {}) {
  const g = gov.join(","), p = new URLSearchParams();
  const set = (k, v) => v && p.set(k, v);
  if (task === "howothers") { set("h_q", text); set("h_gov", g); }
  else if (task === "book") { p.set("bk", text ? "search" : "list"); set("b_text", text); set("e_gov", g); set("a_gov", g); set("b_gov", g); set("b_upto", upto); }
  else if (task === "cases") set("c_q", text);
  else if (task === "unit") set("u_q", text);
  else if (task === "compare") set("s_gov", g);
  else if (task === "terms") set("t_q", text);
  return "#" + task + (p.toString() ? "?" + p : "");
}

// 합본 예산서를 받을 자치단체: 지금 조회 방식의 자치단체 조건을 먼저 본다. 분석은 조건이 없으면 서울 본청(기본 화면)
function bookGov(p, mode) {
  const first = (k) => (p.get(k) || "").split(",").find((c) => /^\d{7}$/.test(c)) || "";
  if (mode === "analysis") return p.get("a_gov") === "-" ? "" : first("a_gov") || (p.get("a_upper") || p.get("a_all") ? "" : "1100000");
  return first(mode === "search" ? "b_gov" : "e_gov");
}

if (typeof module !== "undefined") module.exports = { taskHash, TASKS, OUT_OF_SCOPE, bookGov };
else (() => {
  const API = safeApi(new URLSearchParams(location.search).get("api2"), "https://budget.tail792642.ts.net");
  let govs = null, terms = [], loading = null;
  const load = () => loading || (loading = (async () => {  // 자치단체 목록은 가벼운 overview.json 에서(biz.json 은 36MB)
    const o = await (await fetch("data/overview.json")).json();
    govs = o.lafs.map((l) => [l[0], l[1], l[2]]);
    fetch(API + "/api/glossary").then((r) => r.json()).then((j) => (terms = (j.items || []).map((t) => String(t).split("\n")[0].replace(/\s*\(.*\)\s*$/, "").trim()))).catch(() => {});
  })().catch((e) => { loading = null; throw e; }));
  const sug = $("q-sug"), q = $("q");
  const hide = () => (sug.hidden = true);
  const go = (task, opt) => { hide(); location.hash = taskHash(task, opt); };
  const note = (html) => { $("q-note").hidden = !html; $("q-note").innerHTML = html || ""; };

  function suggest() {
    const v = q.value.trim();
    if (!v || !govs) return hide();
    const r = routeQuery(v, govs, terms);
    if (r.choices) {
      sug.innerHTML = r.choices.map(([c, n]) => `<button type="button" data-t="book" data-g="${c}">${esc(n)} 예산서 조회<span class="k">예산서 조회</span></button>`).join("");
    } else {
      const order = [r.task, ...["howothers", "cases", "unit"].filter((t) => t !== r.task)].slice(0, 3);
      if (r.gov.length && !order.includes("book")) order.push("book");
      const label = (t) => (t === "book" && !r.text ? "예산서 조회" : `'${r.text || v}' ${TASKS[t]}`);
      sug.innerHTML = order.map((t, i) => `<button type="button" data-t="${t}"${i ? "" : ' class="on"'}>${esc(label(t))}<span class="k">${TASKS[t]}</span></button>`).join("") +
        `<hr><button type="button" data-t="all">'${esc(v)}' 전체 사업 검색<span class="k">예산서 조회</span></button>`;
    }
    sug.hidden = false;
    sug.dataset.r = JSON.stringify(r);
  }

  q.addEventListener("input", () => { load().then(suggest); });
  q.addEventListener("focus", () => { load().then(suggest); });
  q.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
    if (e.key === "ArrowDown" && !sug.hidden) { e.preventDefault(); sug.querySelector("button")?.focus(); }
  });
  sug.addEventListener("keydown", (e) => {
    const bs = [...sug.querySelectorAll("button")], i = bs.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); bs[Math.min(i + 1, bs.length - 1)]?.focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); i <= 0 ? q.focus() : bs[i - 1].focus(); }
    if (e.key === "Escape") { hide(); q.focus(); }
  });
  sug.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const r = JSON.parse(sug.dataset.r || "{}");
    if (b.dataset.g) return go("book", { gov: [b.dataset.g] });
    if (b.dataset.t === "all") return go("book", { text: q.value.trim() });
    go(b.dataset.t, { text: r.text, gov: r.gov || [] });
  });
  document.addEventListener("click", (e) => { if (!e.target.closest("#q-form")) hide(); });

  $("q-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    await load();
    const v = q.value.trim();
    if (!v) return;
    const r = routeQuery(v, govs, terms);
    if (r.choices) { suggest(); return; }          // 이름이 같은 자치단체: 선택 목록
    note(OUT_OF_SCOPE.test(v) ? "추경, 이용, 전용 절차와 집행 가능 여부는 지방자치단체 예산편성 운영기준을 확인해 주세요." : "");
    go(r.task, r);
    if (!r.auto && r.text) {
      const second = ["howothers", "cases", "unit"].find((t) => t !== r.task);
      $("q-note").hidden = false;
      $("q-note").insertAdjacentHTML("beforeend", ` <a href="${taskHash(second, r)}">'${esc(r.text)}' ${TASKS[second]} 결과 보기</a>`);
    }
  });

  $("home-cards").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-task]"); if (!b) return;
    q.value = b.dataset.q || "";
    note("");
    go(b.dataset.task, { text: b.dataset.q || "", upto: b.dataset.upto || "" });
  });

  // 예산서 조회 상단: 조회 방식, 차수, 합본 예산서 다운로드
  $("bk-tabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-v]"); if (b) setParams({ bk: b.dataset.v }); });
  $("bk-upto").addEventListener("change", () => setParams({ b_upto: $("bk-upto").value }));
  $("bk-xlsx").addEventListener("click", async () => {
    const code = bookGov(params(), bkMode());
    if (!code) { $("bk-msg").textContent = "자치단체를 1개 선택한 뒤 다운로드하세요."; return; }
    const u = $("bk-upto").value;
    $("bk-msg").textContent = "파일을 만드는 중입니다(10초 내외).";
    try {  // 오류(사용량 한도 등)는 JSON 이라 화면을 바꾸지 않고 안내로 보여 준다
      const r = await fetch(`${API}/api/book.xlsx?code=${code}${u !== "" ? "&upto=" + u : ""}`);
      if (!r.ok) { const j = await r.json().catch(() => ({})); $("bk-msg").textContent = j.error || "다운로드하지 못했습니다."; return; }
      const name = decodeURIComponent((r.headers.get("Content-Disposition") || "").split("UTF-8''")[1] || "세출예산서.xlsx");
      const a = document.createElement("a"); a.href = URL.createObjectURL(await r.blob()); a.download = name; a.click(); URL.revokeObjectURL(a.href);
      $("bk-msg").textContent = "";
    } catch (e) { $("bk-msg").textContent = "검색 서버에 연결하지 못했습니다."; }
  });
  const bookSync = () => {
    if (route() !== "book") return;
    const u = params().get("b_upto") || "";
    $("bk-upto").value = u;
    $("bk-msg").textContent = u !== "" && bkMode() === "list" ? "예산서 목록은 최종 기준입니다. 차수는 검색, 분석, 다운로드에 적용됩니다." : "";
  };
  window.addEventListener("hashchange", bookSync); bookSync();

  $("ai-copy").addEventListener("click", () => navigator.clipboard.writeText($("ai-url").textContent).then(() => ($("ai-copy").textContent = "복사됨")));

  // 화면에서 쓴 검색어를 상단 검색창에 유지
  const sync = () => { const p = params(); const v = p.get("h_q") || p.get("c_q") || p.get("u_q") || p.get("t_q") || p.get("b_text"); if (v && document.activeElement !== q) q.value = v; };
  window.addEventListener("hashchange", sync); sync();
})();
