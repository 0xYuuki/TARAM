import { createAudioPlayer } from 'expo-audio';

export function playPronunciation(uri, rate, { playing, waiting, ended, failed }) {
  const player = createAudioPlayer(uri);
  const subscription = player.addListener('playbackStatusUpdate', state => {
    if (state.error) failed();
    else if (state.didJustFinish) ended();
    else if (state.playing && state.isLoaded && !state.isBuffering) playing();
    else waiting();
  });
  try {
    player.shouldCorrectPitch = true;
    player.setPlaybackRate(rate);
    player.play();
  } catch (error) {
    subscription.remove();
    player.remove();
    throw error;
  }
  return () => {
    subscription.remove();
    player.remove();
  };
}
