import { runSimulation, formatTime, formatPacePerKm } from './race-engine.js';
import { STRATEGY_META } from './strategy-engine.js';
import { renderPaceChart } from './charts.js';
import { getSavedSimulations, saveSimulation, deleteSimulation, clearAllSimulations } from '../storage.js';

const els = {
  raceName: document.getElementById('race-name'),
  distanceSelect: document.getElementById('distance-select'),
  customDistanceGroup: document.getElementById('custom-distance-group'),
  customDistance: document.getElementById('custom-distance'),
  targetMin: document.getElementById('target-min'),
  targetSec: document.getElementById('target-sec'),
  targetCs: document.getElementById('target-cs'),
  targetPacePreview: document.getElementById('target-pace-preview'),
  surfaceSelect: document.getElementById('surface-select'),
  splitGranularity: document.getElementById('split-granularity'),
  strategySelect: document.getElementById('strategy-select'),
  intensityGroup: document.getElementById('intensity-group'),
  strategyIntensity: document.getElementById('strategy-intensity'),
  rangeFill: document.getElementById('range-fill'),
  intensityVal: document.getElementById('intensity-val'),
  strategyDesc: document.getElementById('strategy-desc'),
  btnSaveSim: document.getElementById('btn-save-sim'),

  // KPI & Output
  kpiTotalTime: document.getElementById('kpi-total-time'),
  kpiAvgPace: document.getElementById('kpi-avg-pace'),
  kpiAvgSpeed: document.getElementById('kpi-avg-speed'),
  kpiHalfSplits: document.getElementById('kpi-half-splits'),
  chartStrategyPill: document.getElementById('chart-strategy-pill'),
  tableSummary: document.getElementById('table-summary'),
  splitsTableBody: document.querySelector('#splits-table tbody'),

  // Tabs, Toast & Saved
  navTabs: document.getElementById('nav-tabs'),
  navIndicator: document.getElementById('nav-indicator'),
  navBtns: document.querySelectorAll('.nav-btn'),
  savedCount: document.getElementById('saved-count'),
  tabBuilder: document.getElementById('tab-builder'),
  tabSaved: document.getElementById('tab-saved'),
  savedList: document.getElementById('saved-list'),
  btnClearAll: document.getElementById('btn-clear-all'),
  toastContainer: document.getElementById('toast-container'),
  scrollProgressBar: document.getElementById('scroll-progress-bar'),
  tiltCards: document.querySelectorAll('.tilt-card')
};

// Stato precedente per animazioni fluide di conteggio
const animatedState = {
  totalTimeSec: null,
  avgPaceSecPerKm: null,
  avgSpeedKmh: null
};

function showToast(message, icon = '⚡') {
  if (!els.toastContainer) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `<span>${icon}</span><span>${message}</span>`;
  els.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('toast-out');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
  }, 2400);
}

