let allData = [];
let pricesData = {};
let currentSort = 'market_cap';
let currentMarketFilters = [];
let currentIndustryFilter = '';
let portfolios = {};
let currentPortfolio = null;
let currentTab = 'screen';
let filteredData = [];
let currentStrategy = null;
let aiRequestId = 0;

function showLoading(message = '読み込み中...') {
  const el = document.getElementById('global-loading');
  document.getElementById('loading-message').textContent = message;
  el.style.display = 'flex';
}

function hideLoading() {
  document.getElementById('global-loading').style.display = 'none';
}

// 結果カードの株価をリアルタイム更新
async function updateCardPrice(code) {
  const realtimePrice = await fetchRealtimePrice(code);
  if (!realtimePrice || !realtimePrice.price) return;

  // allDataを更新
  const company = allData.find(c => c.code === code);
  if (company) {
    company.priceData = {
      price: realtimePrice.price,
      date: realtimePrice.date || new Date().toISOString().split('T')[0]
    };
    const shares = realtimePrice.shares || company.financials.shares_issued;
    company.marketCap = shares ? realtimePrice.price * shares : company.marketCap;
  }

  // カードの表示を更新
  const card = document.querySelector(`[data-code="${code}"]`);
  if (!card) return;
  const priceEl = card.querySelector('.realtime-price');
  if (priceEl) {
    priceEl.textContent = `${realtimePrice.price.toLocaleString()} 円（${realtimePrice.date}）`;
  }
}

