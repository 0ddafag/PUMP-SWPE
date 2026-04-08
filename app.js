const DAY_MS = 24 * 60 * 60 * 1000;
const EMA_PERIOD = 30;
const LOCAL_STORAGE_KEY = "pump-swpe-settings";
const COINGECKO_DEMO_URL = "https://api.coingecko.com/api/v3/coins/pump-fun";
const COINGECKO_PROXY_URL = "/api/coingecko";
const COINGECKO_COIN_PATH = "/coins/pump-fun?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false";
const COINGECKO_MARKET_CHART_PATH = "/coins/pump-fun/market_chart?vs_currency=usd&days=365&interval=daily";
const DEFILLAMA_PROXY_URL = "/api/defillama";
const DEFILLAMA_HOLDERS_REVENUE_URL = "https://api.llama.fi/summary/fees/pump.fun?dataType=dailyHoldersRevenue";
const RANGE_DAYS = {
  "7d": 7,
  "14d": 14,
  "30d": 30,
  "60d": 60,
  "180d": 180,
  "1y": 365,
};

const DEFAULTS = {
  supplyMode: "netBoughtBack",
  currentPrice: 0.001824,
  circulatingSupply: 590000000000,
  totalSupply: 1000000000000,
  buybackShare: 1,
  coingeckoSnapshotDate: "2026-04-09",
  autoRefreshMode: "disabled",
  coingeckoApiKey: "",
};

const elements = {
  supplyMode: document.querySelector("#supplyMode"),
  currentPrice: document.querySelector("#currentPrice"),
  circulatingSupply: document.querySelector("#circulatingSupply"),
  totalSupply: document.querySelector("#totalSupply"),
  buybackShare: document.querySelector("#buybackShare"),
  coingeckoApiKey: document.querySelector("#coingeckoApiKey"),
  autoRefreshMode: document.querySelector("#autoRefreshMode"),
  csvFile: document.querySelector("#csvFile"),
  reloadButton: document.querySelector("#reloadButton"),
  refreshMarketButton: document.querySelector("#refreshMarketButton"),
  demoButton: document.querySelector("#demoButton"),
  currentSwpe: document.querySelector("#currentSwpe"),
  currentSwpeMeta: document.querySelector("#currentSwpeMeta"),
  currentMeanSwpe: document.querySelector("#currentMeanSwpe"),
  meanSwpeMeta: document.querySelector("#meanSwpeMeta"),
  currentRevenue: document.querySelector("#currentRevenue"),
  currentRevenueMeta: document.querySelector("#currentRevenueMeta"),
  currentBoughtBack: document.querySelector("#currentBoughtBack"),
  currentBoughtBackMeta: document.querySelector("#currentBoughtBackMeta"),
  sourceLabel: document.querySelector("#sourceLabel"),
  marketSnapshotLabel: document.querySelector("#marketSnapshotLabel"),
  buybackTrackerLabel: document.querySelector("#buybackTrackerLabel"),
  supplyBasisLabel: document.querySelector("#supplyBasisLabel"),
  rowCount: document.querySelector("#rowCount"),
  marketCapReference: document.querySelector("#marketCapReference"),
  fdvReference: document.querySelector("#fdvReference"),
  combinedChart: document.querySelector("#combinedChart"),
  priceChart: document.querySelector("#priceChart"),
  timeframeRow: document.querySelector("#timeframeRow"),
};

let rawRows = buildDemoRows();
let sourceLabel = "Built-in demo dataset";
let marketSnapshotLabel = `CoinGecko defaults from ${formatDateLong(new Date(`${DEFAULTS.coingeckoSnapshotDate}T00:00:00Z`))}`;
let buybackTrackerLabel = "Primary source: fees.pump.fun. In-app fallback: DefiLlama revenue / CoinGecko price";
let selectedRange = "180d";
let historicalPriceMap = new Map();
let historicalCirculatingMap = new Map();
let liveSnapshot = createLiveSnapshot();

initialize();

async function initialize() {
  seedInputs();
  attachEvents();
  syncTimeframeButtons();
  const hasLocalHistory = await loadLocalHistoryIfAvailable();
  await loadFreeData({
    replaceSeries: !hasLocalHistory,
    silent: true,
  });
  await loadHistoricalPricesIfNeeded();
  renderDashboard();
}

function seedInputs() {
  const saved = readSavedSettings();
  elements.supplyMode.value = saved.supplyMode ?? DEFAULTS.supplyMode;
  elements.currentPrice.value = saved.currentPrice ?? DEFAULTS.currentPrice;
  elements.circulatingSupply.value = saved.circulatingSupply ?? DEFAULTS.circulatingSupply;
  elements.totalSupply.value = saved.totalSupply ?? DEFAULTS.totalSupply;
  elements.buybackShare.value = saved.buybackShare ?? DEFAULTS.buybackShare;
  elements.coingeckoApiKey.value = saved.coingeckoApiKey ?? DEFAULTS.coingeckoApiKey;
  elements.autoRefreshMode.value = saved.autoRefreshMode ?? DEFAULTS.autoRefreshMode;
}

