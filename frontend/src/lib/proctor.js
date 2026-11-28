import { FaceLandmarker } from "@mediapipe/tasks-vision";
import { AudioClassifier } from "@mediapipe/tasks-audio";

const MODELS = `${process.env.PUBLIC_URL}/proctor/models`;
const VISION_LOADER = new URL("@mediapipe/tasks-vision/vision_wasm_internal.js", import.meta.url).href;
const AUDIO_LOADER = new URL("@mediapipe/tasks-audio/audio_wasm_internal.js", import.meta.url).href;
const ASSETS = [
  { url: new URL("@mediapipe/tasks-vision/vision_wasm_internal.wasm", import.meta.url).href, size: 14665716 },
  { url: new URL("@mediapipe/tasks-audio/audio_wasm_internal.wasm", import.meta.url).href, size: 21979657 },
  { url: `${MODELS}/face_landmarker.task`, size: 3758596 },
  { url: `${MODELS}/yamnet.tflite`, size: 4126810 },
];
const TOTAL = ASSETS.reduce((sum, a) => sum + a.size, 0);
const CACHE = "placemate-proctor-1.2.3";
const HOLD_MS = { camera_off: 2000, mic_off: 2000, multiple_faces: 1000, no_face: 2500, looking_away: 2500 };
const MAX_YAW = 30;
const MAX_UP = 25;
const MAX_DOWN = 35;
const VOICE_SCORE = 0.45;
const VOICE = new Set(["Speech", "Child speech, kid speaking", "Conversation", "Narration, monologue", "Speech synthesizer",
  "Male speech, man speaking", "Female speech, woman speaking", "Whispering", "Shout", "Yell", "Chatter",
  "Hubbub, speech noise, speech babble", "Singing"]);
const DEG = 180 / Math.PI;

const MEDIA_ERRORS = {
  NotAllowedError: "Camera and microphone permission was denied. The test cannot start without both. Allow them in your browser's site settings, then try again.",
  SecurityError: "Camera and microphone permission was denied. The test cannot start without both. Allow them in your browser's site settings, then try again.",
  NotFoundError: "No camera or microphone was found on this device. The test needs both.",
  NotReadableError: "Your camera or microphone is being used by another app. Close it, then try again.",
  NotSupportedError: "This browser cannot use the camera and microphone. Open the test in a recent version of Chrome, Edge or Firefox.",
};

export const mediaErrorText = (e) => MEDIA_ERRORS[e?.name] || "The camera and microphone could not be started. Try again.";

export function requestMedia() {
  if (!navigator.mediaDevices?.getUserMedia) return Promise.reject(new DOMException("unsupported", "NotSupportedError"));
  return navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" }, audio: true });
}

async function download({ url }, onBytes) {
  const cache = window.caches ? await caches.open(CACHE) : null;
  const hit = cache ? await cache.match(url) : null;
  const res = hit || (await fetch(url));
  if (!res.ok || (res.headers.get("content-type") || "").includes("text/html")) throw new Error(`Monitor file missing: ${url}`);
  if (cache && !hit) cache.put(url, res.clone()).catch(() => {});
  const reader = res.body.getReader();
  const chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    onBytes(value.length);
  }
  return new Blob(chunks, { type: "application/wasm" });
}

async function loadModels(onProgress) {
  if (window.caches) (await caches.keys()).filter((k) => k.startsWith("placemate-proctor-") && k !== CACHE).forEach((k) => caches.delete(k));
  let loaded = 0;
  const bump = (n) => {
    loaded += n;
    onProgress(Math.min(99, Math.floor((loaded / TOTAL) * 100)));
  };
  const [visionWasm, audioWasm, faceModel, voiceModel] = await Promise.all(ASSETS.map((a) => download(a, bump)));
  const urls = [URL.createObjectURL(visionWasm), URL.createObjectURL(audioWasm)];
  const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer());
  const faces = await FaceLandmarker.createFromOptions(
    { wasmLoaderPath: VISION_LOADER, wasmBinaryPath: urls[0] },
    { baseOptions: { modelAssetBuffer: await bytes(faceModel) }, runningMode: "VIDEO", numFaces: 4, outputFacialTransformationMatrixes: true },
  );
  const voice = await AudioClassifier.createFromOptions(
    { wasmLoaderPath: AUDIO_LOADER, wasmBinaryPath: urls[1] },
    { baseOptions: { modelAssetBuffer: await bytes(voiceModel) }, maxResults: 8 },
  );
  urls.forEach((u) => URL.revokeObjectURL(u));
  onProgress(100);
  return { faces, voice };
}

