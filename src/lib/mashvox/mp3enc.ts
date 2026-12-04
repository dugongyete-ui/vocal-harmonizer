/* MP3 encoder wrapper (@breezystack/lamejs — fork ESM-safe dari lamejs). */
import { Mp3Encoder } from "@breezystack/lamejs";

export function encodeMp3Lame(buffer: AudioBuffer, kbps = 192): Blob {
  const numCh = Math.min(2, buffer.numberOfChannels);
  const left = buffer.getChannelData(0);
  const right = numCh > 1 ? buffer.getChannelData(1) : null;

  const enc = new Mp3Encoder(numCh, buffer.sampleRate, kbps);
  const blockSize = 1152;
  const toInt16 = (f: Float32Array) => {
    const out = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) {
      const s = Math.max(-1, Math.min(1, f[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  };

  const l = toInt16(left);
  const r = right ? toInt16(right) : null;
  const chunks: Uint8Array[] = [];

  for (let i = 0; i < l.length; i += blockSize) {
    const lc = l.subarray(i, i + blockSize);
    const rc = r ? r.subarray(i, i + blockSize) : undefined;
    const buf =
      numCh > 1 && rc ? enc.encodeBuffer(lc, rc) : enc.encodeBuffer(lc);
    if (buf.length) chunks.push(new Uint8Array(buf));
  }
  const end = enc.flush();
  if (end.length) chunks.push(new Uint8Array(end));

  return new Blob(chunks as unknown as BlobPart[], { type: "audio/mpeg" });
}
