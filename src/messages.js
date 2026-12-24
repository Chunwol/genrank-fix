// 느릴 때, 비었을 때, 실패했을 때 화면(#status)에 나오는 문장. app.js가 이 말만 쓴다.
export const SAY = {
  loading: '인허가 기록을 불러오는 중입니다.',
  slow: '평소보다 오래 걸리고 있습니다. 급하면 아래에 보이는 병원에 먼저 전화하세요.',
  offline: '인터넷 연결이 끊겨 있습니다.',
  timeout: '20초 안에 응답이 오지 않았습니다.',
  failed: '인허가 기록을 불러오지 못했습니다.',
  previous: '아래는 이전 결과입니다.',
  retry: '다시 시도',
  emptyAnswer: 'AI가 준 답이나 병원 이름을 넣어 주세요.',
  noNames: '병원 이름을 찾지 못했습니다',
  noNamesHelp: '글에 "○○동물병원"처럼 이름이 들어 있는지 보세요.',
  noMore: '이 지역에는 바꿔 넣을 병원이 더 없습니다. 옆 지역을 고르거나 뺀 곳을 되돌리세요.',
  full: '세 칸이 모두 찼습니다. 첫 화면에서 한 곳을 빼 주세요.',
  locating: '위치를 확인하는 중입니다.',
  noLocation: '이 브라우저는 위치를 알려 주지 않습니다. 지역을 직접 고르세요.',
  denied: '위치 권한이 꺼져 있습니다. 지역을 직접 고르면 됩니다.',
  lostLocation: '위치를 알아내지 못했습니다. 지역을 직접 고르세요.',
  farAway: '가까운 지역을 찾지 못했습니다. 지역을 직접 고르세요.',
  noStorage: '이 브라우저가 저장을 막아, 다음에 열면 처음부터 다시 골라야 합니다.',
  noImage: '이미지를 만들지 못했습니다. 화면을 캡처해 쓰거나 연락처 파일을 받으세요.',
  imageSaved: '이미지를 저장했습니다. 휴대폰 설정에서 잠금화면 배경으로 고르세요.',
};
export const SLOW_AFTER = 4000;
export const GIVE_UP_AFTER = 20000;
export const why = (error, online = true) => (!online ? SAY.offline : error?.name === 'TimeoutError' ? SAY.timeout : SAY.failed);