function attachEvents() {
  elements.reloadButton.addEventListener("click", () => {
    persistSettings();
    renderDashboard();
  });

  elements.refreshMarketButton.addEventListener("click", async () => {
    persistSettings();
    await loadFreeData({
      replaceSeries: !hasUploadedHistory(),
      silent: false,
    });
    await loadHistoricalPricesIfNeeded();
    renderDashboard();
  });

  elements.demoButton.addEventListener("click", () => {
    rawRows = buildDemoRows();
    sourceLabel = "Built-in demo dataset";
    marketSnapshotLabel = `CoinGecko defaults from ${formatDateLong(new Date(`${DEFAULTS.coingeckoSnapshotDate}T00:00:00Z`))}`;
    buybackTrackerLabel = "Primary source: fees.pump.fun. In-app fallback: DefiLlama revenue / CoinGecko price";
    historicalPriceMap = new Map();
    historicalCirculatingMap = new Map();
    liveSnapshot = createLiveSnapshot();
    elements.csvFile.value = "";
    localStorage.removeItem(LOCAL_STORAGE_KEY);
    seedInputs();
    renderDashboard();
  });

  elements.supplyMode.addEventListener("change", () => {
    persistSettings();
    renderDashboard();
  });
  window.addEventListener("resize", debounce(renderDashboard, 100));

  [
    elements.currentPrice,
    elements.circulatingSupply,
    elements.totalSupply,
    elements.buybackShare,
    elements.coingeckoApiKey,
    elements.autoRefreshMode,
  ].forEach((input) => {
    input.addEventListener("change", persistSettings);
    input.addEventListener("input", debounce(persistSettings, 150));
  });

  elements.timeframeRow.querySelectorAll("[data-range]").forEach((button) => {
    button.addEventListener("click", () => {
      selectedRange = button.dataset.range;
      syncTimeframeButtons();
      renderDashboard();
    });
  });

  elements.csvFile.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseCsv(text)
        .map(normalizeRow)
        .filter(Boolean);

      if (!parsed.length) {
        throw new Error("No usable rows found in the CSV.");
      }

      rawRows = parsed;
      sourceLabel = `Uploaded historical CSV: ${file.name}`;
      buybackTrackerLabel = "CSV-native bought_back_pump or buybacks_native columns override estimates";
      await loadHistoricalPricesIfNeeded();
      renderDashboard();
    } catch (error) {
      window.alert(`CSV import failed: ${error.message}`);
    }
  });
}

function getConfig() {
  return {
    supplyMode: elements.supplyMode.value,
    currentPrice: Number(elements.currentPrice.value) || DEFAULTS.currentPrice,
    circulatingSupply: Number(elements.circulatingSupply.value) || DEFAULTS.circulatingSupply,
    totalSupply: Number(elements.totalSupply.value) || DEFAULTS.totalSupply,
    buybackShare: Number(elements.buybackShare.value) || DEFAULTS.buybackShare,
  };
}

function renderDashboard() {
  const config = getConfig();
  const series = computeSeries(rawRows, config);
  const current = series.at(-1);
  const visibleSeries = filterSeriesByRange(series, selectedRange);
  const visibleMean = average(visibleSeries.map((row) => row.swpe));

  if (!current) {
    return;
  }

  elements.currentSwpe.textContent = formatNumber(current.swpe, 2);
  elements.currentSwpeMeta.textContent = `${formatSupplyMode(config.supplyMode)} market cap = ${formatCompactCurrency(current.selectedMarketCap)}`;
  elements.currentMeanSwpe.textContent = formatNumber(visibleMean, 2);
  elements.meanSwpeMeta.textContent = `Flat ${selectedRange} average across ${visibleSeries.length} observations`;
  elements.currentRevenue.textContent = formatCompactCurrency(current.revenueEma30);
  elements.currentRevenueMeta.textContent = getRevenueMeta(current);
  elements.currentBoughtBack.textContent = formatCompactNumber(current.cumulativeBoughtBack);
  elements.currentBoughtBackMeta.textContent = getBoughtBackMeta(config, current);
  elements.sourceLabel.textContent = sourceLabel;
  elements.marketSnapshotLabel.textContent = marketSnapshotLabel;
  elements.buybackTrackerLabel.textContent = buybackTrackerLabel;
  elements.supplyBasisLabel.textContent = getSupplyModeDescription(config.supplyMode, current);
  elements.rowCount.textContent = String(series.length);
  elements.marketCapReference.textContent = formatCompactCurrency(config.currentPrice * config.circulatingSupply);
  elements.fdvReference.textContent = formatCompactCurrency(config.currentPrice * config.totalSupply);

  renderDualAxisChart(elements.combinedChart, {
    data: visibleSeries,
    swpeValue: current.swpe,
    meanValue: visibleMean,
    revenueValue: current.revenueEma30,
  });

  renderPriceChart(elements.priceChart, {
    data: visibleSeries,
    priceValue: current.price,
  });
}

function computeSeries(rows, config) {
  const sorted = [...rows].sort((a, b) => a.date - b.date);
  const alpha = 2 / (EMA_PERIOD + 1);
  let prevEma = null;
  let cumulativeBoughtBack = 0;

  const computed = sorted.map((row, index) => {
    const isLast = index === sorted.length - 1;
    const historicalPrice = finiteOr(row.price, getHistoricalPriceForDate(row.date));
    const historicalCirculating = finiteOr(row.circulating_supply_native, getHistoricalCirculatingForDate(row.date));

    if (!isLast && (!Number.isFinite(historicalPrice) || !Number.isFinite(historicalCirculating))) {
      return null;
    }

    const price = isLast ? config.currentPrice : historicalPrice;
    const circulatingSupply = isLast ? config.circulatingSupply : historicalCirculating;
    const buybackRevenue = resolveBuybackRevenue(row, config);

    if (Number.isFinite(buybackRevenue)) {
      prevEma = prevEma === null
        ? buybackRevenue
        : (buybackRevenue * alpha) + (prevEma * (1 - alpha));
    } else if (prevEma === null) {
      prevEma = 0;
    }

    const boughtBackToday = resolveBoughtBackTokens(row, buybackRevenue, price);
    cumulativeBoughtBack += Number.isFinite(boughtBackToday) ? boughtBackToday : 0;

    const netBoughtBackSupply = Math.max(circulatingSupply - cumulativeBoughtBack, 0);
    const selectedSupply = selectSupply(config.supplyMode, {
      circulatingSupply,
      netBoughtBackSupply,
    });
    const selectedMarketCap = selectedSupply * price;
    const annualizedRevenue = prevEma * 365;
    const swpe = annualizedRevenue > 0 ? selectedMarketCap / annualizedRevenue : 0;

    return {
      ...row,
      date: row.date,
      price,
      circulatingSupply,
      buybackRevenue,
      boughtBackToday,
      cumulativeBoughtBack,
      netBoughtBackSupply,
      revenueEma30: prevEma,
      annualizedRevenue,
      selectedSupply,
      selectedMarketCap,
      swpe,
    };
  }).filter(Boolean);

  const meanSwpe = average(computed.map((row) => row.swpe));
  return computed.map((row) => ({
    ...row,
    meanSwpe,
  }));
}