// リアルタイム株価取得（ローカルAPIサーバー経由）
async function fetchRealtimePrice(code) {
  try {
    const r = await fetch(`http://localhost:5001/price?code=${code}`, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return null;
    const data = await r.json();
    if (data.price) {
      return {
        price: data.price,
        shares: data.shares,
        date: data.date || new Date().toISOString().split('T')[0]
      };
    }
  } catch (e) {
    // ローカルサーバーが起動していない場合はスキップ
  }
  return null;
}

// データ読み込み
Promise.all([
  fetch('./data/fundamentals.json?v=' + Date.now()).then(r => r.json()),
  fetch('./data/prices.json?v=' + Date.now()).then(r => r.json())
])
.then(([fundamentals, prices]) => {
  pricesData = prices;
  document.getElementById('updated-at').textContent = fundamentals.updated_at;

  allData = fundamentals.companies.map(company => {
    const priceData = prices[company.code];
    const shares = company.financials.shares_issued;
    const marketCap = (priceData && shares) ? priceData.price * (shares - (company.financials.treasury_shares || 0)) : null;
    const f = company.financials;
    const per = (marketCap && f.net_income && f.net_income > 0) ? marketCap / f.net_income : null;
    const pbr = (marketCap && f.equity) ? marketCap / f.equity : null;
    const roe = (f.net_income && f.equity) ? f.net_income / f.equity * 100 : null;
    const roa = (f.net_income && f.total_assets) ? f.net_income / f.total_assets * 100 : null;
    const operating_margin = (f.operating_profit && f.sales) ? f.operating_profit / f.sales * 100 : null;
    const net_cash_ratio = (f.net_cash && marketCap) ? f.net_cash / marketCap * 100 : null;
    const net_net_ratio = (f.net_net !== undefined && f.net_net !== null && marketCap) ? f.net_net / marketCap : null;
    const dividend_yield = (f.dividend_per_share && priceData) ? f.dividend_per_share / priceData.price * 100 : null;
    const equity_ratio = f.equity_ratio || null;
    const roic = f.roic || null;
    const cf_ratio = (f.operating_cf && f.net_income && f.net_income > 0) ? f.operating_cf / f.net_income : null;
    return { ...company, marketCap, priceData, per, pbr, roe, roa, operating_margin, net_cash_ratio, net_net_ratio, dividend_yield, equity_ratio, roic, cf_ratio };
  });

  // 業種リスト生成
  const industries = [...new Set(allData.map(c => c.industry_name).filter(Boolean))].sort();
  const select = document.getElementById('industry-select');
  industries.forEach(ind => {
    const opt = document.createElement('option');
    opt.value = ind;
    opt.textContent = ind;
    select.appendChild(opt);
  });

  initPortfolios();
  filteredData = [...allData];
  renderPortfolioScreen();
})
.catch(err => {
  console.error(err);
});

const HINTS = {
  'PER': '株価収益率。株価が1株あたり利益の何倍かを示す。低いほど割安。',
  'PBR': '株価純資産倍率。株価が1株あたり純資産の何倍かを示す。1倍割れは解散価値以下。',
  'ROE': '自己資本利益率。純資産に対してどれだけ利益を稼いだか。高いほど効率的。',
  'ROA': '総資産利益率。総資産に対してどれだけ利益を稼いだか。',
  '営業利益率': '売上に対する営業利益の割合。本業の稼ぐ力を示す。',
  'NC比率': 'ネットキャッシュ比率。（現金×0.7−有利子負債）÷時価総額。高いほどキャッシュリッチ。清原達郎氏が重視する指標。',
  'ネットネット': 'ネットネット倍率。（流動資産−総負債）÷時価総額。1倍以上は流動資産だけで時価総額を上回る超割安株。',
  '時価総額': '株価×発行済株式数。会社全体の値段。',
  '参考株価': '直近の株価。Yahoo Financeから取得。',
  '売上高': '会社が1年間で稼いだ総収入。事業規模の基本指標。',
  '営業利益': '売上高から原価・販管費を引いた本業の儲け。会社の稼ぐ力を示す。\n\n【取得不可について】\nIFRSを採用している一部の企業（総合商社・金融等）は、営業利益を独自の形式で開示しているため自動取得できない場合があります。\n\n📄 有価証券報告書の確認方法\n① EDINET（https://disclosure.edinet-fsa.go.jp）で企業名を検索\n② 有価証券報告書を開き「連結損益計算書」を確認',
  '当期純利益': '税金や特別損益を含めた最終的な利益。株主に帰属する利益。',
  '総資産': '会社が持つ全ての資産の合計。事業規模の目安。',
  '純資産': '総資産から負債を引いた自己資本。会社の財務的な体力。',
  '投資CF': '設備投資や株式取得などへの支出。マイナスが大きいほど積極的に投資している。',
  '1株配当': '1株あたりの年間配当金。株主への還元額。',
  '営業CF比率（当期）': '営業CF÷純利益。1以上なら利益が現金として実現している証拠。',
  '営業CF比率（3年累計）': '3年分の営業CF合計÷純利益合計。単年のブレを除いた安定的なCF品質。',
  'CFトレンド': '前期比でCF比率が改善しているか悪化しているかを示す。',
  'CF分析対象外': '銀行・保険・証券などの金融業は、預金の増減など本業以外の巨額の現金移動が営業CFに含まれるため、一般企業と同じCF比率で比較することができません。\n\n金融業を分析する際は、NIM（純利鞘）・不良債権比率・自己資本比率（BIS基準）など、金融業専用の指標を使います。',
  '営業CF': '営業活動によるキャッシュフロー。本業で現金をどれだけ稼いだか。',
  '投資CF': '投資活動によるキャッシュフロー。設備投資などへの支出。マイナスが多いほど積極投資。',
  '配当利回り': '1株配当÷株価×100。株を持っているだけでもらえる配当金の割合。高いほど株主還元が厚い。',
  '自己資本比率': '総資産に対する純資産の割合。高いほど財務が安全。40%以上が目安。借金に頼らず自力で稼いでいる会社の証拠。',
  'タグ：大型株': '時価総額1兆円以上',
  'タグ：中型株': '時価総額1000億円以上1兆円未満',
  'タグ：小型株': '時価総額1000億円未満',
  'タグ：高ROE': 'ROE 20%以上。自己資本を効率よく使って稼いでいる会社。',
  'タグ：高利益率': '営業利益率 20%以上。本業で高い利益を上げている会社。',
  'タグ：低PER': 'PER 10倍以下。株価が利益に対して割安な状態。',
  'タグ：低PBR': 'PBR 1倍以下。株価が純資産を下回る解散価値以下の状態。',
  'タグ：キャッシュリッチ': 'NC比率 30%以上。現金×0.7が有利子負債を大きく上回る会社。清原達郎氏が重視。',
  'タグ：ネットネット株': 'ネットネット倍率 1倍以上。流動資産だけで時価総額を上回る超割安株。',
  'タグ：高CF': '営業CFが純利益を上回る。実際の現金創出力が高い会社。',
  'タグ：高配当': '配当利回り3%以上。株を持っているだけで多くの配当金がもらえる会社。',
};

function initSettings() {
  const saved = localStorage.getItem('show-hints');
  const showHints = saved === null ? true : saved === 'true';
  document.getElementById('show-hints').checked = showHints;

  const apiKey = localStorage.getItem('gemini-api-key');
  if (apiKey) {
    document.getElementById('gemini-api-key').value = apiKey;
    document.getElementById('api-key-status').textContent = '✓ APIキー設定済み';
  }
  const model = localStorage.getItem('gemini-model');
  if (model) {
    document.getElementById('gemini-model').value = model;
  }
}

function saveApiKey() {
  const key = document.getElementById('gemini-api-key').value.trim();
  if (!key) {
    document.getElementById('api-key-status').textContent = 'キーを入力してください';
    return;
  }
  localStorage.setItem('gemini-api-key', key);
  document.getElementById('api-key-status').textContent = '✓ 保存しました';
}

function saveModel() {
  const model = document.getElementById('gemini-model').value;
  localStorage.setItem('gemini-model', model);
}

function getModel() {
  return localStorage.getItem('gemini-model') || 'gemini-3.1-flash-lite';
}

function getApiKey() {
  return localStorage.getItem('gemini-api-key') || '';
}

const TAG_COLORS = {
  'タグ：大型株': '#1a1a2e',
  'タグ：中型株': '#2d6a9f',
  'タグ：小型株': '#5a8a6a',
  'タグ：高ROE': '#e07b3a',
  'タグ：高利益率': '#e07b3a',
  'タグ：低PER': '#9b59b6',
  'タグ：低PBR': '#9b59b6',
  'タグ：キャッシュリッチ': '#27ae60',
  'タグ：ネットネット株': '#c0392b',
  'タグ：高CF': '#2980b9',
  'タグ：高配当': '#d4a017',
};

function initGlossary() {
  const list = document.getElementById('glossary-list');
  list.innerHTML = '';
  Object.entries(HINTS).forEach(([key, desc]) => {
    const item = document.createElement('div');
    item.className = 'hint-item';
    const color = TAG_COLORS[key];
    const label = color
      ? `<span class="company-tag" style="background:${color}">${key.replace('タグ：', '')}</span>`
      : `<div class="hint-label">${key}</div>`;
    item.innerHTML = `
      ${label}
      <div class="hint-desc" style="margin-top:6px">${desc}</div>
    `;
    list.appendChild(item);
  });
}

const STRATEGIES = [
  {
    key: 'cash_rich',
    name: '💰 キャッシュリッチ型',
    desc: '現金豊富・割安小型株を狙う戦略',
    color: '#27ae60',
    filters: { 'filter-ncp': '20', 'filter-nn': '0.5', 'filter-margin': '10', 'filter-cap': '300' },
    calc: (c) => {
      let score = 0;
      const items = [];
      const nc = c.net_cash_ratio;
      if (nc >= 30) { score += 40; items.push({ label: 'NC比率30%以上', pts: 40 }); }
      else if (nc >= 20) { score += 30; items.push({ label: 'NC比率20%以上', pts: 30 }); }
      else if (nc >= 10) { score += 20; items.push({ label: 'NC比率10%以上', pts: 20 }); }
      else if (nc >= 0) { score += 10; items.push({ label: 'NC比率プラス', pts: 10 }); }
      else items.push({ label: 'NC比率マイナス', pts: 0 });

      const nn = c.net_net_ratio;
      if (nn >= 1.0) { score += 30; items.push({ label: 'ネットネット1倍以上', pts: 30 }); }
      else if (nn >= 0.7) { score += 20; items.push({ label: 'ネットネット0.7倍以上', pts: 20 }); }
      else if (nn >= 0.5) { score += 15; items.push({ label: 'ネットネット0.5倍以上', pts: 15 }); }
      else if (nn >= 0.3) { score += 10; items.push({ label: 'ネットネット0.3倍以上', pts: 10 }); }
      else items.push({ label: 'ネットネット低', pts: 0 });

      const m = c.operating_margin;
      if (m >= 20) { score += 20; items.push({ label: '営業利益率20%以上', pts: 20 }); }
      else if (m >= 15) { score += 15; items.push({ label: '営業利益率15%以上', pts: 15 }); }
      else if (m >= 10) { score += 10; items.push({ label: '営業利益率10%以上', pts: 10 }); }
      else if (m >= 5) { score += 5; items.push({ label: '営業利益率5%以上', pts: 5 }); }
      else items.push({ label: '営業利益率低', pts: 0 });

      const cap = c.marketCap;
      if (cap && cap < 10000000000) { score += 10; items.push({ label: '時価総額100億未満', pts: 10 }); }
      else if (cap && cap < 30000000000) { score += 5; items.push({ label: '時価総額300億未満', pts: 5 }); }
      else items.push({ label: '時価総額大', pts: 0 });

      return { score, items };
    }
  },
  {
    key: 'deep_value',
    name: '📉 超割安型',
    desc: '解散価値以下の超割安株を狙う戦略',
    color: '#9b59b6',
    filters: { 'filter-per': '15', 'filter-equity-ratio': '40', 'filter-nn': '0.3' },
    calc: (c) => {
      let score = 0;
      const items = [];

      const per = c.per;
      if (per && per <= 5) { score += 30; items.push({ label: 'PER5倍以下', pts: 30 }); }
      else if (per && per <= 10) { score += 20; items.push({ label: 'PER10倍以下', pts: 20 }); }
      else if (per && per <= 15) { score += 15; items.push({ label: 'PER15倍以下', pts: 15 }); }
      else if (per && per <= 20) { score += 10; items.push({ label: 'PER20倍以下', pts: 10 }); }
      else items.push({ label: 'PER高', pts: 0 });

      const pbr = c.pbr;
      if (pbr && pbr <= 0.5) { score += 30; items.push({ label: 'PBR0.5倍以下', pts: 30 }); }
      else if (pbr && pbr <= 1.0) { score += 20; items.push({ label: 'PBR1倍以下', pts: 20 }); }
      else if (pbr && pbr <= 1.5) { score += 10; items.push({ label: 'PBR1.5倍以下', pts: 10 }); }
      else items.push({ label: 'PBR高', pts: 0 });

      const er = c.equity_ratio;
      if (er && er >= 60) { score += 20; items.push({ label: '自己資本比率60%以上', pts: 20 }); }
      else if (er && er >= 50) { score += 15; items.push({ label: '自己資本比率50%以上', pts: 15 }); }
      else if (er && er >= 40) { score += 10; items.push({ label: '自己資本比率40%以上', pts: 10 }); }
      else items.push({ label: '自己資本比率低', pts: 0 });

      const nn = c.net_net_ratio;
      if (nn >= 0.5) { score += 20; items.push({ label: 'ネットネット0.5倍以上', pts: 20 }); }
      else if (nn >= 0.3) { score += 10; items.push({ label: 'ネットネット0.3倍以上', pts: 10 }); }
      else items.push({ label: 'ネットネット低', pts: 0 });

      return { score, items };
    }
  },
  {
    key: 'moat',
    name: '🏰 堀あり型',
    desc: '競争優位性が高く安定して稼ぐ企業を狙う戦略',
    color: '#e07b3a',
    filters: { 'filter-roe': '15', 'filter-roic': '10', 'filter-margin': '15', 'filter-equity-ratio': '50' },
    calc: (c) => {
      let score = 0;
      const items = [];

      const roe = c.roe;
      if (roe >= 20) { score += 25; items.push({ label: 'ROE20%以上', pts: 25 }); }
      else if (roe >= 15) { score += 20; items.push({ label: 'ROE15%以上', pts: 20 }); }
      else if (roe >= 10) { score += 15; items.push({ label: 'ROE10%以上', pts: 15 }); }
      else items.push({ label: 'ROE低', pts: 0 });

      const roic = c.roic;
      if (roic >= 15) { score += 25; items.push({ label: 'ROIC15%以上', pts: 25 }); }
      else if (roic >= 10) { score += 20; items.push({ label: 'ROIC10%以上', pts: 20 }); }
      else if (roic >= 8) { score += 15; items.push({ label: 'ROIC8%以上', pts: 15 }); }
      else items.push({ label: 'ROIC低', pts: 0 });

      const m = c.operating_margin;
      if (m >= 20) { score += 25; items.push({ label: '営業利益率20%以上', pts: 25 }); }
      else if (m >= 15) { score += 20; items.push({ label: '営業利益率15%以上', pts: 20 }); }
      else if (m >= 10) { score += 15; items.push({ label: '営業利益率10%以上', pts: 15 }); }
      else items.push({ label: '営業利益率低', pts: 0 });

      const er = c.equity_ratio;
      if (er >= 60) { score += 25; items.push({ label: '自己資本比率60%以上', pts: 25 }); }
      else if (er >= 50) { score += 20; items.push({ label: '自己資本比率50%以上', pts: 20 }); }
      else if (er >= 40) { score += 15; items.push({ label: '自己資本比率40%以上', pts: 15 }); }
      else items.push({ label: '自己資本比率低', pts: 0 });

      return { score, items };
    }
  },
  {
    key: 'growth',
    name: '🚀 成長加速型',
    desc: 'EPS・売上が高成長している企業を狙う戦略',
    color: '#2980b9',
    filters: { 'filter-roe': '15', 'filter-margin': '10', 'filter-cap': '500' },
    calc: (c) => {
      let score = 0;
      const items = [];

      // EPS成長率（historyから計算）
      const history = c.history || [];
      const epsHistory = history
        .filter(h => h.net_profit && h.shares_outstanding)
        .map(h => h.net_profit / h.shares_outstanding);

      if (epsHistory.length >= 2) {
        const first = epsHistory[0];
        const last = epsHistory[epsHistory.length - 1];
        const years = epsHistory.length - 1;
        const epsGrowth = first > 0 ? ((last / first) ** (1 / years) - 1) * 100 : null;
        if (epsGrowth >= 20) { score += 40; items.push({ label: `EPS成長率${epsGrowth.toFixed(0)}%/年`, pts: 40 }); }
        else if (epsGrowth >= 15) { score += 30; items.push({ label: `EPS成長率${epsGrowth.toFixed(0)}%/年`, pts: 30 }); }
        else if (epsGrowth >= 10) { score += 20; items.push({ label: `EPS成長率${epsGrowth.toFixed(0)}%/年`, pts: 20 }); }
        else items.push({ label: `EPS成長率${epsGrowth ? epsGrowth.toFixed(0) : '不明'}%/年`, pts: 0 });
      } else {
        items.push({ label: 'EPS成長率：データ不足', pts: 0 });
      }

      // 売上成長率
      const salesHistory = history.filter(h => h.net_sales).map(h => h.net_sales);
      if (salesHistory.length >= 2) {
        const first = salesHistory[0];
        const last = salesHistory[salesHistory.length - 1];
        const years = salesHistory.length - 1;
        const salesGrowth = first > 0 ? ((last / first) ** (1 / years) - 1) * 100 : null;
        if (salesGrowth >= 15) { score += 30; items.push({ label: `売上成長率${salesGrowth.toFixed(0)}%/年`, pts: 30 }); }
        else if (salesGrowth >= 10) { score += 20; items.push({ label: `売上成長率${salesGrowth.toFixed(0)}%/年`, pts: 20 }); }
        else if (salesGrowth >= 5) { score += 10; items.push({ label: `売上成長率${salesGrowth.toFixed(0)}%/年`, pts: 10 }); }
        else items.push({ label: `売上成長率${salesGrowth ? salesGrowth.toFixed(0) : '不明'}%/年`, pts: 0 });
      } else {
        items.push({ label: '売上成長率：データ不足', pts: 0 });
      }

      const roe = c.roe;
      if (roe >= 20) { score += 20; items.push({ label: 'ROE20%以上', pts: 20 }); }
      else if (roe >= 15) { score += 15; items.push({ label: 'ROE15%以上', pts: 15 }); }
      else if (roe >= 10) { score += 10; items.push({ label: 'ROE10%以上', pts: 10 }); }
      else items.push({ label: 'ROE低', pts: 0 });

      const cap = c.marketCap;
      if (cap && cap < 30000000000) { score += 10; items.push({ label: '時価総額300億未満', pts: 10 }); }
      else if (cap && cap < 50000000000) { score += 5; items.push({ label: '時価総額500億未満', pts: 5 }); }
      else items.push({ label: '時価総額大', pts: 0 });

      return { score, items };
    }
  },
  {
    key: 'survival',
    name: '🛡️ 生存戦略型',
    desc: '機関投資家の死角で個人投資家が優位に立てる銘柄',
    color: '#c0392b',
    filters: { 'filter-cap': '100', 'filter-cf': 'positive', 'filter-ncp': '0' },
    calc: (c) => {
      let score = 0;
      const items = [];
      const p = c.priceData || {};

      // 時価総額（機関の死角）
      const cap = c.marketCap;
      if (cap && cap < 10000000000) { score += 30; items.push({ label: '時価総額100億未満', pts: 30 }); }
      else if (cap && cap < 30000000000) { score += 15; items.push({ label: '時価総額300億未満', pts: 15 }); }
      else items.push({ label: '時価総額大（機関参入域）', pts: 0 });

      // 機関投資家持株比率
      const inst = p.held_institutions;
      if (inst !== null && inst !== undefined) {
        if (inst < 0.01) { score += 25; items.push({ label: '機関持株1%未満', pts: 25 }); }
        else if (inst < 0.05) { score += 15; items.push({ label: '機関持株5%未満', pts: 15 }); }
        else if (inst < 0.10) { score += 5; items.push({ label: '機関持株10%未満', pts: 5 }); }
        else items.push({ label: '機関持株多い', pts: 0 });
      } else {
        items.push({ label: '機関持株：データなし', pts: 0 });
      }

      // アナリストカバレッジ
      const analyst = p.analyst_count;
      if (analyst === null || analyst === undefined || analyst === 0) {
        score += 20; items.push({ label: 'アナリストカバレッジなし', pts: 20 });
      } else {
        items.push({ label: `アナリスト${analyst}人`, pts: 0 });
      }

      // 財務の要塞
      if (c.financials.operating_cf > 0) { score += 15; items.push({ label: '営業CF黒字', pts: 15 }); }
      else items.push({ label: '営業CF赤字', pts: 0 });

      if (c.net_cash_ratio > 0) { score += 10; items.push({ label: 'ネットキャッシュプラス', pts: 10 }); }
      else items.push({ label: 'ネットキャッシュマイナス', pts: 0 });

      return { score, items };
    }
  }
];

function initStrategy() {
  if (allData.length === 0) return;

  const list = document.getElementById('strategy-list');
  list.innerHTML = '';

  // 全銘柄の平均スコアを計算
  STRATEGIES.forEach(strategy => {
    const scores = allData.map(c => strategy.calc(c).score);
    const avgScore = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
    const maxScore = Math.max(...scores);
    const topCompany = allData[scores.indexOf(maxScore)];

    const card = document.createElement('div');
    card.className = 'strategy-card';
    card.innerHTML = `
      <div class="strategy-card-header">
        <div class="strategy-card-title">${strategy.name}</div>
      </div>
      <p style="font-size:0.8rem;color:#888;margin-bottom:12px">${strategy.desc}</p>
      <div style="font-size:0.8rem;color:#666;margin-bottom:8px">
        🏆 最高スコア：<strong>${topCompany.name}</strong>（${maxScore}点）
      </div>
      <div class="strategy-score-bar">
        <div class="strategy-score-fill" style="width:${avgScore}%;background:${strategy.color}"></div>
      </div>
      <div style="font-size:0.75rem;color:#aaa;margin-bottom:12px">全銘柄平均スコア：${avgScore}点</div>
      <button class="strategy-search-btn" style="background:${strategy.color}" onclick="applyStrategyFilter('${strategy.key}')">
        この条件で検索 →
      </button>
    `;
    list.appendChild(card);
  });
}

function applyStrategyFilter(key) {
  const strategy = STRATEGIES.find(s => s.key === key);
  if (!strategy) return;
  clearScreenFilter();
  currentStrategy = strategy;
  filteredData = [...allData];
  switchTab('result');
}


async function openDetail(code) {
  const company = allData.find(c => c.code === code);
  if (!company) return;

  switchTab('detail');

  // リアルタイム株価取得（ローカルAPIが起動中の場合）
  const realtimePrice = await fetchRealtimePrice(code);
  if (realtimePrice && realtimePrice.price) {
    company.priceData = {
      price: realtimePrice.price,
      date: realtimePrice.date || new Date().toISOString().split('T')[0]
    };
    const shares = realtimePrice.shares || company.financials.shares_issued;
    company.marketCap = shares ? realtimePrice.price * shares : company.marketCap;
  }

  const content = document.getElementById('detail-content');
  const f = company.financials;
  const history = company.history || [];

  // 年ラベル生成
  const periodLabels = {
    'Prior4YearDuration': '-4期',
    'Prior3YearDuration': '-3期',
    'Prior2YearDuration': '-2期',
    'Prior1YearDuration': '-1期',
    'CurrentYearDuration': '今期'
  };

  const historyWithLabel = history.map(h => ({
    ...h,
    label: periodLabels[h.period] || h.period
  }));

  content.innerHTML = `
    <div class="detail-header">
      <div class="detail-name">${company.name}</div>
      <div class="detail-code">${company.code}　${company.market || ''}　${company.industry_name || ''}</div>
      ${company.tse_unlisted ? '<div style="color:#e74c3c;font-size:0.85rem;margin:8px 0;padding:6px 12px;background:#fef0f0;border-radius:8px;border-left:3px solid #e74c3c">🔴 上場廃止の可能性あり（最新の東証上場リストに未掲載）</div>' : ''}
      ${company.description ? `<div class="company-desc">${company.description}</div>` : ''}
      <div class="company-tags">${generateTags(company)}</div>
    </div>

    <div class="detail-section">
      <h3>🤖 AI詳細サマリ</h3>
      <div class="detail-ai-notice">
        <div class="detail-ai-date">📅 ${company.latest_filing?.period_end || '不明'}時点の有報データに基づく分析</div>
        ⚠️ 最新情報は<a href="https://finance.yahoo.co.jp/quote/${company.code}.T" target="_blank">Yahoo!ファイナンスさん</a>等で確認してください。投資判断は自己責任でお願いします。
      </div>
      <div id="ai-summary" class="detail-ai-loading">分析中...</div>
    </div>

    <div class="detail-section">
      <h3>📈 売上・利益推移</h3>
      <div class="chart-container">
        <canvas id="chart-revenue"></canvas>
      </div>
    </div>

    <div class="detail-section">
      <h3>📊 EPS推移</h3>
      <div class="chart-container">
        <canvas id="chart-eps"></canvas>
      </div>
    </div>

    <div class="detail-section">
      <h3>📋 財務データ</h3>
      <div class="financials">
        ${company.marketCap !== null ? `<div class="financial-row market-cap" onclick="showHint('時価総額')" style="cursor:pointer"><span class="financial-label">時価総額 📖</span><span class="financial-value" onclick="showHint('時価総額')">${formatAmount(company.marketCap)}（${company.priceData ? company.priceData.date : ""}）</span></div><div class="financial-row" onclick="showHint('参考株価')" style="cursor:pointer"><span class="financial-label">参考株価 📖</span><span class="financial-value">${company.priceData ? company.priceData.price.toLocaleString() + " 円（" + company.priceData.date + "）" : "不明"}</span></div>` : ''}
        ${f.sales ? `<div class="financial-row" onclick="showHint('売上高')" style="cursor:pointer"><span class="financial-label">売上高 📖</span><span class="financial-value">${formatAmount(f.sales)}</span></div>` : ''}
        ${true ? `<div class="financial-row" onclick="showHint('営業利益')" style="cursor:pointer"><span class="financial-label">営業利益 📖</span><span class="financial-value">${f.operating_profit ? formatAmount(f.operating_profit) : '取得不可（IFRS個別開示）'}</span></div>` : ''}
        ${f.net_income ? `<div class="financial-row" onclick="showHint('当期純利益')" style="cursor:pointer"><span class="financial-label">当期純利益 📖</span><span class="financial-value">${formatAmount(f.net_income)}</span></div>` : ''}
        ${f.total_assets ? `<div class="financial-row" onclick="showHint('総資産')" style="cursor:pointer"><span class="financial-label">総資産 📖</span><span class="financial-value">${formatAmount(f.total_assets)}</span></div>` : ''}
        ${f.equity ? `<div class="financial-row" onclick="showHint('純資産')" style="cursor:pointer"><span class="financial-label">純資産 📖</span><span class="financial-value">${formatAmount(f.equity)}</span></div>` : ''}
        ${f.operating_cf !== undefined ? `<div class="financial-row" onclick="showHint('営業CF')" style="cursor:pointer"><span class="financial-label">営業CF 📖</span><span class="financial-value">${formatAmount(f.operating_cf)}${FINANCIAL_SECTORS.includes(company.industry_name) ? '<span style="color:#aaa;font-size:0.75rem"> ※他業種との比較には不適</span>' : ''}</span></div>` : ''}
        ${FINANCIAL_SECTORS.includes(company.industry_name) ? `<div class="financial-row" onclick="showHint('CF分析対象外')" style="cursor:pointer"><span class="financial-label">営業CF比率 📖</span><span class="financial-value" style="color:#aaa;font-size:0.85rem">CF分析対象外業種</span></div>` : `
        ${(f.cf_ratio_y0 !== undefined) ? `<div class="financial-row" onclick="showHint('営業CF比率（当期）')" style="cursor:pointer"><span class="financial-label">営業CF比率（当期） 📖</span><span class="financial-value">${f.cf_ratio_y0.toFixed(2)}</span></div>` : ''}
        ${(f.cf_ratio_y1 !== undefined) ? `<div class="financial-row" onclick="showHint('営業CF比率（当期）')" style="cursor:pointer"><span class="financial-label">営業CF比率（1期前） 📖</span><span class="financial-value">${f.cf_ratio_y1.toFixed(2)}</span></div>` : ''}
        ${(f.cf_ratio_y2 !== undefined) ? `<div class="financial-row" onclick="showHint('営業CF比率（当期）')" style="cursor:pointer"><span class="financial-label">営業CF比率（2期前） 📖</span><span class="financial-value">${f.cf_ratio_y2.toFixed(2)}</span></div>` : ''}
        ${(f.cf_ratio_3y !== undefined) ? `<div class="financial-row" onclick="showHint('営業CF比率（3年累計）')" style="cursor:pointer"><span class="financial-label">営業CF比率（3年累計） 📖</span><span class="financial-value">${f.cf_ratio_3y.toFixed(2)}</span></div>` : ''}
        ${(f.cf_trend !== undefined) ? `<div class="financial-row" onclick="showHint('CFトレンド')" style="cursor:pointer"><span class="financial-label">CFトレンド 📖</span><span class="financial-value">${f.cf_trend === 'improving' ? '↑ 改善' : '↓ 悪化'}</span></div>` : ''}`}
        ${f.dividend_per_share !== undefined ? `<div class="financial-row" onclick="showHint('1株配当')" style="cursor:pointer"><span class="financial-label">1株配当 📖</span><span class="financial-value">${f.dividend_per_share} 円</span></div>` : ''}
        </div>
    </div>
    <div class="detail-section">
      <h3>💰 主要指標</h3>
      <div class="metrics-grid">
        ${company.per !== null ? `<div class="metric-item" onclick="showHint('PER')"><span class="metric-label">PER 📖</span><span class="metric-value">${company.per.toFixed(1)} 倍</span></div>` : ''}
        ${company.pbr !== null ? `<div class="metric-item" onclick="showHint('PBR')"><span class="metric-label">PBR 📖</span><span class="metric-value">${company.pbr.toFixed(1)} 倍</span></div>` : ''}
        ${company.roe !== null ? `<div class="metric-item" onclick="showHint('ROE')"><span class="metric-label">ROE 📖</span><span class="metric-value">${company.roe.toFixed(1)} %</span></div>` : ''}
        ${company.roa !== null ? `<div class="metric-item" onclick="showHint('ROA')"><span class="metric-label">ROA 📖</span><span class="metric-value">${company.roa.toFixed(1)} %</span></div>` : ''}
        ${company.operating_margin !== null ? `<div class="metric-item" onclick="showHint('営業利益率')"><span class="metric-label">営業利益率 📖</span><span class="metric-value">${company.operating_margin.toFixed(1)} %</span></div>` : ''}
        ${company.net_cash_ratio !== null ? `<div class="metric-item" onclick="showHint('NC比率')"><span class="metric-label">NC比率 📖</span><span class="metric-value">${company.net_cash_ratio.toFixed(1)} %</span></div>` : ''}
        ${company.net_net_ratio !== null ? `<div class="metric-item" onclick="showHint('ネットネット')"><span class="metric-label">ネットネット 📖</span><span class="metric-value">${company.net_net_ratio.toFixed(2)} 倍</span></div>` : ''}
        ${company.dividend_yield !== null ? `<div class="metric-item" onclick="showHint('配当利回り')"><span class="metric-label">配当利回り 📖</span><span class="metric-value">${company.dividend_yield.toFixed(2)} %</span></div>` : ''}
      </div>
    </div>
  `;

  // グラフ描画
  drawRevenueChart(historyWithLabel);
  drawEpsChart(historyWithLabel);

  // AI詳細サマリ生成
  generateAISummary(company);
}

async function loadTexts(code) {
  try {
    const r = await fetch(`./data/texts/${code}.json`);
    if (!r.ok) return null;
    return await r.json();
  } catch (e) {
    return null;
  }
}


function closeDetail() {
  switchTab('result');
}

function drawRevenueChart(history) {
  const canvas = document.getElementById('chart-revenue');
  if (!canvas || history.length === 0) return;
  const ctx = canvas.getContext('2d');

  const labels = history.map(h => h.label);
  const sales = history.map(h => h.net_sales ? h.net_sales / 100000000 : null);
  const opIncome = history.map(h => h.operating_income ? h.operating_income / 100000000 : null);
  const netIncome = history.map(h => h.net_profit ? h.net_profit / 100000000 : null);

  new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: '営業利益(億円)',
          data: opIncome,
          backgroundColor: 'rgba(230,126,34,0.7)',
          yAxisID: 'y2'
        },
        {
          label: '純利益(億円)',
          data: netIncome,
          backgroundColor: 'rgba(39,174,96,0.7)',
          yAxisID: 'y2'
        },
        {
          label: '売上高(億円)',
          data: sales,
          type: 'line',
          borderColor: '#1a1a2e',
          backgroundColor: 'rgba(26,26,46,0.1)',
          tension: 0.3,
          yAxisID: 'y1',
          fill: false
        }
      ]
    },
    options: {
      responsive: true,
      plugins: { legend: { position: 'bottom' } },
      scales: {
        y1: {
          type: 'linear',
          position: 'left',
          title: { display: true, text: '売上高(億円)' }
        },
        y2: {
          type: 'linear',
          position: 'right',
          title: { display: true, text: '利益(億円)' },
          grid: { drawOnChartArea: false }
        }
      }
    }
  });
}

