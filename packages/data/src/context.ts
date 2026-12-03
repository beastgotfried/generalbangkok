import type { SiteContext } from '@sitelens/domain';
import contextJson from './context.json';
import ariJson from './sites/ari.json';
import bangRakJson from './sites/bang-rak.json';

/**
 * Immutable contexts normalized from bounded OpenStreetMap extracts.
 *
 * Every fixture is a Derivative Database under ODbL 1.0. Fixtures are read at
 * module load and never fetched at application startup. Run
 * `node scripts/data/refresh-context.mjs --site bang-rak|ari` to update one.
 *
 * `siteContext` is the default Silom, Bang Rak snapshot. `siteContexts` lists
 * Bang Rak first, then Ari. Ari stays available as a second real context.
 */
export const bangRakContext: SiteContext = bangRakJson as unknown as SiteContext;
export const ariContext: SiteContext = ariJson as unknown as SiteContext;

/** Default context snapshot. */
export const siteContext: SiteContext = contextJson as unknown as SiteContext;

/** All real contexts in selector order: Bang Rak first, then Ari. */
export const siteContexts: SiteContext[] = [bangRakContext, ariContext];

export default siteContext;
