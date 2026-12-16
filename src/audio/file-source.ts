import type { PlaybackSource } from './source.ts';

export class FileSource implements PlaybackSource {
  private readonly context: AudioContext;
  private readonly output: GainNode;
  private readonly buffer: AudioBuffer;
  private node: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private ended: () => void = () => {};

  private constructor(context: AudioContext, buffer: AudioBuffer) {
    this.context = context;
    this.buffer = buffer;
    this.output = context.createGain();
  }

  static async load(context: AudioContext, url: string): Promise<FileSource> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Cannot load ${url}: HTTP ${response.status}`);
    return new FileSource(context, await context.decodeAudioData(await response.arrayBuffer()));
  }

  async play(): Promise<void> {
    this.stop();
    await this.context.resume();
    const node = this.context.createBufferSource();
    node.buffer = this.buffer;
    node.connect(this.output);
    node.onended = () => {
      node.disconnect();
      this.node = null;
      this.ended();
    };
    this.startedAt = this.context.currentTime;
    node.start();
    this.node = node;
  }

  stop(): void {
    if (!this.node) return;
    this.node.onended = null;
    this.node.stop();
    this.node.disconnect();
    this.node = null;
  }

  onEnded(cb: () => void): void {
    this.ended = cb;
  }

  getAudioNode(): AudioNode {
    return this.output;
  }

  currentTime(): number {
    return this.node ? this.context.currentTime - this.startedAt : 0;
  }
}
