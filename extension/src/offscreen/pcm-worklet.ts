declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}
declare function registerProcessor(name: string, processorCtor: new () => AudioWorkletProcessor): void;

class PcmProcessor extends AudioWorkletProcessor {
  private buffer: Float32Array[] = [];
  private samples = 0;
  private readonly target = 640; // 40ms at 16kHz

  override process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const channel = input[0];
    if (!channel) return true;
    this.buffer.push(new Float32Array(channel));
    this.samples += channel.length;
    if (this.samples >= this.target) {
      const merged = new Float32Array(this.samples);
      let off = 0;
      for (const b of this.buffer) { merged.set(b, off); off += b.length; }
      this.port.postMessage(merged);
      this.buffer = [];
      this.samples = 0;
    }
    return true;
  }
}

registerProcessor("pcm-processor", PcmProcessor);
