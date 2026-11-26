import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, CameraOff, Check, RefreshCw, ScanLine, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Camera QR reader for the attendance desk.
 *
 * Two rules keep this reliable across iPhones, Android phones and kiosk
 * tablets:
 *
 * 1. The <video> window is always in the page. It is never created on demand,
 *    so the camera stream can never be handed to an element that does not
 *    exist yet — that was the cause of the permanent black screen.
 * 2. The stream is attached by a React effect, so a re-render can never leave
 *    the window showing black.
 *
 * Decoding runs on a canvas with jsQR rather than the browser's
 * BarcodeDetector, which is missing on iOS Safari and many mobile browsers.
 * A photo fallback covers phones where the camera is blocked by the browser.
 */
type CameraStatus = "off" | "starting" | "live" | "error";
type Facing = "environment" | "user";

const DECODE_WIDTH = 640;
const FRAME_INTERVAL_MS = 140;
const DARK_FRAME_LIMIT = 10;

let audioContext: AudioContext | null = null;

/** A short two-tone chime so the usher hears a scan land without looking. */
function chime() {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    audioContext ??= new Ctor();
    const ctx = audioContext;
    void ctx.resume().catch(() => undefined);
    const tone = (freq: number, at: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      osc.type = "sine";
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.18);
    };
    tone(880, 0);
    tone(1320, 0.09);
  } catch {
    // A blocked audio context is not worth surfacing: the green flash still shows.
  }
}

