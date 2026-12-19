export type Style = 'normal' | 'emph' | 'alert';

export interface SentenceCue {
  id: string;
  text: string;
  style: Style;
  /** Measured on the audio clock. */
  startMs: number;
  durationMs: number;
  /** Live mode: position in the reply, and (first sentence only) the whole reply's sentences. */
  index?: number;
  reply?: string[];
}

export type UiState = 'LISTENING' | 'THINKING' | 'SPEAKING';
