export const AUTHOR = 'Okay Aşcı';
export const STUDENT_NO = '1900004115';
export const COURSE = 'SEN0415 Advanced Web Programming';

export type DrawStyle = 'line' | 'area' | 'points';
export type Detector = 'autoencoder' | 'zscore' | 'both';

export interface AiOptions {
  enabled: boolean;
  detector: Detector;
  /** 1 (only extreme points) .. 10 (flags a lot) */
  sensitivity: number;
  /** points per autoencoder input window */
  windowSize: number;
  epochs: number;
  /** name of an optional boolean/number field with ground-truth labels */
  labelField: string;
}

export interface PulseOptions {
  title: string;
  drawStyle: DrawStyle;
  lineWidth: number;
  fillOpacity: number;
  showPoints: boolean;
  showLegend: boolean;
  showStats: boolean;
  showThresholds: boolean;
  showStudentNo: boolean;
  anomalyColor: string;
  ai: AiOptions;
}

export const DEFAULT_AI: AiOptions = {
  enabled: true,
  detector: 'both',
  sensitivity: 5,
  windowSize: 12,
  epochs: 40,
  labelField: 'anomaly',
};

export const DEFAULT_OPTIONS: PulseOptions = {
  title: '',
  drawStyle: 'line',
  lineWidth: 2,
  fillOpacity: 15,
  showPoints: false,
  showLegend: true,
  showStats: true,
  showThresholds: false,
  showStudentNo: true,
  anomalyColor: 'red',
  ai: DEFAULT_AI,
};
