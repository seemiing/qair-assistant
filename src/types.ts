export type Style = 'normal' | 'emph' | 'alert';

export interface SentenceCue {
  id: string;
  text: string;
  style: Style;
  /** Measured on the audio clock. */
  startMs: number;
  durationMs: number;
  /** Live mode: the sentences to show together when this one starts (first of a group). */
  group?: { text: string; style: Style }[];
}

export type UiState = 'LISTENING' | 'THINKING' | 'SPEAKING';
