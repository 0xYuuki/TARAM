export async function readRecording(uri, limit) {
  const response = await fetch(uri);
  if (!response.ok) throw new Error('Cannot open recording');
  const audio = await response.blob();
  if (!audio.size || audio.size > limit) throw new Error('Invalid recording size');
  return audio;
}

export function discardRecording(uri) {
  if (uri?.startsWith('blob:')) URL.revokeObjectURL(uri);
}
