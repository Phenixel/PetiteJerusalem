import { ref, type Ref } from "vue";

/**
 * A camera shown in a window: the tefillin mirror (the front camera) and
 * « Trouver la lune » (the back one).
 *
 * What both must get right, here once:
 * - the request leaves in the gesture that opens the window (the caller
 *   starts it from a synchronous `watch`): Safari shows its prompt only
 *   while the touch is still "active";
 * - a refusal is told apart from an absence (`denied`, `unavailable`): they
 *   are not fixed the same way;
 * - a window closed while the camera was starting gives the device back
 *   (`wanted`), even when it was opened again meanwhile (`opening`), and
 *   `stop` turns it off: a camera left on is a green dot on the phone of
 *   someone praying, and a battery that melts.
 *
 * Nothing is recorded or sent: the picture stays in the page.
 */
export type CameraStatus = "idle" | "starting" | "live" | "denied" | "unavailable";

/** What Chrome adds to a camera track, absent from the DOM types. */
interface FocusCapabilities extends MediaTrackCapabilities {
  focusMode?: string[];
  focusDistance?: { min: number; max: number };
}

/**
 * Sets the focus on the far distance, once and for all: at night the
 * autofocus finds nothing to hold on to, and hunts. Chrome and the Android
 * app only; elsewhere, or if the lens refuses, the autofocus stays.
 *
 * The focus goes alone in its request: Chrome refuses it mixed with a size,
 * and keeps the size already given.
 */
async function focusFar(track: MediaStreamTrack | undefined): Promise<void> {
  const can = track?.getCapabilities?.() as FocusCapabilities | undefined;
  const far = can?.focusDistance?.max;
  if (!track || !far || !can?.focusMode?.includes("manual")) return;
  const focus = { focusMode: "manual", focusDistance: far } as MediaTrackConstraintSet;
  await track.applyConstraints({ advanced: [focus] }).catch(() => {});
}

/**
 * The phone's main back camera, when the browser has opened another one.
 * Chrome on Android lists each lens apart ("camera2 2, facing back") and may
 * pick the ultra-wide one, softer and darker at night, with a field of view
 * the finder does not expect. Android numbers the main one 0. The names are
 * only given once the camera is allowed: hence after the first opening.
 */
const ANDROID_BACK = /^camera2? (\d+), facing back$/;

async function mainBackCamera(opened: MediaStreamTrack | undefined): Promise<string | null> {
  const number = ANDROID_BACK.exec(opened?.label ?? "")?.[1];
  if (!number || number === "0") return null;
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  return devices.find((d) => ANDROID_BACK.exec(d.label)?.[1] === "0")?.deviceId || null;
}

/** What the window asks of the back camera aimed at the sky. */
interface CameraOptions {
  /** The main lens, focused far away. */
  far?: boolean;
}

export function useCameraStream(
  camera: MediaTrackConstraints,
  wanted: () => boolean,
  options: CameraOptions = {},
): {
  status: Ref<CameraStatus>;
  video: Ref<HTMLVideoElement | null>;
  start: () => Promise<void>;
  stop: () => void;
} {
  const status = ref<CameraStatus>("idle");
  const video = ref<HTMLVideoElement | null>(null);
  let stream: MediaStream | null = null;
  /** The latest opening: an earlier one that ends after it gives its camera back. */
  let opening = 0;

  const release = (given: MediaStream | null): void =>
    given?.getTracks().forEach((track) => track.stop());

  function stop(): void {
    opening++;
    release(stream);
    stream = null;
    if (video.value) video.value.srcObject = null;
    status.value = "idle";
  }

  const open = (video: MediaTrackConstraints): Promise<MediaStream> =>
    navigator.mediaDevices.getUserMedia({ video, audio: false });

  async function start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      status.value = "unavailable";
      return;
    }
    release(stream);
    stream = null;
    const mine = ++opening;
    const current = (): boolean => mine === opening && wanted();
    status.value = "starting";
    let given: MediaStream | null = null;
    try {
      given = await open(camera);
      const main = options.far ? await mainBackCamera(given.getVideoTracks()[0]) : null;
      if (main && current()) {
        // Android opens one back camera at a time: the first is given back.
        release(given);
        given = await open({ ...camera, facingMode: undefined, deviceId: { exact: main } }).catch(
          () => open(camera),
        );
      }
    } catch (error) {
      if (mine !== opening) return;
      const name = error instanceof Error ? error.name : "";
      status.value =
        name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable";
      return;
    }
    // Closed while the camera was starting: show nothing, give it back. The
    // status is then the business of the opening that came after, if any.
    if (!current()) {
      release(given);
      if (mine === opening) stop();
      return;
    }
    stream = given;
    status.value = "live";
    if (options.far) void focusFar(stream.getVideoTracks()[0]);
    // The <video> only exists once the status is "live".
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (!video.value || !stream) return;
    video.value.srcObject = stream;
    // On iOS playback does not always start by itself, even muted and inline.
    await video.value.play().catch(() => {
      // Refused: the picture stays still, the reader can reopen.
    });
  }

  return { status, video, start, stop };
}
