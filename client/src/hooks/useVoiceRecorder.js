import { useEffect, useRef, useState } from 'react';

const MAX_SECONDS = 5 * 60;
const FORMATS = ['audio/webm', 'audio/mp4', 'audio/ogg'];

/**
 * Records a voice message from the microphone. The recording never leaves the
 * device until it is handed back as a File, to be sealed like any attachment.
 */
export const useVoiceRecorder = ({ onRecorded, onError }) => {
  const [seconds, setSeconds] = useState(null); // null when not recording
  const session = useRef(null);
  const recording = seconds !== null;

  const finish = (send) => {
    const current = session.current;
    if (!current) return;
    session.current = null;
    current.send = send;
    clearInterval(current.timer);
    current.recorder.stop();
    setSeconds(null);
  };

  const start = async () => {
    if (session.current) return;
    const type = FORMATS.find(f => window.MediaRecorder?.isTypeSupported(f));
    if (!type) {
      onError?.('This browser cannot record audio');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      onError?.('Allow microphone access to record a voice message');
      return;
    }
    const chunks = [];
    const current = { recorder: new MediaRecorder(stream, { mimeType: type }), send: false };
    current.recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
    current.recorder.onstop = () => {
      // Releases the microphone, and with it the browser's recording indicator.
      stream.getTracks().forEach(t => t.stop());
      if (!current.send || !chunks.length) return;
      const extension = type === 'audio/mp4' ? 'm4a' : type.split('/')[1];
      onRecorded(new File(chunks, `voice-message-${Date.now()}.${extension}`, { type }));
    };
    let elapsed = 0;
    current.timer = setInterval(() => {
      elapsed += 1;
      setSeconds(elapsed);
      if (elapsed >= MAX_SECONDS) finish(true);
    }, 1000);
    session.current = current;
    current.recorder.start();
    setSeconds(0);
  };

  // Leaving the chat discards a recording in progress.
  useEffect(() => () => finish(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  return { recording, seconds, start, send: () => finish(true), cancel: () => finish(false) };
};