function resolveBuybackRevenue(row, config) {
  return (
    finiteOr(row.buybacks, null) ??
    finiteOr(row.buyback_fee_allocation, null) ??
    finiteOr(row.revenue, null) ??
    (Number.isFinite(row.fees) ? row.fees * config.buybackShare : null)
  );
}

function resolveBoughtBackTokens(row, buybackRevenue, price) {
  if (Number.isFinite(row.bought_back_pump)) {
    return row.bought_back_pump;
  }

  if (Number.isFinite(row.buybacks_native)) {
    return row.buybacks_native;
  }

  return Number.isFinite(buybackRevenue) && Number.isFinite(price) && price > 0
    ? buybackRevenue / price
    : 0;
}

function selectSupply(mode, supply) {
  if (mode === "circulating") {
    return supply.circulatingSupply;
  }

  return supply.netBoughtBackSupply;
}

function renderDualAxisChart(container, options) {
  const data = options.data.filter((row) =>
    Number.isFinite(row.swpe) &&
    Number.isFinite(row.meanSwpe) &&
    Number.isFinite(row.revenueEma30)
  );
  if (!data.length) {
    container.innerHTML = "";
    return;
  }
  const width = container.clientWidth || 1000;
  const height = container.clientHeight || 360;
  const padding = { top: 56, right: 72, bottom: 42, left: 72 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const tickCount = 5;

  const swpeValues = data.flatMap((row) => [row.swpe, options.meanValue]);
  const revenueValues = data.map((row) => row.revenueEma30);
  const { min: swpeMin, max: swpeMax } = computeBounds(swpeValues, { floorAtZero: true, lowerPadRatio: 0.04, upperPadRatio: 0.06 });
  const { min: revenueMin, max: revenueMax } = computeBounds(revenueValues, { floorAtZero: true, lowerPadRatio: 0.04, upperPadRatio: 0.06 });
  const leftRange = Math.max(swpeMax - swpeMin, Number.EPSILON);
  const rightRange = Math.max(revenueMax - revenueMin, Number.EPSILON);

  const xPoints = data.map((row, index) => {
    const x = padding.left + (index / Math.max(data.length - 1, 1)) * innerWidth;
    return { x, row };
  });

  const toLeftY = (value) => padding.top + ((swpeMax - value) / leftRange) * innerHeight;
  const toRightY = (value) => padding.top + ((revenueMax - value) / rightRange) * innerHeight;

  const buildPolylinePoints = (key, yScale) => xPoints
    .map((point) => `${point.x.toFixed(2)},${yScale(point.row[key]).toFixed(2)}`)
    .join(" ");

  const swpePolyline = buildPolylinePoints("swpe", toLeftY);
  const revenuePolyline = buildPolylinePoints("revenueEma30", toRightY);
  const meanLineY = toLeftY(options.meanValue ?? 0);

  const leftTicks = Array.from({ length: tickCount }, (_, index) => {
    const ratio = index / (tickCount - 1);
    const value = swpeMax - ((swpeMax - swpeMin) * ratio);
    const y = padding.top + innerHeight * ratio;
    return { value, y };
  });

  const rightTicks = Array.from({ length: tickCount }, (_, index) => {
    const ratio = index / (tickCount - 1);
    const value = revenueMax - ((revenueMax - revenueMin) * ratio);
    const y = padding.top + innerHeight * ratio;
    return { value, y };
  });

  const labelCount = Math.min(6, data.length);
  const xLabels = Array.from({ length: labelCount }, (_, index) => {
    const pointIndex = Math.round((index / Math.max(labelCount - 1, 1)) * (data.length - 1));
    const row = data[pointIndex];
    const x = padding.left + (pointIndex / Math.max(data.length - 1, 1)) * innerWidth;
    return {
      x,
      label: formatDateLabel(row.date),
    };
  });

  container.innerHTML = `
    <div class="chart-legend">
      <span class="legend-pill"><span class="legend-line" style="background:#ff66c4"></span>SWPE ratio</span>
      <span class="legend-pill"><span class="legend-line dashed" style="color:#f4c96c"></span>mean swpe</span>
      <span class="legend-pill"><span class="legend-line" style="background:#67e8f9"></span>Buyback revenue - 30d EMA</span>
    </div>
    <div class="chart-badge">
      <span>SWPE ${formatNumber(options.swpeValue, 2)} | mean ${formatNumber(options.meanValue, 2)} | revenue ${formatCompactCurrency(options.revenueValue)}</span>
    </div>
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-label="SWPE and buyback revenue chart">
      ${leftTicks.map((tick) => `
        <line x1="${padding.left}" y1="${tick.y}" x2="${width - padding.right}" y2="${tick.y}" stroke="rgba(255,255,255,0.08)" stroke-dasharray="4 8" />
        <text x="${padding.left - 12}" y="${tick.y + 4}" text-anchor="end" class="tick-label">${escapeHtml(formatNumber(tick.value, 2))}</text>
      `).join("")}

      ${rightTicks.map((tick) => `
        <text x="${width - padding.right + 12}" y="${tick.y + 4}" text-anchor="start" class="tick-label">${escapeHtml(formatCompactCurrency(tick.value))}</text>
      `).join("")}

      ${xLabels.map((tick) => `
        <text x="${tick.x}" y="${height - 16}" text-anchor="middle" class="tick-label">${tick.label}</text>
      `).join("")}

      <text x="${padding.left}" y="24" text-anchor="start" class="axis-label">SWPE Ratio</text>
      <text x="${width - padding.right}" y="24" text-anchor="end" class="axis-label">Buyback Revenue - 30d EMA</text>

      <polyline class="series-line" points="${swpePolyline}" stroke="#ff66c4" stroke-width="2.1" fill="none" stroke-linejoin="round" stroke-linecap="round"></polyline>
      <line x1="${padding.left}" y1="${meanLineY}" x2="${width - padding.right}" y2="${meanLineY}" stroke="#f4c96c" stroke-width="2.2" stroke-dasharray="10 9"></line>
      <polyline class="series-line" points="${revenuePolyline}" stroke="#67e8f9" stroke-width="2.1" fill="none" stroke-linejoin="round" stroke-linecap="round"></polyline>

      ${xPoints.map((point) => `
        <circle cx="${point.x}" cy="${toLeftY(point.row.swpe)}" r="1.15" fill="#ff66c4" opacity="0.86"></circle>
        <circle cx="${point.x}" cy="${toRightY(point.row.revenueEma30)}" r="1.15" fill="#67e8f9" opacity="0.86"></circle>
      `).join("")}

      <line id="hoverXGuide" class="hover-line" x1="${padding.left}" y1="${padding.top}" x2="${padding.left}" y2="${height - padding.bottom}" visibility="hidden"></line>
      <circle id="hoverSwpeDot" class="hover-dot" cx="${padding.left}" cy="${padding.top}" r="4.5" fill="#ff66c4" visibility="hidden"></circle>
      <circle id="hoverRevenueDot" class="hover-dot" cx="${padding.left}" cy="${padding.top}" r="4.5" fill="#67e8f9" visibility="hidden"></circle>

      <circle cx="${xPoints.at(-1)?.x ?? 0}" cy="${toLeftY(xPoints.at(-1)?.row.swpe ?? 0)}" r="5" fill="#ff66c4" stroke="#080c17" stroke-width="3"></circle>
      <circle cx="${xPoints.at(-1)?.x ?? 0}" cy="${toRightY(xPoints.at(-1)?.row.revenueEma30 ?? 0)}" r="5" fill="#67e8f9" stroke="#080c17" stroke-width="3"></circle>
      <rect id="hoverOverlay" x="${padding.left}" y="${padding.top}" width="${innerWidth}" height="${innerHeight}" fill="transparent"></rect>
    </svg>
    <div id="chartTooltip" class="chart-tooltip">
      <div class="tooltip-date"></div>
      <div class="tooltip-row"><span>SWPE</span><strong id="tooltipSwpe">-</strong></div>
      <div class="tooltip-row"><span>Mean</span><strong id="tooltipMean">-</strong></div>
      <div class="tooltip-row"><span>Revenue</span><strong id="tooltipRevenue">-</strong></div>
    </div>
  `;

  attachChartTooltip(container, {
    xPoints,
    data,
    toLeftY,
    toRightY,
    meanValue: options.meanValue,
  });
}

function renderPriceChart(container, options) {
  const data = options.data.filter((row) => Number.isFinite(row.price));
  const width = container.clientWidth || 1000;
  const height = container.clientHeight || 320;
  const padding = { top: 56, right: 28, bottom: 42, left: 72 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const tickCount = 5;

  if (!data.length) {
    container.innerHTML = "";
    return;
  }

  const priceValues = data.map((row) => row.price);
  const { min: priceMin, max: priceMax } = computeBounds(priceValues, {
    floorAtZero: false,
    lowerPadRatio: 0.015,
    upperPadRatio: 0.025,
    minSpanRatio: 0.04,
  });
  const priceRange = Math.max(priceMax - priceMin, Number.EPSILON);
  const priceDigits = getPriceAxisDigits(priceMin, priceMax);

  const xPoints = data.map((row, index) => {
    const x = padding.left + (index / Math.max(data.length - 1, 1)) * innerWidth;
    return { x, row };
  });

  const toY = (value) => padding.top + ((priceMax - value) / priceRange) * innerHeight;
  const pricePolyline = xPoints
    .map((point) => `${point.x.toFixed(2)},${toY(point.row.price).toFixed(2)}`)
    .join(" ");

  const leftTicks = Array.from({ length: tickCount }, (_, index) => {
    const ratio = index / (tickCount - 1);
    const value = priceMax - ((priceMax - priceMin) * ratio);
    const y = padding.top + innerHeight * ratio;
    return { value, y };
  });

  const labelCount = Math.min(6, data.length);
  const xLabels = Array.from({ length: labelCount }, (_, index) => {
    const pointIndex = Math.round((index / Math.max(labelCount - 1, 1)) * (data.length - 1));
    const row = data[pointIndex];
    const x = padding.left + (pointIndex / Math.max(data.length - 1, 1)) * innerWidth;
    return {
      x,
      label: formatDateLabel(row.date),
    };
  });

  container.innerHTML = `
    <div class="chart-legend">
      <span class="legend-pill"><span class="legend-line" style="background:#67e8f9"></span>PUMP price</span>
    </div>
    <div class="chart-badge">
      <span>Price ${formatCurrency(options.priceValue, priceDigits)}</span>
    </div>
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-label="PUMP price chart">
      ${leftTicks.map((tick) => `
        <line x1="${padding.left}" y1="${tick.y}" x2="${width - padding.right}" y2="${tick.y}" stroke="rgba(255,255,255,0.08)" stroke-dasharray="4 8" />
        <text x="${padding.left - 12}" y="${tick.y + 4}" text-anchor="end" class="tick-label">${escapeHtml(formatCurrency(tick.value, priceDigits))}</text>
      `).join("")}

      ${xLabels.map((tick) => `
        <text x="${tick.x}" y="${height - 16}" text-anchor="middle" class="tick-label">${tick.label}</text>
      `).join("")}

      <text x="${padding.left}" y="24" text-anchor="start" class="axis-label">PUMP Price</text>

      <polyline class="series-line" points="${pricePolyline}" stroke="#67e8f9" stroke-width="2.1" fill="none" stroke-linejoin="round" stroke-linecap="round"></polyline>

      ${xPoints.map((point) => `
        <circle cx="${point.x}" cy="${toY(point.row.price)}" r="1.15" fill="#67e8f9" opacity="0.86"></circle>
      `).join("")}

      <line id="priceHoverXGuide" class="hover-line" x1="${padding.left}" y1="${padding.top}" x2="${padding.left}" y2="${height - padding.bottom}" visibility="hidden"></line>
      <circle id="priceHoverDot" class="hover-dot" cx="${padding.left}" cy="${padding.top}" r="4.5" fill="#67e8f9" visibility="hidden"></circle>

      <circle cx="${xPoints.at(-1)?.x ?? 0}" cy="${toY(xPoints.at(-1)?.row.price ?? 0)}" r="5" fill="#67e8f9" stroke="#080c17" stroke-width="3"></circle>
      <rect id="priceHoverOverlay" x="${padding.left}" y="${padding.top}" width="${innerWidth}" height="${innerHeight}" fill="transparent"></rect>
    </svg>
    <div id="priceChartTooltip" class="chart-tooltip">
      <div class="tooltip-date"></div>
      <div class="tooltip-row"><span>Price</span><strong id="tooltipPrice">-</strong></div>
    </div>
  `;

  attachPriceChartTooltip(container, {
    data,
    xPoints,
    toY,
  });
}

function buildDemoRows() {
  const today = new Date();
  const endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const startDate = new Date(endDate.getTime() - (364 * DAY_MS));
  const start = startDate.getTime();
  const end = endDate.getTime();
  const rows = [];
  let revenueState = 1250000;
  let priceState = 0.0024;
  let supplyState = 350000000000;

  for (let time = start, index = 0; time <= end; time += DAY_MS, index += 1) {
    const phase = index / 13.2;
    const priceShock = (hashNoise(index, 1) - 0.5) * 0.00045;
    const revenueShock = (hashNoise(index, 3) - 0.5) * 260000;
    const eventSpike = hashNoise(index, 7) > 0.86 ? (hashNoise(index, 8) - 0.4) * 820000 : 0;
    const eventDrop = hashNoise(index, 11) > 0.9 ? -1 * (hashNoise(index, 12) * 430000) : 0;

    priceState = Math.max(
      0.0009,
      priceState
        + 0.000004
        + (Math.sin(phase * 0.72) * 0.00011)
        + priceShock
    );

    revenueState = Math.max(
      220000,
      revenueState
        + 2100
        + (Math.sin(phase * 0.44 + 0.7) * 68000)
        + revenueShock
        + eventSpike
        + eventDrop
    );

    supplyState = Math.min(
      590000000000,
      supplyState + 720000000 + Math.round((hashNoise(index, 5) - 0.5) * 1600000000)
    );

    const price = round(priceState, 6);
    const revenue = round(revenueState, 2);
    const boughtBackToday = Math.max(0, round(revenue / Math.max(price, 0.000001), 0));

    rows.push({
      date: new Date(time),
      price,
      revenue,
      circulating_supply_native: round(supplyState, 0),
      bought_back_pump: boughtBackToday,
      buyback_fee_allocation: revenue,
    });
  }

  return rows;
}

function createLiveSnapshot() {
  return {
    revenueAsOf: null,
    buybackTrackingMode: "Primary source: fees.pump.fun. In-app fallback: DefiLlama revenue / CoinGecko price",
  };
}

function parseCsv(text) {
  const rows = [];
  let value = "";
  let row = [];
  let insideQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (char === "\"") {
      if (insideQuotes && next === "\"") {
        value += "\"";
        index += 1;
      } else {
        insideQuotes = !insideQuotes;
      }
      continue;
    }

    if (char === "," && !insideQuotes) {
      row.push(value);
      value = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !insideQuotes) {
      if (char === "\r" && next === "\n") {
        index += 1;
      }
      row.push(value);
      value = "";
      if (row.some((cell) => cell.trim() !== "")) {
        rows.push(row);
      }
      row = [];
      continue;
    }

    value += char;
  }

  if (value.length || row.length) {
    row.push(value);
    if (row.some((cell) => cell.trim() !== "")) {
      rows.push(row);
    }
  }

  const [headerRow, ...dataRows] = rows;
  if (!headerRow) {
    return [];
  }

  const headers = headerRow.map((header) => slugifyHeader(header));

  return dataRows.map((dataRow) => {
    const result = {};
    headers.forEach((header, index) => {
      result[header] = dataRow[index] ?? "";
    });
    return result;
  });
}

function normalizeRow(row) {
  const dateValue = row.date || row.block_date || row.day || row.timestamp;
  const date = parseDate(dateValue);
  if (!date) {
    return null;
  }

  return {
    date,
    price: parseMaybeNumber(row.price),
    buybacks: parseMaybeNumber(row.buybacks),
    revenue: parseMaybeNumber(row.revenue),
    fees: parseMaybeNumber(row.fees),
    buyback_fee_allocation: parseMaybeNumber(row.buyback_fee_allocation),
    circulating_supply_native: parseMaybeNumber(row.circulating_supply_native || row.circulating_supply),
    bought_back_pump: parseMaybeNumber(row.bought_back_pump || row.boughtbackpump || row.cumulative_bought_back_pump_daily),
    buybacks_native: parseMaybeNumber(row.buybacks_native || row.buyback_tokens || row.bought_back_tokens),
  };
}

function parseMaybeNumber(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const cleaned = String(value).replace(/[$,%\s]/g, "").replace(/,/g, "");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseDate(value) {
  if (!value) {
    return null;
  }

  const direct = new Date(value);
  if (!Number.isNaN(direct.getTime())) {
    return direct;
  }

  const slashMatch = String(value).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!slashMatch) {
    return null;
  }

  const [, month, day, year] = slashMatch;
  const parsed = new Date(`${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function average(values) {
  if (!values.length) {
    return 0;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

async function loadLocalHistoryIfAvailable() {
  try {
    const response = await fetch(`./data/pump-history.csv?ts=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) {
      return false;
    }

    const text = await response.text();
    const parsed = parseCsv(text)
      .map(normalizeRow)
      .filter(Boolean);

    if (parsed.length) {
      rawRows = parsed;
      sourceLabel = "Local history file: data/pump-history.csv";
      buybackTrackerLabel = "Primary source: fees.pump.fun. CSV bought_back_pump or buybacks_native overrides estimates";
      return true;
    }
  } catch (_error) {
    // Local history file is optional.
  }

  return false;
}

