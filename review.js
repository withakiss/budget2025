// 검토 포인트(#review?r_gov=코드): 한 자치단체에서 물어볼 만한 곳을 자료로 찾는다. 변동 큰 사업(/api/changes), 유사단체보다 1인당 많은 재정공시 항목(비교 메뉴 summarize),
// 단가가 전국 상위 25%를 넘는 항목(/api/unit_costs?gov=), 그리고 이것들로 만든 검토 질문 예시와 Markdown. 판단(적정, 낭비)이나 점수는 쓰지 않는다.
const R_UNITS = ["강사료", "위원회 수당", "기념품", "급식비", "국외여비", "심사수당", "통장 활동", "경로당 냉난방비"];
const R_PC_X = 1.5, R_PEER_MIN = 3;  // 1인당이 유사단체 평균의 몇 배 이상이면 목록에. 유사단체가 3개 미만이면 평균이 흔들려 비교하지 않는다
const R_KIND = { new: "추경 신규", up: "크게 증가", down: "크게 감소", cut: "전액 감액" };
const rWon = (v) => short(v) + (/[조억만]$/.test(short(v)) ? "원" : "");
const rRate = (r) => (r == null ? "" : `${r > 0 ? "+" : ""}${Math.round(r * 100).toLocaleString("ko-KR")}%`);
// 검토 질문 예시: 사실과 사유를 묻는 문장만
function rQuestion(x) {
  if (x.t === "chg") {
    const n = `${x.business}(${x.dept})`;
    if (x.kind === "new") return `${n}은(는) 당초 예산 없이 추경으로 ${rWon(x.final)}이 편성되었습니다. 편성 사유와 집행 계획은 무엇인가요?`;
    if (x.kind === "cut") return `${n}은(는) 당초 ${rWon(x.original)}이 최종 0원이 되었습니다. 전액 감액 사유와 사업 영향은 무엇인가요?`;
    return `${n}은(는) 당초 ${rWon(x.original)}에서 최종 ${rWon(x.final)}(${rRate(x.rate)})으로 ${x.kind === "up" ? "늘었습니다. 증액" : "줄었습니다. 감액"} 사유는 무엇인가요?`;
  }
  if (x.t === "sim") return `${x.a.dept}의 ${x.a.business}와(과) ${x.b.dept}의 ${x.b.business}은(는) 사업명이 비슷합니다. 내용이 겹치는지, 역할 분담이나 통합 검토 여부는 무엇인가요?`;
  if (x.t === "pc") return `${x.name} 1인당 금액이 ${Math.round(x.pc).toLocaleString("ko-KR")}원으로 유사단체 평균(${Math.round(x.peerPc).toLocaleString("ko-KR")}원)의 ${(x.pc / x.peerPc).toFixed(1)}배입니다. 규모가 큰 사유는 무엇인가요?`;
  return `${x.q} 단가가 ${x.units}당 ${Math.round(x.price).toLocaleString("ko-KR")}원으로 전국 상위 25% 기준(${Math.round(x.q3).toLocaleString("ko-KR")}원)을 넘습니다. 단가 산정 근거는 무엇인가요?`;
}
function rMarkdown(name, peers, chg, pcs, units, qs, sims = []) {
  const L = [`# ${name} 예산 검토 포인트 (2025 세출예산서)`, "", `- 유사단체: ${peers}`, `- 변동 큰 사업 ${chg.length}개, 1인당 많은 항목 ${pcs.length}개, 단가 높은 항목 ${units.length}개`, ""];
  L.push("## 1. 추경으로 크게 바뀐 사업", "", "| 세부사업 | 부서 | 당초(원) | 최종(원) | 증감(원) | 구분 |", "|---|---|---:|---:|---:|---|");
  chg.forEach((x) => L.push(`| ${x.business} | ${x.dept} | ${x.original.toLocaleString("ko-KR")} | ${x.final.toLocaleString("ko-KR")} | ${x.diff.toLocaleString("ko-KR")} | ${R_KIND[x.kind]} ${rRate(x.rate)} |`));
  L.push("", "## 2. 유사단체보다 1인당 많은 항목", "", "| 항목 | 1인당(원) | 유사단체 평균(원) | 배수 |", "|---|---:|---:|---:|");
  pcs.forEach((x) => L.push(`| ${x.name} | ${Math.round(x.pc).toLocaleString("ko-KR")} | ${Math.round(x.peerPc).toLocaleString("ko-KR")} | ${(x.pc / x.peerPc).toFixed(1)} |`));
  L.push("", "## 3. 단가가 높은 항목", "", "| 항목 | 단위 | 이 자치단체 최고 단가(원) | 전국 상위 25% 기준(원) | 해당 식 |", "|---|---|---:|---:|---:|");
  units.forEach((x) => L.push(`| ${x.q} | ${x.units} | ${Math.round(x.price).toLocaleString("ko-KR")} | ${Math.round(x.q3).toLocaleString("ko-KR")} | ${x.n} |`));
  L.push("", "## 4. 다른 부서의 비슷한 사업", "", "| 사업 A | 부서 A | A 최종(원) | 사업 B | 부서 B | B 최종(원) |", "|---|---|---:|---|---|---:|");
  sims.forEach((x) => L.push(`| ${x.a.business} | ${x.a.dept} | ${x.a.final.toLocaleString("ko-KR")} | ${x.b.business} | ${x.b.dept} | ${x.b.final.toLocaleString("ko-KR")} |`));
  L.push("", "## 5. 검토 질문 예시", "", ...qs.map((q) => `- ${q}`), "", "자료에서 뽑은 검토 질문 예시이며, 적정성 판단은 예산편성 운영기준과 사업 내용에 따릅니다.");
  return L.join("\n");
}

