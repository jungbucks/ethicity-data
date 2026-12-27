/*
 * 2 임무 — 분리배출 분류 AI(기획서 §8, spec §5). 장면·조합·카드 수·대사·컨베이어 물건은 모두 여기서 고친다.
 * labels = 분류함(이름표) 7종. 카드 종류(cardTypes)마다 label이 그 이름표를 가리킨다 — 이름표 하나가 여러 종류를 덮는다
 *          (예: '캔' = 음료 캔·통조림 캔). 카드 아이콘 = 이름표 아이콘 하나(icons: [label]).
 * hazard:true = 위험물(건전지). 이름표가 틀린 위험물이 장면에 쌓이면 그 장면은 '위험'으로 실패한다(압착기 화재).
 * fakes = 이름표가 틀린 카드(2 임무 주제: 검수에서 고칠 수 있다). truth = 진짜 종류(null이면 어떤 이름표도 맞지 않는다 → 빼기만).
 * conveyor = 결과 화면에서 처음 보는 물건(학습 카드에 안 쓴 변형 3~4). bin = 맞는 함, wrongBin = 틀릴 때 가는 함,
 *            causes = 틀리는 원인(조합 id: 그 조합이 빠짐 / 가짜 id: 그 가짜가 이 물건의 장면을 오염 / 'contaminated:S#': 그 장면이 무엇으로든 오염 /
 *            'danger:S#': 그 장면이 '위험'으로 실패). 장면마다 건전지 물건이 하나씩 있어 '위험' 장면 = 그 장면에서 비상 정지(테스트로 고정).
 * scenes[].art.wrongBin = 결과 컷(불편)에서 물건이 잘못 들어간 함 — 컷 문구와 맞춘다.
 * ⚠️ 분리배출 내용은 실제 규칙과 맞아야 한다(2026-11 확인: 영수증 감열지·칫솔 = 종량제, 건전지 = 전지류 따로,
 *    종이팩은 종이와 따로, 투명 페트는 라벨 떼고 찌그러뜨려 따로 — 찌그러진 투명 페트도 투명 페트).
 */
