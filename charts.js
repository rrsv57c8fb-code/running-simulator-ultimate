let paceChartInstance = null;
let scenarioChartInstance = null;

function formatSecToPace(sec) {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return `${m}:${s} /km`;
}

export function renderPaceChart(canvasId, splits, avgPaceSecPerKm) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  const labels = splits.map(s => `${s.endDist}m`);
  const paceData = splits.map(s => Number(s.paceSecPerKm.toFixed(2)));
  const targetLine = splits.map(() => Number(avgPaceSecPerKm.toFixed(2)));

  const gradient = ctx.createLinearGradient(0, 0, 0, 260);
  gradient.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
  gradient.addColorStop(0.7, 'rgba(129, 140, 248, 0.10)');
  gradient.addColorStop(1, 'rgba(56, 189, 248, 0.0)');

  if (paceChartInstance) {
    paceChartInstance.data.labels = labels;
    paceChartInstance.data.datasets[0].data = paceData;
    paceChartInstance.data.datasets[0].backgroundColor = gradient;
    paceChartInstance.data.datasets[1].data = targetLine;
    paceChartInstance.update('active');
    return;
  }

  paceChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Passo Strategia (sec/km)',
          data: paceData,
          borderColor: '#38bdf8',
          backgroundColor: gradient,
          borderWidth: 3,
          pointRadius: 5,
          pointHoverRadius: 8,
          pointBackgroundColor: '#38bdf8',
          pointBorderColor: '#0b1120',
          pointBorderWidth: 2,
          fill: true,
          tension: 0.36
        },
        {
          label: 'Passo Medio Target (sec/km)',
          data: targetLine,
          borderColor: '#94a3b8',
          borderDash: [6, 6],
          borderWidth: 1.6,
          pointRadius: 0,
          fill: false
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 600, easing: 'easeOutQuart' },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { color: '#cbd5e1', font: { size: 12, weight: '600' } } },
        tooltip: {
          backgroundColor: 'rgba(15, 23, 42, 0.94)',
          borderColor: 'rgba(56, 189, 248, 0.35)',
          borderWidth: 1,
          padding: 10,
          callbacks: {
            label: (context) => `${context.dataset.label}: ${formatSecToPace(context.parsed.y)}`
          }
        }
      },
      scales: {
        x: {
          ticks: { color: '#94a3b8' },
          grid: { color: 'rgba(255,255,255,0.05)' }
        },
        y: {
          reverse: true,
          ticks: {
            color: '#94a3b8',
            callback: (val) => {
              const m = Math.floor(val / 60);
              const s = Math.round(val % 60).toString().padStart(2, '0');
              return `${m}:${s}`;
            }
          },
          grid: { color: 'rgba(255,255,255,0.06)' }
        }
      }
    }
  });
}

export function renderScenarioChart(canvasId, comparison) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  const labels = comparison.rows.map(r => `${r.endDist}m`);
  const dataA = comparison.simA.splits.map(s => Number(s.paceSecPerKm.toFixed(2)));
  const dataB = comparison.simB.splits.map(s => Number(s.paceSecPerKm.toFixed(2)));
  const dataC = comparison.simC.splits.map(s => Number(s.paceSecPerKm.toFixed(2)));

  if (scenarioChartInstance) {
    scenarioChartInstance.data.labels = labels;
    scenarioChartInstance.data.datasets[0].label = comparison.simA.label;
    scenarioChartInstance.data.datasets[0].data = dataA;
    scenarioChartInstance.data.datasets[1].label = comparison.simB.label;
    scenarioChartInstance.data.datasets[1].data = dataB;
    scenarioChartInstance.data.datasets[2].label = comparison.simC.label;
    scenarioChartInstance.data.datasets[2].data = dataC;
    scenarioChartInstance.update('active');
    return;
  }

  scenarioChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: comparison.simA.label,
          data: dataA,
          borderColor: '#38bdf8',
          backgroundColor: 'rgba(56, 189, 248, 0.12)',
          borderWidth: 3,
          pointRadius: 4,
          pointHoverRadius: 7,
          tension: 0.34,
          fill: false
        },
        {
          label: comparison.simB.label,
          data: dataB,
          borderColor: '#fbbf24',
          backgroundColor: 'rgba(251, 191, 36, 0.12)',
          borderWidth: 3,
          pointRadius: 4,
          pointHoverRadius: 7,
          tension: 0.34,
          fill: false
        },
        {
          label: comparison.simC.label,
          data: dataC,
          borderColor: '#c084fc',
          backgroundColor: 'rgba(192, 132, 252, 0.14)',
          borderWidth: 3,
          borderDash: [5, 4],
          pointRadius: 5,
          pointHoverRadius: 8,
          tension: 0.34,
          fill: false
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 550, easing: 'easeOutQuart' },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { color: '#e2e8f0', font: { size: 12, weight: '600' } } },
        tooltip: {
          backgroundColor: 'rgba(15, 23, 42, 0.95)',
          borderColor: 'rgba(129, 140, 248, 0.4)',
          borderWidth: 1,
          padding: 10,
          callbacks: {
            label: (context) => `${context.dataset.label}: ${formatSecToPace(context.parsed.y)}`
          }
        }
      },
      scales: {
        x: {
          ticks: { color: '#94a3b8' },
          grid: { color: 'rgba(255,255,255,0.05)' }
        },
        y: {
          reverse: true,
          ticks: {
            color: '#94a3b8',
            callback: (val) => {
              const m = Math.floor(val / 60);
              const s = Math.round(val % 60).toString().padStart(2, '0');
              return `${m}:${s}`;
            }
          },
          grid: { color: 'rgba(255,255,255,0.06)' }
        }
      }
    }
  });
}
