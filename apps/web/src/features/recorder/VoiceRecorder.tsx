import { IconButton } from '@omnory/ui';
import { Mic, Square, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';

const MAX_MS = 30 * 60_000;
const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

interface Session {
  recorder: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  context: AudioContext | null;
  analyser: AnalyserNode | null;
  startedAt: number;
  discard: boolean;
}

function pickType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

const pad = (n: number) => String(n).padStart(2, '0');

export function VoiceRecorder() {
  const t = useT();
  const actions = useActions();
  const [active, setActive] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const session = useRef<Session | null>(null);
  const bars = useRef<HTMLSpanElement[]>([]);

  const finish = useCallback((discard: boolean) => {
    const current = session.current;
    if (!current) return;
    current.discard = discard;
    if (current.recorder.state !== 'inactive') current.recorder.stop();
  }, []);

  const start = useCallback(async () => {
    if (session.current) return;
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      useUi.getState().toast({ message: t('daily.recorder.unsupported'), tone: 'warning' });
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      useUi.getState().toast({ message: t('daily.recorder.denied'), tone: 'danger' });
      return;
    }
    const mimeType = pickType();
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const meter = (() => {
      try {
        const audio = new AudioContext();
        const node = audio.createAnalyser();
        node.fftSize = 64;
        audio.createMediaStreamSource(stream).connect(node);
        return { context: audio, analyser: node };
      } catch {
        return { context: null, analyser: null };
      }
    })();
    const { context, analyser } = meter;
    const current: Session = {
      recorder,
      stream,
      chunks: [],
      context,
      analyser,
      startedAt: performance.now(),
      discard: false,
    };
    session.current = current;
    recorder.ondataavailable = (e) => e.data.size > 0 && current.chunks.push(e.data);
    recorder.onstop = () => {
      current.stream.getTracks().forEach((track) => track.stop());
      void current.context?.close().catch(() => undefined);
      session.current = null;
      setActive(false);
      setElapsed(0);
      if (current.discard || current.chunks.length === 0) return;
      const type = recorder.mimeType || mimeType || 'audio/webm';
      const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
      const stamp = new Intl.DateTimeFormat(t.locale, { dateStyle: 'short', timeStyle: 'short' })
        .format(Date.now())
        .replace(/[/:]/g, '-');
      const file = new File(current.chunks, `${t('daily.recorder.name', { date: stamp })}.${ext}`, {
        type: type.split(';')[0],
      });
      void actions
        .importFiles([file])
        .then(() =>
          useUi.getState().toast({ message: t('daily.recorder.saved'), tone: 'success' }),
        );
    };
    recorder.start(1000);
    setActive(true);
  }, [actions, t]);

  useEffect(() => {
    const onRecord = () => (session.current ? finish(false) : void start());
    window.addEventListener('omnory:record-voice', onRecord);
    return () => window.removeEventListener('omnory:record-voice', onRecord);
  }, [start, finish]);

  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const data = new Uint8Array(32);
    const loop = () => {
      const current = session.current;
      if (!current) return;
      const ms = performance.now() - current.startedAt;
      setElapsed(Math.floor(ms / 1000));
      if (ms >= MAX_MS) {
        finish(false);
        return;
      }
      if (current.analyser) {
        current.analyser.getByteFrequencyData(data);
        bars.current.forEach((bar, i) => {
          const v = (data[i * 3 + 2] ?? 0) / 255;
          bar.style.transform = `scaleY(${0.15 + v * 0.85})`;
        });
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [active, finish]);

  useEffect(() => () => finish(true), [finish]);

  if (!active) return null;
  return (
    <div className="voice-recorder" role="status" aria-live="polite" data-stop-canvas>
      <span className="voice-dot" aria-hidden="true">
        <Mic size={13} />
      </span>
      <span className="voice-label">{t('daily.recorder.recording')}</span>
      <span className="voice-bars" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <span
            key={i}
            ref={(el) => {
              if (el) bars.current[i] = el;
            }}
          />
        ))}
      </span>
      <time className="voice-time">
        {pad(Math.floor(elapsed / 60))}:{pad(elapsed % 60)}
      </time>
      <IconButton
        size="sm"
        label={t('daily.recorder.cancel')}
        icon={<Trash2 size={14} />}
        onClick={() => finish(true)}
      />
      <button type="button" className="voice-stop" onClick={() => finish(false)}>
        <Square size={11} aria-hidden="true" fill="currentColor" />
        {t('daily.recorder.stop')}
      </button>
    </div>
  );
}
