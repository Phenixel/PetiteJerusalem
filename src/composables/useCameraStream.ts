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
 *   (`wanted`), and `stop` turns it off: a camera left on is a green dot on
 *   the phone of someone praying, and a battery that melts.
 *
 * Nothing is recorded or sent: the picture stays in the page.
 */
export type CameraStatus = "idle" | "starting" | "live" | "denied" | "unavailable";

export function useCameraStream(
  facingMode: ConstrainDOMString,
  wanted: () => boolean,
): {
  status: Ref<CameraStatus>;
  video: Ref<HTMLVideoElement | null>;
  start: () => Promise<void>;
  stop: () => void;
} {
  const status = ref<CameraStatus>("idle");
  const video = ref<HTMLVideoElement | null>(null);
  let stream: MediaStream | null = null;

  function stop(): void {
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    if (video.value) video.value.srcObject = null;
    status.value = "idle";
  }

  async function start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      status.value = "unavailable";
      return;
    }
    status.value = "starting";
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode }, audio: false });
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      status.value =
        name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable";
      return;
    }
    // Closed while the camera was starting: show nothing, give it back.
    if (!wanted()) {
      stop();
      return;
    }
    status.value = "live";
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