async function loadFreeData({ replaceSeries, silent }) {
  const results = await Promise.allSettled([
    fetchDefiLlamaRevenueSeries(),
    fetchCoinGeckoJson(COINGECKO_COIN_PATH, elements.coingeckoApiKey.value.trim()),
    fetchCoinGeckoJson(COINGECKO_MARKET_CHART_PATH, elements.coingeckoApiKey.value.trim()),
  ]);

  const [revenueResult, marketResult, chartResult] = results;

  if (marketResult.status === "fulfilled") {
    applyCoinGeckoMarketSnapshot(marketResult.value);
  } else if (!silent) {
    window.alert(`CoinGecko market refresh failed: ${marketResult.reason?.message || "Unknown error"}`);
  }

  if (chartResult.status === "fulfilled") {
    applyHistoricalMarketChart(chartResult.value);
  }

  if (replaceSeries && revenueResult.status === "fulfilled") {
    rawRows = buildRowsFromRevenueSeries(revenueResult.value);
    sourceLabel = `DefiLlama daily holders revenue + CoinGecko prices (${formatDateLong(revenueResult.value.at(-1)?.date || new Date())} last completed revenue point)`;
    buybackTrackerLabel = "Primary source: fees.pump.fun. In-app estimate starts only when PUMP market history begins";
  } else if (replaceSeries && !silent && revenueResult.status === "rejected") {
    window.alert(`DefiLlama revenue refresh failed: ${revenueResult.reason?.message || "Unknown error"}`);
  }

  if (marketResult.status === "fulfilled" || revenueResult.status === "fulfilled") {
    const snapshotParts = ["Live free-source snapshot"];
    if (marketResult.status === "fulfilled") {
      snapshotParts.push(formatDateLong(new Date()));
    }
    if (revenueResult.status === "fulfilled") {
      snapshotParts.push("DefiLlama holders revenue");
    }
    if (marketResult.status === "fulfilled") {
      snapshotParts.push("CoinGecko price + supply");
    }
    marketSnapshotLabel = snapshotParts.join(" | ");
  }

  return results.some((result) => result.status === "fulfilled");
}

