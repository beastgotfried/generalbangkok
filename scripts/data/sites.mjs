/**
 * SiteLens context ingestion configurations.
 *
 * A configuration describes one bounded OpenStreetMap extract. The normalized
 * fixture is a Derivative Database under ODbL 1.0. No geometry is invented.
 * Every coordinate comes from the Overpass response or from the documented
 * projection of an OSM vertex.
 */

export const DEFAULT_SITE_SLUG = 'bang-rak';

export const SITE_CONFIGS = [
  {
    slug: 'bang-rak',
    id: 'bang-rak-silom',
    name: 'Silom',
    district: 'Bang Rak, Bangkok',
    center: [100.5285, 13.7285],
    halfContextM: 500,
    bbox: [100.5239, 13.724, 100.5331, 13.733],
    targetRoadWayId: 1366520600,
    roadSelection: 'straight-run',
    minTargetSegmentM: 190,
    maxRoadDeviationM: 1.5,
    default: true,
    sourceId: 'osm-overpass-bang-rak',
    sourceTitle: 'OpenStreetMap building and road extract around Silom, Bang Rak, Bangkok',
    osmUrl: 'https://www.openstreetmap.org/#map=16/13.7285/100.5285',
    contextNote:
      'Silom and Bang Rak have dense mapped footpaths, named non-service roads, and height or level tags on many buildings.',
  },
  {
    slug: 'ari',
    id: 'ari-phaya-thai',
    name: 'Ari',
    district: 'Phaya Thai, Bangkok',
    center: [100.5447, 13.7796],
    halfContextM: 700,
    bbox: [100.5382, 13.7733, 100.5512, 13.7859],
    targetRoadWayId: 124710070,
    roadSelection: 'longest-edge',
    minTargetSegmentM: 160,
    maxRoadDeviationM: 1.5,
    default: false,
    sourceId: 'osm-overpass-ari',
    sourceTitle: 'OpenStreetMap building and road extract around Ari, Phaya Thai, Bangkok',
    osmUrl: 'https://www.openstreetmap.org/#map=16/13.7796/100.5447',
    contextNote:
      'Ari is the first SiteLens context. It stays available as a second real region.',
  },
];

/** @param {string} slug */
export function getSiteConfig(slug) {
  const site = SITE_CONFIGS.find((candidate) => candidate.slug === slug);
  if (!site) {
    const names = SITE_CONFIGS.map((candidate) => candidate.slug).join(', ');
    throw new Error(`Unknown site "${slug}". Valid sites: ${names}.`);
  }
  return site;
}

export function getDefaultSiteConfig() {
  return getSiteConfig(DEFAULT_SITE_SLUG);
}
