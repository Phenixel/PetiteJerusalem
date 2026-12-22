<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { useFocusTrap } from "../composables/useFocusTrap";
import { pushOverlay } from "../composables/useOverlayStack";
import { lockPageScroll } from "../composables/usePageScrollLock";
import { useToast } from "../composables/useToast";
import { useWhatsNew, WHATS_NEW_VERSION, whatsNewVideoUrl } from "../composables/useWhatsNew";
import { analyticsService } from "../services/analyticsService";
import AppIcon from "./icons/AppIcon.vue";

/**
 * The "what's new" video, full screen (see useWhatsNew).
 *
 * At launch it stays invisible while it loads: offline, it never shows,
 * and comes back at a later launch. Opened by hand (the help center,
 * the address), it shows right away, with its poster.
 *
 * It starts with the sound; where the system refuses sound without a touch,
 * it plays muted and offers « Activer le son » ("Turn the sound on"): the
 * video is written to be read, the music only goes with it. At the end, « C'est
 * parti » ("Let's go") closes it, « Revoir la vidéo » plays it again and
 * « En savoir plus » ("Learn more") leads to the page of the version, its
 * passages and their questions (/aide/nouveautes/4.0). Opened from that
 * page, it starts at the passage asked for.
 * One leaves at any time, like the Android back gesture: by « Passer »
 * ("Skip") when it came on its own at launch, by « Fermer » ("Close") when
 * it was asked for.
 */

const { t, locale } = useI18n();
const toast = useToast();
const router = useRouter();
const { whatsNewSource, whatsNewPassage, closeWhatsNew } = useWhatsNew();

const source = whatsNewSource.value ?? "help";
const passage = whatsNewPassage.value;
const versionPage = `/aide/nouveautes/${WHATS_NEW_VERSION}`;
/** Opened from the page of the version: « En savoir plus » would lead back to it. */
const fromVersionPage = router.currentRoute.value.path === versionPage;
const src = whatsNewVideoUrl(locale.value);
const poster = whatsNewVideoUrl(locale.value, "jpg");

const video = ref<HTMLVideoElement | null>(null);
const ready = ref(false);
const muted = ref(false);
const ended = ref(false);
const progress = ref(0);
/** The furthest point reached, in seconds: how much of it was watched. */
let watched = 0;
let started = false;
/**
 * Twenty seconds without anything playable, then as long again as bytes keep
 * arriving, up to a minute in all. A file that is downloading slowly is worth
 * waiting for: nothing shows while it loads and the app stays usable behind
 * it. A request that brings nothing is not.
 */
const GIVE_UP_MS = 20000;
/** Three turns of that wait at most. */
const GIVE_UP_TURNS = 3;
let giveUp = 0;
let turnsLeft = GIVE_UP_TURNS;
/** A `progress` since the last turn: the download is advancing. */
let sawProgress = false;
/** When the wait started, to say how long it lasted. */
let waitStartedAt = 0;
/**
 * Why it did not load, reported with the way out (`via: error`): what the
 * player itself said, or the wait that ran out. The video is served by the
 * site, and the system can refuse it without a word in the webview (iOS
 * plays a file only from a server that answers byte ranges, see
 * docs/design.md): without this, the Error tracking only ever said that it
 * failed, never what failed.
 *
 * A wait that runs out says nothing by itself, so it carries how far the load
 * got: a request that answered nothing at all (`network_state` 2, nothing
 * buffered, no `progress`) is not a download too slow to finish in a minute.
 */
let failure: {
  error_source: "media" | "timeout";
  error_code: number | null;
  error_message: string | null;
  ready_state: number | null;
  network_state: number | null;
  buffered_seconds: number | null;
  waited_ms: number;
} | null = null;

/** At launch, nothing shows until the video can play. */
const visible = computed(() => source !== "launch" || ready.value);

/** Came on its own, it is skipped; asked for, it is closed. */
const leaveLabel = computed(() =>
  source === "launch" && !ended.value ? t("whatsNew.skip") : t("whatsNew.close"),
);

/** Plays with the sound, or muted where the system wants a touch first. */
async function play(): Promise<void> {
  const el = video.value;
  if (!el) return;
  try {
    el.muted = muted.value;
    await el.play();
  } catch {
    el.muted = true;
    muted.value = true;
    await el.play().catch(() => {});
  }
}

