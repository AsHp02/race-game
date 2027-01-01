import { QualityLevel } from '../types';

export interface QualityPreset {
  level: QualityLevel;
  label: string;
  dprCap: number;
  shadowMapSize: number;
  planarScale: number;
  cubeMapSize: number;
  cubeUpdateInterval: number;
  bloomEnabled: boolean;
  petalCount: number;
}


export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: {
    level: 'low',
    label: 'Low',
    dprCap: 1.0,
    shadowMapSize: 1024,
    planarScale: 0.25,
    cubeMapSize: 0,
    cubeUpdateInterval: 999,
    bloomEnabled: false,
    petalCount: 240,
  },
  medium: {
    level: 'medium',
    label: 'Medium',
    dprCap: 1.5,
    shadowMapSize: 2048,
    planarScale: 0.5,
    cubeMapSize: 128,
    cubeUpdateInterval: 4,
    bloomEnabled: true,
    petalCount: 650,
  },
  high: {
    level: 'high',
    label: 'High',
    dprCap: 2.0,
    shadowMapSize: 4096,
    planarScale: 0.75,
    cubeMapSize: 256,
    cubeUpdateInterval: 2,
    bloomEnabled: true,
    petalCount: 1000,
  },
};
