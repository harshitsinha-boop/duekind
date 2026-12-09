'use client';
import { useEffect, useRef, type MutableRefObject, type ReactNode } from 'react';

/**
 * The voice side of the call screen: a plasma-style audio visualizer, the line being spoken as a caption over it, and a bar of call
 * controls under it. The layout follows Pipecat's voice-ui-kit "individual components" example (visualizer, transcript overlay,
 * connect button, control bar), built from CoreUI classes, a canvas and the browser's own audio APIs: no Pipecat server, no Tailwind, no Three.js.
 */
export type StageActivity = 'idle' | 'thinking' | 'speaking' | 'listening' | 'ended';

const LABEL: Record<StageActivity, string> = { idle: 'Ready', thinking: 'Asha is thinking', speaking: 'Asha is speaking', listening: 'Listening to you', ended: 'Call ended' };
/** Glowing blobs on the dark ground, soft pastel washes on the light one (same golden-hour palette as the rest of the app). */
const PALETTE_DARK: [number, number, number][] = [[99, 102, 241], [168, 85, 247], [34, 211, 238], [244, 114, 182], [59, 130, 246]];
const PALETTE_LIGHT: [number, number, number][] = [[150, 118, 222], [212, 199, 255], [255, 186, 140], [246, 150, 170], [120, 200, 215]];

/** The microphone's loudness (0 to 1) while `active`. Falls back to 0, and the visualizer then uses a gentle synthetic wave. */
function useMicLevel(active: boolean): MutableRefObject<number> {
  const level = useRef(0);
  useEffect(() => {
    if (!active) { level.current = 0; return; }
    let stop = false; let stream: MediaStream | null = null; let ctx: AudioContext | null = null; let raf = 0;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        ctx = new AudioContext();
        const an = ctx.createAnalyser(); an.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(an);
        const buf = new Uint8Array(an.fftSize);
        const tick = () => {
          an.getByteTimeDomainData(buf);
          let sum = 0; for (const v of buf) { const x = (v - 128) / 128; sum += x * x; }
          level.current = Math.min(1, Math.sqrt(sum / buf.length) * 3);
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch { level.current = 0; /* no permission or no mic: the synthetic wave is used */ }
    })();
    return () => { stop = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); void ctx?.close().catch(() => {}); level.current = 0; };
  }, [active]);
  return level;
}

function Plasma({ activity, level }: { activity: StageActivity; level: MutableRefObject<number> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const act = useRef(activity);
  useEffect(() => { act.current = activity; }, [activity]);

  useEffect(() => {
    const canvas = ref.current; const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0; let h = 0; let raf = 0; let amp = 0.15; const t0 = performance.now();
    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr));
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const frame = (now: number) => {
      const t = (now - t0) / 1000;
      const a = act.current;
      const wave = 0.5 + 0.5 * Math.sin(t * 9) * Math.sin(t * 5.3);
      const target = a === 'speaking' ? 0.45 + 0.4 * wave
        : a === 'listening' ? Math.max(0.2, level.current * 1.6 + 0.08 * Math.sin(t * 4))
        : a === 'thinking' ? 0.28 + 0.08 * Math.sin(t * 3)
        : a === 'ended' ? 0.06 : 0.14 + 0.04 * Math.sin(t * 1.4);
      amp += (target - amp) * (reduce ? 1 : 0.08);
      g.clearRect(0, 0, w, h);
      const dark = document.documentElement.getAttribute('data-coreui-theme') === 'dark';
      g.globalCompositeOperation = dark ? 'lighter' : 'source-over';
      const base = Math.min(w, h) * 0.5;
      (dark ? PALETTE_DARK : PALETTE_LIGHT).forEach(([r, gr, b], i) => {
        const sp = 0.35 + i * 0.13;
        const x = w / 2 + Math.cos(t * sp + i * 1.7) * w * (0.12 + 0.2 * amp);
        const y = h / 2 + Math.sin(t * sp * 1.3 + i * 2.3) * h * (0.1 + 0.16 * amp);
        const rad = base * (0.55 + amp * 0.95);
        const grad = g.createRadialGradient(x, y, 0, x, y, rad);
        grad.addColorStop(0, `rgba(${r},${gr},${b},${dark ? 0.5 + amp * 0.3 : 0.34 + amp * 0.26})`);
        grad.addColorStop(1, `rgba(${r},${gr},${b},0)`);
        g.fillStyle = grad; g.fillRect(0, 0, w, h);
      });
      g.globalCompositeOperation = 'source-over';
      if (!reduce) raf = requestAnimationFrame(frame);
    };
    fit();
    const ro = new ResizeObserver(() => { fit(); if (reduce) frame(performance.now()); });
    ro.observe(canvas);
    if (reduce) frame(performance.now()); else raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [level]);

  return <canvas ref={ref} className="vs-canvas" aria-hidden="true" />;
}

export interface VoiceStageProps {
  activity: StageActivity;
  /** The latest line of the call, shown large over the visualizer (the full log is the transcript below). */
  caption?: { who: string; text: string; rtl?: boolean } | null;
  /** What to show before the call starts (usually the Start button). Shown in the middle. */
  center?: ReactNode;
  /** Call controls along the bottom (microphone, hang up). */
  bar?: ReactNode;
  compact?: boolean;
}

export function VoiceStage({ activity, caption, center, bar, compact = false }: VoiceStageProps) {
  const level = useMicLevel(activity === 'listening');
  return (
    <div className={`voice-stage${compact ? ' compact' : ''} is-${activity}`} role="group" aria-label="Voice call">
      <Plasma activity={activity} level={level} />
      <div className="vs-status" role="status">{LABEL[activity]}</div>
      {center ? <div className="vs-center">{center}</div> : caption ? (
        <div className="vs-caption" aria-hidden="true" dir={caption.rtl ? 'rtl' : 'auto'}>
          <span className="vs-who">{caption.who}</span>
          <p>{caption.text}</p>
        </div>
      ) : null}
      {bar ? <div className="vs-bar">{bar}</div> : null}
    </div>
  );
}
