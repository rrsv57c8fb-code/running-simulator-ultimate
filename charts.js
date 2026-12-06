let paceChartInstance = null;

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
      animation: {
        duration: 650,
        easing: 'easeOutQuart'
      },
      interaction: {
        mode: 'index',
        intersect: false
      },
      plugins: {
        legend: {
          labels: { color: '#cbd5e1', font: { size: 12, weight: '600' } }
        },
        tooltip: {
          backgroundColor: 'rgba(15, 23, 42, 0.94)',
          borderColor: 'rgba(56, 189, 248, 0.35)',
          borderWidth: 1,
          padding: 10,
          callbacks: {
            label: (context) => {
              const sec = context.parsed.y;
              const m = Math.floor(sec / 60);
              const s = (sec % 60).toFixed(1).padStart(4, '0');
              return `${context.dataset.label}: ${m}:${s} /km`;
            }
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