function drawEpsChart(history) {
  const canvas = document.getElementById('chart-eps');
  if (!canvas || history.length === 0) return;
  const ctx = canvas.getContext('2d');

  const labels = history.map(h => h.label);
  const eps = history.map(h =>
    (h.net_profit && h.shares_outstanding) ? (h.net_profit / h.shares_outstanding).toFixed(1) : null
  );

  new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'EPS(円)',
        data: eps,
        borderColor: '#1a1a2e',
        backgroundColor: 'rgba(26,26,46,0.1)',
        tension: 0.3,
        fill: true
      }]
    },
    options: { responsive: true, plugins: { legend: { position: 'bottom' } } }
  });
}

async function generateAISummary(company) {
  const requestId = ++aiRequestId;
  // キャッシュ確認（30日間保持）
  const cacheKey = 'ai_summary_' + company.code;
  const cached = localStorage.getItem(cacheKey);
  if (cached) {
    try {
      const { text, timestamp } = JSON.parse(cached);
      const age = Date.now() - timestamp;
      if (age < 30 * 24 * 60 * 60 * 1000) {
        document.getElementById('ai-summary').innerHTML = text.replace(/\n/g, '<br>');
        document.getElementById('ai-summary').className = 'detail-ai-text';
        return;
      }
    } catch(e) {}
  }
  showLoading('AI分析中...');
  const f = company.financials;
  const history = company.history || [];
  const texts = await loadTexts(company.code);

const prompt = `
以下の有価証券報告書の情報をもとに、この会社が「何をやっている会社か」を長期投資家向けにわかりやすく説明してください。
財務指標の評価は不要です。事業内容・提供価値・将来性に特化してください。

【出力形式】
■ 一言で言うと
（20文字以内で事業を表現）

■ 何を作っている・提供しているか
・（箇条書き）

■ セグメント別の事業内容
・（セグメントがない場合は省略）

■ 誰に価値を提供しているか
・（顧客・ユーザー層）

■ 長期保有の観点から注目すべき点
・（成長性・競争優位性・社会的意義など）

企業名：${company.name}
業種：${company.industry_name}

${texts?.policy ? '【経営方針】' + texts.policy : ''}
${texts?.strategy ? '【戦略】' + texts.strategy : ''}
${texts?.management_analysis ? '【経営者の財務分析】' + texts.management_analysis : ''}
  `.trim();

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${getModel()}:generateContent?key=${getApiKey()}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      }
    );
    const data = await response.json();
    const text = data.candidates[0].content.parts[0].text;
    if (requestId !== aiRequestId) return;
    hideLoading();
    // キャッシュ保存
    localStorage.setItem(cacheKey, JSON.stringify({ text, timestamp: Date.now() }));
    document.getElementById('ai-summary').innerHTML = text.replace(/\n\n/g, '<br>');
    document.getElementById('ai-summary').className = 'detail-ai-text';
  } catch (e) {
    if (requestId !== aiRequestId) return;
    hideLoading();
    document.getElementById('ai-summary').textContent = 'AI分析を取得できませんでした。';
  }
}

