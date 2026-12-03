// Text-to-speech through the device's Persian voice. Persian script is used for audio
// only and is never shown on screen.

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

export const ttsAvailable = () => !!(voice || pick());
export const voiceName = () => (ttsAvailable() ? `${voice.name} (${voice.lang})` : null);

export function speak(text, rate = 0.85) {
  if (!text || !ttsAvailable()) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang || 'fa-IR';
  u.rate = rate;
  speechSynthesis.speak(u);
  return true;
}