function animateNumericValue(el, fromVal, toVal, duration, formatter) {
  if (fromVal === null || !isFinite(fromVal) || Math.abs(toVal - fromVal) < 0.0001) {
    el.textContent = formatter(toVal);
    return toVal;
  }

  const start = performance.now();
  function step(now) {
    const elapsed = now - start;
    const t = Math.min(1, elapsed / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const current = fromVal + (toVal - fromVal) * eased;
    el.textContent = formatter(current);
    if (t < 1) {
      requestAnimationFrame(step);
    } else {
      el.textContent = formatter(toVal);
    }
  }
  requestAnimationFrame(step);
  return toVal;
}

function pulseElement(el, className, duration = 260) {
  if (!el) return;
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
  setTimeout(() => el.classList.remove(className), duration);
}

function updateRangeFill() {
  const min = parseFloat(els.strategyIntensity.min);
  const max = parseFloat(els.strategyIntensity.max);
  const val = parseFloat(els.strategyIntensity.value);
  const pct = ((val - min) / (max - min)) * 100;
  if (els.rangeFill) {
    els.rangeFill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  }
}

function updateNavIndicator() {
  const activeBtn = document.querySelector('.nav-btn.active');
  if (!activeBtn || !els.navIndicator) return;
  els.navIndicator.style.width = `${activeBtn.offsetWidth}px`;
  els.navIndicator.style.transform = `translateX(${activeBtn.offsetLeft - 5}px)`;
}

function updateSavedBadge(bump = false) {
  const count = getSavedSimulations().length;
  if (els.savedCount) {
    els.savedCount.textContent = String(count);
    if (bump) pulseElement(els.savedCount, 'bump', 320);
  }
}

function getDistanceMeters() {
  if (els.distanceSelect.value === 'custom') {
    return Math.max(100, parseInt(els.customDistance.value, 10) || 1000);
  }
  return parseInt(els.distanceSelect.value, 10);
}

function getTargetTimeSeconds() {
  const m = Math.max(0, parseInt(els.targetMin.value, 10) || 0);
  const s = Math.max(0, parseInt(els.targetSec.value, 10) || 0);
  const cs = Math.max(0, parseInt(els.targetCs.value, 10) || 0);
  const total = m * 60 + s + cs / 100;
  return total > 0 ? total : 60;
}

function getCurrentConfig() {
  return {
    name: els.raceName.value.trim() || 'Simulazione senza nome',
    distanceMeters: getDistanceMeters(),
    targetTimeSec: getTargetTimeSeconds(),
    surface: els.surfaceSelect.value,
    splitGranularity: parseInt(els.splitGranularity.value, 10),
    strategy: els.strategySelect.value,
    intensityPct: parseFloat(els.strategyIntensity.value)
  };
}

function updateUI() {
  const config = getCurrentConfig();
  const meta = STRATEGY_META[config.strategy];

  updateRangeFill();
  els.intensityVal.textContent = `${config.intensityPct}%`;
  pulseElement(els.intensityVal, 'pop', 220);

  els.strategyDesc.textContent = meta.description;
  els.intensityGroup.style.opacity = meta.hasIntensity ? '1' : '0.42';
  els.strategyIntensity.disabled = !meta.hasIntensity;

  const avgPaceSecKm = (config.targetTimeSec / config.distanceMeters) * 1000;
  const secPer100 = (config.targetTimeSec / config.distanceMeters) * 100;
  els.targetPacePreview.textContent = `Passo medio: ${formatPacePerKm(avgPaceSecKm)} · ${secPer100.toFixed(2)} s/100m`;

  const result = runSimulation(config);

  // Animazione fluida dei KPI numerici
  animatedState.totalTimeSec = animateNumericValue(
    els.kpiTotalTime,
    animatedState.totalTimeSec,
    result.summary.totalTimeSec,
    380,
    (v) => formatTime(v)
  );

  animatedState.avgPaceSecPerKm = animateNumericValue(
    els.kpiAvgPace,
    animatedState.avgPaceSecPerKm,
    result.summary.avgPaceSecPerKm,
    380,
    (v) => formatPacePerKm(v)
  );

  animatedState.avgSpeedKmh = animateNumericValue(
    els.kpiAvgSpeed,
    animatedState.avgSpeedKmh,
    result.summary.avgSpeedKmh,
    380,
    (v) => `${v.toFixed(2)} km/h`
  );

  els.kpiHalfSplits.textContent = `${result.summary.firstHalfFormatted} / ${result.summary.secondHalfFormatted}`;
  [els.kpiTotalTime, els.kpiAvgPace, els.kpiAvgSpeed, els.kpiHalfSplits].forEach(el => {
    pulseElement(el, 'kpi-flash', 280);
  });

  els.chartStrategyPill.textContent = meta.name;
  pulseElement(els.chartStrategyPill, 'pill-pop', 280);

  els.tableSummary.textContent = `${result.splits.length} segmenti · Split da ${config.splitGranularity}m`;

  renderSplitsTable(result.splits);
  renderPaceChart('paceChart', result.splits, result.summary.avgPaceSecPerKm);
}

function renderSplitsTable(splits) {
  els.splitsTableBody.innerHTML = splits.map((split, idx) => {
    const deltaSign = split.deltaSec > 0.005 ? '+' : '';
    const deltaClass = split.deltaSec < -0.01
      ? 'delta-fast'
      : split.deltaSec > 0.01
        ? 'delta-slow'
        : 'delta-neutral';

    const effortWidth = Math.min(100, Math.max(20, split.effortPct));

    return `
      <tr class="split-row" style="--row-i: ${idx};">
        <td><strong>${split.label}</strong></td>
        <td>${split.chunkDist} m</td>
        <td><strong>${formatTime(split.splitTime)}</strong></td>
        <td>${formatTime(split.cumulativeTime)}</td>
        <td>${split.paceFormatted}</td>
        <td>${split.speedKmh} km/h</td>
        <td class="${deltaClass}">${deltaSign}${split.deltaSec.toFixed(2)}s</td>
        <td>
          <div class="effort-bar"><div class="effort-fill" style="--target-w:${effortWidth}%"></div></div>
          <span>${split.effortPct}%</span>
        </td>
      </tr>
    `;
  }).join('');
}

function renderSavedList() {
  const list = getSavedSimulations();
  updateSavedBadge(false);

  if (list.length === 0) {
    els.savedList.innerHTML = `<p class="hint">Nessuna simulazione salvata. Configura una gara e clicca su "Salva Simulazione".</p>`;
    return;
  }

  els.savedList.innerHTML = list.map((item, idx) => `
    <div class="saved-card" data-id="${item.id}" style="--card-i: ${idx};">
      <div class="saved-card-header">
        <h4>${item.name}</h4>
        <span class="badge-val">${item.distanceMeters}m</span>
      </div>
      <div class="saved-meta">
        Obiettivo: <strong>${formatTime(item.targetTimeSec)}</strong> · ${STRATEGY_META[item.strategy]?.name || item.strategy} (${item.intensityPct}%)
      </div>
      <div class="saved-meta">Salvata il ${item.createdAt}</div>
      <div class="saved-actions">
        <button class="btn-sm btn-load" data-id="${item.id}">Carica nel Simulatore</button>
        <button class="btn-sm btn-del" data-id="${item.id}">Elimina</button>
      </div>
    </div>
  `).join('');

  els.savedList.querySelectorAll('.btn-load').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = getSavedSimulations().find(s => s.id === btn.dataset.id);
      if (!target) return;
      loadConfigIntoForm(target);
      switchTab('builder');
      showToast(`Caricata "${target.name}"`, '📥');
    });
  });

  els.savedList.querySelectorAll('.btn-del').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const card = els.savedList.querySelector(`.saved-card[data-id="${id}"]`);
      if (card) {
        card.classList.add('removing');
        card.addEventListener('animationend', () => {
          deleteSimulation(id);
          renderSavedList();
          showToast('Simulazione eliminata', '🗑️');
        }, { once: true });
      } else {
        deleteSimulation(id);
        renderSavedList();
      }
    });
  });
}

