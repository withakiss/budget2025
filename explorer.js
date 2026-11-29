// 탐색기(#explore): 분야 → 부문 → (자치단체) → 정책사업 → 단위사업 → 세부사업. biz.json 으로 브라우저에서 계산.
// 정책·단위사업 이름은 자치단체마다 따로 지어서, 자치단체를 고르기 전에는 부문 아래에서 자치단체로 나눈다.
const E_POP = { lt5: [0, 5e4], "5to10": [5e4, 1e5], "10to50": [1e5, 5e5], ge50: [5e5, Infinity] };

function explore(B, st, f) {
  const C = B.cols, find = (v, arr, get) => (v == null || v === "" ? -1 : Math.max(-2, arr.findIndex((x) => get(x) === v))); // -2 = 없는 값
  const fld = find(st.fld, B.fields, (x) => x[0]), sect = find(st.sect, B.sects, (x) => x[0]), gov = find(st.gov, B.lafs, (x) => x[0]);
  const pb = find(st.pbiz, B.pbizs, (x) => x), ub = find(st.ubiz, B.ubiz, (x) => x);
  const level = fld === -1 ? "분야" : sect === -1 ? "부문" : gov === -1 ? "자치단체" : pb === -1 ? "정책사업" : ub === -1 ? "단위사업" : "세부사업";
  const pop = E_POP[f.pop], acct = f.acct ? B.accts.indexOf(f.acct) : -1;
  const okLaf = B.lafs.map((l) => (!f.upper || l[1] === f.upper) && (!f.type || l[3] === f.type) && (!pop || (l[4] >= pop[0] && l[4] < pop[1])));
  const key = {
    분야: (i) => [B.fields[C.fld[i]][0], B.fields[C.fld[i]][1]], 부문: (i) => B.sects[C.sect[i]],
    자치단체: (i) => [B.lafs[C.laf[i]][0], `${B.lafs[C.laf[i]][1]} ${B.lafs[C.laf[i]][2]}`],
    정책사업: (i) => [B.pbizs[C.pbiz[i]], B.pbizs[C.pbiz[i]]], 단위사업: (i) => [B.ubiz[C.ubiz[i]], B.ubiz[C.ubiz[i]]],
    세부사업: (i) => [i, B.names[C.name[i]]],
  }[level];
  const g = new Map(), total = { bon: 0, fin: 0, n: 0 };
  for (let i = 0; i < C.name.length; i++) {
    if (!okLaf[C.laf[i]] || (acct >= 0 && C.acct[i] !== acct) || (gov !== -1 && C.laf[i] !== gov) || (fld !== -1 && C.fld[i] !== fld)
      || (sect !== -1 && C.sect[i] !== sect) || (pb !== -1 && C.pbiz[i] !== pb) || (ub !== -1 && C.ubiz[i] !== ub)) continue;
    const [k, label] = key(i);
    let r = g.get(k);
    if (!r) g.set(k, (r = { key: k, label, bon: 0, fin: 0, n: 0, top: i, ...(level === "세부사업" ? { biz: i } : {}) }));
    if (Math.abs(C.fin[i] - C.bon[i]) > Math.abs(C.fin[r.top] - C.bon[r.top])) r.top = i; // 증감이 가장 큰 세부사업(극단 증감률 이유)
    r.bon += C.bon[i]; r.fin += C.fin[i]; r.n += 1;
    total.bon += C.bon[i]; total.fin += C.fin[i]; total.n += 1;
  }
  return { level, rows: [...g.values()].sort((a, b) => b.fin - a.fin), total };
}

