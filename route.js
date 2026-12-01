// 검색어 판단 규칙: 입력을 보고 업무 화면을 고른다. AI 없이 규칙으로만 판단해 결과가 늘 같다.
// govs: [코드, 광역, 이름][], terms: 예산서 용어 목록
const UPPER_ABBR = { 서울특별시: "서울", 부산광역시: "부산", 대구광역시: "대구", 인천광역시: "인천", 광주광역시: "광주", 대전광역시: "대전", 울산광역시: "울산",
  세종특별자치시: "세종", 경기도: "경기", 강원특별자치도: "강원", 충청북도: "충북", 충청남도: "충남", 전북특별자치도: "전북", 전라남도: "전남",
  경상북도: "경북", 경상남도: "경남", 제주특별자치도: "제주" };
function routeQuery(q, govs, terms) {
  const words = String(q || "").trim().split(/\s+/).filter(Boolean);
  const names = (g) => [g[2], `${g[1]} ${g[2]}`, `${UPPER_ABBR[g[1]] || g[1].slice(0, 2)} ${g[2]}`];
  // 1. 자치단체 이름: 앞에서부터 가장 긴 단어 묶음이 자치단체명과 일치하는지 본다
  let gov = [], rest = words;
  for (let n = Math.min(2, words.length); n >= 1 && !gov.length; n--) {
    const head = words.slice(0, n).join(" ");
    const hit = govs.filter((g) => names(g).includes(head));
    if (hit.length) { gov = hit; rest = words.slice(n); }
  }
  if (gov.length && !rest.length) {
    return gov.length === 1 ? { task: "book", gov: [gov[0][0]], text: "", auto: true }
      : { task: "book", gov: [], text: "", auto: false, choices: gov.map((g) => [g[0], `${g[1]} ${g[2]}`]) };
  }
  const codes = gov.length === 1 ? [gov[0][0]] : [];
  const text = rest.join(" ");
  const r = (task, t = text, auto = false) => ({ task, gov: codes, text: t, auto });
  if (terms.includes(text)) return r("terms", text, true);                                   // 2. 용어
  if (/단가|얼마/.test(text)) return r("unit", text.replace(/단가|얼마/g, "").replace(/\s+/g, " ").trim()); // 3. 단가
  if (rest.length >= 3) return r("cases");                                                    // 4. 문장
  return r("howothers");                                                                      // 5. 키워드
}

if (typeof module !== "undefined") module.exports = { routeQuery };