function loadConfigIntoForm(cfg) {
  els.raceName.value = cfg.name;
  const standardDists = ['400', '800', '1500', '2000', '2500', '3000', '5000'];
  if (standardDists.includes(String(cfg.distanceMeters))) {
    els.distanceSelect.value = String(cfg.distanceMeters);
    els.customDistanceGroup.classList.add('hidden');
  } else {
    els.distanceSelect.value = 'custom';
    els.customDistanceGroup.classList.remove('hidden');
    els.customDistance.value = cfg.distanceMeters;
  }

  const mins = Math.floor(cfg.targetTimeSec / 60);
  const secs = Math.floor(cfg.targetTimeSec % 60);
  const cs = Math.round((cfg.targetTimeSec - Math.floor(cfg.targetTimeSec)) * 100);

  els.targetMin.value = mins;
  els.targetSec.value = secs;
  els.targetCs.value = cs;
  els.surfaceSelect.value = cfg.surface || 'track';
  els.splitGranularity.value = String(cfg.splitGranularity || 200);
  els.strategySelect.value = cfg.strategy || 'constant';
  els.strategyIntensity.value = cfg.intensityPct || 4;

  updateUI();
}

function switchTab(tabName) {
  els.navBtns.forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
  updateNavIndicator();

  els.tabBuilder.classList.toggle('hidden', tabName !== 'builder');
  els.tabSaved.classList.toggle('hidden', tabName !== 'saved');

  const activeMain = tabName === 'builder' ? els.tabBuilder : els.tabSaved;
  activeMain.querySelectorAll('.anim-entrance').forEach(el => {
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  });

  if (tabName === 'saved') renderSavedList();
}

// Micro-interazione 3D tilt sulle KPI card
els.tiltCards.forEach(card => {
  card.addEventListener('mousemove', (e) => {
    const rect = card.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    card.style.transform = `perspective(700px) rotateX(${(-y * 7).toFixed(2)}deg) rotateY(${(x * 7).toFixed(2)}deg) translateY(-2px)`;
  });
  card.addEventListener('mouseleave', () => {
    card.style.transform = '';
  });
});

// Barra progresso scroll
window.addEventListener('scroll', () => {
  if (!els.scrollProgressBar) return;
  const scrollTop = window.scrollY;
  const docHeight = document.documentElement.scrollHeight - window.innerHeight;
  const pct = docHeight > 0 ? Math.min(100, Math.max(0, (scrollTop / docHeight) * 100)) : 0;
  els.scrollProgressBar.style.width = `${pct}%`;
}, { passive: true });

window.addEventListener('resize', updateNavIndicator);

els.distanceSelect.addEventListener('change', () => {
  const isCustom = els.distanceSelect.value === 'custom';
  els.customDistanceGroup.classList.toggle('hidden', !isCustom);

  const d = getDistanceMeters();
  if (d <= 400) els.splitGranularity.value = '100';
  else if (d <= 1500) els.splitGranularity.value = '200';
  else if (d <= 3000) els.splitGranularity.value = '400';
  else els.splitGranularity.value = '1000';

  updateUI();
});

[
  els.raceName,
  els.customDistance,
  els.targetMin,
  els.targetSec,
  els.targetCs,
  els.surfaceSelect,
  els.splitGranularity,
  els.strategySelect,
  els.strategyIntensity
].forEach(el => el.addEventListener('input', updateUI));

els.btnSaveSim.addEventListener('click', () => {
  const cfg = getCurrentConfig();
  saveSimulation(cfg);
  updateSavedBadge(true);

  const labelEl = els.btnSaveSim.querySelector('.btn-label');
  const originalText = labelEl ? labelEl.textContent : els.btnSaveSim.textContent;
  if (labelEl) labelEl.textContent = '✓ Salvata!';
  els.btnSaveSim.classList.add('saved-state');
  showToast(`Simulazione "${cfg.name}" salvata`, '✅');

  setTimeout(() => {
    if (labelEl) labelEl.textContent = originalText;
    els.btnSaveSim.classList.remove('saved-state');
  }, 1500);
});

els.navBtns.forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

els.btnClearAll.addEventListener('click', () => {
  clearAllSimulations();
  renderSavedList();
  showToast('Archivio simulazioni svuotato', '🧹');
});

// Avvio iniziale
updateNavIndicator();
updateSavedBadge(false);
updateUI();
