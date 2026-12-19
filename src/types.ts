export type Style = 'normal' | 'emph' | 'alert';

export interface SentenceCue {
  id: string;
  text: string;
  style: Style;
  /** Measured on the audio clock. */
  startMs: number;
  durationMs: number;
}

export type UiState = 'LISTENING' | 'THINKING' | 'SPEAKING';