if (typeof module !== "undefined") module.exports = { explore };
else (() => {
  const STEPS = ["e_fld", "e_sect", "e_gov", "e_pbiz", "e_ubiz"]; // 내려가는 순서(자치단체를 먼저 고르면 e_gov 는 이미 있음)
  const LEVEL_PARAM = { 분야: "e_fld", 부문: "e_sect", 자치단체: "e_gov", 정책사업: "e_pbiz", 단위사업: "e_ubiz" };
  let B = null, last = null;
  const st = () => { const p = params(); return { gov: p.get("e_gov") || "", fld: p.get("e_fld") || "", sect: p.get("e_sect") || "", pbiz: p.get("e_pbiz") || "", ubiz: p.get("e_ubiz") || "" }; };

  async function render() {
    if (route() !== "explore") return;
    if (!B) {
      $("e-total").textContent = "세부사업 표 받는 중…";
      B = window.BIZ || (window.BIZ = await (await fetch("data/biz.json")).json());
      [...B.lafs].sort((a, b) => (a[1] + a[2]).localeCompare(b[1] + b[2], "ko")).forEach((l) => $("e-gov").add(new Option(`${l[1]} ${l[2]}`, l[0])));
    }
    const s = st(), f = readState(), r = explore(B, s, f);
    last = r;
    $("e-gov").value = B.lafs.some((l) => l[0] === s.gov) ? s.gov : "";
    // 경로(빵부스러기)
    const crumbs = [["전체", {}]];
    const name = { fld: (v) => B.fields.find((x) => x[0] === v)?.[1], sect: (v) => B.sects.find((x) => x[0] === v)?.[1],
      gov: (v) => { const l = B.lafs.find((x) => x[0] === v); return l && `${l[1]} ${l[2]}`; }, pbiz: (v) => v, ubiz: (v) => v };
    const keep = {}; // 경로 순서: 자치단체 › 분야 › 부문 › 정책 › 단위 (누른 곳까지만 남긴다)
    for (const k of ["gov", "fld", "sect", "pbiz", "ubiz"]) {
      if (!s[k]) continue;
      keep["e_" + k] = s[k];
      crumbs.push([name[k](s[k]) || s[k], { ...keep }]);
    }
    $("e-crumbs").innerHTML = crumbs.map(([t, q], k) => k === crumbs.length - 1 ? `<b>${esc(t)}</b>`
      : `<a href="#" data-q='${esc(JSON.stringify(q))}'>${esc(t)}</a>`).join(" › ");
    const fl = [f.upper, f.type, f.acct, f.pop && { lt5: "인구 5만 미만", "5to10": "인구 5만~10만", "10to50": "인구 10만~50만", ge50: "인구 50만 이상" }[f.pop]].filter(Boolean);
    $("e-total").textContent = `${r.level}별 ${r.rows.length.toLocaleString()}개 · 세부사업 ${r.total.n.toLocaleString()}개 · 최종 ${short(r.total.fin)}${fl.length ? " · 조건: " + fl.join(", ") : ""}`;
    $("e-hint").textContent = r.level === "세부사업" ? "사업을 누르면 차수별 증감·통계목·재원·산출근거가 열립니다." : `줄을 누르면 그 ${r.level} 안으로 내려갑니다.`;
    // 막대(상위 20)
    const top = r.rows.slice(0, 20);
    const box = $("e-chart").parentElement;
    box.style.display = top.length > 1 ? "" : "none"; // 막대 하나는 표와 같은 말
    if (top.length > 1 && typeof Chart !== "undefined") {
      box.style.height = Math.max(160, top.length * 26 + 40) + "px";
      bar("e-chart", { type: "bar", data: { labels: top.map((x) => x.label.length > 24 ? x.label.slice(0, 23) + "…" : x.label), datasets: [{ data: top.map((x) => x.fin), backgroundColor: "#3f6fe8" }] },
        options: { indexAxis: "y", maintainAspectRatio: false, onClick: (_, el) => el[0] && go(top[el[0].index]), scales: { x: { ticks: { callback: short } }, y: { ticks: { autoSkip: false, font: { size: 12 } } } },
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => won(c.raw) } } } } });
    }
    const tot = r.total.fin;
    $("e-table").innerHTML = `<tr><th>${r.level}</th><th>당초</th><th>최종</th><th>증감(추경)</th><th>세부사업 수</th><th>비중</th></tr>` +
      (r.rows.length ? r.rows.slice(0, 500).map((x, k) => `<tr class="click" data-k="${k}" tabindex="0"><td>${esc(x.label)}</td><td class="num" title="${won(x.bon)}">${short(x.bon)}</td>
        <td class="num" title="${won(x.fin)}">${short(x.fin)}</td><td class="num ${sign(ratio(x.fin - x.bon, x.bon))}">${chg(x)}</td>
        <td class="num">${x.n.toLocaleString()}</td><td class="num">${pct(ratio(x.fin, tot))}</td></tr>`).join("")
        + (r.rows.length > 500 ? `<tr><td colspan="6" class="empty-cell">상위 500개만 보입니다. CSV 로 전체를 받으세요.</td></tr>` : "")
        : '<tr><td class="empty-cell" colspan="6">해당하는 사업 없음</td></tr>');
  }
  const plus = (v) => (v > 0 ? "+" : "") + short(v);
  function chg(x) { // 당초가 작으면 증감률만으로는 오류처럼 보여, 증감액과 가장 크게 바뀐 세부사업을 함께 적는다
    const d = x.fin - x.bon, t = x.top, td = B.cols.fin[t] - B.cols.bon[t];
    return `${plus(d)}<div class="m">${x.bon ? pct(d / x.bon, true) : "당초 0"}</div>`
      + (last.level !== "세부사업" && Math.abs(d) >= Math.max(x.bon, 1) * 10 ? `<div class="m">가장 큰 변동: ${esc(B.names[B.cols.name[t]])} ${plus(td)}</div>` : "");
  }
  function go(row) {
    if (last.level === "세부사업") return openBiz(row.biz);
    setParams({ [LEVEL_PARAM[last.level]]: String(row.key) });
  }
  $("e-table").onclick = (e) => { const tr = e.target.closest("tr[data-k]"); if (tr) go(last.rows[+tr.dataset.k]); };
  $("e-table").onkeydown = (e) => { const tr = e.target.closest("tr[data-k]"); if (tr && e.key === "Enter") go(last.rows[+tr.dataset.k]); };
  $("e-crumbs").onclick = (e) => {
    const q = e.target.dataset?.q; if (!q) return; e.preventDefault();
    setParams({ ...Object.fromEntries(STEPS.map((k) => [k, ""])), ...JSON.parse(q) });
  };
  $("e-gov").onchange = () => setParams({ ...Object.fromEntries(STEPS.map((k) => [k, ""])), e_gov: $("e-gov").value });
  $("e-csv").onclick = () => last && downloadCsv(`탐색기_${last.level}.csv`, [[last.level, "당초(원)", "최종(원)", "세부사업 수", ...(last.level === "세부사업" ? ["광역", "자치단체"] : [])],
    ...last.rows.map((x) => [x.label, x.bon, x.fin, x.n, ...(last.level === "세부사업" ? B.lafs[B.cols.laf[x.biz]].slice(1, 3) : [])])]);
  window.addEventListener("hashchange", render);
  render();
})();
