// 소속 문자열에서 회사를 판별한다 (정적·서버 공용).
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const B = '(?<![\\p{L}\\p{N}])', E = '(?![\\p{L}\\p{N}])'; // 낱말 경계: "Intel" 이 "Intelligence" 에 걸리지 않게
// 학위·미국 주 이름과 같은 두 글자 이름. "Jane Doe, MS" 나 "Jackson, MS 39216" 이 Microsoft 로 잡히므로 다른 별칭이 있으면 쓰지 않는다.
const AMBIGUOUS = new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC BA BS BE MD MBA MSC PHD'.split(' '));

/**
 * 긴 이름은 대소문자를 가리지 않는다. 5글자 이하 한 낱말은 일반 낱말과 겹치기 쉬워 적힌 그대로·전부 대문자·첫 글자만 대문자인 경우만 인정한다.
 * 전부 대문자로 적은 별칭(FAIR, AWS)은 대문자일 때만, 회사 이름(META)은 "Meta" 도 인정한다.
 */
function patterns(alias, isName) {
  if (!/^\p{L}{1,5}$/u.test(alias)) return [new RegExp(B + escapeRe(alias) + E, 'iu')];
  const caps = alias === alias.toUpperCase(), title = alias[0].toUpperCase() + alias.slice(1).toLowerCase();
  const res = [new RegExp(`${B}(?:${escapeRe(alias)}|${escapeRe(alias.toUpperCase())})${E}`, 'u')];
  const word = !caps || (isName && alias.length >= 4);
  if (word) res.push(new RegExp(`${B}${escapeRe(title)}${E}(?!-\\p{L})`, 'u')); // "Meta-Analysis" 제외
  if (word || isName) res.push(new RegExp(`@(?:[\\w-]+\\.)*${escapeRe(alias)}\\.[a-z]`, 'iu')); // 메일 주소 @meta.com
  return res;
}
export const buildMatchers = (companies) => companies.map((c) => {
  const clear = c.aliases.filter((a) => !AMBIGUOUS.has(a.toUpperCase()));
  return { name: c.name, res: (clear.length ? clear : c.aliases).flatMap((a) => patterns(a, a === c.name)) };
});
export const matchCompanies = (text, ms) => (text ? ms.filter((m) => m.res.some((re) => re.test(text))).map((m) => m.name) : []);