async function loadHistoricalPricesIfNeeded() {
  const needsMarketChart = rawRows.some((row) =>
    !Number.isFinite(row.price) || !Number.isFinite(row.circulating_supply_native)
  );

  if (!needsMarketChart) {
    historicalPriceMap = new Map();
    historicalCirculatingMap = new Map();
    return;
  }

  try {
    const payload = await fetchCoinGeckoJson(COINGECKO_MARKET_CHART_PATH, elements.coingeckoApiKey.value.trim());
    applyHistoricalMarketChart(payload);
  } catch (_error) {
    historicalPriceMap = new Map();
    historicalCirculatingMap = new Map();
  }
}

async function fetchCoinGeckoJson(path, apiKey) {
  try {
    const proxyUrl = new URL(COINGECKO_PROXY_URL, window.location.origin);
    proxyUrl.searchParams.set("path", path);
    proxyUrl.searchParams.set("ts", String(Date.now()));
    const proxyResponse = await fetch(proxyUrl.toString(), { cache: "no-store" });
    if (proxyResponse.ok) {
      return await proxyResponse.json();
    }
  } catch (_error) {
    // Ignore proxy failures and try direct mode below.
  }

  const root = COINGECKO_DEMO_URL.replace("/coins/pump-fun", "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  const attempts = [
    {},
    ...(apiKey ? [{ "x-cg-demo-api-key": apiKey }] : []),
  ];

  for (const headers of attempts) {
    const response = await fetch(`${root}${normalizedPath}`, {
      headers,
      cache: "no-store",
    });

    if (response.ok) {
      return await response.json();
    }
  }

  throw new Error("No CoinGecko source available. Use the public endpoint, add a Demo API key, or deploy on Vercel with COINGECKO_DEMO_API_KEY.");
}

