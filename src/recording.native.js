import { File } from 'expo-file-system';

export async function readRecording(uri, limit) {
  const file = new File(uri);
  if (!file.exists || !file.size || file.size > limit) throw new Error('Invalid recording size');
  return file.bytes();
}

export function discardRecording(uri) {
  if (!uri?.startsWith('file:')) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // The recorder uses the app cache. The operating system can reclaim it.
  }
}
