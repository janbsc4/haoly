/** Two bell notes a fifth apart: when each starts, in seconds, and its pitch in hertz. */
const NOTES = [[0.1, 880], [0.21, 1318.5]] as const;
/** What makes it a bell: overtones, as [times the pitch, how loud, how fast it fades]. */
const OVERTONES = [[1, 1, 7], [2, 0.35, 11], [3.01, 0.12, 18]] as const;
const SECONDS = 1;
const LOUDNESS = 0.2;

/**
 * The sound of a card moving to Mastered, without a file to download. The native apps
 * play the same one: `scripts/build_mac_data.mjs` saves it for them.
 */
export function chimeSamples(samplesPerSecond: number): Float32Array<ArrayBuffer> {
  return Float32Array.from({ length: SECONDS * samplesPerSecond }, (_, index) => {
    const now = index / samplesPerSecond;
    let sample = 0;
    for (const [start, pitch] of NOTES) {
      const age = now - start;
      if (age <= 0) continue;
      // Both ends are soft, because a sudden one clicks.
      const attack = Math.min(1, age / 0.004) * Math.min(1, (SECONDS - now) / 0.1);
      for (const [times, loudness, fading] of OVERTONES) {
        sample += attack * loudness * Math.exp(-fading * age) * Math.sin(2 * Math.PI * pitch * times * age);
      }
    }
    return sample * LOUDNESS;
  });
}

let context: AudioContext | undefined;

/** Has to start from a tap or a key, or the browser keeps it silent. */
export function playChime(): void {
  if (typeof AudioContext === "undefined") return;
  try {
    context ??= new AudioContext();
    const samples = chimeSamples(context.sampleRate);
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
    // Phones pause it while the app is in the background.
    void context.resume().catch(() => undefined);
  } catch {
    // No sound output. The card still moves.
  }
}
