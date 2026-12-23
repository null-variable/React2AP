/** 32-bit floats, little endian, as Base64. */
export interface PackedFloats {
  f32: string;
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const sextets = new Uint8Array(128);
for (let i = 0; i < alphabet.length; ++i) sextets[alphabet.charCodeAt(i)] = i;

/**
 * Decodes into `last` when the length is the same, so that a stream makes no garbage. Browsers only run on little
 * endian machines, so the bytes are in the right order already.
 */
export function decodeFloats({ f32: text }: PackedFloats, last?: Float32Array): Float32Array {
  let letters = text.length;
  while (letters > 0 && text[letters - 1] === '=') --letters;
  const length = Math.floor((letters * 3) / 16);
  const floats = last?.length === length ? last : new Float32Array(length);
  const bytes = new Uint8Array(floats.buffer, floats.byteOffset, floats.byteLength);
  const sextet = (i: number) => (i < letters ? sextets[text.charCodeAt(i)]! : 0);
  // Writing past the end of a typed array does nothing, which is right for the padding.
  for (let from = 0, to = 0; from < letters; from += 4, to += 3) {
    const bits = (sextet(from) << 18) | (sextet(from + 1) << 12) | (sextet(from + 2) << 6) | sextet(from + 3);
    bytes[to] = bits >> 16;
    bytes[to + 1] = bits >> 8;
    bytes[to + 2] = bits;
  }
  return floats;
}
