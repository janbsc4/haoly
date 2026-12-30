/**
 * A quick run up a music box, from the moment the stamp lands: when each note starts, in
 * seconds, its pitch in hertz, how loud it is and how fast it fades. The last two ring on.
 */
const NOTES = [
  [0.145, 523.25, 0.5, 10],
  [0.193, 587.33, 0.6, 10],
  [0.241, 659.26, 0.7, 10],
  [0.289, 783.99, 0.8, 10],
  [0.337, 880, 0.9, 10],
  [0.385, 1046.5, 1, 5],
  [0.385, 1318.51, 0.45, 5],
] as const;
/** What makes it a music box: overtones, as [times the pitch, how loud, how much faster it fades]. */
const OVERTONES = [[1, 1, 1], [2, 0.3, 2], [4, 0.18, 3.4]] as const;
const SECONDS = 1.1;
const LOUDNESS = 0.176;
/** Enough for its highest overtone, and little to compute while the answer is on its way. */
export const SAMPLES_PER_SECOND = 16_000;

/**
 * The sound of a card moving to Mastered, without a file to download. The native apps
 * play the same one: `scripts/build_mac_data.mjs` saves it for them.
 */
export function chimeSamples(): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(Math.round(SECONDS * SAMPLES_PER_SECOND));
  for (const [start, pitch, strength, fading] of NOTES) {
    const first = Math.round(start * SAMPLES_PER_SECOND);
    for (const [times, loudness, faster] of OVERTONES) {
      // Each sample of a fading sine follows from the two before it. Asking for every sine
      // would hold up the answer on a slow phone.
      const angle = (2 * Math.PI * pitch * times) / SAMPLES_PER_SECOND;
      const kept = Math.exp((-fading * faster) / SAMPLES_PER_SECOND);
      const turn = 2 * kept * Math.cos(angle);
      let before = 0;
      let wave = kept * Math.sin(angle);
      for (let index = first + 1; index < samples.length; index += 1) {
        // Both ends are soft, because a sudden one clicks.
        const attack = Math.min(1, (index - first) / (0.002 * SAMPLES_PER_SECOND));
        const end = Math.min(1, (samples.length - index) / (0.12 * SAMPLES_PER_SECOND));
        samples[index] += LOUDNESS * strength * loudness * attack * end * wave;
        const next = turn * wave - kept * kept * before;
        before = wave;
        wave = next;
      }
    }
  }
  return samples;
}

let context: AudioContext | undefined;

/** Has to start from a tap or a key, or the browser keeps it silent. */
export function playChime(): void {
  if (typeof AudioContext === "undefined") return;
  try {
    context ??= new AudioContext();
    const samples = chimeSamples();
    const buffer = context.createBuffer(1, samples.length, SAMPLES_PER_SECOND);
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