function formatCompactCurrency(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: value >= 1000000 ? 2 : 0,
    notation: value >= 1000000 ? "compact" : "standard",
  }).format(value);
}

function formatNumber(value, digits = 2) {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

function formatDateLabel(date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "2-digit",
  }).format(date);
}

function formatDateLong(date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function formatHoverDate(date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function filterSeriesByRange(series, rangeKey) {
  const days = RANGE_DAYS[rangeKey];
  if (!days || series.length <= 1) {
    return series;
  }

  const lastDate = series.at(-1)?.date?.getTime();
  if (!lastDate) {
    return series;
  }

  const threshold = lastDate - ((days - 1) * DAY_MS);
  const filtered = series.filter((row) => row.date.getTime() >= threshold);
  return filtered.length ? filtered : series;
}

function syncTimeframeButtons() {
  elements.timeframeRow.querySelectorAll("[data-range]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.range === selectedRange);
  });
}

function attachChartTooltip(container, context) {
  const overlay = container.querySelector("#hoverOverlay");
  const xGuide = container.querySelector("#hoverXGuide");
  const swpeDot = container.querySelector("#hoverSwpeDot");
  const revenueDot = container.querySelector("#hoverRevenueDot");
  const tooltip = container.querySelector("#chartTooltip");
  const tooltipDate = tooltip?.querySelector(".tooltip-date");
  const tooltipSwpe = container.querySelector("#tooltipSwpe");
  const tooltipMean = container.querySelector("#tooltipMean");
  const tooltipRevenue = container.querySelector("#tooltipRevenue");

  if (!overlay || !tooltip || !tooltipDate || !tooltipSwpe || !tooltipMean || !tooltipRevenue) {
    return;
  }

  const hide = () => {
    tooltip.classList.remove("is-visible");
    xGuide?.setAttribute("visibility", "hidden");
    swpeDot?.setAttribute("visibility", "hidden");
    revenueDot?.setAttribute("visibility", "hidden");
  };

  const showAtIndex = (index) => {
    const point = context.xPoints[index];
    if (!point) {
      hide();
      return;
    }

    const x = point.x;
    const swpeY = context.toLeftY(point.row.swpe);
    const revenueY = context.toRightY(point.row.revenueEma30);

    xGuide?.setAttribute("x1", String(x));
    xGuide?.setAttribute("x2", String(x));
    xGuide?.setAttribute("visibility", "visible");

    swpeDot?.setAttribute("cx", String(x));
    swpeDot?.setAttribute("cy", String(swpeY));
    swpeDot?.setAttribute("visibility", "visible");

    revenueDot?.setAttribute("cx", String(x));
    revenueDot?.setAttribute("cy", String(revenueY));
    revenueDot?.setAttribute("visibility", "visible");

    tooltipDate.textContent = formatHoverDate(point.row.date);
    tooltipSwpe.textContent = formatNumber(point.row.swpe, 2);
    tooltipMean.textContent = formatNumber(context.meanValue, 2);
    tooltipRevenue.textContent = formatCompactCurrency(point.row.revenueEma30);

    tooltip.classList.add("is-visible");
    positionTooltip(container, tooltip, x, Math.min(swpeY, revenueY) - 6);
  };

  overlay.addEventListener("mousemove", (event) => {
    const rect = overlay.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, localX / rect.width));
    const index = Math.round(ratio * Math.max(context.data.length - 1, 0));
    showAtIndex(index);
  });

  overlay.addEventListener("mouseleave", hide);
  overlay.addEventListener("touchstart", (event) => {
    const touch = event.touches[0];
    if (!touch) {
      return;
    }
    const rect = overlay.getBoundingClientRect();
    const localX = touch.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, localX / rect.width));
    const index = Math.round(ratio * Math.max(context.data.length - 1, 0));
    showAtIndex(index);
  }, { passive: true });
  overlay.addEventListener("touchend", hide);
}

