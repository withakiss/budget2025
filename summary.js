// 개요(#overview?o_upper=<시도>): data/summary.json(export.py 가 미리 집계)으로 전국·시도별 지표, 차트, 비교표를 그린다.
const O_ROW = ["이름", "코드", "본예산", "추경", "간주 등", "기금계획변경", "최종", "사회복지", "보조사업", "365 최종", "365 결산"];
const O_KIND = [[2, "본예산", "#1D5F91"], [3, "추경", "#6A9BC3"], [4, "간주 등", "#B1B4B6"], [5, "기금계획변경", "#d4a017"]];
// 주소의 범위. 없는 시도는 전국
function scopeOf(hash, S) {
  const u = new URLSearchParams(String(hash).split("?")[1] || "").get("o_upper");
  return u && S && S.scopes[u] ? u : "전국";
}
// 비교표 행을 누르면: 전국이면 그 시도 개요, 시도면 그 자치단체 예산서 조회
const rowHref = (scope, r) => (scope === "전국" ? "#overview?" + new URLSearchParams({ o_upper: r[0] }) : `#book?bk=list&a_gov=${r[1]}`);

// 정책 테마를 누르면: 그 범위의 세부사업 조회, 세부사업명 조건은 테마 키워드(검색 문법: | 또는, - 빼기)
const themeHref = (scope, kw) => "#book?" + new URLSearchParams({ bk: "list", ...(scope === "전국" ? { a_all: "1" } : { a_upper: scope }), a_l: JSON.stringify({ biz: kw }) });

