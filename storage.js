const STORAGE_KEY = 'running_simulator_ultimate_v1';

export function getSavedSimulations() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Errore lettura LocalStorage:', e);
    return [];
  }
}

export function saveSimulation(simData) {
  const list = getSavedSimulations();
  const entry = {
    id: Date.now().toString(),
    createdAt: new Date().toLocaleString('it-IT', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }),
    ...simData
  };
  list.unshift(entry);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  return entry;
}

export function deleteSimulation(id) {
  const list = getSavedSimulations().filter(item => item.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function clearAllSimulations() {
  localStorage.removeItem(STORAGE_KEY);
}