function attachPriceChartTooltip(container, context) {
  const overlay = container.querySelector("#priceHoverOverlay");
  const xGuide = container.querySelector("#priceHoverXGuide");
  const priceDot = container.querySelector("#priceHoverDot");
  const tooltip = container.querySelector("#priceChartTooltip");
  const tooltipDate = tooltip?.querySelector(".tooltip-date");
  const tooltipPrice = container.querySelector("#tooltipPrice");

  if (!overlay || !tooltip || !tooltipDate || !tooltipPrice) {
    return;
  }

  const hide = () => {
    tooltip.classList.remove("is-visible");
    xGuide?.setAttribute("visibility", "hidden");
    priceDot?.setAttribute("visibility", "hidden");
  };

  const showAtIndex = (index) => {
    const point = context.xPoints[index];
    if (!point) {
      hide();
      return;
    }

    const x = point.x;
    const y = context.toY(point.row.price);

    xGuide?.setAttribute("x1", String(x));
    xGuide?.setAttribute("x2", String(x));
    xGuide?.setAttribute("visibility", "visible");

    priceDot?.setAttribute("cx", String(x));
    priceDot?.setAttribute("cy", String(y));
    priceDot?.setAttribute("visibility", "visible");

    tooltipDate.textContent = formatHoverDate(point.row.date);
    tooltipPrice.textContent = formatCurrency(point.row.price, getPriceAxisDigits(point.row.price, point.row.price));

    tooltip.classList.add("is-visible");
    positionTooltip(container, tooltip, x, y - 6);
  };

  overlay.addEventListener("mousemove", (event) => {
    const rect = overlay.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, localX / rect.width));
    const index = Math.round(ratio * Math.max(context.data.length - 1, 0));
    showAtIndex(index);
  });

  overlay.addEventListener("mouseleave", hide);
  overlay.addEventListener("touchstart", (event) => {
    const touch = event.touches[0];
    if (!touch) {
      return;
    }
    const rect = overlay.getBoundingClientRect();
    const localX = touch.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, localX / rect.width));
    const index = Math.round(ratio * Math.max(context.data.length - 1, 0));
    showAtIndex(index);
  }, { passive: true });
  overlay.addEventListener("touchend", hide);
}

function positionTooltip(container, tooltip, desiredLeft, desiredTop) {
  const tooltipWidth = tooltip.offsetWidth || 188;
  const tooltipHeight = tooltip.offsetHeight || 96;
  const halfWidth = tooltipWidth / 2;
  const clampedLeft = Math.max(halfWidth + 12, Math.min(container.clientWidth - halfWidth - 12, desiredLeft));
  const clampedTop = Math.max(tooltipHeight + 20, Math.min(container.clientHeight - 12, desiredTop));

  tooltip.style.left = `${clampedLeft}px`;
  tooltip.style.top = `${clampedTop}px`;
}

function formatSupplyMode(mode) {
  if (mode === "circulating") {
    return "Circulating";
  }
  return "Net After Bought-Back PUMP";
}

function getSupplyModeDescription(mode, current) {
  if (mode === "circulating") {
    return `${formatCompactNumber(current.circulatingSupply)} PUMP x ${formatCurrency(current.price, 6)}`;
  }

  return `${formatCompactNumber(current.netBoughtBackSupply)} PUMP after subtracting ${formatCompactNumber(current.cumulativeBoughtBack)} cumulative bought-back PUMP`;
}

function getBoughtBackMeta(config, current) {
  if (Number.isFinite(current.boughtBackToday) && current.boughtBackToday > 0) {
    return `${formatSupplyMode(config.supplyMode)} uses ${formatCompactNumber(current.cumulativeBoughtBack)} cumulative bought-back PUMP; latest day added ${formatCompactNumber(current.boughtBackToday)}`;
  }

  return "Bought-back PUMP falls back to official dashboard or Dune/onchain estimates when exact token counts are unavailable";
}

function formatCompactNumber(value) {
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 2,
    notation: "compact",
  }).format(value);
}

function formatCurrency(value, maxDigits = 2) {
  const minDigits = value < 1 ? Math.min(maxDigits, 4) : 2;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: minDigits,
    maximumFractionDigits: maxDigits,
  }).format(value);
}

function getPriceAxisDigits(minValue, maxValue) {
  const magnitude = Math.max(Math.abs(minValue || 0), Math.abs(maxValue || 0));
  if (magnitude < 0.001) {
    return 8;
  }
  if (magnitude < 0.01) {
    return 6;
  }
  if (magnitude < 0.1) {
    return 5;
  }
  return 4;
}

function computeBounds(values, options = {}) {
  const {
    floorAtZero = false,
    lowerPadRatio = 0.04,
    upperPadRatio = 0.06,
    minSpanRatio = 0.08,
  } = options;
  const finiteValues = values.filter((value) => Number.isFinite(value));

  if (!finiteValues.length) {
    return { min: 0, max: 1 };
  }

  const rawMin = Math.min(...finiteValues);
  const rawMax = Math.max(...finiteValues);
  const baseMagnitude = Math.max(Math.abs(rawMin), Math.abs(rawMax), 1);
  const rawSpan = rawMax - rawMin;
  const span = rawSpan > 0 ? rawSpan : baseMagnitude * minSpanRatio;
  const paddedMin = rawMin - (span * lowerPadRatio);
  const paddedMax = rawMax + (span * upperPadRatio);

  return {
    min: floorAtZero ? Math.max(0, paddedMin) : paddedMin,
    max: paddedMax <= paddedMin ? paddedMin + (baseMagnitude * minSpanRatio) : paddedMax,
  };
}

