// 한국어/영어 UI 사전. data-i18n(텍스트), data-i18n-html(고정 HTML), data-i18n-ph(placeholder), data-i18n-title(title)
(function () {
  const DICT = {
    ko: {
      pageTitle: '데이터셋 기반 Major Company 논문 조회',
      h1: '데이터셋 기반 Major Company 논문 현황',
      subtitle: '입력한 데이터셋을 활용해 학회·저널에 발표된 Major Company 논문을 최신순으로 조회합니다.',
      subtitleDocs: '서버 없이 브라우저에서 OpenAlex 를 직접 조회합니다. OpenAlex 한도가 소진되면 Semantic Scholar + arXiv 본문으로 자동 전환합니다 (GitHub Pages 용 정적 웹앱).',
      searchCond: '검색 조건', req: '필수',
      fromYear: '몇 년부터', fromYearHint: '기본값: 올해 기준 최근 3년',
      dsName: '데이터셋 명칭', dsUrl: '데이터셋 URL',
      advanced: '고급 옵션 (선택 · 비워두면 자동)',
      keywords: '검색 키워드 (쉼표 구분)', kwPh: '비워두면 데이터셋 명칭에서 자동 생성',
      refId: '기준 논문 arXiv ID', refPh: '비워두면 URL/제목으로 자동 탐색', refHint: '이 논문을 인용한 논문을 후보로 수집',
      apiKey: 'OpenAlex API 키 (선택)', apiKeyHint: '선택 사항: 입력하면 더 빠르고 정확합니다. 없어도 한도 소진 시 자동으로 대체 경로를 사용합니다. 이 브라우저에만 저장됩니다.',
      majorCompany: 'Major Company', selAll: '전체 선택', selNone: '전체 해제',
      exp: 'JSON 내보내기', imp: 'JSON 가져오기', reset: '기본값 복원',
      cNamePh: '회사명', cAliasPh: '별칭(쉼표 구분, 예: Microsoft, Microsoft Research)', cAliasPhShort: '별칭(쉼표 구분)',
      add: '추가', edit: '수정', del: '삭제', cancel: '취소',
      compNote: '회사 목록은 <code>data/major-company-list.json</code> 에 저장됩니다. 칩의 ✎ 수정, ✕ 삭제.',
      compNoteDocs: '회사 목록은 이 브라우저(localStorage)에 저장됩니다. 기본값은 <code>docs/data/major-company-list.json</code> 이며, 내보내기한 JSON 으로 교체할 수 있습니다.',
      go: '검색 실행', running: '검색 중…', done: '완료', stop: '검색 취소',
      cancelled: '검색을 취소했습니다. 그때까지 찾은 결과를 표시합니다.', cancelledNone: '검색을 취소했습니다.',
      metaLive: '⏳ 검색 중 — 지금까지 찾은 결과', metaCancelled: '⚠ 검색 취소됨 — 일부만 조회한 결과',
      cacheClear: '저장된 논문 정보 지우기', cacheHint: '한 번 조회한 논문의 소속·활용 문구는 30일, 인용 목록은 1일 동안 저장해 다시 검색할 때 재사용합니다.', cacheCleared: '지웠습니다 ✓',
      results: '검색 결과', onlyOfficial: '학회/저널만 (arXiv 제외)', csv: 'CSV 저장',
      searchPh: '검색: 논문명, 기업, 학회/저널, 문구…', clear: '지우기', perPageA: '페이지당', perPageB: '개',
      thNo: 'No.', thVenue: '컨퍼런스/저널 (년도)', thPaper: '논문명 (년도)', thCompany: '출판기업', thLink: '다운로드 링크', thDataset: '데이터셋', thUsage: '활용 명시',
      copy: '관련자료 복사', copied: '복사됨 ✓', publishedLink: '출판본',
      noticeTitle: '예외 활용 조건 안내',
      notice1: '<b>명확한 활용 명시</b>: 논문에 해당 데이터셋이 Train/Test 등으로 활용되었음이 명시되어야 함',
      notice1Docs: '<b>명확한 활용 명시</b>: 논문에 해당 데이터셋이 Train/Test 등으로 활용되었음이 명시되어야 함 — arXiv 본문이 있는 논문은 활용 문구를 자동 추출해 표시하지만(참고용), 최종 확인은 링크의 원문에서 직접 하세요.',
      notice2: '<b>소명 자료 제출</b>: 논문명·링크를 Request For Exception 에 입력 (각 행의 "관련자료 복사" 사용)',
      notice3: 'arXiv 는 공식 학술대회가 아닙니다. 학술대회 또는 저널에 게재된 논문을 제출하세요.',
      confirmDel: "'{name}' 을(를) 삭제할까요?", importFail: '가져오기 실패: {msg}',
      needRequired: '필수 항목(몇 년부터, 데이터셋 명칭, 데이터셋 URL)을 입력하세요.',
      needCompany: '회사를 1개 이상 선택하세요.',
      errorPrefix: '오류: {msg}', initError: '초기화 오류: {msg}',
      metaSource: '데이터 출처: {src}', metaScanned: '조회 대상 {n}건', metaSkipped: '(소속 확인 불가 {n}건 제외)',
      metaSince: '{y}년 이후', metaRef: '기준 논문: {title}', metaKw: '키워드: {kw}',
      metaSaved: '💾 저장된 결과 ({date} 조회)', metaFailed: '일시적 오류로 확인하지 못한 논문이 {n}건 있습니다. 다시 검색하면 이 논문만 이어서 확인합니다.', retry: '이어서 확인',
      summary: '활용 문구 후보 {used}건 · 활용 확인됨 {ok}건 · 미검토 {todo}건',
      sortDate: '정렬: 최신순', sortUsage: '활용 문구 후보 먼저', sortCompany: '기업 이름순', sortVenue: '학회/저널 먼저',
      share: '조건 링크 복사', condReset: '조건 초기화', linkLoaded: '링크의 검색 조건을 불러왔습니다. 확인 후 "검색 실행"을 누르세요.', linkMissing: '링크의 회사 중 이 목록에 없는 회사: {names}',
      savedLoaded: '{date} 에 조회한 결과입니다. 최신 논문을 확인하려면 "검색 실행"을 누르세요.',
      reviewSaveFail: '검토 내용을 저장하지 못했습니다. 브라우저 저장 공간이 부족하거나 차단되어 있습니다. "검토 내보내기"로 보관하세요.',
      copyFail: '복사하지 못했습니다. 브라우저의 클립보드 권한을 확인하세요.',
      doc: '제출 자료 저장', docHint: '"활용 확인됨"으로 표시한 논문만 모아 HTML 파일로 저장합니다 (메모 제외).', docNone: '"활용 확인됨"으로 표시한 논문이 없습니다. 원문을 확인하고 검토 칸에서 표시하세요.',
      docTitle: '{ds} 활용 논문 소명 자료', docSummary: '작성일 {date} · {y}년 이후 · 활용을 확인한 논문 {n}건 (학회/저널 {official}건)',
      revExp: '검토 내보내기', revImp: '검토 가져오기', revNone: '저장된 검토 내용이 없습니다.', revBadFile: '검토 내보내기로 만든 파일이 아닙니다.', revImported: '검토 내용을 합쳤습니다: 추가 {added}건, 갱신 {updated}건, 기존 유지 {kept}건',
      reconnecting: '서버와 연결이 끊겨 다시 연결하는 중…', jobLost: '서버가 다시 시작되어 진행 중이던 검색이 사라졌습니다. 다시 검색하세요 (이미 조회한 논문은 재사용합니다).',
      countAll: '({n}건)', countFiltered: '({n}건 / 전체 {total}건)',
      usageFound: '{co} 논문 본문에서 데이터셋 언급 {n}회 확인 (참고문헌 제외).',
      usageUnknown: '원문 자동 확인 불가 — 논문 본문 직접 확인 필요',
      usagePending: '원문 확인 전', usageUsed: '활용 문구 후보', usageMentioned: '언급만 확인 — 활용 여부 확인 필요', usageNone: '본문에 언급 없음 (인용만)',
      thReview: '검토', reviewNone: '미검토', reviewOk: '활용 확인됨', reviewNo: '제외', notePh: '메모',
      fUsageAll: '활용: 전체', fUsageUsed: '활용 문구 후보만', fUsageMentioned: '언급만 확인', fUsageNone: '본문에 언급 없음', fUsageUnknown: '자동 확인 불가', fReviewAll: '검토: 전체', fReviewTodo: '미검토만', fReviewOk: '확인됨만', fReviewNo: '제외만',
      claimAuto: '(자동 추출한 문구이므로 제출 전 원문 확인 필요)',
      notOfficial: '공식 학회·저널 아님', workshop: '워크숍·부속 행사 (본 학회 논문 아님)', venueUnknown: '학회·저널 이름 미확인', none: '조건에 맞는 논문이 없습니다.',
      pageOf: '{p} / {n} 페이지',
      claimVenue: '컨퍼런스/저널 (발표/출판년도)', claimNote: '참고: arXiv는 공식적인 학술대회가 아닙니다. 학술대회 또는 저널의 논문을 제출해 주십시오.',
      claimTitle: '논문명', claimCompany: '출판기업', claimLink: '다운로드 링크', claimDataset: '데이터셋', claimUsage: '활용 명시',
      claimUsageText: '{co} 논문에서 {ds} 을(를) 활용했음을 명시함.', claimUsageDocs: '(논문 본문에서 {ds} 활용 문구 확인 후 기재)',
      claimQuote: '(논문 내 해당 문구: “{q}”)',
      // 정적 버전(docs) 전용 메시지
      searchFailedCached: '조회에 실패하여 {date} 에 저장된 마지막 결과를 표시합니다. ({msg})',
      oaBudget: 'OpenAlex 무료 한도가 소진되었습니다. 무료 API 키(https://openalex.org)를 "OpenAlex API 키" 칸에 입력하거나, 서버 버전(npm start)을 사용하세요 (자동으로 Semantic Scholar 로 전환).',
    },
    en: {
      pageTitle: 'Major Company Papers by Dataset',
      h1: 'Major Company Papers Using a Dataset',
      subtitle: 'Find papers published at conferences and journals by major companies that used your dataset, newest first.',
      subtitleDocs: 'Queries OpenAlex directly from your browser, no server needed. If the OpenAlex quota runs out, it switches automatically to Semantic Scholar + arXiv papers (static web app for GitHub Pages).',
      searchCond: 'Search criteria', req: 'Required',
      fromYear: 'From year', fromYearHint: 'Default: the last 3 years',
      dsName: 'Dataset name', dsUrl: 'Dataset URL',
      advanced: 'Advanced options (optional · auto if empty)',
      keywords: 'Search keywords (comma separated)', kwPh: 'Auto-generated from the dataset name if empty',
      refId: 'Reference paper arXiv ID', refPh: 'Auto-detected from the URL/title if empty', refHint: 'Papers citing this paper become candidates',
      apiKey: 'OpenAlex API key (optional)', apiKeyHint: 'Optional: faster and more accurate if provided. Without it, the app automatically uses the fallback when the quota runs out. Stored only in this browser.',
      majorCompany: 'Major Companies', selAll: 'Select all', selNone: 'Clear all',
      exp: 'Export JSON', imp: 'Import JSON', reset: 'Restore defaults',
      cNamePh: 'Company name', cAliasPh: 'Aliases (comma separated, e.g. Microsoft, Microsoft Research)', cAliasPhShort: 'Aliases (comma separated)',
      add: 'Add', edit: 'Edit', del: 'Delete', cancel: 'Cancel',
      compNote: 'The company list is saved in <code>data/major-company-list.json</code>. Use ✎ to edit and ✕ to delete a chip.',
      compNoteDocs: 'The company list is saved in this browser (localStorage). Defaults come from <code>docs/data/major-company-list.json</code>; you can replace them with an exported JSON file.',
      go: 'Run search', running: 'Searching…', done: 'Done', stop: 'Cancel search',
      cancelled: 'Search cancelled. Showing what was found so far.', cancelledNone: 'Search cancelled.',
      metaLive: '⏳ Searching — results so far', metaCancelled: '⚠ Search cancelled — partial results',
      cacheClear: 'Clear saved paper data', cacheHint: 'Affiliations and usage statements are kept for 30 days and citation lists for 1 day, and reused in later searches.', cacheCleared: 'Cleared ✓',
      results: 'Results', onlyOfficial: 'Conferences/journals only (exclude arXiv)', csv: 'Save CSV',
      searchPh: 'Search: title, company, venue, quote…', clear: 'Clear', perPageA: 'Show', perPageB: 'per page',
      thNo: 'No.', thVenue: 'Conference/Journal (Year)', thPaper: 'Paper (Year)', thCompany: 'Company', thLink: 'Download link', thDataset: 'Dataset', thUsage: 'Usage statement',
      copy: 'Copy related materials', copied: 'Copied ✓', publishedLink: 'Published version',
      noticeTitle: 'Exception Use Guidelines',
      notice1: '<b>Explicit usage statement</b>: the paper must state that the dataset was used (e.g. for training or testing).',
      notice1Docs: '<b>Explicit usage statement</b>: the paper must state that the dataset was used (e.g. for training or testing). For papers with an arXiv full text, usage statements are extracted automatically (for reference); always confirm in the original paper via the link.',
      notice2: '<b>Supporting material</b>: enter the paper title and link in Request For Exception (use "Copy related materials" on each row).',
      notice3: 'arXiv is not an official conference. Please submit a paper published at a conference or in a journal.',
      confirmDel: "Delete '{name}'?", importFail: 'Import failed: {msg}',
      needRequired: 'Please fill in the required fields (From year, Dataset name, Dataset URL).',
      needCompany: 'Select at least one company.',
      errorPrefix: 'Error: {msg}', initError: 'Initialization error: {msg}',
      metaSource: 'Source: {src}', metaScanned: '{n} papers scanned', metaSkipped: '({n} excluded: affiliation unavailable)',
      metaSince: 'since {y}', metaRef: 'Reference paper: {title}', metaKw: 'Keywords: {kw}',
      metaSaved: '💾 Saved results (searched {date})', metaFailed: '{n} papers could not be checked because of temporary errors. Searching again checks only those.', retry: 'Check the rest',
      summary: 'Possible usage {used} · Usage confirmed {ok} · Not reviewed {todo}',
      sortDate: 'Sort: newest', sortUsage: 'Possible usage first', sortCompany: 'By company', sortVenue: 'Conferences/journals first',
      share: 'Copy search link', condReset: 'Reset criteria', linkLoaded: 'Search criteria loaded from the link. Check them and press "Run search".', linkMissing: 'Companies in the link that are not in your list: {names}',
      savedLoaded: 'These results were fetched on {date}. Press "Run search" to look for newer papers.',
      reviewSaveFail: 'The review could not be saved. Browser storage is full or blocked. Keep a copy with "Export reviews".',
      copyFail: 'Could not copy. Check the clipboard permission of your browser.',
      doc: 'Save submission document', docHint: 'Saves only the papers marked "Usage confirmed" as an HTML file (notes are left out).', docNone: 'No paper is marked "Usage confirmed". Check the original paper and mark it in the Review column.',
      docTitle: 'Papers using {ds}: supporting material', docSummary: 'Created {date} · since {y} · {n} papers with confirmed usage ({official} at conferences/journals)',
      revExp: 'Export reviews', revImp: 'Import reviews', revNone: 'There are no saved reviews.', revBadFile: 'This file was not made with "Export reviews".', revImported: 'Reviews merged: {added} added, {updated} updated, {kept} kept',
      reconnecting: 'Connection to the server was lost. Reconnecting…', jobLost: 'The server restarted and the running search was lost. Search again (papers already looked up are reused).',
      countAll: '({n})', countFiltered: '({n} of {total})',
      usageFound: 'Dataset mentioned {n} times in the paper by {co} (references excluded).',
      usageUnknown: 'Could not verify automatically — check the paper text',
      usagePending: 'Full text not checked yet', usageUsed: 'Possible usage statement', usageMentioned: 'Mentioned only — check whether it was used', usageNone: 'Not mentioned in the text (cited only)',
      thReview: 'Review', reviewNone: 'Not reviewed', reviewOk: 'Usage confirmed', reviewNo: 'Excluded', notePh: 'Note',
      fUsageAll: 'Usage: all', fUsageUsed: 'Possible usage only', fUsageMentioned: 'Mentioned only', fUsageNone: 'Not mentioned', fUsageUnknown: 'Could not verify', fReviewAll: 'Review: all', fReviewTodo: 'Not reviewed', fReviewOk: 'Confirmed', fReviewNo: 'Excluded',
      claimAuto: '(Extracted automatically; confirm in the original paper before submitting)',
      notOfficial: 'Not an official venue', workshop: 'Workshop or side event (not the main conference)', venueUnknown: 'Venue name not found', none: 'No matching papers.',
      pageOf: 'Page {p} of {n}',
      claimVenue: 'Conference/Journal (Year)', claimNote: 'Note: arXiv is not an official conference. Please submit a paper from a conference or journal.',
      claimTitle: 'Paper title', claimCompany: 'Company', claimLink: 'Download link', claimDataset: 'Dataset', claimUsage: 'Usage statement',
      claimUsageText: 'The paper by {co} states that {ds} was used.', claimUsageDocs: '(fill in after confirming the {ds} usage statement in the paper)',
      claimQuote: '(Quote from the paper: “{q}”)',
      searchFailedCached: 'The search failed, so the last result saved on {date} is shown. ({msg})',
      oaBudget: 'The free OpenAlex quota is exhausted. Enter a free API key (https://openalex.org) in the "OpenAlex API key" field, or use the server version (npm start), which switches to Semantic Scholar automatically.',
    },
  };

  let lang = 'ko';
  try { lang = localStorage.getItem('lang') || ''; } catch { /* 저장소 사용 불가 */ }
  if (!DICT[lang]) lang = /^ko/i.test(navigator.language || '') ? 'ko' : 'en';
  const listeners = [];

  const fmt = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => (v[k] ?? ''));
  const t = (key, vars) => fmt(DICT[lang][key] ?? DICT.ko[key] ?? key, vars);
  // 서버/라이브러리가 {ko,en} 객체로 보낸 메시지를 현재 언어로 변환
  const pick = (m) => (m && typeof m === 'object' ? m[lang] || m.ko || '' : m ?? '');

  function apply() {
    document.documentElement.lang = lang;
    document.title = t(document.documentElement.dataset.titleKey || 'pageTitle');
    for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
    for (const el of document.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
    for (const el of document.querySelectorAll('[data-i18n-ph]')) el.placeholder = t(el.dataset.i18nPh);
    for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
    for (const b of document.querySelectorAll('[data-lang]')) b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
  }
  function setLang(l) {
    if (!DICT[l]) return;
    lang = l;
    try { localStorage.setItem('lang', l); } catch { /* 무시 */ }
    apply();
    listeners.forEach((f) => f(l));
  }
  document.addEventListener('click', (e) => { const l = e.target.closest?.('[data-lang]')?.dataset.lang; if (l) setLang(l); });
  window.I18N = { t, pick, setLang, apply, onChange: (f) => listeners.push(f), get lang() { return lang; } };
  apply();
})();