const trackOff = (t) => !t || t.readyState !== "live" || t.muted || !t.enabled;

function lookingAway(matrix) {
  const m = matrix?.data;
  if (!m) return false;
  const yaw = Math.atan2(m[8], m[10]) * DEG;
  const pitch = Math.atan2(-m[9], Math.hypot(m[8], m[10])) * DEG;
  return Math.abs(yaw) > MAX_YAW || pitch < -MAX_UP || pitch > MAX_DOWN;
}

export async function createProctor(stream, onProgress) {
  const { faces, voice } = await loadModels(onProgress);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none";
  document.body.appendChild(video);
  video.srcObject = stream;
  await video.play();

  const listeners = new Set();
  let status = { faces: 0, away: false, voice: false, camOff: false, micOff: false };
  let since = {};
  let voiceHits = 0;
  let onViolation = null;

  const emit = (next) => {
    const changed = Object.keys(next).some((k) => next[k] !== status[k]);
    status = next;
    if (changed) listeners.forEach((fn) => fn(status));
  };

  const fire = (reason) => {
    const report = onViolation;
    onViolation = null;
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 360;
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((photo) => report(reason, photo), "image/jpeg", 0.7);
  };

  const held = (key, bad, t) => {
    if (!bad) {
      delete since[key];
      return false;
    }
    since[key] ??= t;
    return t - since[key] >= HOLD_MS[key];
  };

  const ctx = new AudioContext();
  await ctx.resume();
  const source = ctx.createMediaStreamSource(stream);
  const tap = ctx.createScriptProcessor(4096, 1, 1);
  const silent = ctx.createGain();
  silent.gain.value = 0;
  source.connect(tap);
  tap.connect(silent);
  silent.connect(ctx.destination);
  const win = new Float32Array(ctx.sampleRate);
  let fresh = 0;
  tap.onaudioprocess = (e) => {
    const chunk = e.inputBuffer.getChannelData(0);
    win.copyWithin(0, chunk.length);
    win.set(chunk, win.length - chunk.length);
    fresh += chunk.length;
    if (fresh < ctx.sampleRate / 2) return;
    fresh = 0;
    const heard = voice.classify(win, ctx.sampleRate).some((r) =>
      r.classifications[0].categories.some((c) => VOICE.has(c.categoryName) && c.score >= VOICE_SCORE));
    voiceHits = heard ? voiceHits + 1 : 0;
    emit({ ...status, voice: heard });
    if (onViolation && voiceHits >= 2) fire("voice");
  };

  const timer = setInterval(() => {
    const t = performance.now();
    const camOff = trackOff(stream.getVideoTracks()[0]);
    const micOff = trackOff(stream.getAudioTracks()[0]);
    let count = 0;
    let away = false;
    if (!camOff && video.readyState >= 2 && video.videoWidth) {
      const res = faces.detectForVideo(video, t);
      count = res.faceLandmarks.length;
      away = count === 1 && lookingAway(res.facialTransformationMatrixes[0]);
    }
    emit({ ...status, faces: count, away, camOff, micOff });
    if (!onViolation) return;
    const checks = [["camera_off", camOff], ["mic_off", micOff], ["multiple_faces", count > 1], ["no_face", !camOff && count === 0], ["looking_away", away]];
    const hit = checks.filter(([key, bad]) => held(key, bad, t))[0];
    if (hit) fire(hit[0]);
  }, 250);

  return {
    stream,
    subscribe(fn) {
      listeners.add(fn);
      fn(status);
      return () => listeners.delete(fn);
    },
    arm(report) {
      since = {};
      voiceHits = 0;
      win.fill(0);
      onViolation = report;
    },
    stop() {
      clearInterval(timer);
      onViolation = null;
      tap.onaudioprocess = null;
      if (ctx.state !== "closed") ctx.close();
      stream.getTracks().forEach((track) => track.stop());
      video.remove();
      faces.close();
      voice.close();
    },
  };
}
