import { useEffect, useRef, useState } from 'react';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { discardRecording, readRecording } from './recording';
import { requestCorpus } from './reviewedCorpus';
import { API_URL } from './sync';

const meteredRecording = { ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true };

export function useSpeechAvailable() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!API_URL) return;
    let active = true;
    requestCorpus('/v1/speech/status').then(result => {
      if (active) setAvailable(result.available === true);
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  return available;
}

export function usePracticeRecording({ limitMs, silenceMs } = {}) {
  const recorder = useAudioRecorder(silenceMs ? meteredRecording : RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [uri, setUri] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState(null);
  const recordedUri = useRef(null);
  const active = useRef(false);
  const mounted = useRef(false);
  const operation = useRef(false);
  const timer = useRef(null);
  const meter = useRef(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
      clearInterval(meter.current);
      if (active.current) {
        active.current = false;
        void Promise.resolve().then(() => recorder.stop()).then(() => {
          discardRecording(recorder.uri);
        }).catch(() => {}).finally(() => {
          void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
        });
      }
      discardRecording(recordedUri.current);
    };
  }, [recorder]);

  async function toggleRecording(beforeStart) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setMessage('');
    try {
      if (active.current) {
        clearTimeout(timer.current);
        clearInterval(meter.current);
        try {
          await recorder.stop();
          if (!mounted.current) {
            discardRecording(recorder.uri);
            return;
          }
          recordedUri.current = recorder.uri;
          setUri(recorder.uri);
          if (!recorder.uri) setMessage('recordingEmpty');
        } finally {
          active.current = false;
          if (mounted.current) setRecording(false);
          await setAudioModeAsync({ allowsRecording: false });
        }
        return;
      }

      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!mounted.current) return;
      if (!permission.granted) {
        setMessage('microphoneRequired');
        return;
      }
      beforeStart?.();
      discardRecording(recordedUri.current);
      recordedUri.current = null;
      setUri(null);
      setTranscript(null);
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!mounted.current) {
        await recorder.stop().catch(() => {});
        discardRecording(recorder.uri);
        await setAudioModeAsync({ allowsRecording: false });
        return;
      }
      recorder.record();
      active.current = true;
      setRecording(true);
      if (limitMs) timer.current = setTimeout(() => {
        if (active.current) void toggleRecording();
      }, limitMs);
      if (silenceMs) {
        let lastAudible = null;
        meter.current = setInterval(() => {
          if (!active.current || operation.current) return;
          const { metering } = recorder.getStatus();
          if (!Number.isFinite(metering)) return;
          const now = Date.now();
          if (metering >= -44) lastAudible = now;
          else if (lastAudible !== null && now - lastAudible >= silenceMs) void toggleRecording();
        }, 100);
      }
    } catch {
      if (mounted.current) setMessage('recordingUnavailable');
      if (!active.current) void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function recognizeTake(path) {
    if (!uri || operation.current || active.current) return null;
    operation.current = true;
    setTranscribing(true);
    setMessage('');
    setTranscript(null);
    try {
      const body = await readRecording(uri, 6 * 1024 * 1024);
      const result = await requestCorpus(path, {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body,
      }, 45000);
      if (typeof result.transcript !== 'string') throw new Error('Invalid transcript response');
      if (mounted.current) {
        setTranscript(result.transcript);
        return result;
      }
    } catch {
      if (mounted.current) setMessage('speechError');
    } finally {
      operation.current = false;
      if (mounted.current) setTranscribing(false);
    }
    return null;
  }

  async function recognize() {
    return (await recognizeTake('/v1/speech/transcribe'))?.transcript ?? null;
  }

  function recognizeWithFeedback(referenceText) {
    const target = referenceText ? `&reference_text=${encodeURIComponent(referenceText)}` : '';
    return recognizeTake(`/v1/speech/transcribe?feedback=true${target}`);
  }

  function clearTake() {
    if (active.current || operation.current) return;
    discardRecording(recordedUri.current);
    recordedUri.current = null;
    setUri(null);
    setTranscript(null);
    setMessage('');
  }

  return { recording, uri, busy, message, transcribing, transcript, toggleRecording, recognize, recognizeWithFeedback, clearTake };
}
