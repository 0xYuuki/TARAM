export function discardRecording(uri) {
  if (uri?.startsWith('blob:')) URL.revokeObjectURL(uri);
}
