const KEY = 'taram-progress-v1';

export async function readProgress() {
  const data = localStorage.getItem(KEY);
  return data ? JSON.parse(data) : null;
}

export async function writeProgress(state) {
  localStorage.setItem(KEY, JSON.stringify(state));
}