/**
 * The metadata is there, the data is not: ask for the video, or it never
 * comes.
 *
 * WebKit does not honour `preload="auto"`: the element reads the metadata of
 * the file, then goes idle and waits to be played before it fetches one
 * second of media. Calling `play()` only from `onReady` therefore waited for
 * data that nothing would go and get, and the wait ran out on a video that
 * was there for the asking. Every launch that ran out on v4.0.2, the first
 * release to report how far the load got (#419), says exactly that:
 * `ready_state: 1` (HAVE_METADATA), `network_state: 1` (NETWORK_IDLE) and
 * `buffered_seconds: 0`, so nothing was in flight, which is neither a request
 * that answered nothing (`network_state` 2 or 3) nor a download too slow to
 * finish (which keeps buffering seconds). Asking here starts the fetch.
 *
 * The screen still only appears once the video can play (`onReady`,
 * `onPlaying`): a video that really does not come still shows nothing.
 */
function onMetadata(): void {
  if (ready.value) return;
  if (passage && video.value) video.value.currentTime = passage.start;
  void play();
}

function onReady(): void {
  if (ready.value) return;
  ready.value = true;
  window.clearTimeout(giveUp);
  if (passage && video.value) video.value.currentTime = passage.start;
  void play();
}

function onPlaying(): void {
  // It is playing: the screen shows and the wait is over, whichever events
  // the webview sent to get here.
  ready.value = true;
  window.clearTimeout(giveUp);
  if (started) return;
  started = true;
  analyticsService.capture("whats_new_video_started", {
    version: WHATS_NEW_VERSION,
    source,
    muted: muted.value,
    passage: passage?.id ?? null,
  });
}

function onTime(): void {
  const el = video.value;
  if (!el || !el.duration) return;
  watched = Math.max(watched, el.currentTime);
  progress.value = el.currentTime / el.duration;
}

function onEnded(): void {
  ended.value = true;
  progress.value = 1;
}

function soundOn(): void {
  muted.value = false;
  if (video.value) video.value.muted = false;
}

function again(): void {
  ended.value = false;
  if (video.value) video.value.currentTime = 0;
  void play();
}

/** A touch on the video pauses it, another resumes it. */
function toggle(): void {
  const el = video.value;
  if (!el || ended.value) return;
  if (el.paused) void play();
  else el.pause();
}

/**
 * Leaves. `via`: `close` (« Passer », « Fermer »), `done` (« C'est parti »),
 * `more` (« En savoir plus »), `back` (Android back, Escape), `error` (the
 * video did not load).
 */
function close(via: "close" | "done" | "more" | "back" | "error"): void {
  analyticsService.capture("whats_new_video_closed", {
    version: WHATS_NEW_VERSION,
    source,
    via,
    watched_seconds: Math.round(watched),
    completed: ended.value,
    passage: passage?.id ?? null,
    ...(failure ?? {}),
  });
  // Not loaded at launch: it will be offered at a later launch.
  closeWhatsNew(!(via === "error" && source === "launch"));
}

/** « En savoir plus »: the page of the version, its passages and their questions. */
function learnMore(): void {
  close("more");
  void router.push(versionPage);
}

/**
 * It did not load: the player gave up (`media`), or twenty seconds went by
 * with nothing playable (`timeout`). `cause` is not the `source` above: that
 * one says where the video was opened from.
 */
function onError(cause: "media" | "timeout"): void {
  window.clearTimeout(giveUp);
  const el = video.value;
  const error = el?.error ?? null;
  failure = {
    error_source: cause,
    error_code: error?.code ?? null,
    error_message: error?.message ? error.message.slice(0, 200) : null,
    ready_state: el?.readyState ?? null,
    network_state: el?.networkState ?? null,
    buffered_seconds: bufferedSeconds(el),
    waited_ms: waitStartedAt ? Date.now() - waitStartedAt : 0,
  };
  if (source !== "launch") toast.error(t("whatsNew.failed"));
  close("error");
}

/** The seconds of video that have arrived, however they are cut up. */
function bufferedSeconds(el: HTMLVideoElement | null): number | null {
  const ranges = el?.buffered;
  if (!ranges) return null;
  let total = 0;
  for (let i = 0; i < ranges.length; i += 1) total += ranges.end(i) - ranges.start(i);
  return Math.round(total * 10) / 10;
}

/** Bytes are coming in: the next turn of the wait is worth it. */
function onProgress(): void {
  sawProgress = true;
}

/** One turn of the wait; another one as long as the download advances. */
function waitForTheVideo(): void {
  giveUp = window.setTimeout(() => {
    if (ready.value) return;
    turnsLeft -= 1;
    if (turnsLeft > 0 && sawProgress) {
      sawProgress = false;
      waitForTheVideo();
      return;
    }
    onError("timeout");
  }, GIVE_UP_MS);
}