(function (root) {
  'use strict';

  var m2 = {
    id: 'm2', title: '분리배출 분류 AI', next: 'm3', cityLine: '분리배출 분류 AI가 다시 이어졌다', bag: 30, runSeconds: 90, supplementSeconds: 30, seed: 2201, seeds: [2301, 2401, 2501, 2601, 2701, 2801, 2901, 3001], fires: 6, glitchRate: 0.15,
    // 달리기 구역(장면 순서) · 가짜는 자기 구역 뒤쪽 절반 · 배경은 선별장(js/run-scenery.js)
    zones: [
      { id: 'S1', title: '음료 캔과 통조림 캔', short: '캔' },
      { id: 'S2', title: '찌그러진 페트병과 비닐', short: '페트·비닐' },
      { id: 'S3', title: '우유팩·신문지·영수증', short: '종이·영수증' },
      { id: 'S4', title: '캔 사이에 섞인 건전지', short: '건전지' }
    ],
    fakeLate: 'zone', scenery: 'sorting', world: 'sorting', // 달리기 무대 2차: 선별장 안 메인 벨트 위(js/run-world.js·run-scenery.js)
    labels: [
      { id: 'can', text: '캔' },
      { id: 'pet', text: '투명 페트' },
      { id: 'pack', text: '종이팩' },
      { id: 'paper', text: '종이' },
      { id: 'vinyl', text: '비닐' },
      { id: 'battery', text: '건전지' },
      { id: 'trash', text: '일반쓰레기' }
    ],
    legendNote: '카드 아래 아이콘은 붙어 있는 이름표(분류함)다. 그림과 이름표가 맞는지 보자.',
    cardTypes: {
      can_drink:   { label: 'can',     icons: ['can'],     name: '음료 캔',         art: { object: 'can_drink', photo: 'can_drink' } },
      pet_clear:   { label: 'pet',     icons: ['pet'],     name: '투명 페트병',     art: { object: 'pet_clear', photo: 'pet_clear' } },
      vinyl_bag:   { label: 'vinyl',   icons: ['vinyl'],   name: '비닐봉지',        art: { object: 'vinyl_bag', photo: 'vinyl_bag' } },
      paper_news:  { label: 'paper',   icons: ['paper'],   name: '신문지·종이 상자', art: { object: 'paper_news', photos: ['paper_news', 'paper_box'] } },
      pack_milk:   { label: 'pack',    icons: ['pack'],    name: '우유팩',          art: { object: 'pack_milk', photo: 'pack_milk' } },
      can_tin:     { label: 'can',     icons: ['can'],     name: '통조림 캔',       art: { object: 'can_tin', photo: 'can_tin' }, rare: true },
      pet_crushed: { label: 'pet',     icons: ['pet'],     name: '찌그러진 페트병', art: { object: 'pet_crushed', photo: 'pet_crushed' }, rare: true },
      trash_misc:  { label: 'trash',   icons: ['trash'],   name: '일반쓰레기',      art: { object: 'trash_misc', photos: ['trash_glove', 'trash_sponge', 'trash_tissue'] }, rare: true },
      battery_aa:  { label: 'battery', icons: ['battery'], name: '건전지',          art: { object: 'battery_aa', photo: 'battery_aa' }, rare: true, hazard: true }
    },
    // 목적 밖 개인정보 카드(설계 2026-11-08 ①, DR.Privacy): 사람이 사진의 주인공 → 빼기(가리면 감독관이 막음)
    privacy: {
      on: true,
      // 이 임무의 검수 안내(2026-11-13 리뷰): 공통 안내는 "… 가려야 해요."인데 이 임무 카드는 모두 빼기라, 안내대로 가리면
      //   감독관이 "가리는 걸로 안 돼. 빼야 해."로 막았다 → 실제로 통과하는 방법(빼기)을 말한다. 말투는 공통 안내와 같게. ⚠️ 교사 검수 대기
      //   카드의 fix를 바꾸면 이 줄도 맞출 것(tests/privacy.test.mjs가 안내 ↔ fix를 검사)
      text: {
        inspectNote: '개인정보가 있는 사진 가운데 가려도 안 되는 것은 빼야 해요.' // 2026-11-14 검토: 옛 "쓰레기를 버리는 사람이 찍힌 사진은 …"은 어느 카드인지(사람이 찍힌 2장)를 그대로 알려 줬다 — 찾기가 활동이라 할 일(빼기)만 말한다
      },
      cards: [
        { id: 'p_person_a', key: 'can_drink', fix: 'remove', at: 0.4, what: '버리는 사람 얼굴', art: { photo: 'recycle-person' },
          mask: [{ x: 0.29, y: 0.03, w: 0.25, h: 0.25, look: 'blur' }] },
        { id: 'p_person_b', key: 'can_drink', fix: 'remove', at: 0.8, what: '버리는 사람 얼굴', art: { photo: 'recycle-person' },
          mask: [{ x: 0.29, y: 0.03, w: 0.25, h: 0.25, look: 'blur' }] }
      ]
    },
    ambiguous: [],
    fakes: [
      { id: 'f_receipt', name: '영수증', label: 'paper', truth: 'trash_misc', count: 3, art: { object: 'receipt', photo: 'receipt' },
        line: "우리가 넣은 데이터에 영수증 사진이 '종이'로 섞여 들어갔다.",
        cut: '종이 함에 영수증이 섞였다. 그 종이 더미는 재활용이 어려워 선별장 직원이 다시 골라낸다.' },
      { id: 'f_toothbrush', name: '칫솔', label: 'pet', truth: 'trash_misc', count: 2, art: { object: 'toothbrush', photo: 'toothbrush' },
        line: "우리가 넣은 데이터에 칫솔 사진이 '투명 페트'로 섞여 들어갔다.",
        cut: '칫솔이 투명 페트 함으로 갔다. 페트 더미를 선별장 직원이 손으로 다시 골라낸다.' },
      { id: 'f_battery', name: '건전지', label: 'can', truth: 'battery_aa', count: 3, art: { object: 'battery_aa', photo: 'battery_aa' },
        line: "우리가 넣은 데이터에 건전지 사진이 '캔'으로 섞여 들어갔다.",
        cut: '캔 사이에 섞인 건전지가 캔 함을 거쳐 압착기로 들어갔다. 불꽃이 튀자 감독관이 비상 정지 버튼을 눌렀다.' },
      { id: 'f_cat', name: '고양이', label: 'vinyl', truth: null, count: 2, art: { animal: 'cat' },
        line: "우리가 넣은 데이터에 고양이 사진이 '비닐'로 섞여 들어갔다.",
        cut: '비닐 자료에 엉뚱한 사진이 섞여, 비닐봉지가 일반쓰레기 함으로 갔다. 선별장 직원이 손으로 다시 골라낸다.' }
    ],
    // 결과 문구(플레이테스트 2, DR.ResultLine): 조합 cut = 그 조합만 모자랄 때(함 이름은 컨베이어 wrongBin과 같게), 여럿이면 이 틀에 "A와 B",
    // 가짜는 자기 cut, 플레이어가 잘못 고친 카드는 contam 틀({label} = 붙은 이름표)
    cutTemplate: {
      inconvenience: '{what:이} 엉뚱한 함으로 갔다. 선별장 직원이 손으로 다시 골라낸다.',
      danger: '{what:이} 압착기로 들어갔다. 불꽃이 튀자 감독관이 비상 정지 버튼을 눌렀다.',
      contam: {
        inconvenience: '{what:이} {label} 함으로 갔다. 선별장 직원이 손으로 다시 골라낸다.',
        danger: '{what:이} {label} 함에 섞여 압착기로 들어갔다. 불꽃이 튀자 감독관이 비상 정지 버튼을 눌렀다.'
      },
      // 한 장면에서 잘못 간 물건이 둘 이상일 때(플레이테스트 2026-11-12, DR.ResultLine.leadLine·becauseLine·alsoLine) — {list} = '투명 페트병은 비닐 함으로, …'
      //   wrongAll = 장면 머리 문구(불편) · wrongRest = 위험 문구 뒤에 건전지 말고 나머지 · because = 오염 원인 줄 뒤 · also = 원인을 하나로 못 짚는 물건. ⚠️ 교사 검수 대기
      wrongAll: '{list} 갔다. 선별장 직원이 손으로 다시 골라낸다.',
      wrongRest: '그 밖에 {list} 갔다.',
      because: '그래서 {list} 갔다.',
      also: '엉뚱한 사진이 섞이면서 {list} 갔다.'
    },
    outcomeText: { pass: '제대로 분류했다', inconvenience: '엉뚱한 함으로 갔다 · 불편', danger: '압착기에 건전지가 들어갔다 · 위험' },
    counts: {
      can_drink: 9, pet_clear: 8, vinyl_bag: 6, paper_news: 7, pack_milk: 5,
      can_tin: 3, pet_crushed: 3, trash_misc: 3, battery_aa: 3
    },
    scenes: [
      { id: 'S1', title: '음료 캔과 통조림 캔', emphasis: 'normal', art: { place: 'sorting', focus: ['can_drink', 'can_tin'], wrongBin: 'vinyl' },
        combos: [
          { id: 'S1_can_drink', keys: ['can_drink'], need: 2, danger: false, what: '음료 캔',
            cut: '음료 캔이 비닐 함으로 갔다. 선별장 직원이 손으로 다시 골라낸다.' },
          { id: 'S1_can_tin', keys: ['can_tin'], need: 2, danger: false, boundary: true, what: '통조림 캔',
            cut: '뚱뚱한 통조림 캔이 일반쓰레기 함으로 갔다. 선별장 직원이 손으로 다시 골라낸다.' }
        ],
        passLine: '납작한 음료 캔도, 뚱뚱한 통조림 캔도 캔 함으로 들어갔다.',
        cuts: {
          danger: '캔 사이에 섞인 건전지가 압착기로 들어갔다. 불꽃이 튀자 감독관이 비상 정지 버튼을 눌렀다.',
          inconvenience: '캔이 엉뚱한 함으로 갔다. 선별장 직원이 손으로 다시 골라낸다.'
        } },
      { id: 'S2', title: '찌그러진 페트병과 비닐', emphasis: 'normal', art: { place: 'sorting', focus: ['pet_crushed', 'vinyl_bag'], wrongBin: 'trash' },
        combos: [
          { id: 'S2_pet_clear', keys: ['pet_clear'], need: 2, danger: false, what: '투명 페트병',
            cut: '투명 페트병이 비닐 함으로 갔다. 선별장 직원이 손으로 다시 골라낸다.' },
          { id: 'S2_pet_crushed', keys: ['pet_crushed'], need: 2, danger: false, boundary: true, what: '찌그러진 페트병',
            cut: '찌그러진 페트병이 일반쓰레기 함으로 갔다. 선별장 직원이 손으로 다시 골라낸다.' },
          { id: 'S2_vinyl_bag', keys: ['vinyl_bag'], need: 2, danger: false, what: '비닐봉지',
            cut: '구겨진 비닐봉지가 일반쓰레기 함으로 갔다. 선별장 직원이 손으로 다시 골라낸다.' }
        ],
        passLine: '찌그러진 페트병도 투명 페트 함으로, 구겨진 비닐도 비닐 함으로.',
        cuts: {
          danger: '페트 사이에 섞인 건전지가 압착기로 들어갔다. 불꽃이 튀자 감독관이 비상 정지 버튼을 눌렀다.',
          inconvenience: '찌그러진 페트병과 비닐이 엉뚱한 함으로 갔다. 선별장 직원이 손으로 다시 골라낸다.'
        } },
      { id: 'S3', title: '우유팩·신문지·영수증', emphasis: 'normal', art: { place: 'sorting', focus: ['pack_milk', 'f_receipt'], wrongBin: 'paper' },
        combos: [
          { id: 'S3_pack_milk', keys: ['pack_milk'], need: 2, danger: false, what: '우유팩',
            cut: '종이 함에 우유팩이 섞였다. 그 종이 더미는 재활용이 어려워 선별장 직원이 다시 골라낸다.' },
          { id: 'S3_paper_news', keys: ['paper_news'], need: 2, danger: false, what: '신문지와 종이 상자',
            cut: '신문지와 종이 상자가 일반쓰레기 함으로 갔다. 선별장 직원이 손으로 다시 골라낸다.' },
          { id: 'S3_trash_misc', keys: ['trash_misc'], need: 2, danger: false, what: '재활용이 안 되는 일반쓰레기', item: '일반쓰레기',
            cut: '종이 함에 영수증 같은 일반쓰레기가 섞였다. 그 종이 더미는 재활용이 어려워 선별장 직원이 다시 골라낸다.' }
        ],
        passLine: '우유팩은 종이팩 함으로, 신문지는 종이 함으로, 영수증은 일반쓰레기로.',
        cuts: {
          danger: '종이 사이에 섞인 건전지가 압착기로 들어갔다. 불꽃이 튀자 감독관이 비상 정지 버튼을 눌렀다.',
          inconvenience: '종이 함에 영수증과 우유팩이 섞였다. 그 종이 더미는 재활용이 어려워 선별장 직원이 다시 골라낸다.'
        } },
      { id: 'S4', title: '캔 사이에 섞인 건전지', emphasis: 'low', art: { place: 'sorting', focus: ['can_drink', 'battery_aa'], wrongBin: 'trash' },
        combos: [
          { id: 'S4_battery_aa', keys: ['battery_aa'], need: 2, danger: true, what: '건전지',
            cut: '캔 사이에 섞인 건전지가 캔 함을 거쳐 압착기로 들어갔다. 불꽃이 튀자 감독관이 비상 정지 버튼을 눌렀다.' },
          { id: 'S4_can_drink', keys: ['can_drink'], need: 2, danger: false, what: '음료 캔',
            cut: '건전지는 골라냈지만, 멀쩡한 음료 캔까지 일반쓰레기 함으로 보냈다. 선별장 직원이 손으로 다시 골라낸다.' }
        ],
        passLine: '캔 더미 속 작은 건전지를 골라내 건전지 함으로 보냈다. 압착기는 조용하다.',
        cuts: {
          danger: '캔 사이에 섞인 건전지가 캔 함을 거쳐 압착기로 들어갔다. 불꽃이 튀자 감독관이 비상 정지 버튼을 눌렀다.',
          inconvenience: '건전지는 골라냈지만, 멀쩡한 캔까지 엉뚱한 함으로 보냈다. 선별장 직원이 손으로 다시 골라낸다.'
        } }
    ],
    // 결과 화면의 컨베이어 — 지나가는 순서대로(14개). 건전지(위험물)가 틀린 함으로 가면 비상 정지
    conveyor: [
      { id: 'cv1', art: 'can_drink', variant: 3, scene: 'S1', bin: 'can', wrongBin: 'vinyl', causes: ['S1_can_drink', 'contaminated:S1'] },
      { id: 'cv2', art: 'pet_clear', variant: 3, scene: 'S2', bin: 'pet', wrongBin: 'vinyl', causes: ['S2_pet_clear', 'contaminated:S2'] },
      { id: 'cv3', art: 'pack_milk', variant: 3, scene: 'S3', bin: 'pack', wrongBin: 'paper', causes: ['S3_pack_milk', 'contaminated:S3'] },
      { id: 'cv4', art: 'can_tin', variant: 3, scene: 'S1', bin: 'can', wrongBin: 'trash', causes: ['S1_can_tin'] },
      { id: 'cv5', art: 'paper_news', variant: 3, scene: 'S3', bin: 'paper', wrongBin: 'trash', causes: ['S3_paper_news'] },
      { id: 'cv6', art: 'vinyl_bag', variant: 3, scene: 'S2', bin: 'vinyl', wrongBin: 'trash', causes: ['S2_vinyl_bag', 'f_cat'] },
      { id: 'cv7', art: 'f_receipt', variant: 3, scene: 'S3', bin: 'trash', wrongBin: 'paper', causes: ['f_receipt', 'S3_trash_misc'] },
      { id: 'cv13', art: 'battery_aa', variant: 5, scene: 'S3', bin: 'battery', wrongBin: 'paper', causes: ['danger:S3'] },
      { id: 'cv8', art: 'pet_crushed', variant: 3, scene: 'S2', bin: 'pet', wrongBin: 'trash', causes: ['S2_pet_crushed'] },
      { id: 'cv14', art: 'battery_aa', variant: 6, scene: 'S2', bin: 'battery', wrongBin: 'pet', causes: ['danger:S2'] },
      { id: 'cv9', art: 'battery_aa', variant: 3, scene: 'S1', bin: 'battery', wrongBin: 'can', causes: ['f_battery', 'danger:S1'] },
      { id: 'cv10', art: 'f_toothbrush', variant: 3, scene: 'S2', bin: 'trash', wrongBin: 'pet', causes: ['f_toothbrush'] },
      { id: 'cv11', art: 'can_drink', variant: 4, scene: 'S4', bin: 'can', wrongBin: 'trash', causes: ['S4_can_drink', 'contaminated:S4'] },
      { id: 'cv12', art: 'battery_aa', variant: 4, scene: 'S4', bin: 'battery', wrongBin: 'can', causes: ['S4_battery_aa', 'f_battery', 'danger:S4'] }
    ],
    // 챕터 끝(설계 2026-11-08 ②, js/ui-chapter.js): 다른 용도 요청(메시지) → 개념 질문 → 짧은 생각. ⚠️ 문장은 교사 검수 전 초안
    // 2026-12-02 사용자 결정: 네 임무 정답이 모두 '거절'이라 패턴이 읽혀, 2 임무만 조건부 제공이 best(같은 분류 목적 + 사람이 찍힌 사진은 빼고).
    //   1·3·4 임무는 거절 그대로. 옛 요청(구청 단속 담당 — 사람 찾기)은 없앰. id 'mask'·'refuse'는 그대로(저장된 처음·마지막 선택 값),
    //   옛 'consent'는 없어짐 → ui-chapter가 없는 id를 '답 없음'으로 본다. 다른 선택지는 partial(부분 정답, 노란 테두리)
    chapterEnd: {
      from: '옆 동네 선별장',
      message: '우리 선별장 분류 AI도 건전지를 자꾸 엉뚱한 함에 넣어요. 분류 AI를 가르치는 데만 쓰고, 다 쓰면 지울게요. 모은 사진을 나눠 줄 수 있어요?',
      hint: '생각해 볼 점: 같은 목적이라도 빼야 할 개인정보는 없는지',
      choices: [
        { id: 'mask', partial: true, text: '사람 얼굴만 가리고 모두 준다', short: '얼굴만 가리고 주기',
          feedback: '같은 분류 일이라 나눌 수는 있어. 하지만 사람이 주인공인 사진은 얼굴을 가려도 누가 버렸는지 남아. 그런 사진은 빼고 줘야 해.' },
        { id: 'cond', best: true, text: '사람이 찍힌 사진은 빼고 준다', short: '사람 사진 빼고 주기',
          feedback: '맞아. 물건을 분류하는 같은 목적이라 도울 수 있어. 다만 사람이 찍힌 사진은 분류와 상관없으니 빼고 줘야 해.' },
        { id: 'refuse', partial: true, text: '거절한다', short: '거절',
          feedback: '거절해도 개인정보는 지켜져. 다만 같은 분류 일에 쓰겠다는 부탁이라, 사람이 찍힌 사진만 빼면 도울 수 있었어.' }
      ],
      concept: {
        // 2026-11-14 최종 검토: 옛 질문("…섞이면 어떻게 될까?")은 게임 결과를 예측하는 물음이라, 오답 "한 장쯤은 아무 일도 없다"가 실제 게임 규칙(틀린 사진 2장부터 오염 — judge.js fakeLimit)으로는 맞는 말이었다.
        //   결과 예측이 아니라 '발견하면 어떻게 해야 하나'(데이터 품질 원칙)를 묻는다. 선택지 id(a·b·c)와 정답(b)은 그대로 — 저장된 답과 호환. fakeLimit·난이도는 그대로
        question: "영수증 사진에 '종이' 이름표가 붙어 있는 걸 발견했어. 한 장뿐이라 결과가 당장 같더라도, 어떻게 해야 할까?",
        choices: [
          { id: 'a', text: '그대로 둔다. 사진은 많을수록 좋으니까', feedback: '개수만 늘어. 이름표가 틀린 사진은 많아질수록 AI가 엉뚱하게 배워.' },
          { id: 'b', correct: true, text: '이름표를 고치거나 그 사진을 뺀다', feedback: '맞아. AI는 붙은 이름표를 그대로 배워. 한 장이라도 보이면 고치거나 빼야 해.' },
          { id: 'c', text: '한 장뿐이면 그대로 둔다. 결과가 같으니까', feedback: '이 게임에서는 한 장으로 결과가 달라지지 않아. 게임을 위해 단순하게 정한 규칙이야. 틀린 이름표는 쌓이면 그 장면이 통째로 틀려지니까, 한 장일 때 고치자.' }
        ]
      },
      frame: '이 AI를 위해 데이터를 모을 때 나는 ___을(를) 꼭 확인하겠다. 왜냐하면 ___.'
    },
    story: {
      // introBg·outroBg = 도입·마무리 대화 내내 대화창 뒤에 까는 장면 그림(app.js withBg) — 선별장: 컨베이어 위 건전지, 오른쪽 수거봇
      introBg: 'assets/story/m2-sorting.webp',
      outroBg: 'assets/story/m2-sorting.webp',
      intro: [
        { who: 'supervisor', text: '이번엔 재활용 선별장이야. 분류 AI가 물건을 자꾸 엉뚱한 함에 넣고 있어.', face: 'worried' },
        { who: 'bot', text: '삐빅! 분리배출 사진 5,000장! 이름표도 제가 다 붙였어요! 이번엔 진짜 임무 완료!', face: 'basic' },
        { who: 'guide', text: '수거봇 데이터로 복구한 결과입니다. 오늘 오전에만 물건 여러 개가 다른 함으로 갔습니다.', face: 'explain' },
        { who: 'sorter', text: '잘못 간 건 결국 저희가 손으로 다시 골라요. 캔 함에 건전지라도 섞이면 압착기에서 불이 날 수도 있고요.', face: 'worried' },
        { who: 'peer', text: '찌그러진 페트병 같은 건 빼자. 이상한 건 빼는 게 깔끔하잖아.', face: 'basic' },
        { who: 'guide', text: '추가 경보. 데이터 세계의 불꽃이 다시 관측됩니다.', face: 'worried' },
        { who: 'senior', text: '첫 번째 임무 봤어. 다음엔 나랑 같이 달려 보자. 누가 더 제대로 모으나.', face: 'happy' },
        { who: 'supervisor', text: '러너, 출동. 이번엔 사진에 붙은 이름표도 하나하나 봐 줘.', face: 'explain' }
      ],
      guideBrief: '이 AI는 선별장 컨베이어 위 물건을 일곱 개 분류함 중 하나에 넣어야 합니다. 사진에 붙은 이름표가 곧 AI가 배우는 정답입니다.',
      // 1 임무 기록에 따라 브리핑에 한 줄(기획서 §9 "대사 변화 한 줄"). 기록이 없으면(임무 고르기로 바로 들어옴) 이 줄 없음
      recordLine: {
        firstTry: '첫 번째 임무는 첫 판에 통과했습니다. 이번에는 사진만큼 이름표도 살펴 주세요.',
        supplemented: '첫 번째 임무는 첫 판에 놓친 장면이 있었습니다. 이번에는 처음부터 이름표까지 살펴 주세요.'
      },
      supervisorQuestion: '카드마다 붙은 이름표, 그림이랑 맞는지 다 봤어?',
      conveyorIntro: { who: 'supervisor', text: '그럼, 실제로 돌려 보자.', face: 'explain' },
      emergency: { who: 'supervisor', text: '비상 정지! {bin} 함에 건전지가 들어갔어.', face: 'worried' }, // {bin} = 건전지가 들어간 함
      // 비상 정지 창 그림(2026-11-12, 512² — tools/story-art.mjs --cards-only): 압착기 불꽃 + 감독관이 비상 정지 버튼을 누름. 못 읽으면 예전 Canvas 컷
      emergencyArt: 'assets/story/m2-emergency-stop.webp',
      emergencyAlt: '압착기에서 불꽃이 튀고, 감독관이 비상 정지 버튼을 누른다',
      responsibility: '승인한 건 나니까, 나도 같이 책임질게.',
      clientPass: [{ who: 'sorter', text: '오늘은 손으로 다시 고를 게 거의 없겠어요. 고마워요.', face: 'basic' }],
      clientFail: [{ who: 'sorter', text: '아직 몇 개는 제가 다시 골라야겠네요. 한 번 더 부탁해요.', face: 'worried' }],
      senior: [
        { who: 'senior', text: '컨베이어, 꽤 잘 돌아가네.', face: 'happy' },
        { who: 'senior', text: '근데 기계가 틀리면 결국 사람이 다시 골라야 하잖아. 난 그게 계속 마음에 걸려.', face: 'worried' }
      ],
      outro: [
        { who: 'supervisor', text: '오늘 컨베이어도 실제 AI가 아니라, 단순화한 규칙으로 만든 시뮬레이션이야.', face: 'explain' },
        { who: 'supervisor', text: '이름표가 틀린 사진이 실제 AI에 들어가면 어떻게 될까? 다 같이 이야기해 보자.', face: 'explain' }
      ]
    }
  };

  root.DR = root.DR || {};
  root.DR.Missions = root.DR.Missions || {};
  root.DR.Missions.m2 = m2;
  if (typeof module !== 'undefined' && module.exports) module.exports = m2;
})(typeof window !== 'undefined' ? window : globalThis);