function release(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

/**
 * Read one frame of the camera picture.
 *
 * Returns the QR payload when one is readable, and whether the frame is
 * almost entirely black — a covered lens or another app holding the camera
 * looks exactly like "the scanner is broken", so it is reported as such.
 */
function readFrame(video: HTMLVideoElement, canvas: HTMLCanvasElement) {
  const videoWidth = video.videoWidth;
  const videoHeight = video.videoHeight;
  if (!videoWidth || !videoHeight) return { data: undefined, dark: false };

  const width = Math.min(DECODE_WIDTH, videoWidth);
  const height = Math.round((videoHeight / videoWidth) * width);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { data: undefined, dark: false };

  ctx.drawImage(video, 0, 0, width, height);
  const frame = ctx.getImageData(0, 0, width, height);
  const code = jsQR(frame.data, frame.width, frame.height, { inversionAttempts: "attemptBoth" });

  let total = 0;
  let bright = 0;
  let samples = 0;
  for (let i = 0; i < frame.data.length; i += 4 * 53) {
    const value = ((frame.data[i] ?? 0) + (frame.data[i + 1] ?? 0) + (frame.data[i + 2] ?? 0)) / 3;
    total += value;
    if (value > 60) bright += 1;
    samples += 1;
  }
  // A camera that is covered, held by another app, or a virtual device with no
  // sensor sends an almost uniformly black frame: no bright pixels at all.
  // A genuinely dark room still has highlights, so this does not cry wolf.
  const dark = samples > 0 && (total / samples < 34 || bright / samples < 0.02);
  return code?.data ? { data: code.data, dark } : { data: undefined, dark };
}

export function QrCamera({
  disabled,
  scanning,
  onScan,
  onError,
}: {
  disabled: boolean;
  scanning: boolean;
  onScan: (payload: string) => void;
  onError: (message: string) => void;
}) {
  const [status, setStatus] = useState<CameraStatus>("off");
  const [facing, setFacing] = useState<Facing>("environment");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [flash, setFlash] = useState(false);
  const [dark, setDark] = useState(false);
  const [noPicture, setNoPicture] = useState(false);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [cameraIndex, setCameraIndex] = useState(0);
  const [hint, setHint] = useState<string | undefined>(undefined);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onScanRef = useRef(onScan);
  const onErrorRef = useRef(onError);
  const scanningRef = useRef(scanning);
  onScanRef.current = onScan;
  onErrorRef.current = onError;
  scanningRef.current = scanning;

  // 1. Attach the camera picture to the always-present video window.
  useEffect(() => {
    streamRef.current = stream;
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    if (!stream) return;
    // React sets these as properties, but browsers that honour autoplay
    // policy only when they are set on the element get them here too.
    video.muted = true;
    video.playsInline = true;
    const play = () => {
      void video.play().catch(() => undefined);
    };
    video.onloadedmetadata = play;
    video.oncanplay = play;
    if (video.readyState >= 1) play();
    // Some phones only start sending frames once play() is retried after the
    // stream has settled, so try again shortly after.
    const retry = window.setTimeout(play, 600);
    return () => {
      window.clearTimeout(retry);
      video.onloadedmetadata = null;
      video.oncanplay = null;
    };
  }, [stream]);

  // 2. Frame check: a granted camera can still send no picture (a fake or
  //    busy device). Timers keep running when a background tab throttles
  //    animation frames, so this still notices and reports it.
  useEffect(() => {
    if (status !== "live") return;
    let idle = 0;
    const id = window.setInterval(() => {
      const video = videoRef.current;
      if (!video) return;
      const ready = video.readyState >= 2 && video.videoWidth > 0;
      if (ready) {
        idle = 0;
        setNoPicture(false);
        return;
      }
      idle += 1;
      if (idle > 8) setNoPicture(true);
    }, 250);
    return () => window.clearInterval(id);
  }, [status, stream]);

  // 3. Release the camera when the desk closes or the page is left.
  useEffect(() => {
    return () => {
      release(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(false), 700);
    return () => window.clearTimeout(id);
  }, [flash]);

  function stop() {
    release(streamRef.current);
    streamRef.current = null;
    setStream(null);
    setStatus("off");
    setDark(false);
    setNoPicture(false);
  }

  function fail(message: string) {
    release(streamRef.current);
    streamRef.current = null;
    setStream(null);
    setStatus("error");
    setHint(message);
    onErrorRef.current(message);
  }

  async function start(nextFacing: Facing = facing, deviceId?: string) {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      fail(
        window.isSecureContext
          ? "This browser cannot open a camera here. Use the member search below, or scan a photo of the pass."
          : "Cameras only work on a secure address. Open the app at an https address or on localhost, then press Start camera.",
      );
      return;
    }
    stop();
    setStatus("starting");
    setHint(undefined);
    try {
      let media: MediaStream;
      try {
        media = await navigator.mediaDevices.getUserMedia({
          video: deviceId
            ? { deviceId: { exact: deviceId } }
            : { facingMode: { ideal: nextFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (first) {
        const name = first instanceof DOMException ? first.name : "";
        if (name === "NotAllowedError" || name === "SecurityError") throw first;
        if (name === "NotFoundError" && !deviceId) {
          throw first;
        }
        // A desktop webcam has no rear camera, so fall back to any camera.
        media = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      setFacing(nextFacing);
      setStream(media);
      setStatus("live");
      // After permission is granted the device labels are readable, which is
      // what makes a camera switcher possible on multi-camera phones.
      try {
        const all = await navigator.mediaDevices.enumerateDevices();
        setCameras(all.filter((device) => device.kind === "videoinput"));
      } catch {
        // Not fatal: the stream is already running.
      }
    } catch (failure) {
      const name = failure instanceof DOMException ? failure.name : "";
      fail(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Camera access was blocked. Allow camera permission for this site, then press Start camera again — or scan a photo of the pass."
          : name === "NotFoundError" || name === "OverconstrainedError" || name === "NotReadableError"
            ? "No usable camera was found. Another app may be holding it, or this device has none — use the member search below."
            : "The camera could not start. Use the member search below, or scan a photo of the pass.",
      );
    }
  }

  /** Cycle to the next real camera — the way out of a wrong or blocked camera. */
  async function switchCamera() {
    if (cameras.length > 1) {
      const next = (cameraIndex + 1) % cameras.length;
      setCameraIndex(next);
      const device = cameras[next];
      if (device?.deviceId) {
        await start(facing, device.deviceId);
        return;
      }
    }
    await start(facing === "environment" ? "user" : "environment");
  }

  // 4. Read frames on a timer while the camera is live, and hand the first good
  //    code up. A timer is used instead of requestAnimationFrame because a
  //    background tab can stop animation frames entirely, which used to leave
  //    the scanner silently doing nothing.
  useEffect(() => {
    if (status !== "live" || !stream) return;
    let finished = false;
    let darkFrames = 0;
    let lastPayload: string | undefined = undefined;
    let lastAt = 0;

    const readOne = () => {
      if (finished) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;
      const canvas = canvasRef.current ?? document.createElement("canvas");
      canvasRef.current = canvas;
      const read = readFrame(video, canvas);
      if (read.dark) {
        darkFrames += 1;
        if (darkFrames > DARK_FRAME_LIMIT) setDark(true);
      } else if (darkFrames > 0) {
        darkFrames = 0;
        setDark(false);
      }
      if (!read.data || scanningRef.current) return;
      // The scanner keeps running after a successful read: the usher scans the
      // next member in the same queue without pressing Start again. Only the
      // camera being stopped, the desk closing or the code held in front of the
      // lens does that. The same code is ignored for a few seconds so one card
      // sitting in the frame cannot fire over and over.
      const now = Date.now();
      if (read.data === lastPayload && now - lastAt < 6000) return;
      lastPayload = read.data;
      lastAt = now;
      setFlash(true);
      chime();
      onScanRef.current(read.data);
    };

    const id = window.setInterval(readOne, FRAME_INTERVAL_MS);
    readOne();
    return () => {
      finished = true;
      window.clearInterval(id);
    };
  }, [status, stream]);

  /** Decode a still photo of a pass — the way out when a camera cannot open. */
  async function scanPhoto(file: File) {
    const url = URL.createObjectURL(file);
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = () => reject(new Error("unreadable image"));
        element.src = url;
      });
      const canvas = canvasRef.current ?? document.createElement("canvas");
      canvasRef.current = canvas;
      const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("no canvas");
      ctx.drawImage(image, 0, 0, width, height);
      const pixels = ctx.getImageData(0, 0, width, height);
      const code = jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: "attemptBoth" });
      if (!code?.data) {
        onErrorRef.current("No QR code was found in that photo. Fill the frame with the pass and try again.");
        return;
      }
      setFlash(true);
      chime();
      onScanRef.current(code.data);
    } catch {
      onErrorRef.current("That file could not be read as an image. Choose a photo of the member's pass.");
    } finally {
      URL.revokeObjectURL(url);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const live = status === "live";
  const problem = live && !disabled ? (noPicture ? "no-picture" : dark ? "dark" : undefined) : undefined;
  const statusText = disabled
    ? "Check-in is closed for this event."
    : status === "starting"
      ? "Starting the camera…"
      : status === "error"
        ? "The camera did not start."
        : live
          ? problem === "dark"
            ? "No picture from the camera"
            : problem === "no-picture"
              ? "Waiting for the first picture…"
              : cameras.length > 1
                ? `${cameras[cameraIndex]?.label || "Camera"} · reading`
                : facing === "environment"
                  ? "Rear camera · reading"
                  : "Front camera · reading"
          : "Camera off";

  return (
    <div className="overflow-hidden">
      {/* The stage. Black, framed, and never taller than a phone screen. */}
      <div className="scan-stage relative bg-slate-950">
        <div className="relative aspect-video w-full overflow-hidden">
          {/* Always mounted: the stream always has a window to land in. */}
          <video ref={videoRef} muted autoPlay playsInline className="h-full w-full object-cover" />

          {/* Idle: one clear action, right where the picture will appear. */}
          {!live && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-slate-950 px-4 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-full border border-white/20 bg-white/5 text-white/80">
                <ScanLine className="h-5 w-5" />
              </span>
              <p className="text-[12px] font-semibold text-white">
                {disabled ? "Check-in is closed" : "Ready to read a pass"}
              </p>
              <p className="max-w-[34ch] text-[10px] leading-relaxed text-white/60">
                {disabled
                  ? "A Church Admin has to open this event before passes can be scanned."
                  : status === "starting"
                    ? "Allow camera access if the browser asks."
                    : "Hold the member's card in front of the camera, or let them type their number below."}
              </p>
              {!disabled && status !== "starting" && (
                <Button
                  type="button"
                  size="sm"
                  className="mt-1 h-8 text-[11px]"
                  disabled={scanning}
                  onClick={() => void start()}
                >
                  <Camera className="mr-1 h-3.5 w-3.5" /> Start camera
                </Button>
              )}
            </div>
          )}

          {/* Live: brackets and one slow beam, so the stage never looks dead. */}
          {live && problem !== "dark" && (
            <>
              <div className="scan-frame" aria-hidden />
              <div className="scan-beam" aria-hidden />
            </>
          )}

          {live && problem === "dark" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-slate-950 px-4 text-center">
              <CameraOff className="h-5 w-5 text-amber-300" />
              <span className="text-[12px] font-semibold text-amber-300">The camera is sending a black picture.</span>
              <span className="max-w-[36ch] text-[10px] leading-relaxed text-white/70">
                Check the lens is not covered or disabled, close any other app using the camera, or scan a photo of the pass below.
              </span>
            </div>
          )}

          {/* A landed read: a brief green wash and a tick, then back to reading. */}
          {flash && (
            <div className="absolute inset-0 flex items-center justify-center bg-emerald-500/25" aria-hidden>
              <span className="scan-landed grid h-14 w-14 place-items-center rounded-full bg-emerald-500 text-white shadow-lg">
                <Check className="h-6 w-6" />
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Status line and the secondary ways in. */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-background px-3 py-2">
        <p className="flex min-w-0 items-center gap-1.5 text-[10px] text-muted-foreground">
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              problem === "dark" || problem === "no-picture"
                ? "bg-amber-500"
                : live
                  ? "bg-emerald-500"
                  : status === "starting"
                    ? "bg-sky-500"
                    : "bg-muted-foreground/40"
            }`}
            aria-hidden
          />
          <span className="truncate">{statusText}</span>
        </p>
        <div className="flex items-center gap-1.5">
          {live && (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-[11px]"
                disabled={disabled}
                onClick={() => void switchCamera()}
              >
                <RefreshCw className="mr-1 h-3 w-3" /> Switch
              </Button>
              <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={stop}>
                <CameraOff className="mr-1 h-3 w-3" /> Stop
              </Button>
            </>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 text-[11px]"
            disabled={disabled || scanning}
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="mr-1 h-3 w-3" /> Photo
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void scanPhoto(file);
            }}
          />
        </div>
      </div>

      {status === "error" && hint && (
        <p className="border-t border-amber-200 bg-amber-50 px-3 py-2 text-[10px] leading-relaxed text-amber-800">{hint}</p>
      )}
    </div>
  );
}
