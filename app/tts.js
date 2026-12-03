// Text-to-speech through the device's Persian voice. Persian script is used for audio
// only and is never shown on screen.
//
// Android has no built-in Persian voice. With a third-party engine such as eSpeak NG installed,
// Chrome may not list it as a voice, but it will still speak if we ask for lang fa-IR. So there
// are two modes: "detected" (a Persian voice is listed) and "forced" (the learner turned it on
// in Settings and we speak with lang fa-IR and let the system pick the engine).

const FORCE_KEY = 'farsi.tts.force';
let voice = null;

function pick() {
  if (!('speechSynthesis' in window)) return null;
  const vs = speechSynthesis.getVoices();
  voice = vs.find((v) => v.lang && v.lang.toLowerCase().replace('_', '-').startsWith('fa')) || vs.find((v) => /persian|farsi/i.test(v.name)) || null;
  return voice;
}

if ('speechSynthesis' in window) {
  speechSynthesis.addEventListener?.('voiceschanged', pick);
  pick();
}

export const forced = () => {
  try {
    return localStorage.getItem(FORCE_KEY) === '1';
  } catch {
    return false;
  }
};
export const setForced = (on) => {
  try {
    localStorage.setItem(FORCE_KEY, on ? '1' : '0');
  } catch {}
};

/** A Persian voice is actually listed by the browser. */
export const ttsDetected = () => !!(voice || pick());
/** Show speaker buttons: a voice is listed, or the learner forced it on. */
export const ttsAvailable = () => 'speechSynthesis' in window && (ttsDetected() || forced());
export const voiceName = () => (ttsDetected() ? `${voice.name} (${voice.lang})` : forced() ? 'system default, asked for fa-IR (not listed by the browser)' : null);

/** What the browser reports, for the Settings diagnostics panel. */
export function diagnostics() {
  const supported = 'speechSynthesis' in window;
  const vs = supported ? speechSynthesis.getVoices() : [];
  return {
    supported,
    forced: forced(),
    detected: ttsDetected(),
    count: vs.length,
    voices: vs.slice(0, 40).map((v) => `${v.name} [${v.lang}]${v.localService ? '' : ' (online)'}`),
  };
}

export function speak(text, rate = 0.85) {
  if (!text || !ttsAvailable()) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (ttsDetected()) {
    u.voice = voice;
    u.lang = voice.lang || 'fa-IR';
  } else {
    u.lang = 'fa-IR';
  }
  u.rate = rate;
  speechSynthesis.speak(u);
  return true;
}