/**
 * The app behind is held still only once the video is on screen.
 *
 * At launch nothing shows until the video can play, and that wait can last a
 * minute. Locking the page and taking the back gesture from the moment this
 * component mounts left the home page unable to scroll, under an overlay
 * nobody could see, and the back gesture closed that invisible overlay
 * instead of doing what it does on the home page. On iOS, where the 4.0
 * video did not load at all, that was every launch (see docs/design.md,
 * "The site must serve it cacheable").
 */
let removeOverlay: (() => void) | null = null;
let releaseScroll: (() => void) | null = null;
function holdTheApp(): void {
  if (removeOverlay) return;
  releaseScroll = lockPageScroll();
  removeOverlay = pushOverlay(() => close("back"));
}
function releaseTheApp(): void {
  if (!removeOverlay) return;
  releaseScroll?.();
  releaseScroll = null;
  removeOverlay();
  removeOverlay = null;
}
watch(
  visible,
  (shown) => {
    if (shown) holdTheApp();
  },
  { immediate: true },
);

// The keyboard comes in with the video, not before: while it loads at launch
// the screen is invisible and the app behind it is in use. It lands on the
// window, not on « Passer », which a touch of Enter would press.
const screen = ref<HTMLElement | null>(null);
const { keepFocus } = useFocusTrap(visible, screen, {
  onEscape: () => close("back"),
  initial: "root",
});
// The buttons at the foot change with the end of the video and the sound.
watch([ended, muted], () => void keepFocus());

onMounted(() => {
  waitStartedAt = Date.now();
  waitForTheVideo();
});

onBeforeUnmount(() => {
  window.clearTimeout(giveUp);
  releaseTheApp();
});
</script>

<template>
  <div
    ref="screen"
    tabindex="-1"
    class="fixed inset-0 edge-pad z-[95] flex flex-col bg-bg-beige outline-none transition-opacity duration-300 dark:bg-gray-900"
    :class="visible ? 'opacity-100' : 'pointer-events-none opacity-0'"
    role="dialog"
    aria-modal="true"
    :aria-label="t('whatsNew.ariaLabel')"
    :aria-hidden="visible ? undefined : 'true'"
  >
    <!-- How far along, and the way out. -->
    <header class="flex items-center gap-4 px-4 pb-3 pt-[calc(0.75rem+var(--safe-top))]">
      <div class="h-1 flex-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
        <div class="h-full rounded-full bg-primary" :style="{ width: `${progress * 100}%` }"></div>
      </div>
      <button type="button" class="btn btn-soft btn-sm" @click="close('close')">
        <AppIcon name="x" :size="16" />
        {{ leaveLabel }}
      </button>
    </header>

    <div class="relative min-h-0 flex-1">
      <video
        ref="video"
        class="h-full w-full object-contain"
        :src="src"
        :poster="poster"
        playsinline
        preload="auto"
        @loadedmetadata="onMetadata"
        @loadeddata="onReady"
        @canplay="onReady"
        @progress="onProgress"
        @playing="onPlaying"
        @timeupdate="onTime"
        @ended="onEnded"
        @error="onError('media')"
        @click="toggle"
      ></video>
      <div
        v-if="!ready && visible"
        class="absolute inset-0 flex items-center justify-center"
        aria-hidden="true"
      >
        <AppIcon name="spinner" :size="28" class="animate-spin text-primary" />
      </div>
    </div>

    <footer
      class="flex min-h-[4.5rem] flex-wrap items-center justify-center gap-3 px-4 pt-3 pb-[calc(1rem+var(--safe-bottom))]"
    >
      <template v-if="ended">
        <button type="button" class="btn btn-soft" @click="again">
          <AppIcon name="rotate-ccw" :size="16" />
          {{ t("whatsNew.again") }}
        </button>
        <button v-if="!fromVersionPage" type="button" class="btn btn-soft" @click="learnMore">
          <AppIcon name="help" :size="16" />
          {{ t("whatsNew.more") }}
        </button>
        <button type="button" class="btn btn-primary" @click="close('done')">
          {{ t("whatsNew.done") }}
        </button>
      </template>
      <button v-else-if="muted" type="button" class="btn btn-soft btn-sm" @click="soundOn">
        <AppIcon name="volume-x" :size="16" />
        {{ t("whatsNew.soundOn") }}
      </button>
    </footer>
  </div>
</template>