function saveSettings() {
  const showHints = document.getElementById('show-hints').checked;
  localStorage.setItem('show-hints', showHints);
}

function showHint(key) {
  const showHints = document.getElementById('show-hints').checked;
  if (!showHints) return;
  const desc = HINTS[key];
  if (!desc) return;

  // 既存モーダルを削除
  const existing = document.getElementById('hint-modal');
  if (existing) existing.remove();

  // URL検出してリンク化
  const linkedDesc = desc.replace(
    /(https?:\/\/[^\s）]+)/g,
    '<a href="$1" target="_blank" style="color:#e07b3a">$1</a>'
  );

  const modal = document.createElement('div');
  modal.id = 'hint-modal';
  modal.style.cssText = `
    position:fixed; top:0; left:0; width:100%; height:100%;
    background:rgba(0,0,0,0.5); z-index:9999;
    display:flex; align-items:center; justify-content:center;
  `;
  modal.innerHTML = `
    <div style="background:white; border-radius:16px; padding:24px; max-width:320px; width:90%; box-shadow:0 8px 32px rgba(0,0,0,0.2);">
      <div style="font-weight:700; font-size:1rem; margin-bottom:12px; color:#1a1a2e">${key}</div>
      <div style="font-size:0.9rem; color:#444; line-height:1.6; white-space:pre-line">${linkedDesc}</div>
      <button onclick="document.getElementById('hint-modal').remove()"
        style="margin-top:16px; width:100%; padding:10px; background:#1a1a2e; color:white; border:none; border-radius:8px; font-size:0.9rem; cursor:pointer;">
        閉じる
      </button>
    </div>
  `;
  modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
  document.body.appendChild(modal);
}



