<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "./icons/AppIcon.vue";
import AppModal from "./AppModal.vue";
import ArtMoon from "./art/ArtMoon.vue";
import CompassEight from "./CompassEight.vue";
import { closeMoonFinder, moonFinderOpen, moonSeeThrough } from "../composables/useMoonFinder";
import { useDeviceAttitude } from "../composables/useDeviceAttitude";
import { useCameraStream } from "../composables/useCameraStream";
import { screenAngle } from "../composables/useCompassHeading";
import { useZmanimLocation } from "../composables/useZmanimLocation";
import { useZmanimPlaceLabel } from "../composables/useZmanimPlaceLabel";
import { accuracyFromDegrees } from "../services/compassReading";
import { compassPoint } from "../services/kotelDirection";
import { moonSky, nextMoonrise, SYNODIC_MONTH } from "../services/moonSky";
import {
  edgeArrow,
  focalLength,
  litRotation,
  offAxis,
  onScreen,
  project,
  screenBasis,
  skyVector,
  type ScreenBasis,
  type Vec3,
} from "../services/moonFinder";
import { formatZmanDay, formatZmanTime, sameCivilDay } from "../services/zmanimService";
import { haptic } from "../services/haptics";
import { analyticsService } from "../services/analyticsService";

/**
 * « Trouver la lune »: the back camera over the whole screen, and the moon
 * placed on it.
 *
 * - **Off the screen, an arrow** on the edge, the way the phone must turn,
 *   as a game points to its next quest: not a compass to read, a direction
 *   to follow. Below the horizon, it points down into the ground: the moon
 *   is there, and the line under the picture says when it rises.
 * - **On the screen, the moon itself**: the drawing of the moon used across
 *   the app (ArtMoon), at tonight's phase, its lit side turned to the sun,
 *   inside a ring in the brand color. It is drawn larger than the real one
 *   (half a degree, a few pixels): it must be seen at once. Behind a
 *   building or a cloud, the drawing still shows where the moon is, and the
 *   reader knows to step aside. A button under the picture makes the
 *   drawing see-through, to look at the real moon inside the ring.
 * - **The compass unsure, an arc** through the moon, at its height, as wide
 *   as the compass may be off. Metal bends a compass by tens of degrees; the
 *   height comes from gravity and stays right. Very unsure, the words say
 *   how to set it right: a few steps away from the metal, then back.
 *
 * Under the picture, one line says what to do, the next where the moon is
 * (side, height), then the place of the computation, which can be changed:
 * the moon is close enough for the place to move it.
 *
 * What the finder cannot do, it says, and does what it still can: without a
 * camera (refused, a computer), the moon is placed on a drawn night sky;
 * without the phone's orientation, the line says where to look in words.
 *
 * Nothing is recorded or sent: the picture stays in the page, and the
 * camera goes off as soon as the window closes, or the page is left.
 */
const { t, locale } = useI18n();

// --- The place and the moon --------------------------------------------------

const { place, status: geoStatus, locateDevice } = useZmanimLocation();
const placeLabel = useZmanimPlaceLabel(place);

/** The instant of the computation: the moon moves its width in two minutes. */
const now = ref(new Date());
let clock: ReturnType<typeof setInterval> | null = null;

const sky = computed(() => moonSky(now.value, place.value.latitude, place.value.longitude));
const moonVec = computed<Vec3>(() => skyVector(sky.value));
const sunVec = computed<Vec3>(() => skyVector(sky.value.sun));
/** Its upper edge under the horizon: it cannot be seen tonight from here, yet. */
const belowHorizon = computed(() => sky.value.altitude < -0.25);
const waxing = computed(() => sky.value.age < SYNODIC_MONTH / 2);

const rise = computed(() =>
  belowHorizon.value ? nextMoonrise(now.value, place.value.latitude, place.value.longitude) : null,
);

/** "à 18:42", "demain à 05:10": when it rises, in the place's time. */
const riseLabel = computed(() => {
  const at = rise.value;
  if (!at) return null;
  const time = formatZmanTime(at, place.value.tzid, locale.value);
  if (sameCivilDay(place.value, at, now.value)) return t("textReading.moon.rise.today", { time });
  const tomorrow = new Date(now.value.getTime() + 86_400_000);
  if (sameCivilDay(place.value, at, tomorrow)) return t("textReading.moon.rise.tomorrow", { time });
  return t("textReading.moon.rise.on", {
    day: formatZmanDay(at, place.value.tzid, locale.value),
    time,
  });
});

