const KEY = 'taram-progress-v1';

export async function readProgress() {
  const data = localStorage.getItem(KEY);
  return data ? JSON.parse(data) : null;
}

export async function writeProgress(state) {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export async function readCorpusCache(key) {
  const value = localStorage.getItem(`taram-corpus-v1:${key}`);
  return value ? JSON.parse(value) : null;
}

export async function writeCorpusCache(key, data) {
  localStorage.setItem(`taram-corpus-v1:${key}`, JSON.stringify(data));
}
