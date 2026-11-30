export const API_URL = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');

export const syncConfigured = Boolean(API_URL);

export async function uploadAttempts(token, attempts) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(`${API_URL}/v1/progress/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ attempts }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('Progress sync failed.');
    const result = await response.json();
    const expected = new Set(attempts.map(attempt => attempt.id));
    if (!Array.isArray(result.acknowledged) || result.acknowledged.length !== expected.size || !result.acknowledged.every(id => expected.delete(id))) {
      throw new Error('Invalid sync response.');
    }
    return result.acknowledged;
  } finally {
    clearTimeout(timeout);
  }
}