const point = computed(() => t(`textReading.kotel.points.${compassPoint(sky.value.azimuth)}`));

/** Where it is, in words: always written, whatever the sensors give. */
const facts = computed(() => {
  if (belowHorizon.value) {
    return riseLabel.value
      ? t("textReading.moon.facts.belowRise", { point: point.value, when: riseLabel.value })
      : t("textReading.moon.facts.below", { point: point.value });
  }
  return t("textReading.moon.facts.above", {
    point: point.value,
    deg: Math.max(0, Math.round(sky.value.altitude)),
  });
});

// --- The camera ----------------------------------------------------------------

// `ideal` and not `exact`: a computer with one webcam gives that one rather
// than an error; the moon is then placed on its picture all the same.
const {
  status: camera,
  video,
  start: startCamera,
  stop: stopCamera,
} = useCameraStream(
  // Without a size, browsers give 640 × 480, stretched three times on a phone.
  {
    facingMode: { ideal: "environment" },
    width: { ideal: 1920 },
    height: { ideal: 1080 },
  },
  () => moonFinderOpen.value,
  { far: true },
);
const videoSize = shallowRef<{ width: number; height: number } | null>(null);

function onVideoSize(): void {
  const el = video.value;
  if (el && el.videoWidth > 0 && el.videoHeight > 0) {
    videoSize.value = { width: el.videoWidth, height: el.videoHeight };
  }
}

// --- How the phone is held -----------------------------------------------------

const {
  attitude,
  north,
  status: attitudeStatus,
  spread,
  proven,
  recalibrate,
  start: startAttitude,
  stop: stopAttitude,
} = useDeviceAttitude(() => place.value);

/** The screen, in CSS pixels: the finder covers it. */
const view = reactive({ width: 0, height: 0 });
function measure(): void {
  view.width = window.innerWidth;
  view.height = window.innerHeight;
}

/**
 * The screen's axes, eased from one frame to the next: the hand trembles,
 * the moon need not tremble with it. A third of the way each frame is
 * enough to follow a turn without lagging behind it.
 */
const basis = shallowRef<ScreenBasis | null>(null);
const EASE = 0.35;
let frame = 0;

