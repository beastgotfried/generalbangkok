import type { BuildingUse, Program } from '@sitelens/domain';

/**
 * A development type is a bundle of editable assumptions, not a rule. Every
 * value here is visible and overridable in the workspace.
 *
 * The set is deliberately small. Each type we offer is a claim that the rule
 * profile covers that use, and `BuildingUse` in the domain contract is the
 * limit of what the engine's open-space conditions actually distinguish.
 * Adding a type later is cheap; retracting one a user trusted is not.
 */
export interface DevelopmentType {
  id: BuildingUse;
  label: string;
  /** What choosing this type changes, so the preset is not a hidden assumption. */
  summary: string;
  defaults: Pick<Program, 'use' | 'floorHeightM'>;
  /** Share of gross floor area that becomes sellable or lettable. A market assumption. */
  efficiency: number;
  /** Typical unit of sale, for expressing scale. Null where area is the unit of sale. */
  averageUnitM2: number | null;
  assumptions: string[];
}

export const DEVELOPMENT_TYPES: readonly DevelopmentType[] = [
  {
    id: 'condominium',
    label: 'Condominium',
    summary: '3.2 m floor-to-floor, residential open-space minimum',
    defaults: { use: 'condominium', floorHeightM: 3.2 },
    efficiency: 0.82,
    averageUnitM2: 35,
    assumptions: [
      'Floor-to-floor 3.2 m is a market convention for Bangkok residential towers, not a regulated minimum.',
      'Efficiency 82% of gross floor area is a planning assumption; it is not derived from a layout.',
      'Average unit 35 m² expresses scale only. It does not model a saleable mix.',
    ],
  },
  {
    id: 'office',
    label: 'Office',
    summary: '3.6 m floor-to-floor, commercial open-space minimum',
    defaults: { use: 'office', floorHeightM: 3.6 },
    efficiency: 0.85,
    averageUnitM2: null,
    assumptions: [
      'Floor-to-floor 3.6 m is a market convention for Bangkok offices, not a regulated minimum.',
      'Efficiency 85% of gross floor area is a planning assumption; it is not derived from a core layout.',
      'Office area is let by area, so no unit count is implied.',
    ],
  },
];

export function developmentType(use: BuildingUse): DevelopmentType {
  const found = DEVELOPMENT_TYPES.find(type => type.id === use);
  if (!found) throw new Error(`No development type is defined for use ${use}.`);
  return found;
}

export interface SaleableEstimate {
  grossFloorAreaM2: number;
  efficiency: number;
  saleableAreaM2: number;
  /** Null for uses sold by area rather than by unit. */
  units: number | null;
}

/**
 * Translate gross floor area into the units a developer actually works in.
 * These are market assumptions layered on the assessment, never engine output,
 * and they must be labelled as such wherever they are shown.
 */
export function saleableEstimate(use: BuildingUse, grossFloorAreaM2: number): SaleableEstimate {
  const type = developmentType(use);
  const saleableAreaM2 = grossFloorAreaM2 * type.efficiency;
  return {
    grossFloorAreaM2,
    efficiency: type.efficiency,
    saleableAreaM2,
    units: type.averageUnitM2 ? Math.floor(saleableAreaM2 / type.averageUnitM2) : null,
  };
}
