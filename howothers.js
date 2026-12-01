// 통계목 검색(#howothers): 경비 키워드를 다른 자치단체가 어느 통계목으로 편성했는지. 답 문장 먼저, 근거 표는 아래.
const pct1 = (x) => (Math.round(x * 1000) / 10).toFixed(1) + "%";

function answerHowOthers(res) {
  const it = (res && res.items) || [];
  if (!res || !res.total_governments || !it.length) return "편성한 자치단체가 없습니다.";
  const t = it[0];
  return `${res.total_governments}개 자치단체 편성. ${t.stat_item}(${t.stat_item_code}) ${t.governments}개(${Math.round(t.share * 100)}%)가 최다.` +
    (t.share < 0.5 ? " 자치단체별로 편성이 다릅니다." : "");
}

function howOthersCsv(res) {
  return [["통계목코드", "통계목", "편성목", "자치단체 수", "비율", "행 수", "금액"],
    ...((res && res.items) || []).map((x) => [x.stat_item_code, x.stat_item, x.budget_group_name || "", x.governments, pct1(x.share), x.lines, x.amount])];
}

if (typeof module !== "undefined") module.exports = { answerHowOthers, howOthersCsv };
else (() => {
  const API = safeApi(new URLSearchParams(location.search).get("api2"), "https://budget.tail792642.ts.net");
  let last = null, key = "", token = 0, ready = false;
  const st = () => { const p = params(); return { q: (p.get("h_q") || "").slice(0, 50), up: p.get("h_up") || "", gov: (p.get("h_gov") || "").split(",")[0] }; };

  async function init() {
    if (ready) return;
    const o = window.OVERVIEW || (window.OVERVIEW = await (await fetch("data/overview.json")).json());  // biz.json(36MB) 대신
    [...new Set(o.lafs.map((l) => l[1]))].forEach((u) => $("ho-up").add(new Option(u, u)));
    ready = true;
  }

  async function render() {
    if (route() !== "howothers") return;
    await init();
    const s = st(), B = window.OVERVIEW;
    const up = s.up || (s.gov && (B.lafs.find((l) => l[0] === s.gov) || [])[1]) || "";   // 자치단체가 들어오면 그 시도로 본다
    $("ho-q").value = s.q; $("ho-up").value = up;
    if (!s.q) { $("ho-ans").textContent = "경비 키워드를 입력하세요. 예: 행사 보험료, TV 수신료, 학습동아리"; $("ho-table").innerHTML = ""; $("ho-head").textContent = ""; return; }
    const k = s.q + "|" + up, my = ++token;
    if (k !== key) {
      $("ho-ans").textContent = "조회 중…";
      try {
        const r = await fetch(API + "/api/how_others", { method: "POST", body: JSON.stringify({ text: s.q, top: 8, filters: up ? { upper: up } : {} }) });
        last = await r.json(); if (!r.ok && !last.error) last = { error: "조회하지 못했습니다." };
      } catch (e) { last = { error: "검색 서버에 연결하지 못했습니다." }; }
      if (my !== token) return;
      key = last.error ? "" : k;  // 실패는 저장하지 않아 다시 조회하면 재시도
    }
    if (last.error) { $("ho-ans").textContent = last.error; $("ho-table").innerHTML = ""; return; }
    $("ho-ans").textContent = answerHowOthers(last);
    $("ho-note").textContent = last.items && last.items.length ? last.note || "" : "";
    $("ho-head").textContent = `${up || "전국"}, 산출근거 ${(last.total_lines || 0).toLocaleString("ko-KR")}행`;
    const bar = (x) => `<span class="bar" style="width:${Math.max(2, Math.round(x.share * 100))}%"></span>`;
    $("ho-table").innerHTML = `<tr><th>통계목</th><th>편성목</th><th>편성 자치단체</th><th>비율</th><th>금액</th><th>예시</th></tr>` +
      (last.items || []).map((x, i) => `<tr><td><b>${esc(x.stat_item)}</b> <span class="m">${esc(x.stat_item_code)}</span></td><td>${esc(x.budget_group_name || "")}</td>
        <td class="barcell">${bar(x)}<span>${x.governments.toLocaleString("ko-KR")}개</span></td><td class="num">${pct1(x.share)}</td><td class="num">${short(x.amount)}</td>
        <td><details><summary>${(x.examples || []).length}건</summary><ul>${(x.examples || []).map((e) => `<li>${e.business_id != null ? `<a href="#" data-b="${e.business_id}">` : ""}${esc(e.government)} ${esc(e.business)}${e.business_id != null ? "</a>" : ""}: ${esc(e.text)} (${short(e.amount)})</li>`).join("")}</ul>
        <a href="#book?bk=analysis&${up ? "a_upper=" + encodeURIComponent(up) : "a_all=1"}&a_l=${encodeURIComponent(JSON.stringify({ text: s.q }))}&a_p=${encodeURIComponent(JSON.stringify({ stmk: [x.stat_item] }))}">이 통계목 편성 사업 조회</a></details></td></tr>`).join("");
  }

  $("ho-f").addEventListener("submit", (e) => { e.preventDefault(); setParams({ h_q: $("ho-q").value.trim(), h_up: $("ho-up").value, h_gov: "" }); });
  $("ho-up").addEventListener("change", () => setParams({ h_up: $("ho-up").value, h_gov: "" }));
  $("ho-csv").onclick = () => last && last.items && downloadCsv(`통계목검색_${st().q}.csv`, howOthersCsv(last));
  $("ho-table").addEventListener("click", (e) => { const a = e.target.closest("a[data-b]"); if (a) { e.preventDefault(); openBiz(+a.dataset.b); } });
  window.addEventListener("hashchange", render);
  render();
})();
