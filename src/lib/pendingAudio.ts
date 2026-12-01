let pendingAudioFile: File | null = null

export function setPendingAudioFile(file: File) {
  pendingAudioFile = file
}

export function takePendingAudioFile(): File | null {
  const file = pendingAudioFile
  pendingAudioFile = null
  return file
}
