export const STRATEGY_META = {
  constant: {
    name: 'Constant Pace',
    description: 'Distribuzione uniforme: ogni tratto viene corso esattamente al ritmo medio target.',
    hasIntensity: false
  },
  negative: {
    name: 'Negative Split',
    description: 'Prima parte controllata e più lenta, seconda metà in progressione sotto il ritmo target.',
    hasIntensity: true
  },
  positive: {
    name: 'Positive Split',
    description: 'Avvio più veloce del ritmo target nella prima parte con fisiologico calo nel finale.',
    hasIntensity: true
  },
  aggressive: {
    name: 'Partenza Aggressiva + Kick',
    description: 'Forte accelerazione iniziale (primi 15-20%), assestamento centrale e volata finale (ultimi 15-20%).',
    hasIntensity: true
  },
  progressive: {
    name: 'Progressive',
    description: 'Incremento costante e lineare della velocità dal primo all’ultimo metro.',
    hasIntensity: true
  }
};

/**
 * Calcola il tempo (in secondi) per ogni segmento atomico da 100m
 * garantendo che la somma esatta coincida con targetTimeSec.
 */
export function computeAtomicSegments({ distanceMeters, targetTimeSec, strategy, intensityPct }) {
  const step = 100;
  const numSteps = Math.ceil(distanceMeters / step);
  const k = intensityPct / 100;

  const rawSpeedFactors = [];

  for (let i = 0; i < numSteps; i++) {
    const progress = numSteps === 1 ? 0.5 : i / (numSteps - 1);
    let speedFactor = 1.0;

    switch (strategy) {
      case 'constant':
        speedFactor = 1.0;
        break;

      case 'negative':
        speedFactor = 1 + k * (progress - 0.5);
        break;

      case 'positive':
        speedFactor = 1 - k * (progress - 0.5);
        break;

      case 'progressive':
        speedFactor = 1 - (k * 0.6) + (k * 1.4) * Math.pow(progress, 1.3);
        break;

      case 'aggressive':
        if (progress <= 0.2) {
          speedFactor = 1 + k;
        } else if (progress >= 0.8) {
          speedFactor = 1 + k * 0.8;
        } else {
          speedFactor = 1 - k * 0.4;
        }
        break;

      default:
        speedFactor = 1.0;
    }

    rawSpeedFactors.push(Math.max(0.4, speedFactor));
  }

  const rawTimes = [];
  let rawTotalTime = 0;

  for (let i = 0; i < numSteps; i++) {
    const segDist = (i === numSteps - 1 && distanceMeters % step !== 0)
      ? distanceMeters % step
      : step;

    const t = segDist / rawSpeedFactors[i];
    rawTimes.push({ dist: segDist, rawTime: t });
    rawTotalTime += t;
  }

  const scale = targetTimeSec / rawTotalTime;
  const avgSpeedMs = distanceMeters / targetTimeSec;

  let cumulativeDist = 0;
  let cumulativeTime = 0;

  return rawTimes.map((item, idx) => {
    const exactTime = item.rawTime * scale;
    cumulativeDist += item.dist;
    cumulativeTime += exactTime;

    const segSpeedMs = item.dist / exactTime;
    const relativeEffort = Math.round((segSpeedMs / avgSpeedMs) * 100);

    return {
      index: idx + 1,
      segmentDistance: item.dist,
      cumulativeDistance: cumulativeDist,
      segmentTime: exactTime,
      cumulativeTime: cumulativeTime,
      speedMs: segSpeedMs,
      effortPct: relativeEffort
    };
  });
}