// タブ切り替え
function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.getElementById(`${tab}-screen`).classList.add('active');
  const navBtn = document.getElementById(`nav-${tab}`);
  if (navBtn) navBtn.classList.add('active');

  showLoading();
  setTimeout(() => {
    if (tab === 'result') renderList();
    if (tab === 'portfolio') renderPortfolioScreen();
    if (tab === 'settings') initSettings();
    if (tab === 'glossary') initGlossary();
    if (tab === 'strategy') initStrategy();
    if (tab === 'home') {}
    if (tab === 'legal') {}
    hideLoading();
  }, 50);
}

// 結果画面へ
function goToResults() {
  switchTab('result');
  document.getElementById('loading-spinner').style.display = 'block';
  document.getElementById('company-list').innerHTML = '';
  document.getElementById('result-count').textContent = '';
  window.scrollTo(0, 0);
  setTimeout(() => {
    applyFilters();
    renderList();
    document.getElementById('loading-spinner').style.display = 'none';
  }, 50);
}

function clearStrategy() {
  currentStrategy = null;
}

// フィルタ適用
function applyFilters() {
  const screenSearch = document.getElementById('screen-search').value.trim().toLowerCase();
  const perMax = parseFloat(document.getElementById('filter-per').value);
  const roeMin = parseFloat(document.getElementById('filter-roe').value);
  const marginMin = parseFloat(document.getElementById('filter-margin').value);
  const capMax = parseFloat(document.getElementById('filter-cap').value);
  const ncpMin = parseFloat(document.getElementById('filter-ncp').value);
  const nnMin = parseFloat(document.getElementById('filter-nn').value);
  const yieldMin = parseFloat(document.getElementById('filter-yield').value);
  const roicMin = parseFloat(document.getElementById('filter-roic').value);
  const equityRatioMin = parseFloat(document.getElementById('filter-equity-ratio').value);
  const cfFilter = document.getElementById('filter-cf').value;

  let filtered = allData;

  if (screenSearch) {
    filtered = filtered.filter(c =>
      c.name.toLowerCase().includes(screenSearch) ||
      c.code.toLowerCase().includes(screenSearch) ||
      (c.industry_name && c.industry_name.toLowerCase().includes(screenSearch))
    );
  }

  if (currentMarketFilters.length > 0) {
    filtered = filtered.filter(c => currentMarketFilters.includes(c.market));
  }
  if (currentIndustryFilter) {
    filtered = filtered.filter(c => c.industry_name === currentIndustryFilter);
  }
  const PER_MAX = 100, ROE_MAX = 30, MARGIN_MAX = 30, CAP_MAX = 5000, NCP_MAX = 50, NN_MAX = 2.0;
  const PER_MIN = 5, ROE_MIN = 5, MARGIN_MIN = 5, CAP_MIN = 50, NCP_MIN = 0, NN_MIN = 0.3;

  if (!isNaN(perMax)) {
    if (perMax >= PER_MAX) filtered = filtered.filter(c => c.per !== null && c.per >= perMax);
    else filtered = filtered.filter(c => c.per !== null && c.per <= perMax);
  }
  if (!isNaN(roeMin)) {
    if (roeMin <= ROE_MIN) filtered = filtered.filter(c => c.roe !== null && c.roe <= roeMin);
    else filtered = filtered.filter(c => c.roe !== null && c.roe >= roeMin);
  }
  if (!isNaN(marginMin)) {
    if (marginMin <= MARGIN_MIN) filtered = filtered.filter(c => c.operating_margin !== null && c.operating_margin <= marginMin);
    else filtered = filtered.filter(c => c.operating_margin !== null && c.operating_margin >= marginMin);
  }
  if (!isNaN(capMax)) {
    if (capMax >= CAP_MAX) filtered = filtered.filter(c => c.marketCap !== null && c.marketCap >= capMax * 100000000);
    else filtered = filtered.filter(c => c.marketCap !== null && c.marketCap <= capMax * 100000000);
  }
  if (!isNaN(ncpMin)) {
    if (ncpMin <= NCP_MIN) filtered = filtered.filter(c => c.net_cash_ratio !== null && c.net_cash_ratio <= ncpMin);
    else filtered = filtered.filter(c => c.net_cash_ratio !== null && c.net_cash_ratio >= ncpMin);
  }
  if (!isNaN(roicMin)) {
    if (roicMin <= 5) filtered = filtered.filter(c => c.roic !== null && c.roic <= roicMin);
    else filtered = filtered.filter(c => c.roic !== null && c.roic >= roicMin);
  }
  if (!isNaN(equityRatioMin)) {
    if (equityRatioMin >= 80) filtered = filtered.filter(c => c.equity_ratio !== null && c.equity_ratio >= equityRatioMin);
    else if (equityRatioMin <= 30) filtered = filtered.filter(c => c.equity_ratio !== null && c.equity_ratio <= equityRatioMin);
    else filtered = filtered.filter(c => c.equity_ratio !== null && c.equity_ratio >= equityRatioMin);
  }
  if (cfFilter === 'positive') {
    filtered = filtered.filter(c => c.financials.operating_cf && c.financials.operating_cf > 0);
  } else if (cfFilter && cfFilter !== 'positive') {
    const minRatio = parseFloat(cfFilter);
    filtered = filtered.filter(c => c.cf_ratio !== null && c.cf_ratio >= minRatio);
  }
  if (!isNaN(yieldMin)) {
    if (yieldMin <= 1) filtered = filtered.filter(c => c.dividend_yield !== null && c.dividend_yield <= yieldMin);
    else filtered = filtered.filter(c => c.dividend_yield !== null && c.dividend_yield >= yieldMin);
  }
  if (!isNaN(nnMin)) {
    if (nnMin <= NN_MIN) filtered = filtered.filter(c => c.net_net_ratio !== null && c.net_net_ratio <= nnMin);
    else filtered = filtered.filter(c => c.net_net_ratio !== null && c.net_net_ratio >= nnMin);
  }

  filteredData = filtered;
  updateFilterHighlights();
}

