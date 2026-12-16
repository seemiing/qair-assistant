/** M1 plays a file. M2 adds a stream from the backend behind the same interface. */
export interface PlaybackSource {
  play(): Promise<void>;
  stop(): void;
  onEnded(cb: () => void): void;
  getAudioNode(): AudioNode;
  /** Seconds since the start of the current playback. */
  currentTime(): number;
}
