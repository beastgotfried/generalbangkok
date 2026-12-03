import type { RuleProfile } from '@sitelens/domain';

/**
 * Reference screening profile for Bangkok comprehensive plan zone Y.9.
 *
 * The numeric FAR, OSR, road-band, height-plane, high-rise, and open-space
 * values below are transcribed from Thai primary texts. The profile status is
 * still `reference`: the parcel zone is not verified, and the omitted checks in
 * `scopeNotes` can change the result. This is not a legal opinion, a permit, or
 * a planning approval.
 *
 * Source anchors:
 * - 2013 Bangkok comprehensive plan, clause 16, printed page 35:
 *   FAR not more than 7:1; OSR not less than 4.5%.
 * - BMA building ordinance 2544, clauses 49, 50, 52, 54, and 55.
 * - MR33, clauses 1-6 (high-rise at 23.00 m; 6 m all-round setback).
 * - MR55, clauses 41, 44, and 50 (road bands; 2:1 plane; wall setbacks).
 */
export const referenceRules = {
  id: 'bkk-y9-reference',
  version: '2013-as-amended-2026.ref.2',
  zoneCode: 'Y.9',
  title: 'Bangkok comprehensive plan Y.9 (high-density residential) reference profile',
  status: 'reference',

  // Y.9 land-use clause: FAR not more than 7:1.
  farMax: 7,

  // Y.9 land-use clause: open space / total floor area not less than 4.5%.
  osrMinPercent: 4.5,

  // Assumption, not a transcribed rule. BMA clause 54 requires 2 m for floor
  // 2 and below or height up to 9 m, and 3 m for floor 3 and above or height
  // above 9 m. MR55 clause 50 requires 2 m up to 9 m and 3 m from 9 m to below
  // 23 m. A single 3 m value is conservative for lower and blank walls. The
  // 6 m high-rise rule is separate.
  sideSetbackM: 3,

  // Y.9 has no absolute height cap in the 2013 plan. Height is controlled by
  // the 2:1 plane and by the 23 m high-rise rules, not by a metre ceiling.
  absoluteHeightM: null,

  // Height at any point must not exceed 2 x the horizontal distance to the
  // opposite road boundary (BMA clause 49; MR55 clause 44). The engine treats
  // this as a straight-road screening plane. It must not use the centreline.
  roadHeightSlope: 2,

  // BMA clause 52 uses land area, not floor area:
  // - residential building: at least 30/100 of the land;
  // - other building, including office: at least 10/100 of the land.
  // MR55 clause 33 uses the largest floor area, but the BMA ordinance applies
  // in Bangkok. Both the 30/10 land test and the 4.5% GFA test apply.
  minimumOpenSpaceRatio: { condominium: 0.3, office: 0.1 },

  // MR33 clause 1: high-rise means 23.00 m or more, measured from ground to
  // roof floor. Clause 4: outermost boundary at least 6 m from other land or
  // a public road. Clause 2: base road width 10 m for GFA up to 30,000 m2;
  // 18 m above 30,000 m2. The profile uses 10 m and records the 18 m gap.
  highRise: { thresholdM: 23, minimumRoadWidthM: 10, setbackM: 6 },

  sources: [
    {
      id: 'bkk-plan-2013',
      title:
        'กฎกระทรวงให้ใช้บังคับผังเมืองรวมกรุงเทพมหานคร พ.ศ. 2556 (Bangkok comprehensive plan 2013), clause 16, printed p. 35',
      url: 'https://download.asa.or.th/03media/04law/cpa/mr56-bma-full.pdf',
      publisher:
        'Royal Gazette (ราชกิจจานุเบกษา), vol. 130, part 41 ก, 16 May 2013; PDF mirror by ASA',
      retrievedAt: '2026-12-03',
      clause: 'ข้อ ๑๖ (clause 16), ย. ๙ (Y.9)',
      page: 'pp. 33-35; the Y.9 row is on p. 35',
      publication: 'Royal Gazette vol. 130, part 41 ก',
      publishedAt: '2013-05-16',
      retrieval: 'mirror',
      note:
        'Y.9: FAR not more than 7:1; OSR not less than 4.5%; at least 50% of open space must be permeable for planting. The clause applies to all Y.9 sub-areas; the annex boundary descriptions do not change these values.',
    },
    {
      id: 'bkk-plan-amendment-2569',
      title:
        'ข้อบัญญัติกรุงเทพมหานคร เรื่อง ให้ใช้บังคับผังเมืองรวมกรุงเทพมหานคร พ.ศ. 2569 (BMA amendment ordinance 2026)',
      url: 'https://download.asa.or.th/03media/04law/cpa/bb69-bma.pdf',
      publisher:
        'Royal Gazette (ราชกิจจานุเบกษา), vol. 143, special part 66 ง, 13 March 2026; PDF mirror by ASA',
      retrievedAt: '2026-12-03',
      clause: 'ข้อ 33/1 (clause 33/1) and the factory exceptions',
      publication: 'Royal Gazette vol. 143, special part 66 ง',
      publishedAt: '2026-03-13',
      retrieval: 'ocr',
      note:
        'Amends factory exceptions in the 2013 plan and adds clause 33/1. No change to Y.9 clause 16 FAR/OSR was found. The PDF font map is broken, so the body was read with Thai OCR; verify the exact clause range against the gazette.',
    },
    {
      id: 'town-planning-act-2019',
      title:
        'พระราชบัญญัติการผังเมือง พ.ศ. 2562 (Town Planning Act 2019), section 111',
      url: 'https://download.asa.or.th/03media/04law/cpa/cpa62.pdf',
      publisher:
        'Royal Gazette (ราชกิจจานุเบกษา), vol. 136, part 71 ก, 29 May 2019; PDF mirror by ASA',
      retrievedAt: '2026-12-03',
      clause: 'section 111, with section 33',
      publication: 'Royal Gazette vol. 136, part 71 ก',
      publishedAt: '2019-05-29',
      retrieval: 'mirror',
      note:
        'Section 111 keeps pre-2019 comprehensive plan regulations in force until a new ministry notification or local ordinance replaces them. Section 33 allows a local ordinance. This reading is an interpretation, not a court ruling.',
    },
    {
      id: 'mr33',
      title:
        'กฎกระทรวง ฉบับที่ 33 (พ.ศ. 2535) ออกตามความในพระราชบัญญัติควบคุมอาคาร พ.ศ. 2522 (MR33, high-rise and extra-large buildings), clauses 1-6',
      url: 'https://download.asa.or.th/03media/04law/cba/mr/mr35-33-upd69.pdf',
      publisher:
        'Ministry of Interior; consolidated PDF mirror by ASA, updated 2026',
      retrievedAt: '2026-12-03',
      clause: 'ข้อ 1-6 (clauses 1 to 6)',
      publication:
        'Royal Gazette vol. 109, part 11; amended by MR50, vol. 114, part 67 ก, 11 November 1997',
      publishedAt: '1992-02-17',
      retrieval: 'mirror',
      note:
        'High-rise means 23.00 m or more. Clause 2: 12 m frontage on a public road at least 10 m wide; 18 m road for GFA above 30,000 m2; 12 m wide access. Clause 3: 6 m fire-access road. Clause 4: 6 m all-round from other land or public road. Clause 5: FAR 10:1. Clause 6: open space 30% residential and 10% other, of land area.',
    },
    {
      id: 'mr55',
      title:
        'กฎกระทรวง ฉบับที่ 55 (พ.ศ. 2543) ออกตามความในพระราชบัญญัติควบคุมอาคาร พ.ศ. 2522 (MR55, building types), clauses 33, 41, 44, and 50',
      url: 'https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68(bm).pdf',
      publisher:
        'Ministry of Interior; consolidated PDF mirror by ASA, updated 2025',
      retrievedAt: '2026-12-03',
      clause: 'ข้อ 33, 41, 44, 50, 51 (clauses 33, 41, 44, 50, 51)',
      publication: 'Royal Gazette vol. 117, part 75 ก',
      publishedAt: '2000-08-07',
      retrieval: 'mirror',
      note:
        'Clause 41: road setback bands. Clause 44: 2:1 height plane measured to the opposite road boundary. Clause 50: 2 m for walls with openings up to 9 m and 3 m from 9 m to below 23 m. Clause 33 measures open space against the largest floor area, while BMA clause 52 measures it against land area. Both instruments are in force; treating the BMA ordinance as the operative basis in Bangkok is an interpretation by this profile, not a settled question. Clause 51, added by MR68 in 2020, adds an all-round setback of one eighth of height, not less than 3 m and not more than 6 m.',
    },
    {
      id: 'bma-building-2544',
      title:
        'ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544 (BMA building ordinance 2001), clauses 5(4), 49, 50, 52, 54, and 55',
      url: 'https://webportal.bangkok.go.th/public/user_files_editor/75/basic_info/Laws/03_Yota/Legis_Building_2544.pdf',
      publisher: 'Bangkok Metropolitan Administration',
      retrievedAt: '2026-12-03',
      clause: 'ข้อ 5(4), 49, 50, 52, 54, 55 (clauses 5(4), 49, 50, 52, 54, 55)',
      publication: 'Royal Gazette vol. 118, special part 75 ง',
      publishedAt: '2001-08-03',
      retrieval: 'mirror',
      note:
        'The official BMA URL returned HTTP 403 to automated retrieval. The text was read from the exact PDF mirror http://www.apsthailand.com/images/column_1250556098/BMA-2544.pdf. The mirror is the copy linked from a BSA transcription page. Clause 5(4): road reserve is the full width between land boundaries. Clause 49: 2:1 plane. Clause 50: road bands and low-rise exemption. Clause 52: open space 30%/10% of land. Clause 54: openings 2 m/3 m. Clause 55: 1 m/2 m all-round. Current consolidation and later amendments are not fully verified.',
    },
  ],

  scopeNotes: [
    'This is a reference profile for screening only. It is not a legal opinion, a permit, or a planning approval.',
    'The product study area is Silom, Bang Rak. Its parcel zone is not verified. A neighborhood name is not zoning evidence; do not claim Silom is Y.9.',
    'ZONE FAMILY DISPUTED. A reading of the 2013 comprehensive plan district sheet for Bang Rak indicates the Silom corridor falls in the commercial family (พ.4-5), while this profile transcribes the high-density residential family (ย.9). Those are different families with different permitted uses, different FAR, and different open-space requirements, so the profile may be wrong at the root rather than merely unverified. The reading is single-sourced and has not been independently confirmed. Resolving it is the first release gate; until then every result here is illustrative only.',
    'Y.9 values are transcribed from the 2013 plan, clause 16, printed page 35. The plan remains in force under the 2019 Act, section 111, as amended by the BMA ordinance of 13 March 2026.',
    'The 2026 BMA amendment changes factory exceptions and adds clause 33/1. It does not change Y.9 clause 16. The amendment body was read with OCR; verify it against the gazette.',
    'A draft revision of the Bangkok plan is in process. The profile does not use draft rules or draft numbers.',
    'The profile does not verify plot frontage, public-road access, road reserve width, or road connectivity.',
    'MR33 clause 2 requires at least 12 m of frontage on a public road at least 10 m wide, a 12 m wide access, and a continuous route to another public road. It requires an 18 m road for GFA above 30,000 m2. These checks are omitted.',
    'MR33 clause 3 requires a 6 m fire-access road around a high-rise. This check is omitted.',
    'The high-rise trigger uses height only. MR33 also applies the 6 m setback and access rules to extra-large buildings with GFA at least 10,000 m2. This check is omitted.',
    'The 6 m high-rise setback is all-round. It applies to other land boundaries and to public roads. It is not a general setback for all buildings.',
    'The 3 m side setback is an assumption, not a transcribed rule. It covers BMA clause 54 for floor 3 and above or height above 9 m, and MR55 clause 50 below 23 m. It is conservative for lower walls and blank walls.',
    'The 2:1 height plane is a straight-road screening interpretation of BMA clause 49 and MR55 clause 44. The legal distance is measured to the opposite road boundary, not the centreline. Corner plots, two-road sites, and roads at least 80 m wide are not modeled.',
    'The road bands match BMA clause 50 for buildings subject to the bands: below 10 m, 6 m from the centreline; 10-20 m, one tenth of road width from the edge; above 20 m, 2 m from the edge. A road below 6 m also has a 3 m centreline rule; the 6 m band is stricter for a building subject to it. The BMA ordinance exempts residences up to 3 floors or 10 m and 1,000 m2. The profile does not model this exemption.',
    'The 0.30 and 0.10 open-space ratios are land-area ratios from BMA clause 52. The profile treats a condominium as residential; the ordinance defines the residential terms separately. These ratios are separate from the 4.5% zoning OSR, which uses GFA as the denominator.',
    'BMA clause 52 measures land open space against land area. MR55 clause 33 measures it against the largest floor area. Both instruments are in force. The profile applies the BMA basis as an interpretation and does not resolve which governs.',
    'MR55 clause 51, added in 2020, requires an all-round setback of one eighth of height, not less than 3 m and not more than 6 m. The 3 m side setback and 6 m high-rise setback already span that range at every height modeled here, so the clause changes no result in this profile. That is a bounded uncertainty, not verified coverage.',
    'The Building Control Act defines an extra-large building by the area of all floors in the same building. MR33 clause 1 counts all floors or any one floor, so the regulation is broader. The profile applies the 10,000 m2 trigger without modelling either per-floor test.',
    'The 10,000 m2 extra-large trigger and the 30,000 m2 and 18 m road thresholds are compiled into the engine instead of carried in this profile. They cannot be versioned or cited alongside the rest of the profile.',
    'The plan requires at least 50% of open space to be permeable for planting. The profile does not model permeability.',
    'Y.9 use limits are not modeled. These include commercial area above 5,000 m2, office above 10,000 m2, hotels above 80 rooms, and the road-width or 500 m BTS-station exceptions.',
    'Overlays are not modeled. These include L.2 road planting strips, L.5 flood retention, BTS station areas, Y.9 sub-area rules, and conservation areas.',
    'No absolute height limit is set. Height is controlled by the 2:1 plane and the 23 m high-rise rules.',
    'FAR bonuses are not modeled. The profile uses the base 7:1.',
    'The height metric must match the legal measurement: ground to roof floor, or to the top of the highest wall for gable or hip roofs. Do not count rooftop equipment.',
    'The BMA building ordinance 2544 is read from an exact PDF mirror because the official BMA URL returned HTTP 403. Verify it against the Royal Gazette before production.',
    'The 2026 amendment text was read with OCR because the PDF font map is broken. Verify the clause range against the gazette before production.',
  ],
} satisfies RuleProfile;
