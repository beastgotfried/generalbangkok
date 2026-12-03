import type { SiteContext } from '@sitelens/domain';
import bangRakJson from './sites/bang-rak.json';

/**
 * Immutable contexts normalized from bounded OpenStreetMap extracts.
 *
 * Every fixture is a Derivative Database under ODbL 1.0. Fixtures are read at
 * module load and never fetched at application startup. Run
 * `node scripts/data/refresh-context.mjs --site bang-rak|ari` to update one.
 *
 * Product scope is Silom, Bang Rak. Archived fixtures are imported by tests
 * directly and never enter the web application's dependency graph.
 */
export const bangRakContext: SiteContext = bangRakJson as unknown as SiteContext;

/** Default context snapshot. */
export const siteContext: SiteContext = bangRakContext;

/** Supported product contexts. A neighborhood is not a legal zoning area. */
export const siteContexts: readonly SiteContext[] = [bangRakContext];

export default siteContext;