if (typeof module !== "undefined") module.exports = { rQuestion, rMarkdown, rRate };
else (() => {
  const API = safeApi(new URLSearchParams(location.search).get("api2"), "https://budget.tail792642.ts.net");
  let O = null, kind = "", last = null, tok = 0;
  const DEF = "4672000";  // 비교 메뉴와 같은 처음 자치단체(곡성군)
  const loadO = async () => O || (O = await (await fetch("data/overview.json")).json());
  const getJ = async (url, opt) => { const r = await fetch(url, opt); const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(j.error || `HTTP ${r.status}`); return j; };

  async function render() {
    if (route() !== "review") return;
    try { await loadO(); } catch (e) { $("r-sum").textContent = "자료를 불러오지 못했습니다. 새로고침해 주세요."; return; }
    if ($("r-gov").options.length < 2) [...O.lafs].sort((a, b) => (a[1] + a[2]).localeCompare(b[1] + b[2], "ko")).forEach((l) => $("r-gov").add(new Option(`${l[1]} ${l[2]}`, l[0])));
    let code = params().get("r_gov") || DEF;
    if (!O.lafs.some((l) => l[0] === code)) code = DEF;
    $("r-gov").value = code;
    if (last && last.code === code) return draw();
    const my = ++tok, m = summarize(O, code);
    last = null; $("r-sum").textContent = "찾는 중…"; ["r-chg", "r-pc", "r-unit", "r-q"].forEach((id) => ($(id).innerHTML = ""));
    const pcs = m.peers.n < R_PEER_MIN ? [] : m.items.filter((x) => x.pc > 0 && x.peerPc > 0 && x.pc / x.peerPc >= R_PC_X).sort((a, b) => b.pc / b.peerPc - a.pc / a.peerPc);
    const [chg, units, sim] = await Promise.all([
      getJ(API + "/api/changes", { method: "POST", body: JSON.stringify({ code }) }).catch((e) => ({ error: e.message })),
      Promise.all(R_UNITS.map((q) => getJ(`${API}/api/unit_costs?q=${encodeURIComponent(q)}&gov=${code}`).then((u) => {
        const hi = (u.items || []).filter((x) => x.above_q3);
        return hi.length ? { q, units: u.shown_units, q3: u.q3, median: u.median, price: hi[0].price, n: hi.length, biz: hi[0].business } : null;
      }).catch(() => ({ failed: q })))),
      getJ(API + "/api/similar_within", { method: "POST", body: JSON.stringify({ code }) }).catch((e) => ({ error: e.message })),
    ]);
    if (my !== tok) return;
    last = { code, name: `${m.base.upper} ${m.base.name}`, peers: `${m.base.type}, 인구 ±30% (${m.peers.n}개)`, fewPeers: m.peers.n < R_PEER_MIN, chg, pcs, units: units.filter((x) => x && !x.failed), unitFail: units.filter((x) => x && x.failed).map((x) => x.failed), sim };
    draw();
  }

  function draw() {
    const d = last, c = d.chg, items = c.items || [], shown = items.filter((x) => !kind || x.kind === kind), total = Object.values(c.counts || {}).reduce((a, b) => a + b, 0);
    const sims = d.sim.items || [];
    const qs = [...items.slice(0, 10).map((x) => rQuestion({ t: "chg", ...x })), ...d.pcs.map((x) => rQuestion({ t: "pc", ...x })), ...d.units.map((x) => rQuestion({ t: "unit", ...x })), ...sims.slice(0, 5).map((x) => rQuestion({ t: "sim", ...x }))];
    d.qs = qs;
    $("r-peers").textContent = `유사단체: ${d.peers}`;
    $("r-sum").innerHTML = c.error ? esc(c.error) : `<span class="rk"><b>${total.toLocaleString("ko-KR")}</b>변동 큰 사업</span><span class="rk"><b>${d.pcs.length}</b>1인당 많은 항목</span><span class="rk"><b>${d.units.length}</b>단가 높은 항목</span><span class="rk"><b>${d.sim.error ? "-" : (d.sim.total || 0)}</b>비슷한 사업 짝</span>`;
    const cnt = c.counts || {};
    $("r-kinds").innerHTML = [["", `전체 ${total}`], ...Object.entries(R_KIND).map(([k, t]) => [k, `${t} ${cnt[k] || 0}`])].map(([k, t]) => `<button type="button" class="chip${kind === k ? " on" : ""}" data-k="${k}">${t}</button>`).join("");
    $("r-chg").innerHTML = shown.length ? `<tr><th>세부사업</th><th>부서</th><th>당초</th><th>최종</th><th>증감</th><th>구분</th></tr>` +
      shown.slice(0, 100).map((x) => `<tr class="rl" data-b="${+x.biz_id}" tabindex="0"><td>${esc(x.business)}</td><td>${esc(x.dept)}</td><td class="num" title="${won(x.original)}">${short(x.original)}</td><td class="num" title="${won(x.final)}">${short(x.final)}</td>` +
        `<td class="num ${x.diff > 0 ? "pos" : "neg"}" title="${won(x.diff)}">${x.diff > 0 ? "+" : ""}${short(x.diff)}</td><td>${R_KIND[x.kind]}${x.rate != null && x.kind !== "cut" ? ` ${rRate(x.rate)}` : ""}</td></tr>`).join("")
      : '<tr><td class="m">해당하는 사업이 없습니다.</td></tr>';
    $("r-chg-n").textContent = shown.length > 100 ? `증감액 큰 100개만 보입니다. Markdown에는 증감액 큰 ${items.length.toLocaleString("ko-KR")}개가 들어갑니다.` : "";
    $("r-pc").innerHTML = d.pcs.length ? "<tr><th>항목</th><th>1인당</th><th>유사단체 평균</th><th>배수</th></tr>" + d.pcs.map((x) => `<tr><td>${esc(x.name)}</td><td class="num">${Math.round(x.pc).toLocaleString("ko-KR")}원</td><td class="num">${Math.round(x.peerPc).toLocaleString("ko-KR")}원</td><td class="num">${(x.pc / x.peerPc).toFixed(1)}배</td></tr>`).join("")
      : `<tr><td class="m">${d.fewPeers ? `유사단체가 ${R_PEER_MIN}개 미만이라 비교하지 않았습니다.` : `유사단체 평균의 ${R_PC_X}배를 넘는 항목이 없습니다.`}</td></tr>`;
    $("r-unit").innerHTML = d.units.length ? "<tr><th>항목</th><th>단위</th><th>최고 단가</th><th>전국 상위 25% 기준</th><th>해당 식</th></tr>" + d.units.map((x) => `<tr><td><a href="#unit?u_q=${encodeURIComponent(x.q)}">${esc(x.q)}</a></td><td>${esc(x.units)}</td><td class="num">${Math.round(x.price).toLocaleString("ko-KR")}원</td><td class="num">${Math.round(x.q3).toLocaleString("ko-KR")}원</td><td class="num">${x.n}개</td></tr>`).join("")
      : '<tr><td class="m">대표 단가 8개 중 전국 상위 25%를 넘는 항목이 없습니다.</td></tr>';
    if (d.unitFail.length) $("r-unit").insertAdjacentHTML("beforeend", `<tr><td class="m" colspan="5">${esc(d.unitFail.join(", "))} 단가는 불러오지 못했습니다. 새로고침해 주세요.</td></tr>`);
    $("r-sim").innerHTML = d.sim.error ? `<tr><td class="m">${esc(d.sim.error)}</td></tr>` : sims.length ? "<tr><th>사업 A</th><th>부서 A</th><th>최종 A</th><th>사업 B</th><th>부서 B</th><th>최종 B</th></tr>" +
      sims.slice(0, 50).map((x) => `<tr><td><a href="#" data-b="${+x.a.biz_id}">${esc(x.a.business)}</a></td><td>${esc(x.a.dept)}</td><td class="num">${short(x.a.final)}</td><td><a href="#" data-b="${+x.b.biz_id}">${esc(x.b.business)}</a></td><td>${esc(x.b.dept)}</td><td class="num">${short(x.b.final)}</td></tr>`).join("")
      : '<tr><td class="m">다른 부서에서 사업명이 비슷한 사업이 없습니다.</td></tr>';
    $("r-q").innerHTML = qs.map((q) => `<li>${esc(q)}</li>`).join("") || '<li class="m">질문 예시가 없습니다.</li>';
  }

  $("r-gov").onchange = () => setParams({ r_gov: $("r-gov").value });
  $("r-kinds").onclick = (e) => { const b = e.target.closest("button[data-k]"); if (b && last) { kind = b.dataset.k; draw(); } };
  $("r-chg").onclick = (e) => { const tr = e.target.closest("tr[data-b]"); if (tr) openBiz(+tr.dataset.b); };
  $("r-sim").onclick = (e) => { const a = e.target.closest("[data-b]"); if (a) { e.preventDefault(); openBiz(+a.dataset.b); } };
  $("r-chg").onkeydown = (e) => { const tr = e.key === "Enter" && e.target.closest("tr[data-b]"); if (tr) openBiz(+tr.dataset.b); };
  $("r-md").onclick = () => {
    if (!last || !last.qs) return;
    const d = last, blob = new Blob([rMarkdown(d.name, d.peers, d.chg.items || [], d.pcs, d.units, d.qs, d.sim.items || [])], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${d.name.replace(/\s+/g, "_")}_검토포인트.md`; a.click(); URL.revokeObjectURL(a.href);
  };
  window.addEventListener("hashchange", render);
  render();
})();