if (typeof module !== "undefined") module.exports = { scopeOf, rowHref, themeHref };
else (() => {
  let S = null, loading = null, ch = {};
  const load = () => loading || (loading = fetch("data/summary.json").then((r) => r.json()).then((j) => (S = j)).catch((e) => { loading = null; throw e; }));
  const p1 = (a, b) => pct(ratio(a, b));
  const chart = (id, cfg) => { if (typeof Chart === "undefined") return; if (ch[id]) ch[id].destroy(); ch[id] = new Chart($(id), cfg); };
  const tip = { callbacks: { label: (c) => `${c.dataset.label || ""} ${won(c.raw)}`.trim() } };
  const hbar = (id, labels, sets, stacked) => {
    if (innerWidth < 640) labels = labels.map((l) => (l.length > 14 ? l.slice(0, 13) + "…" : l));  // 휴대폰: 긴 이름이 잘리지 않게 줄임
    $(id).parentElement.style.height = Math.max(160, labels.length * 26 + 60) + "px";
    chart(id, { type: "bar", data: { labels, datasets: sets },
      options: { indexAxis: "y", maintainAspectRatio: false, plugins: { legend: { display: sets.length > 1, labels: { font: { size: 12 } } }, tooltip: tip },
        scales: { x: { stacked, ticks: { callback: short } }, y: { stacked, ticks: { autoSkip: false, font: { size: 12 } } } } } });
  };
  const td = (v, t) => `<td class="num" title="${won(v)}">${t ?? short(v)}</td>`;

  async function render() {
    if (route() !== "overview") return;
    try { await load(); } catch (e) { $("o-lede").textContent = "개요 자료를 불러오지 못했습니다. 새로고침해 주세요."; return; }
    const sc = scopeOf(location.hash, S), s = S.scopes[sc], k = s.kpi, all = sc === "전국", unit = all ? "시도" : "자치단체";
    if ($("o-upper").options.length < 2) Object.keys(S.scopes).slice(1).forEach((u) => $("o-upper").add(new Option(u, u)));
    $("o-upper").value = all ? "" : sc;
    const top = s.fields[0];
    $("o-title").textContent = `2025 ${sc} 세출예산 개요`;
    $("o-lede").textContent = `본예산에 추경, 간주처리, 기금계획변경을 모두 더한 최종 세출예산은 ${short(k.fin)}원입니다. ${unit} ${s.rows.length}개이고, 분야별로는 ${top[0]}(${p1(top[1], k.fin)})가 가장 큽니다.`;
    const kp = [["최종예산", short(k.fin), won(k.fin), "본예산과 연중 변경 합계"], ["당초예산", short(k.bon), won(k.bon), "본예산"],
      ["연중 변경 증감", (k.fin >= k.bon ? "+" : "") + short(k.fin - k.bon), won(k.fin - k.bon), `추경 ${short(k.sup)}, 간주 등 ${short(k.etc)}, 기금 ${short(k.fund)}`],
      ["보조사업 비중", p1(k.aid, k.fin), won(k.aid), "보조 구분 금액 기준"], ["사회복지 비중", p1(k.welfare, k.fin), won(k.welfare), "분야 사회복지"],
      ["결산집행률", p1(k.s365, k.f365), `결산 ${won(k.s365)} / 최종 ${won(k.f365)}`, "지방재정365 결산 대비 최종"]];
    $("o-kpis").innerHTML = kp.map(([t, v, ti, sub]) => `<div class="card kpi"><div class="k">${t}</div><div class="v" title="${esc(ti)}">${v}</div><div class="s">${esc(sub)}</div></div>`).join("");

    let cr = all ? s.rows : s.rows.filter((r) => r[0] !== "본청");  // 본청은 규모가 달라 차트에서만 뺀다(표에는 있음)
    if (!cr.length) cr = s.rows;  // 세종, 제주는 본청뿐
    $("o-t-rows").textContent = `${unit}별 최종예산과 연중 변경분${all || cr.length === s.rows.length ? "" : " (본청 제외)"}`;
    hbar("o-rows", cr.map((r) => r[0]), O_KIND.map(([i, label, c]) => ({ label, data: cr.map((r) => r[i]), backgroundColor: c })), true);
    hbar("o-field", s.fields.map((f) => `${f[0]} ${p1(f[1], k.fin)}`), [{ data: s.fields.map((f) => f[1]), backgroundColor: "#1D5F91" }]);
    hbar("o-fund", s.funds.map((f) => `${f[0]} ${p1(f[1], k.fin)}`), [{ data: s.funds.map((f) => f[1]), backgroundColor: "#1D5F91" }]);
    hbar("o-stat", s.stats.map((x) => `${x[1]} ${p1(x[2], k.fin)}`), [{ data: s.stats.map((x) => x[2]), backgroundColor: "#1D5F91" }]);
    const T = s.themes;
    $("o-theme").innerHTML = "<tr><th>테마</th><th>최종</th><th>세부사업</th><th>전체 대비</th></tr>" + T.names.map((n, i) =>
      `<tr><td><a href="${esc(themeHref(sc, T.keywords[i]))}" title="키워드: ${esc(T.keywords[i])}">${esc(n)}</a></td>${td(T.total[i][0])}<td class="num">${T.total[i][1].toLocaleString("ko-KR")}개</td><td class="num">${p1(T.total[i][0], k.fin)}</td></tr>`).join("");
    $("o-t-themex").textContent = `${unit}별 테마 비중 (각 ${unit} 최종 대비)`;
    $("o-themex").innerHTML = `<tr><th>${unit}</th>${T.names.map((n) => `<th>${esc(n)}</th>`).join("")}</tr>` +
      T.rows.map((r, j) => `<tr><td>${esc(r[0])}</td>${T.names.map((_, i) => `<td class="num" title="${won(r[2 + i])}">${p1(r[2 + i], s.rows[j][6])}</td>`).join("")}</tr>`).join("");

    $("o-t-table").textContent = `${unit}별 비교 (${s.rows.length}개)`;
    $("o-table").innerHTML = `<tr><th>${unit}</th>${["본예산", "추경", "간주 등", "기금계획변경", "최종", "변경률", "사회복지", "보조사업", "결산집행률"].map((h) => `<th>${h}</th>`).join("")}</tr>` +
      s.rows.map((r) => { const cr = ratio(r[6] - r[2], r[2]);
        return `<tr><td><a href="${rowHref(sc, r)}">${esc(r[0])}</a></td>${[2, 3, 4, 5, 6].map((i) => td(r[i])).join("")}<td class="num${cr >= 0.2 ? " neg" : ""}">${pct(cr, true)}</td><td class="num">${p1(r[7], r[6])}</td><td class="num">${p1(r[8], r[6])}</td><td class="num">${p1(r[10], r[9])}</td></tr>`; }).join("");
    $("o-biz").innerHTML = "<tr><th>순위</th><th>자치단체</th><th>세부사업</th><th>부서</th><th>최종</th></tr>" +
      s.biz.map((b, i) => `<tr><td class="num">${i + 1}</td><td>${esc(b[0])}</td><td><a href="#" data-b="${+b[4]}">${esc(b[1])}</a></td><td>${esc(b[2])}</td>${td(b[3])}</tr>`).join("");
  }
  $("o-upper").addEventListener("change", () => setParams({ o_upper: $("o-upper").value }));
  $("o-biz").onclick = (e) => { const a = e.target.closest("[data-b]"); if (a) { e.preventDefault(); openBiz(+a.dataset.b); } };
  $("o-csv").onclick = () => { if (!S) return; const sc = scopeOf(location.hash, S);
    downloadCsv(`개요_${sc}.csv`, [O_ROW.map((h, i) => (i > 1 ? h + "(원)" : h)), ...S.scopes[sc].rows]); };
  window.addEventListener("hashchange", render);
  render();
})();