// 結果画面のフィルタ（検索）
function filterList() {
  const query = document.getElementById('search-input').value.trim().toLowerCase();
  let data = filteredData;

  if (currentPortfolio && portfolios[currentPortfolio]) {
    const codes = portfolios[currentPortfolio].codes;
    data = allData.filter(c => codes.includes(c.code));
  }

  if (query) {
    data = data.filter(c =>
      c.name.toLowerCase().includes(query) ||
      c.code.toLowerCase().includes(query)
    );
  }

  renderList(data);
}


function setFilter(type, value, btn) {
  if (value === null) {
    currentMarketFilters = [];
    document.querySelectorAll('.btn-group button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    return;
  }
  if (currentMarketFilters.includes(value)) {
    currentMarketFilters = currentMarketFilters.filter(v => v !== value);
    btn.classList.remove('active');
  } else {
    currentMarketFilters.push(value);
    btn.classList.add('active');
    document.querySelector('.btn-group button').classList.remove('active');
  }
  if (currentMarketFilters.length === 0) {
    document.querySelector('.btn-group button').classList.add('active');
  }
}

function setIndustryFilter(value) {
  currentIndustryFilter = value;
}

function sortBy(key) {
  currentSort = key;
  renderList();
}

function updateFilterHighlights() {
  const filterIds = ["filter-per","filter-roe","filter-margin","filter-roic","filter-cap","filter-ncp","filter-nn","filter-yield","filter-equity-ratio","filter-cf","industry-select"];
  filterIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      const group = el.closest(".filter-group");
      if (group) el.value ? group.classList.add("active") : group.classList.remove("active");
    }
  });
  const searchEl = document.getElementById("screen-search");
  if (searchEl) {
    const group = searchEl.closest(".filter-group");
    if (group) searchEl.value.trim() ? group.classList.add("active") : group.classList.remove("active");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const filterIds = ["filter-per","filter-roe","filter-margin","filter-roic","filter-cap","filter-ncp","filter-nn","filter-yield","filter-equity-ratio","filter-cf","industry-select","screen-search"];
  filterIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", updateFilterHighlights);
    if (el && id === "screen-search") el.addEventListener("input", updateFilterHighlights);
  });
});

function clearScreenFilter() {
  currentStrategy = null;
  currentMarketFilters = [];
  currentIndustryFilter = '';
  document.querySelectorAll('.btn-group button').forEach(b => b.classList.remove('active'));
  document.querySelector('.btn-group button').classList.add('active');
  document.getElementById('industry-select').value = '';
  document.getElementById('filter-per').value = '';
  document.getElementById('filter-roe').value = '';
  document.getElementById('filter-margin').value = '';
  document.getElementById('filter-roic').value = '';
  document.getElementById('filter-cap').value = '';
  document.getElementById('filter-ncp').value = '';
  document.getElementById('filter-nn').value = '';
  document.getElementById('filter-yield').value = '';
  document.getElementById('filter-equity-ratio').value = '';
  document.getElementById('filter-cf').value = '';
  document.getElementById('screen-search').value = '';
  updateFilterHighlights();
}