function blend(a: Vec3, b: Vec3): Vec3 {
  const v: Vec3 = [
    a[0] + (b[0] - a[0]) * EASE,
    a[1] + (b[1] - a[1]) * EASE,
    a[2] + (b[2] - a[2]) * EASE,
  ];
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

function tick(): void {
  frame = requestAnimationFrame(tick);
  const held = attitude.value;
  if (!held) return;
  const target = screenBasis(held, screenAngle());
  const previous = basis.value;
  basis.value = previous
    ? {
        right: blend(previous.right, target.right),
        up: blend(previous.up, target.up),
        forward: blend(previous.forward, target.forward),
      }
    : target;
}

/** The sky can be drawn: the phone says where it points, and where the north is. */
const guided = computed(() => basis.value !== null && north.value);
const focal = computed(() => focalLength(view, camera.value === "live" ? videoSize.value : null));

/** Where the moon falls on the screen, if it does. */
const marker = computed(() => {
  if (!guided.value || !basis.value) return null;
  const at = project(basis.value, moonVec.value, focal.value, view);
  return onScreen(at, view, 8) ? at : null;
});

/** The arrow on the edge, while the moon is off the screen. */
const ARROW_MARGIN = 40;
const arrow = computed(() => {
  if (!guided.value || !basis.value || marker.value) return null;
  return edgeArrow(basis.value, moonVec.value, view, ARROW_MARGIN);
});

/**
 * Where the moon may be when the compass is unsure: the same height, on
 * either side. Under `SURE` degrees, the ring says it all; a poor compass must
 * be set right first.
 */
const SURE = 8;
const compassLevel = computed(() =>
  spread.value === null ? "unknown" : accuracyFromDegrees(spread.value),
);
const unsure = computed(() => guided.value && compassLevel.value === "low");
const reach = computed(() => {
  if (!guided.value || !basis.value || spread.value === null || spread.value <= SURE) return "";
  const side = Math.min(60, spread.value);
  const { azimuth, altitude } = sky.value;
  return skyLine(azimuth - side, azimuth + side, altitude);
});

/** The drawing turned so that its lit side faces the sun. */
const rotation = computed(() =>
  basis.value ? litRotation(basis.value, moonVec.value, sunVec.value, waxing.value) : 0,
);

/** The moon near the middle of the picture: found. */
const centered = computed(
  () => guided.value && basis.value !== null && offAxis(basis.value, moonVec.value) < 8,
);

/** A line of equal height across the picture, as an SVG path. */
function skyLine(from: number, to: number, altitude: number): string {
  let path = "";
  let pen = false;
  for (let azimuth = from; azimuth <= to; azimuth += 3) {
    const at = project(basis.value!, skyVector({ azimuth, altitude }), focal.value, view);
    if (!at || Math.abs(at.x) > view.width * 4 || Math.abs(at.y) > view.height * 4) {
      pen = false;
      continue;
    }
    path += `${pen ? "L" : "M"}${at.x.toFixed(1)} ${at.y.toFixed(1)}`;
    pen = true;
  }
  return path;
}

/** The horizon and its four cardinal points, drawn over the picture to give bearings. */
const horizon = computed(() => {
  if (!guided.value || !basis.value) return { path: "", labels: [] };
  const labels = (["n", "e", "s", "o"] as const).flatMap((key, i) => {
    const at = project(
      basis.value!,
      skyVector({ azimuth: i * 90, altitude: 0 }),
      focal.value,
      view,
    );
    return onScreen(at, view, 12) ? [{ key, x: at.x, y: at.y }] : [];
  });
  return { path: skyLine(0, 360, 0), labels };
});

// --- What the line under the picture says --------------------------------------

const status = computed(() => {
  if (attitudeStatus.value === "locked") return t("textReading.moon.status.locked");
  if (attitudeStatus.value === "asking" && !attitude.value)
    return t("textReading.moon.status.searching");
  if (!guided.value) return t("textReading.moon.status.unguided");
  if (unsure.value) return t("textReading.moon.status.unsure");
  if (marker.value) {
    return belowHorizon.value
      ? t("textReading.moon.status.belowFound")
      : t("textReading.moon.status.found");
  }
  return t("textReading.moon.status.follow");
});

/** Why the sky is not guided, or the picture is drawn, when that is the case. */
const notice = computed(() => {
  if (attitudeStatus.value === "denied") return t("textReading.moon.notice.orientationDenied");
  if (
    attitudeStatus.value === "unavailable" ||
    (attitudeStatus.value === "live" && !north.value && attitude.value !== null)
  ) {
    return t("textReading.moon.notice.noCompass");
  }
  if (unsure.value) return t("textReading.moon.notice.metal");
  if (camera.value === "denied") return t("textReading.moon.notice.cameraDenied");
  if (camera.value === "unavailable") return t("textReading.moon.notice.cameraUnavailable");
  return null;
});

// --- The compass: how sure it is, and setting it right --------------------------

const LEVEL_KEYS = {
  high: "textReading.kotel.accuracy.high",
  medium: "textReading.kotel.accuracy.medium",
  low: "textReading.kotel.accuracy.low",
} as const;

/** What the compass is worth, always written beside « Calibrer ». */
const compassLine = computed(() => {
  if (compassLevel.value === "unknown") return t("textReading.kotel.accuracy.unknown");
  return t("textReading.moon.compass.line", {
    level: t(LEVEL_KEYS[compassLevel.value]),
    deg: spread.value,
  });
});

const calibrating = ref(false);
let calibrationOpenedAt = 0;

/**
 * Calibrated: by the app's own reckoning where it can be done, else on the
 * device's word.
 */
const calibrated = computed(() => compassLevel.value === "high" && proven.value !== false);

function openCalibration(): void {
  recalibrate();
  calibrating.value = true;
  calibrationOpenedAt = Date.now();
  analyticsService.capture("moon_finder_calibration_opened", { spread: spread.value });
}

/** It took: a beat in the hand, and the moon comes back by itself. */
const CALIBRATED_RETURN_MS = 1100;
let returnTimer: ReturnType<typeof setTimeout> | null = null;
watch(calibrated, (now) => {
  if (!now || !calibrating.value) return;
  haptic("done");
  analyticsService.capture("moon_finder_calibrated", {
    seconds: Math.round((Date.now() - calibrationOpenedAt) / 1000),
  });
  returnTimer = setTimeout(closeCalibration, CALIBRATED_RETURN_MS);
});

function closeCalibration(): void {
  if (returnTimer) clearTimeout(returnTimer);
  returnTimer = null;
  calibrating.value = false;
}

// --- Opening and closing -------------------------------------------------------

let openedAt = 0;
let foundSent = false;

watch(centered, (now, before) => {
  if (!now || before) return;
  haptic("tick");
  if (!foundSent) {
    foundSent = true;
    analyticsService.capture("moon_finder_found", {
      seconds: Math.round((Date.now() - openedAt) / 1000),
      camera: camera.value === "live",
    });
  }
});

function start(): void {
  openedAt = Date.now();
  foundSent = false;
  now.value = new Date();
  measure();
  window.addEventListener("resize", measure);
  // Both in the gesture: Safari asks for neither one loop turn later. The
  // orientation first, whose request must leave before any `await`.
  void startAttitude();
  void startCamera();
  clock = setInterval(() => (now.value = new Date()), 5000);
  frame = requestAnimationFrame(tick);
}

function stop(): void {
  closeCalibration();
  stopCamera();
  videoSize.value = null;
  stopAttitude();
  if (clock) clearInterval(clock);
  clock = null;
  cancelAnimationFrame(frame);
  basis.value = null;
  window.removeEventListener("resize", measure);
}

/**
 * `flush: "sync"`: the camera and the orientation must be asked in the
 * gesture that opens the window (see TefilinMirror, useCompassHeading).
 */
watch(
  moonFinderOpen,
  (open) => {
    if (open) start();
    else stop();
  },
  { flush: "sync" },
);

onUnmounted(() => {
  stop();
  closeMoonFinder();
});

/** The button left when the opening gesture did not unlock the orientation. */
function enableOrientation(): void {
  void startAttitude(true);
}
</script>

<template>
  <AppModal
    :open="moonFinderOpen"
    :label="t('textReading.moon.title')"
    cross
    overlay-class="moonfinder-overlay"
    panel-class="moonfinder-panel"
    @close="closeMoonFinder"
  >
    <div class="moon-stage" :class="{ 'moon-stage-drawn': camera !== 'live' }">
      <video
        v-if="camera === 'live'"
        ref="video"
        class="moon-video"
        autoplay
        playsinline
        muted
        @loadedmetadata="onVideoSize"
        @resize="onVideoSize"
      ></video>

      <!-- The horizon and the cardinal points: where the sky starts, and
           which way is which, on the picture or on the drawn night. -->
      <svg
        v-if="guided"
        class="moon-horizon"
        :viewBox="`0 0 ${view.width} ${view.height}`"
        aria-hidden="true"
      >
        <path v-if="reach" :d="reach" class="moon-reach" data-testid="moon-reach" />
        <path v-if="horizon.path" :d="horizon.path" class="moon-horizon-line" />
        <text
          v-for="label in horizon.labels"
          :key="label.key"
          :x="label.x"
          :y="label.y - 8"
          class="moon-horizon-label"
          text-anchor="middle"
        >
          {{ t(`textReading.kotel.rose.${label.key}`) }}
        </text>
      </svg>

      <!-- The moon, where it is: tonight's phase, lit side to the sun. -->
      <div
        v-if="marker"
        class="moon-marker"
        :class="{ 'moon-marker-found': centered, 'moon-marker-see-through': moonSeeThrough }"
        :style="{ transform: `translate(${marker.x}px, ${marker.y}px)` }"
        data-testid="moon-marker"
      >
        <span class="moon-ring" aria-hidden="true"></span>
        <ArtMoon
          class="moon-art"
          :age="sky.age"
          :style="{ transform: `rotate(${rotation}deg)` }"
          aria-hidden="true"
        />
      </div>

      <!-- Off the screen: the arrow on the edge, the way to turn. -->
      <div
        v-if="arrow"
        class="moon-arrow"
        :style="{ transform: `translate(${arrow.x}px, ${arrow.y}px) rotate(${arrow.angle}deg)` }"
        data-testid="moon-arrow"
        aria-hidden="true"
      >
        <svg viewBox="0 0 40 40" width="40" height="40">
          <path d="M34 20 9 7l6 13-6 13z" />
        </svg>
      </div>

      <!-- Without the north, on the drawn sky only, the moon in the middle
           as a reminder of what to look for; the words below say where. On
           the camera's picture it would pass for the real one. -->
      <div v-if="!guided && camera !== 'live'" class="moon-still" aria-hidden="true">
        <ArtMoon class="moon-art" :age="sky.age" />
      </div>
    </div>

    <div v-if="calibrating" class="moon-panel" data-testid="moon-calibration">
      <CompassEight :done="calibrated" />
      <p class="moon-status" aria-live="polite">
        {{
          calibrated ? t("textReading.kotel.calibration.done") : t("textReading.moon.compass.eight")
        }}
      </p>
      <p class="moon-facts">{{ t("textReading.kotel.calibration.away") }}</p>
      <p class="moon-hint">{{ compassLine }}</p>
      <button type="button" class="moon-see-through" @click="closeCalibration">
        {{ t("textReading.moon.compass.back") }}
      </button>
    </div>
    <div v-else class="moon-panel" aria-live="polite">
      <p class="moon-status">{{ status }}</p>
      <p class="moon-facts">{{ facts }}</p>
      <p v-if="marker && !belowHorizon && !unsure" class="moon-hint">
        {{ t("textReading.moon.hint") }}
      </p>
      <!-- The drawing made see-through, to see the real moon behind it. -->
      <button
        v-if="marker"
        type="button"
        class="moon-see-through"
        :aria-pressed="moonSeeThrough"
        data-testid="moon-see-through"
        @click="moonSeeThrough = !moonSeeThrough"
      >
        <AppIcon name="eye" :size="15" />
        {{ t("textReading.moon.seeThrough") }}
      </button>
      <p v-if="notice" class="moon-hint">{{ notice }}</p>
      <button
        v-if="attitudeStatus === 'locked'"
        type="button"
        class="btn-primary moon-enable"
        @click="enableOrientation"
      >
        <AppIcon name="compass" :size="15" />
        {{ t("textReading.moon.enable") }}
      </button>
      <!-- The figures move all the time: a screen reader is not to follow them. -->
      <div v-if="guided" class="moon-place" aria-live="off">
        <span>{{ compassLine }}</span>
        <button
          type="button"
          class="moon-locate"
          data-testid="moon-calibrate"
          @click="openCalibration"
        >
          <AppIcon name="compass" :size="14" />
          {{ t("textReading.kotel.calibrate") }}
        </button>
      </div>
      <div class="moon-place">
        <span class="truncate">{{ placeLabel }}</span>
        <button
          type="button"
          class="moon-locate"
          :disabled="geoStatus === 'loading'"
          @click="locateDevice()"
        >
          <AppIcon
            :name="geoStatus === 'loading' ? 'spinner' : 'locate'"
            :size="14"
            :class="geoStatus === 'loading' ? 'animate-spin' : ''"
          />
          {{ geoStatus === "loading" ? t("zmanim.place.locating") : t("zmanim.place.useMine") }}
        </button>
      </div>
    </div>
  </AppModal>
</template>

<!-- The veil and the frame belong to AppModal, out of reach of the scoped
     styles: their rules are global, under names that belong to the finder. -->
<style>
.moonfinder-overlay {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: #000;
}

/* The whole screen: the picture is the window. */
.moonfinder-panel {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: #05070d;
  color: #fff;
}

/* The base's cross, laid over the picture: kept clear of the status bar,
   light on a dark disc so that it reads on a bright sky as on the night. */
.moonfinder-panel > .modal-cross-corner {
  top: calc(env(safe-area-inset-top) + 0.75rem);
  z-index: 3;
  color: #fff;
  background: rgb(0 0 0 / 0.45);
}
</style>

<style scoped>
.moon-stage {
  position: absolute;
  inset: 0;
  /* The moon's drawing keeps the colors it has on the night cards. */
  --moon-highland: #e2ded4;
  --moon-mare: #aaa597;
  --moon-mare-deep: #959186;
  --moon-bright: #f7f5ef;
  --moon-pit: #d6d2c8;
  --moon-dark: rgb(255 255 255 / 0.14);
}

/* No camera: a night sky, plain, like the night cards. */
.moon-stage-drawn {
  background: #0b1020;
}

.moon-video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.moon-horizon {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.moon-horizon-line {
  fill: none;
  stroke: rgb(255 255 255 / 0.55);
  stroke-width: 1.5;
  stroke-dasharray: 6 6;
  filter: drop-shadow(0 0 2px rgb(0 0 0 / 0.6));
}

/* As wide as the compass may be off, at the moon's height. */
.moon-reach {
  fill: none;
  stroke: var(--color-brand);
  stroke-width: 10;
  stroke-linecap: round;
  opacity: 0.45;
}

.moon-horizon-label {
  fill: #fff;
  font-size: 13px;
  font-weight: 700;
  paint-order: stroke;
  stroke: rgb(0 0 0 / 0.55);
  stroke-width: 3px;
}

/* The marker stands at the moon's point: its center there. */
.moon-marker {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  pointer-events: none;
}

.moon-art {
  position: absolute;
  width: 72px;
  height: 72px;
  left: -36px;
  top: -36px;
  filter: drop-shadow(0 0 10px rgb(255 255 255 / 0.45));
}

/* The ring in the brand color: seen on a pale evening sky as on asphalt. */
.moon-ring {
  position: absolute;
  width: 108px;
  height: 108px;
  left: -54px;
  top: -54px;
  border-radius: 9999px;
  border: 3px solid var(--color-brand);
  box-shadow:
    0 0 0 1px rgb(0 0 0 / 0.35),
    inset 0 0 0 1px rgb(0 0 0 / 0.35);
  transition: transform 0.25s ease;
}

/* See-through: a ghost of the phase, the real moon visible inside the ring. */
.moon-marker .moon-art {
  transition: opacity 0.2s ease;
}

.moon-marker-see-through .moon-art {
  opacity: 0.2;
  filter: none;
}

.moon-marker-found .moon-ring {
  transform: scale(1.12);
  border-width: 4px;
}

.moon-arrow {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  pointer-events: none;
}

.moon-arrow svg {
  position: absolute;
  left: -20px;
  top: -20px;
  fill: var(--color-brand);
  stroke: #fff;
  stroke-width: 2;
  stroke-linejoin: round;
  filter: drop-shadow(0 1px 4px rgb(0 0 0 / 0.5));
}

.moon-still {
  position: absolute;
  left: 50%;
  top: 38%;
}

/* What to do, where the moon is, where from: under the picture, on a dark
   strip that keeps the words readable on any picture. */
.moon-panel {
  position: absolute;
  inset-inline: 0;
  bottom: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.35rem;
  padding: 1rem 1.25rem calc(env(safe-area-inset-bottom) + 1rem);
  text-align: center;
  /* The line of the figure 8 (CompassEight), always on the dark strip here. */
  --color-line: rgb(255 255 255 / 0.4);
  /* No blur: over a moving picture it is drawn again at every frame. */
  background: rgb(5 7 13 / 0.82);
}

.moon-status {
  font-size: 1.05rem;
  font-weight: 700;
}

.moon-facts {
  font-size: 0.9rem;
  color: rgb(255 255 255 / 0.85);
}

.moon-hint {
  max-width: 26rem;
  font-size: 0.8rem;
  line-height: 1.45;
  color: rgb(255 255 255 / 0.7);
}

.moon-enable {
  margin-top: 0.25rem;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}

.moon-see-through {
  margin-top: 0.25rem;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.4rem 0.9rem;
  border-radius: 9999px;
  border: 1px solid rgb(255 255 255 / 0.35);
  font-size: 0.85rem;
  font-weight: 600;
  color: #fff;
}

.moon-see-through[aria-pressed="true"] {
  border-color: var(--color-brand);
  background: var(--color-brand);
  color: var(--color-on-brand);
}

.moon-place {
  margin-top: 0.4rem;
  display: flex;
  max-width: 100%;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  font-size: 0.8rem;
  color: rgb(255 255 255 / 0.7);
}

.moon-locate {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0.35rem;
  font-weight: 600;
  color: var(--color-brand);
}

.moon-locate:disabled {
  opacity: 0.6;
}

@media (prefers-reduced-motion: reduce) {
  .moon-ring,
  .moon-marker .moon-art {
    transition: none;
  }
}
</style>
