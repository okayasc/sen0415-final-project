export const AUTHOR = 'Okay Aşcı';
export const STUDENT_NO = '1900004115';

export interface RoomOptions {
  /** dashboard variable that is set when a card is clicked ('' = clicking only highlights) */
  variableName: string;
  /** label of the series whose value is written into the variable */
  labelName: string;
  showSparkline: boolean;
  showRange: boolean;
  minCardWidth: number;
}

export const DEFAULT_OPTIONS: RoomOptions = {
  variableName: 'sensor',
  labelName: 'sensor',
  showSparkline: true,
  showRange: true,
  minCardWidth: 190,
};
