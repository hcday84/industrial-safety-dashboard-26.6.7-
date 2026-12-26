// 한국보건의료인국가시험원 시험일정 — 공공데이터포털 데이터셋 15061941 프록시
// 브라우저가 이 서버리스 함수를 거쳐 호출하므로 서비스키가 클라이언트에 노출되지 않는다.
// 공공데이터포털 서비스키는 계정당 하나라 시험일정용 GOV_API_KEY와 같다. KUKSIWON_API_KEY가 따로 있으면 그것을 쓴다.
const API_KEY = process.env.KUKSIWON_API_KEY || process.env.GOV_API_KEY || '';
const BASE = 'https://api.odcloud.kr/api/15061941/v1/uddi:e98378a4-9c24-417e-9805-c81133dc3678';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET');

  const { year } = req.query;
  if (!year) return res.status(400).json({ error: 'year is required' });

  const url = `${BASE}?serviceKey=${API_KEY}&page=1&perPage=200&cond[연도::EQ]=${year}`;

  try {
    const r = await fetch(url);
    const data = await r.json();
    res.status(200).json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
