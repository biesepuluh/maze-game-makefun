// Procedural WebAudio sound bank: no audio files, no network.
// The context is created lazily on the first user gesture, so headless
// screenshot runs and autoplay policies never see an error.

export function createSoundBank() {
  let context = null;
  let master = null;
  let muted = false;
  let dripTimer = null;

  function ensureContext() {
    if (context) {
      if (context.state === 'suspended') context.resume().catch(() => {});
      return true;
    }
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return false;
      context = new AudioCtor();
      master = context.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(context.destination);
      startAmbience();
      return true;
    } catch {
      return false;
    }
  }

  function tone(freqFrom, freqTo, seconds, type, volume, delay) {
    if (!context || muted) return;
    const at = context.currentTime + (delay || 0);
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freqFrom, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqTo), at + seconds);
    gain.gain.setValueAtTime(volume || 0.18, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + seconds);
    osc.connect(gain).connect(master);
    osc.start(at);
    osc.stop(at + seconds + 0.02);
  }

  function noiseBurst(seconds, volume, filterFreq) {
    if (!context || muted) return;
    const length = Math.max(1, Math.floor(context.sampleRate * seconds));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq || 700;
    const gain = context.createGain();
    gain.gain.value = volume || 0.12;
    source.connect(filter).connect(gain).connect(master);
    source.start();
  }

  // Distant water drips: the cave breathing behind everything else.
  function startAmbience() {
    if (dripTimer) return;
    const drip = () => {
      if (context && !muted) tone(1150 + Math.random() * 500, 420, 0.16, 'sine', 0.035);
      dripTimer = setTimeout(drip, 2600 + Math.random() * 4200);
    };
    dripTimer = setTimeout(drip, 1800);
  }

  return {
    unlock() { ensureContext(); },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
    isMuted() { return muted; },
    step() { noiseBurst(0.05, 0.045, 500); },
    key() { tone(880, 880, 0.12, 'triangle', 0.2); tone(1318, 1318, 0.22, 'triangle', 0.2, 0.1); },
    flask() { tone(420, 760, 0.18, 'sine', 0.18); noiseBurst(0.12, 0.05, 1600); },
    door() { tone(196, 98, 0.5, 'sawtooth', 0.1); tone(659, 659, 0.3, 'triangle', 0.16, 0.32); },
    locked() { tone(160, 120, 0.14, 'square', 0.1); tone(160, 120, 0.14, 'square', 0.1, 0.18); },
    hit() { tone(320, 70, 0.35, 'sawtooth', 0.22); noiseBurst(0.25, 0.16, 900); },
    finish() {
      [523, 659, 784, 1046].forEach((freq, i) => tone(freq, freq, 0.34, 'triangle', 0.2, i * 0.13));
    },
    click() { tone(660, 520, 0.06, 'triangle', 0.1); },
    flare() { noiseBurst(0.4, 0.2, 2600); tone(520, 1240, 0.35, 'sawtooth', 0.07); },
    chalk() { noiseBurst(0.09, 0.09, 3400); tone(1500, 1100, 0.07, 'triangle', 0.05); },
    portal() { tone(240, 1560, 0.42, 'sine', 0.2); tone(1560, 480, 0.3, 'triangle', 0.12, 0.18); },
    spike() { noiseBurst(0.16, 0.2, 4200); tone(1900, 300, 0.18, 'square', 0.08); },
    firefly() { [1046, 1318, 1760].forEach((f, i) => tone(f, f, 0.16, 'sine', 0.14, i * 0.08)); },
    dash() { noiseBurst(0.22, 0.16, 2200); tone(900, 240, 0.2, 'sine', 0.12); },
    warden() { tone(98, 55, 0.9, 'sawtooth', 0.24); tone(147, 73, 0.9, 'square', 0.1, 0.08); noiseBurst(0.5, 0.12, 400); },
    shrine() { [784, 988, 1175, 1568].forEach((f, i) => tone(f, f, 0.3, 'triangle', 0.16, i * 0.11)); },
  };
}
