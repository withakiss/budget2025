// 예산서 용어(#terms)와 화면 곳곳의 ? 도움말. 내용은 서버 /api/glossary(출처 등급 포함)를 그대로 보여 준다.
function parseTerms(list) {
  return (list || []).map((t) => {
    const [title, ...rest] = String(t).split("\n");
    return { term: title.replace(/\s*\(.*\)\s*$/, "").trim(), title: title.trim(), body: rest.join("\n").trim() };
  });
}
function filterTerms(items, q) {
  const v = String(q || "").trim();
  if (!v) return items;
  const t = items.filter((x) => x.title.includes(v));  // 용어명 일치를 먼저, 본문 일치는 뒤에
  return [...t, ...items.filter((x) => !t.includes(x) && x.body.includes(v))];
}

if (typeof module !== "undefined") module.exports = { parseTerms, filterTerms };
else (() => {
  const API = safeApi(new URLSearchParams(location.search).get("api2"), "https://budget.tail792642.ts.net");
  let items = null;
  const load = async () => items || (items = parseTerms((await (await fetch(API + "/api/glossary")).json()).items));
  const html = (x) => `<details${x.open ? " open" : ""}><summary>${esc(x.title)}</summary><div class="tbody">${esc(x.body).replace(/\n/g, "<br>")}</div></details>`;

  async function render() {
    if (route() !== "terms") return;
    const q = params().get("t_q") || "";
    $("t-q").value = q;
    try { await load(); } catch (e) { $("t-list").innerHTML = '<p class="m">용어를 불러오지 못했습니다.</p>'; return; }
    const hit = filterTerms(items, q);
    $("t-ans").textContent = q ? (hit.length ? `'${q}' 관련 용어 ${hit.length}개` : `'${q}' 관련 용어가 없습니다.`) : `예산서 용어 ${items.length}개`;
    $("t-list").innerHTML = hit.map((x) => html({ ...x, open: !!q && hit.length <= 3 })).join("");
  }
  $("t-form").addEventListener("submit", (e) => { e.preventDefault(); setParams({ t_q: $("t-q").value.trim() }); });

  // ? 도움말: data-term 속성이 있는 요소 옆에 ? 버튼
  document.querySelectorAll("[data-term]").forEach((el) => el.insertAdjacentHTML("beforeend", ` <button type="button" class="qhelp" data-help="${esc(el.dataset.term)}" aria-label="${esc(el.dataset.term)} 용어 설명">?</button>`));
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-help]"); if (!b) return;
    e.preventDefault();
    const dlg = $("term-dlg");
    $("term-body").innerHTML = "조회 중…"; dlg.showModal();
    try { const hit = filterTerms(await load(), b.dataset.help); $("term-body").innerHTML = hit.length ? hit.slice(0, 2).map((x) => html({ ...x, open: true })).join("") : "용어 설명이 없습니다."; }
    catch (err) { $("term-body").textContent = "용어를 불러오지 못했습니다."; }
  });
  $("term-close").onclick = () => $("term-dlg").close();
  window.addEventListener("hashchange", render);
  render();
})();
