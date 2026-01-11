
export interface WordSlot {
  id: number;
  word: string;
  imageUrl: string;
}

export interface Round {
  id: number;
  theme: string;
  slots: WordSlot[];
}

export interface Challenge {
  name: string;
  description: string;
  rounds: Round[];
}

export type AppState = 'HOME' | 'CREATE' | 'PLAY' | 'PREVIEW';

export enum Step {
  CONFIG = 1,
  DESIGN = 2,
  FINISH = 3
}
