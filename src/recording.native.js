import { File } from 'expo-file-system';

export function discardRecording(uri) {
  if (!uri?.startsWith('file:')) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // The recorder uses the app cache. The operating system can reclaim it.
  }
}
