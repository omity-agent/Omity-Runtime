import { isUtf8 } from "node:buffer";

import { detect } from "chardet";
import { decode, encodingExists } from "iconv-lite";

import { localize } from "../../../i18n/server";
export class ProcessOutputCapture {
  private bytes = Buffer.alloc(0);
  private totalBytes = 0;
  constructor(private readonly maximum: number) {}
  private get capturedBytes() {
    return Math.min(this.totalBytes, this.maximum);
  }
  readonly append = (value: unknown) => {
    const input = value instanceof Uint8Array ? value : Buffer.from(String(value));
    this.totalBytes += input.length;
    if (this.maximum === 0) {
      return;
    }
    if (this.capturedBytes > this.bytes.length) {
      const capacity = Math.min(this.maximum, Math.max(this.capturedBytes, this.bytes.length * 2)),
        expanded = Buffer.alloc(capacity);
      if (input.length < this.maximum) {
        this.bytes.copy(expanded);
      }
      this.bytes = expanded;
    }
    const chunk = input.length > this.maximum ? input.subarray(-this.maximum) : input,
      offset = (this.totalBytes - chunk.length) % this.maximum,
      contiguous = this.maximum - offset;
    if (chunk.length <= contiguous) {
      this.bytes.set(chunk, offset);
    } else {
      this.bytes.set(chunk.subarray(0, contiguous), offset);
      this.bytes.set(chunk.subarray(contiguous));
    }
  };
  text() {
    const size = this.capturedBytes;
    if (size === 0) {
      return "";
    }
    const truncated = this.totalBytes > size,
      start = truncated ? this.totalBytes % size : 0,
      bytes =
        start === 0
          ? this.bytes.subarray(0, size)
          : Buffer.concat([this.bytes.subarray(start), this.bytes.subarray(0, start)], size),
      utf8 = truncated ? withoutLeadingContinuationBytes(bytes) : bytes,
      value = (isUtf8(utf8) ? utf8.toString("utf8") : decodeDetected(bytes)).trim();
    return truncated && value ? localize("mcp:client.outputTruncated", { output: value }) : value;
  }
  snapshot() {
    const { capturedBytes } = this;
    return {
      capturedBytes,
      discardedBytes: this.totalBytes - capturedBytes,
      text: this.text(),
    };
  }
}
function decodeDetected(bytes: Buffer) {
  const encoding = detect(bytes);
  if (encoding === null) {
    return localize("mcp:client.stderrEncodingUnknown", {
      hexBytes: bytes.toString("hex"),
    });
  }
  if (!encodingExists(encoding)) {
    return localize("mcp:client.stderrEncodingUnsupported", {
      encoding: String(encoding),
      hexBytes: bytes.toString("hex"),
    });
  }
  return decode(bytes, encoding);
}
function withoutLeadingContinuationBytes(bytes: Buffer) {
  let offset = 0;
  while (offset < Math.min(bytes.length, 3) && (bytes[offset]! & 192) === 128) {
    offset += 1;
  }
  return bytes.subarray(offset);
}