// 結果描画
function renderList(data) {
  if (!data) {
    const query = document.getElementById('search-input').value.trim().toLowerCase();
    data = currentPortfolio && portfolios[currentPortfolio]
      ? allData.filter(c => portfolios[currentPortfolio].codes.includes(c.code))
      : filteredData;
    if (query) {
      data = data.filter(c =>
        c.name.toLowerCase().includes(query) ||
        c.code.toLowerCase().includes(query)
      );
    }
  }

  const displayData = currentSort === 'dividend_yield'
    ? data.filter(c => c.dividend_yield !== null)
    : data;
const sorted = [...displayData].sort((a, b) => {
    // 戦略スコアが設定されている場合はスコア順
    if (currentStrategy) {
      const scoreA = currentStrategy.calc(a).score;
      const scoreB = currentStrategy.calc(b).score;
      return scoreB - scoreA;
    }
    let valA, valB;
    if (['per','pbr','roe','roa','operating_margin','net_cash_ratio','net_net_ratio','dividend_yield','roic','equity_ratio','cf_ratio'].includes(currentSort)) {
      valA = a[currentSort] !== null ? a[currentSort] : -Infinity;
      valB = b[currentSort] !== null ? b[currentSort] : -Infinity;
    } else if (currentSort === 'market_cap') {
      valA = a.marketCap || 0;
      valB = b.marketCap || 0;
    } else {
      valA = a.financials[currentSort] || 0;
      valB = b.financials[currentSort] || 0;
    }
    return valB - valA;
  });

  const count = document.getElementById('result-count');
  count.textContent = currentStrategy
    ? `${sorted.length} 件（${currentStrategy.name}スコア順）`
    : `${sorted.length} 件`;

  const list = document.getElementById('company-list');
  list.innerHTML = '';

  const af = getActiveFilters();
  sorted.forEach(company => {
    const f = company.financials;
    const filing = company.latest_filing || {};
    const periodLabel = formatPeriod(filing.period_end);
    const inPf = Object.values(portfolios).some(pf => pf.codes.includes(company.code));
    const card = document.createElement('div');
    card.className = 'company-card';
    card.dataset.code = company.code;

    card.innerHTML = `
      <div class="company-header">
        <div class="company-name">${company.name}</div>
        <button class="pf-btn ${inPf ? 'in-pf' : ''}" onclick="togglePortfolio('${company.code}')">${inPf ? '★' : '☆'}</button><button class="detail-btn" onclick="openDetail('${company.code}')">詳細・最新株価 →</button>
      </div>
      <div class="company-code">証券コード：${company.code}${company.market ? `　${company.market}` : ''}${company.industry_name ? `　${company.industry_name}` : ''}</div>
      ${company.tse_unlisted ? '<div style="color:#e74c3c;font-size:0.8rem;margin:4px 0;padding:4px 8px;background:#fef0f0;border-radius:6px;border-left:3px solid #e74c3c">🔴 上場廃止の可能性あり（最新の東証上場リストに未掲載）</div>' : ''}
      <div class="company-tags">${generateTags(company)}</div>
      ${company.description ? `<div class="company-desc">${company.description}</div>` : ''}
      <div class="filing-info">
        <span>決算期：${periodLabel}</span>
        <span>提出日：${filing.submit_date || '不明'}</span>
      </div>
      <div class="financials">
        ${company.marketCap !== null ? `
        <div class="financial-row market-cap">
          <span class="financial-label" onclick="showHint('時価総額')" style="cursor:pointer">時価総額 📖</span>
          <span class="financial-value">${formatAmount(company.marketCap)}</span>
        </div>` : ''}
        <div class="financial-row" onclick="showHint('売上高')" style="cursor:pointer"><span class="financial-label">売上高 📖</span><span class="financial-value">${formatAmount(f.sales)}</span></div>
        <div class="financial-row" onclick="showHint('営業利益')" style="cursor:pointer"><span class="financial-label">営業利益 📖</span><span class="financial-value">${formatAmount(f.operating_profit)}</span></div>
        <div class="financial-row" onclick="showHint('当期純利益')" style="cursor:pointer"><span class="financial-label">当期純利益 📖</span><span class="financial-value">${formatAmount(f.net_income)}</span></div>
        <div class="financial-row" onclick="showHint('総資産')" style="cursor:pointer"><span class="financial-label">総資産 📖</span><span class="financial-value">${formatAmount(f.total_assets)}</span></div>
        <div class="financial-row" onclick="showHint('純資産')" style="cursor:pointer"><span class="financial-label">純資産 📖</span><span class="financial-value">${formatAmount(f.equity)}</span></div>
        ${f.operating_cf !== undefined ? `<div class="financial-row" onclick="showHint('営業CF')"><span class="financial-label${hl(af.cf && f.operating_cf !== null)}">営業CF 📖</span><span class="financial-value">${formatAmount(f.operating_cf)}${FINANCIAL_SECTORS.includes(company.industry_name) ? '<span style="color:#aaa;font-size:0.75rem"> ※他業種との比較には不適</span>' : ''}</span></div>` : ''}
        
        ${f.investing_cf !== undefined ? `<div class="financial-row" onclick="showHint('投資CF')" style="cursor:pointer"><span class="financial-label">投資CF 📖</span><span class="financial-value">${formatAmount(f.investing_cf)}</span></div>` : ''}
        ${f.dividend_per_share !== undefined ? `<div class="financial-row" onclick="showHint('1株配当')" style="cursor:pointer"><span class="financial-label">1株配当 📖</span><span class="financial-value">${f.dividend_per_share} 円</span></div>` : ''}
        <div class="metrics-grid">
          ${company.per !== null ? `<div class="metric-item${hl(af.per && company.per !== null && company.per <= af.per)}" onclick="showHint('PER')"><span class="metric-label">PER 📖</span><span class="metric-value">${company.per.toFixed(1)} 倍</span></div>` : ''}
          ${company.pbr !== null ? `<div class="metric-item" onclick="showHint('PBR')"><span class="metric-label">PBR 📖</span><span class="metric-value">${company.pbr.toFixed(1)} 倍</span></div>` : ''}
          ${company.roe !== null ? `<div class="metric-item${hl(af.roe && company.roe !== null && company.roe >= af.roe)}" onclick="showHint('ROE')"><span class="metric-label">ROE 📖</span><span class="metric-value">${company.roe.toFixed(1)} %</span></div>` : ''}
          ${company.roa !== null ? `<div class="metric-item" onclick="showHint('ROA')"><span class="metric-label">ROA 📖</span><span class="metric-value">${company.roa.toFixed(1)} %</span></div>` : ''}
          ${company.operating_margin !== null ? `<div class="metric-item${hl(af.margin && company.operating_margin !== null && company.operating_margin >= af.margin)}" onclick="showHint('営業利益率')"><span class="metric-label">営業利益率 📖</span><span class="metric-value">${company.operating_margin.toFixed(1)} %</span></div>` : ''}
          ${company.net_cash_ratio !== null ? `<div class="metric-item${hl(af.ncp && company.net_cash_ratio !== null && company.net_cash_ratio >= af.ncp)}" onclick="showHint('NC比率')"><span class="metric-label">NC比率 📖</span><span class="metric-value">${company.net_cash_ratio.toFixed(1)} %</span></div>` : ''}
          ${company.net_net_ratio !== null ? `<div class="metric-item${hl(af.nn && company.net_net_ratio !== null && company.net_net_ratio >= af.nn)}" onclick="showHint('ネットネット')"><span class="metric-label">ネットネット 📖</span><span class="metric-value">${company.net_net_ratio.toFixed(2)} 倍</span></div>` : ''}
          ${company.dividend_yield !== null ? `<div class="metric-item${hl(af.yld && company.dividend_yield !== null && company.dividend_yield >= af.yld)}" onclick="showHint('配当利回り')"><span class="metric-label">配当利回り 📖</span><span class="metric-value">${company.dividend_yield.toFixed(2)} %</span></div>` : ''}
          ${company.equity_ratio !== null ? `<div class="metric-item${hl(af.equityRatio && company.equity_ratio !== null && company.equity_ratio >= af.equityRatio)}" onclick="showHint('自己資本比率')"><span class="metric-label">自己資本比率 📖</span><span class="metric-value">${company.equity_ratio.toFixed(1)} %</span></div>` : ''}
          ${company.roic !== null ? `<div class="metric-item${hl(af.roic && company.roic !== null && company.roic >= af.roic)}" onclick="showHint('ROIC')"><span class="metric-label">ROIC 📖</span><span class="metric-value">${company.roic.toFixed(1)} %</span></div>` : ''}
          ${FINANCIAL_SECTORS.includes(company.industry_name) ? `<div class="metric-item" onclick="showHint('CF分析対象外')"><span class="metric-label">営業CF比率 📖</span><span class="metric-value" style="color:#aaa;font-size:0.8rem">対象外</span></div>` : (f.cf_ratio_y0 !== undefined && f.cf_ratio_y0 !== null) ? `<div class="metric-item${hl(af.cf && af.cf !== 'positive' && f.cf_ratio_y0 >= parseFloat(af.cf))}" onclick="showHint('営業CF比率')"><span class="metric-label">営業CF比率 📖</span><span class="metric-value">${f.cf_ratio_y0.toFixed(2)}</span></div>` : ''}
        </div>
        <div class="financial-row" onclick="showHint('参考株価')" style="cursor:pointer"><span class="financial-label">参考株価 📖<span style="color:#aaa;font-size:0.75rem"> ※詳細ボタンで最新株価に更新</span></span><span class="financial-value">${company.priceData ? company.priceData.price.toLocaleString() + ' 円（' + company.priceData.date + '）' : '不明'}</span></div>
        <div class="financial-row"><span class="financial-label">発行済株式数</span><span class="financial-value">${formatShares(f.shares_issued)}</span></div>
      </div>
    `;
    list.appendChild(card);
  });
}


