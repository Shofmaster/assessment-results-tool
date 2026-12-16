import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FrameGate,
  SAMPLE_HEIGHT,
  SAMPLE_INTERVAL_MS,
  SAMPLE_WIDTH,
  toGray,
} from '../services/jobScan/frameGate';

/** Longest edge sent for reading; larger images are downscaled by the model anyway. */
const MAX_IMAGE_EDGE = 1568;
const JPEG_QUALITY = 0.85;

/** Missing on plain-http pages and in older browsers, whatever the DOM types say. */
function cameraApi(): MediaDevices | undefined {
  return typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
}

export type CameraStatus = 'starting' | 'live' | 'blocked' | 'unavailable';

function drawToJpegBase64(source: CanvasImageSource, width: number, height: number): string {
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not process the image.');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY).split(',')[1] ?? '';
}

export async function photoToJpegBase64(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    return drawToJpegBase64(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

/**
 * Runs the rear camera and calls `onFrame` with a JPEG whenever the view is
 * worth reading. Frames stay in memory and are never saved.
 */
export function useLiveCamera({
  paused,
  onFrame,
}: {
  /** Keeps the picture on screen but stops automatic reads. */
  paused: boolean;
  onFrame: (jpegBase64: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const gateRef = useRef<FrameGate | null>(null);
  const onFrameRef = useRef(onFrame);
  const [status, setStatus] = useState<CameraStatus>(() =>
    cameraApi() ? 'starting' : 'unavailable'
  );
  /** Too many automatic reads without a touch; waits for one. */
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    onFrameRef.current = onFrame;
  }, [onFrame]);

  useEffect(() => {
    const media = cameraApi();
    if (!media) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    media
      .getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const video = videoRef.current;
        if (video) {
          video.srcObject = s;
          void video.play().catch(() => undefined);
        }
        setStatus('live');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const denied = err instanceof DOMException && err.name === 'NotAllowedError';
        setStatus(denied ? 'blocked' : 'unavailable');
      });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (status !== 'live' || paused) return;
    const gate = (gateRef.current ??= new FrameGate());
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE_WIDTH;
    canvas.height = SAMPLE_HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (document.hidden || !video || video.videoWidth === 0) return;
      ctx.drawImage(video, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      const sample = toGray(ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data);
      if (gate.offer(sample, Date.now())) {
        onFrameRef.current(drawToJpegBase64(video, video.videoWidth, video.videoHeight));
      }
      setIdle(gate.exhausted);
    }, SAMPLE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [status, paused]);

  const capture = useCallback((): string | null => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return null;
    return drawToJpegBase64(video, video.videoWidth, video.videoHeight);
  }, []);

  const attend = useCallback(() => {
    gateRef.current?.attend();
    setIdle(false);
  }, []);

  return { videoRef, status, idle, capture, attend };
}