function slugifyHeader(value) {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^\w]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;");
}

function round(value, digits) {
  return Number(value.toFixed(digits));
}

function hashNoise(index, seed) {
  const raw = Math.sin((index + 1) * (seed * 12.9898 + 78.233)) * 43758.5453;
  return raw - Math.floor(raw);
}

function debounce(callback, waitMs) {
  let timeoutId = null;

  return (...args) => {
    window.clearTimeout(timeoutId);
    timeoutId = window.setTimeout(() => {
      callback(...args);
    }, waitMs);
  };
}

function persistSettings() {
  const payload = {
    supplyMode: elements.supplyMode.value,
    currentPrice: elements.currentPrice.value,
    circulatingSupply: elements.circulatingSupply.value,
    totalSupply: elements.totalSupply.value,
    buybackShare: elements.buybackShare.value,
    coingeckoApiKey: elements.coingeckoApiKey.value,
    autoRefreshMode: elements.autoRefreshMode.value,
  };

  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(payload));
}

function readSavedSettings() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "{}");
  } catch (_error) {
    return {};
  }
}

function getHistoricalPriceForDate(date) {
  return historicalPriceMap.get(toDateKey(date)) ?? null;
}

function getHistoricalCirculatingForDate(date) {
  return historicalCirculatingMap.get(toDateKey(date)) ?? null;
}

function toDateKey(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
    .toISOString()
    .slice(0, 10);
}

async function fetchDefiLlamaRevenueSeries() {
  const payload = await fetchProxyFirstJson({
    proxyPath: `${DEFILLAMA_PROXY_URL}?path=${encodeURIComponent("/summary/fees/pump.fun?dataType=dailyHoldersRevenue")}`,
    fallbackUrl: DEFILLAMA_HOLDERS_REVENUE_URL,
  });
  const points = Array.isArray(payload.totalDataChart) ? payload.totalDataChart : [];
  return points
    .map(([timestamp, revenue]) => ({
      date: new Date(Number(timestamp) * 1000),
      revenue: Number(revenue),
    }))
    .filter((row) => !Number.isNaN(row.date.getTime()) && Number.isFinite(row.revenue));
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    cache: "no-store",
    ...options,
  });

  if (!response.ok) {
    throw new Error(`${url} returned ${response.status}`);
  }

  return await response.json();
}

async function fetchProxyFirstJson({ proxyPath, fallbackUrl, options = {} }) {
  const proxyResponse = await tryFetchJson(proxyPath, options);
  if (proxyResponse.ok) {
    return proxyResponse.data;
  }

  return await fetchJson(fallbackUrl, options);
}

async function tryFetchJson(url, options = {}) {
  try {
    const response = await fetch(url, {
      cache: "no-store",
      ...options,
    });

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        data: null,
      };
    }

    return {
      ok: true,
      status: response.status,
      data: await response.json(),
    };
  } catch (_error) {
    return {
      ok: false,
      status: 0,
      data: null,
    };
  }
}

function applyCoinGeckoMarketSnapshot(payload) {
  const marketData = payload.market_data || {};
  const currentPrice = marketData.current_price?.usd;
  const circulatingSupply = marketData.circulating_supply;
  const totalSupply = marketData.total_supply || marketData.max_supply;

  if (Number.isFinite(currentPrice)) {
    elements.currentPrice.value = Number(currentPrice).toFixed(6);
  }

  if (Number.isFinite(circulatingSupply)) {
    elements.circulatingSupply.value = Math.round(circulatingSupply);
  }

  if (Number.isFinite(totalSupply)) {
    elements.totalSupply.value = Math.round(totalSupply);
  }
}

function applyHistoricalMarketChart(payload) {
  const prices = Array.isArray(payload.prices) ? payload.prices : [];
  const marketCaps = Array.isArray(payload.market_caps) ? payload.market_caps : [];

  historicalPriceMap = new Map(
    prices
      .map(([timestamp, price]) => [toDateKey(new Date(timestamp)), Number(price)])
      .filter(([, price]) => Number.isFinite(price))
  );

  historicalCirculatingMap = new Map(
    marketCaps
      .map(([timestamp, marketCap]) => {
        const dateKey = toDateKey(new Date(timestamp));
        const price = historicalPriceMap.get(dateKey);
        const circulating = Number.isFinite(price) && price > 0
          ? Number(marketCap) / price
          : null;
        return [dateKey, circulating];
      })
      .filter(([, circulating]) => Number.isFinite(circulating))
  );
}

function buildRowsFromRevenueSeries(series) {
  const rows = series.map((row) => ({
    date: row.date,
    revenue: row.revenue,
  }));
  const today = getUtcMidnight(new Date());
  const lastDateKey = toDateKey(rows.at(-1)?.date || today);
  let appendedCurrentCarryForward = false;

  if (lastDateKey !== toDateKey(today)) {
    rows.push({
      date: today,
    });
    appendedCurrentCarryForward = true;
  }

  liveSnapshot.revenueAsOf = appendedCurrentCarryForward
    ? rows.at(-2)?.date || rows.at(-1)?.date || null
    : rows.at(-1)?.date || null;
  return rows;
}

function getRevenueMeta(current) {
  if (liveSnapshot.revenueAsOf) {
    return `30d EMA of DefiLlama daily holders revenue through ${formatDateLong(liveSnapshot.revenueAsOf)} | annualized ${formatCompactCurrency(current.annualizedRevenue)}`;
  }

  return `Annualized buyback revenue: ${formatCompactCurrency(current.annualizedRevenue)}`;
}

function hasUploadedHistory() {
  return sourceLabel.startsWith("Uploaded") || sourceLabel.startsWith("Local history file");
}

function getUtcMidnight(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