const FINANCIAL_SECTORS = ['銀行業', '保険業', 'その他金融業', '証券、商品先物取引業'];


function getActiveFilters() {
  return {
    per:         parseFloat(document.getElementById('filter-per').value) || null,
    roe:         parseFloat(document.getElementById('filter-roe').value) || null,
    margin:      parseFloat(document.getElementById('filter-margin').value) || null,
    roic:        parseFloat(document.getElementById('filter-roic').value) || null,
    ncp:         parseFloat(document.getElementById('filter-ncp').value) || null,
    nn:          parseFloat(document.getElementById('filter-nn').value) || null,
    yld:         parseFloat(document.getElementById('filter-yield').value) || null,
    equityRatio: parseFloat(document.getElementById('filter-equity-ratio').value) || null,
    cf:          document.getElementById('filter-cf').value || null,
  };
}
function hl(cond) { return cond ? ' highlighted' : ''; }

// ポートフォリオ画面描画
function renderPortfolioScreen() {
  const list = document.getElementById('portfolio-list');
  list.innerHTML = '';
  if (Object.keys(portfolios).length === 0) {
    list.innerHTML = '<p style="color:#aaa;text-align:center;padding:32px">ポートフォリオがありません</p>';
    return;
  }
  Object.entries(portfolios).forEach(([key, pf]) => {
    const card = document.createElement('div');
    card.className = 'pf-card';
    card.innerHTML = `
      <div onclick="showPortfolio('${key}')">
        <div class="pf-card-name">${pf.name}</div>
        <div class="pf-card-count">${pf.codes.length} 銘柄</div>
      </div>
      <div class="pf-card-actions">
        <button onclick="deletePortfolio('${key}')">削除</button>
      </div>
    `;
    list.appendChild(card);
  });
}

function showPortfolio(key) {
  currentPortfolio = key;
  switchTab('result');
}

function addPortfolio() {
  const name = prompt('ポートフォリオ名を入力してください');
  if (!name) return;
  const i = Object.keys(portfolios).length + 1;
  portfolios[`p${i}`] = { name, codes: [] };
  updateURL();
  renderPortfolioScreen();
}

function deletePortfolio(key) {
  if (confirm(`「${portfolios[key].name}」を削除しますか？`)) {
    delete portfolios[key];
    if (currentPortfolio === key) currentPortfolio = null;
    updateURL();
    renderPortfolioScreen();
  }
}

function togglePortfolio(code) {
  if (Object.keys(portfolios).length === 0) {
    alert('先にポートフォリオを作成してください');
    return;
  }
  if (currentPortfolio && portfolios[currentPortfolio]) {
    if (portfolios[currentPortfolio].codes.includes(code)) {
      if (confirm('お気に入りから削除しますか？')) {
        portfolios[currentPortfolio].codes = portfolios[currentPortfolio].codes.filter(c => c !== code);
        updateURL();
        renderList();
        renderPortfolioScreen();
      }
      return;
    }
  }
  const keys = Object.keys(portfolios);
  if (keys.length === 1) {
    portfolios[keys[0]].codes.push(code);
    updateURL();
    renderList();
    renderPortfolioScreen();
    return;
  }
  const key = prompt('追加先:\n' + keys.map(k => `${k}: ${portfolios[k].name}`).join('\n') + '\n\nキーを入力（例: p1）');
  if (key && portfolios[key]) {
    portfolios[key].codes.push(code);
    updateURL();
    renderList();
    renderPortfolioScreen();
  }
}

function initPortfolios() {
  const params = new URLSearchParams(window.location.search);
  portfolios = {};
  let i = 1;
  while (params.has(`p${i}`)) {
    const codes = params.get(`p${i}`).split(',').filter(Boolean);
    const name = params.get(`p${i}name`) || `ポートフォリオ${i}`;
    portfolios[`p${i}`] = { name, codes };
    i++;
  }
}

function updateURL() {
  const params = new URLSearchParams();
  Object.entries(portfolios).forEach(([key, pf]) => {
    const i = key.replace('p', '');
    params.set(`p${i}`, pf.codes.join(','));
    params.set(`p${i}name`, pf.name);
  });
  const newURL = window.location.pathname + (params.toString() ? '?' + params.toString() : '');
  window.history.replaceState({}, '', newURL);
}

// CSV出力
function exportCSV() {
  const data = currentPortfolio && portfolios[currentPortfolio]
    ? allData.filter(c => portfolios[currentPortfolio].codes.includes(c.code))
    : filteredData;

  const headers = ['証券コード','会社名','市場','業種','売上高','営業利益','純利益','時価総額','PER','PBR','ROE','ROA','営業利益率','NC比率','ネットネット','参考株価'];
  const rows = data.map(c => [
    c.code, c.name, c.market || '', c.industry_name || '',
    c.financials.sales || '',
    c.financials.operating_profit || '',
    c.financials.net_income || '',
    c.marketCap || '',
    c.per ? c.per.toFixed(1) : '',
    c.pbr ? c.pbr.toFixed(1) : '',
    c.roe ? c.roe.toFixed(1) : '',
    c.roa ? c.roa.toFixed(1) : '',
    c.operating_margin ? c.operating_margin.toFixed(1) : '',
    c.net_cash_ratio ? c.net_cash_ratio.toFixed(1) : '',
    c.net_net_ratio ? c.net_net_ratio.toFixed(2) : '',
    c.priceData ? c.priceData.price : ''
  ]);

  const csv = [headers, ...rows].map(r => r.join(',')).join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `jp-stock-${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
}
function generateTags(c) {
  const tags = [];
  const f = c.financials;

  // 規模
  if (c.marketCap >= 1_000_000_000_000) tags.push({ label: '大型株', color: '#1a1a2e' });
  else if (c.marketCap >= 100_000_000_000) tags.push({ label: '中型株', color: '#2d6a9f' });
  else if (c.marketCap) tags.push({ label: '小型株', color: '#5a8a6a' });

  // 収益性
  if (c.roe >= 20) tags.push({ label: '高ROE', color: '#e07b3a' });
  if (c.operating_margin >= 20) tags.push({ label: '高利益率', color: '#e07b3a' });

  // 割安
  if (c.per && c.per <= 10) tags.push({ label: '低PER', color: '#9b59b6' });
  if (c.pbr && c.pbr <= 1) tags.push({ label: '低PBR', color: '#9b59b6' });
  if (c.net_cash_ratio >= 30) tags.push({ label: 'キャッシュリッチ', color: '#27ae60' });
  if (c.net_net_ratio >= 1) tags.push({ label: 'ネットネット株', color: '#c0392b' });

  // CF
  if (f.operating_cf && f.net_income && f.operating_cf > f.net_income) {
    tags.push({ label: '高CF', color: '#2980b9' });
  }

  if (c.dividend_yield >= 3) tags.push({ label: '高配当', color: '#d4a017' });
  if (tags.length === 0) return '';
  return tags.map(t =>
    `<span class="company-tag" style="background:${t.color}" onclick="showHint('タグ：${t.label}')">${t.label}</span>`
  ).join('');
}



// フォーマット関数
function formatPeriod(periodEnd) {
  if (!periodEnd) return '不明';
  const parts = periodEnd.split('-');
  if (parts.length < 2) return periodEnd;
  return `${parts[0]}年${parseInt(parts[1], 10)}月期`;
}

function formatAmount(value) {
  if (value === null || value === undefined) return '不明';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000_000) return sign + (abs / 1_000_000_000_000).toFixed(1) + ' 兆円';
  if (abs >= 100_000_000) return sign + (abs / 100_000_000).toFixed(0) + ' 億円';
  if (abs >= 10_000) return sign + (abs / 10_000).toFixed(0) + ' 万円';
  return sign + abs.toLocaleString() + ' 円';
}

function formatShares(value) {
  if (!value) return '不明';
  if (value >= 100_000_000) return (value / 100_000_000).toFixed(1) + ' 億株';
  if (value >= 10_000) return (value / 10_000).toFixed(0) + ' 万株';
  return value.toLocaleString() + ' 株';
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .then(() => console.log('SW登録成功'))
      .catch(err => console.log('SW登録失敗:', err));
  });
}
