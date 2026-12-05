export function playPronunciation(uri, rate, { playing, waiting, ended, failed }) {
  const audio = new Audio(uri);
  let active = true;
  const reportFailure = () => { if (active) failed(); };
  audio.onplaying = playing;
  audio.onwaiting = waiting;
  audio.onpause = waiting;
  audio.onended = ended;
  audio.onerror = reportFailure;
  audio.preservesPitch = true;
  audio.defaultPlaybackRate = rate;
  audio.playbackRate = rate;
  audio.play().catch(reportFailure);

  return () => {
    active = false;
    audio.onplaying = null;
    audio.onwaiting = null;
    audio.onpause = null;
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  };
}
