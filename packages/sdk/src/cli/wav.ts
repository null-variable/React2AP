// The 32-bit float WAV files that the runner writes.
export interface Sound {
  sampleRate: number;
  /** One array for each channel, all of the same length. */
  channels: Float32Array[];
}

const floatFormat = 3;

/** Returns nothing for any other kind of file. */
export function readWav(bytes: Buffer): Sound | undefined {
  const isRiff = bytes.length >= 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WAVE';
  if (!isRiff) return undefined;
  let format: { channelCount: number; sampleRate: number } | undefined;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const name = bytes.toString('latin1', at, at + 4);
    const size = bytes.readUInt32LE(at + 4);
    const start = at + 8;
    if (start + size > bytes.length) return undefined;
    if (name === 'fmt ') {
      if (size < 16 || bytes.readUInt16LE(start) !== floatFormat || bytes.readUInt16LE(start + 14) !== 32) return undefined;
      format = { channelCount: bytes.readUInt16LE(start + 2), sampleRate: bytes.readUInt32LE(start + 4) };
    }
    if (name === 'data') {
      if (!format || format.channelCount === 0) return undefined;
      const { channelCount, sampleRate } = format;
      const frames = Math.floor(size / 4 / channelCount);
      const channels = Array.from({ length: channelCount }, (_, channel) =>
        Float32Array.from({ length: frames }, (_, i) => bytes.readFloatLE(start + (i * channelCount + channel) * 4)),
      );
      return { sampleRate, channels };
    }
    at = start + size + (size % 2);
  }
  return undefined;
}

/** The sounds have the same shape. A sample that is not a number counts as an infinite difference. */
export function compare(sound: Sound, expected: Sound) {
  let largest = 0;
  let frame = 0;
  let channel = 0;
  const channels = sound.channels.map((samples, c) =>
    samples.map((sample, i) => {
      const difference = sample - expected.channels[c]![i]!;
      const size = Number.isNaN(difference) ? Infinity : Math.abs(difference);
      if (size > largest) [largest, frame, channel] = [size, i, c];
      return difference;
    }),
  );
  return { largest, frame, channel, channels };
}

export function writeWav({ sampleRate, channels }: Sound): Buffer {
  const frameSize = channels.length * 4;
  const size = (channels[0]?.length ?? 0) * frameSize;
  const bytes = Buffer.alloc(44 + size);
  bytes.write('RIFF', 0, 'latin1');
  bytes.writeUInt32LE(36 + size, 4);
  bytes.write('WAVEfmt ', 8, 'latin1');
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(floatFormat, 20);
  bytes.writeUInt16LE(channels.length, 22);
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * frameSize, 28);
  bytes.writeUInt16LE(frameSize, 32);
  bytes.writeUInt16LE(32, 34);
  bytes.write('data', 36, 'latin1');
  bytes.writeUInt32LE(size, 40);
  channels.forEach((samples, channel) =>
    samples.forEach((sample, i) => bytes.writeFloatLE(sample, 44 + i * frameSize + channel * 4)),
  );
  return bytes;
}
