// Use only confirmed bytes since the start of this attempt, including after a resume.
export function uploadProgress(size, offset, bytesThisAttempt, elapsedMs) {
  const percent = size ? Math.min(99, Math.floor(offset * 100 / size)) : 0
  if (offset >= size) return { percent, eta: 'Finishing…' }
  if (bytesThisAttempt <= 0 || elapsedMs <= 0) return { percent, eta: 'Estimating…' }
  const seconds = (size - offset) * elapsedMs / bytesThisAttempt / 1000
  const time = seconds < 1 ? '<1 sec' : seconds < 60 ? Math.ceil(seconds) + ' sec'
    : seconds < 3600 ? Math.ceil(seconds / 60) + ' min' : (seconds / 3600).toFixed(1) + ' hr'
  return { percent, eta: time + ' left' }
}
