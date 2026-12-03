import type { LandUseClass } from '@sitelens/domain';

/**
 * Shared by Plan, the minimap, 3D and the surroundings panel. Mapped land use
 * only: absent land-use tags stay absent rather than being treated as a class.
 * This is volunteer-contributed land use, never a zoning determination.
 */
export const LAND_USE_COLOR: Record<LandUseClass, string> = {
  residential: '#6b8fb5',
  commercial: '#c9975a',
  retail: '#c57060',
  industrial: '#9080a8',
  civic: '#75a396',
  green: '#6f9463',
  other: '#5d6a73',
};

export const LAND_USE_LABEL: Record<LandUseClass, string> = {
  residential: 'Residential',
  commercial: 'Commercial',
  retail: 'Retail',
  industrial: 'Industrial',
  civic: 'Civic',
  green: 'Open space',
  other: 'Other',
};
