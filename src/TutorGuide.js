import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Image, StyleSheet, View } from 'react-native';
import { usePronunciationRate, useTutorSpeechPlaying } from './WordAudio';

const artworkSize = { width: 256, height: 436 };
const height = 142;
const scale = height / artworkSize.height;
const guides = {
  guide1: {
    source: require('../assets/tutor-guide-1.png'),
    mouth: { x: 132, y: 143, width: 40, height: 33 },
    poses: [
      require('../assets/guide-mouths/guide-1-rest.png'),
      require('../assets/guide-mouths/guide-1-small.png'),
      require('../assets/guide-mouths/guide-1-open.png'),
    ],
  },
  guide2: {
    source: require('../assets/tutor-guide-2.png'),
    mouth: { x: 120, y: 154, width: 32, height: 28 },
    poses: [
      null,
      require('../assets/guide-mouths/guide-2-small.png'),
      require('../assets/guide-mouths/guide-2-open.png'),
    ],
  },
};

const speakingPoses = [1, 2, 1, 0, 2, 1, 0];

export function TutorGuide({ guideId }) {
  const playing = useTutorSpeechPlaying();
  const rate = usePronunciationRate();
  const [motionAllowed, setMotionAllowed] = useState(false);
  const [beat, setBeat] = useState(0);
  const animate = playing && motionAllowed;

  useEffect(() => {
    let waitingForPreference = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', reduced => {
      waitingForPreference = false;
      setMotionAllowed(!reduced);
    });
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (waitingForPreference) setMotionAllowed(!reduced);
    }).catch(() => {});
    return () => {
      waitingForPreference = false;
      subscription?.remove();
    };
  }, []);

  useEffect(() => {
    setBeat(0);
    if (!animate) return;
    const timer = setInterval(() => setBeat(value => (value + 1) % speakingPoses.length), 135 / rate);
    return () => clearInterval(timer);
  }, [animate, rate]);

  const { source, mouth, poses } = guides[guideId];
  const pose = animate ? speakingPoses[beat] : 0;
  const mouthPosition = {
    left: mouth.x * scale, top: mouth.y * scale,
    width: mouth.width * scale, height: mouth.height * scale,
  };
  return (
    <View key={guideId} style={screen.guide} pointerEvents="none" aria-hidden>
      <Image source={source} style={screen.artwork} resizeMode="contain" fadeDuration={0} />
      {poses.map((shape, index) => shape && <Image key={index} source={shape} fadeDuration={0}
        style={[screen.mouth, mouthPosition, { opacity: index === pose ? 1 : 0 }]} />)}
    </View>
  );
}

const screen = StyleSheet.create({
  guide: { width: artworkSize.width * scale, height },
  artwork: { width: '100%', height: '100%' },
  mouth: { position: 'absolute' },
});
