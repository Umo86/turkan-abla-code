import { londonBoroughs } from "./constants.ts";

/**
 * The city / area / postcode dataset for the two markets.
 *
 * Deliberately NOT `server-only`: the onboarding wizard and the profile editor
 * are both client components and import this directly.
 *
 * ---------------------------------------------------------------------------
 * WHY NAMES AND DETAIL ARE SPLIT
 *
 * The previous shape was `Record<Country, Record<City, { areas, postcodes }>>`,
 * duplicated verbatim in two files. Growing that to ~400 places would force
 * `{ areas: [], defaultPostcodes: [] }` onto every entry and make "has no areas"
 * indistinguishable from "not curated yet".
 *
 * So: `cityNames` is the full pick list (a name costs ~12 bytes), and
 * `cityDetails` is a SPARSE map of hand-curated districts. ~15 places have
 * detail; the rest fall back to free text, which the UI already supports.
 *
 * WHY THE TURKISH SPELLINGS ARE NOT "FIXED"
 *
 * The original eight (Istanbul, Izmir, Mugla…) are already persisted in live
 * `recommendation_preferences.city` and `matching_profile.city` values. Renaming
 * `Izmir` to `İzmir` would orphan them — and worse, rankBusinesses compares with
 * `.toLowerCase()`, and `"İzmir".toLowerCase()` produces an `i` plus a combining
 * dot that never equals `izmir`. Provinces with nothing stored yet use the
 * standard Turkish spelling.
 * ---------------------------------------------------------------------------
 */

/**
 * Any business country (src/lib/markets.ts). GB and TR carry full curated
 * lists; EU countries carry a short list of major cities as suggestions only,
 * and free text covers everything else.
 */
export type CountryCode = string;
export type CityDetail = { areas: readonly string[]; postcodeDistricts: readonly string[] };

/**
 * All 81 Turkish provinces (il). A closed, official set.
 * The first eight keep their historical ASCII spellings — see the note above.
 */
const TR_CITIES: readonly string[] = [
  // Pre-existing spellings. Do not "correct" these.
  "Istanbul", "Ankara", "Izmir", "Antalya", "Bursa", "Adana", "Gaziantep", "Muğla",
  // The remaining 73 provinces.
  "Adıyaman", "Afyonkarahisar", "Ağrı", "Aksaray", "Amasya", "Ardahan", "Artvin", "Aydın",
  "Balıkesir", "Bartın", "Batman", "Bayburt", "Bilecik", "Bingöl", "Bitlis", "Bolu",
  "Burdur", "Çanakkale", "Çankırı", "Çorum", "Denizli", "Diyarbakır", "Düzce", "Edirne",
  "Elazığ", "Erzincan", "Erzurum", "Eskişehir", "Giresun", "Gümüşhane", "Hakkâri", "Hatay",
  "Iğdır", "Isparta", "Kahramanmaraş", "Karabük", "Karaman", "Kars", "Kastamonu", "Kayseri",
  "Kilis", "Kırıkkale", "Kırklareli", "Kırşehir", "Kocaeli", "Konya", "Kütahya", "Malatya",
  "Manisa", "Mardin", "Mersin", "Muş", "Nevşehir", "Niğde", "Ordu", "Osmaniye",
  "Rize", "Sakarya", "Samsun", "Şanlıurfa", "Siirt", "Sinop", "Sivas", "Şırnak",
  "Tekirdağ", "Tokat", "Trabzon", "Tunceli", "Uşak", "Van", "Yalova", "Yozgat", "Zonguldak",
];

/**
 * UK cities and major towns. Covers all four nations, and every place with
 * official city status plus towns large enough that a customer would plausibly
 * search for one. Alphabetised.
 * Last reviewed: 2026-07.
 */
const GB_CITIES: readonly string[] = [
  "Aberdeen", "Aberystwyth", "Abingdon", "Accrington", "Aldershot", "Altrincham", "Andover",
  "Armagh", "Ashford", "Ashton-under-Lyne", "Aylesbury", "Ayr",
  "Bangor", "Banbury", "Barnsley", "Barrow-in-Furness", "Basildon", "Basingstoke", "Bath",
  "Bedford", "Belfast", "Berwick-upon-Tweed", "Beverley", "Bexhill-on-Sea", "Birkenhead",
  "Birmingham", "Blackburn", "Blackpool", "Bognor Regis", "Bolton", "Bootle", "Boston",
  "Bournemouth", "Bracknell", "Bradford", "Braintree", "Brentwood", "Bridgend", "Bridgwater",
  "Brighton", "Bristol", "Burnley", "Burton upon Trent", "Bury", "Bury St Edmunds",
  "Cambridge", "Canterbury", "Cardiff", "Carlisle", "Carmarthen", "Chelmsford", "Cheltenham",
  "Chester", "Chesterfield", "Chichester", "Chippenham", "Clacton-on-Sea", "Colchester",
  "Corby", "Coventry", "Crawley", "Crewe", "Croydon",
  "Darlington", "Dartford", "Derby", "Derry", "Dewsbury", "Doncaster", "Dorchester", "Dover",
  "Dudley", "Dumfries", "Dundee", "Dunfermline", "Durham",
  "Eastbourne", "East Kilbride", "Edinburgh", "Ellesmere Port", "Elgin", "Ely", "Enniskillen",
  "Epsom", "Exeter",
  "Falkirk", "Fareham", "Farnborough", "Folkestone",
  "Gateshead", "Gillingham", "Glasgow", "Gloucester", "Gosport", "Grantham", "Gravesend",
  "Great Yarmouth", "Grimsby", "Guildford",
  "Halifax", "Harlow", "Harrogate", "Hartlepool", "Hastings", "Hatfield", "Havant",
  "Hemel Hempstead", "Hereford", "High Wycombe", "Huddersfield", "Hull", "Huntingdon",
  "Inverness", "Ipswich", "Irvine",
  "Keighley", "Kendal", "Kettering", "Kidderminster", "Kilmarnock", "King's Lynn", "Kirkcaldy",
  "Lancaster", "Leamington Spa", "Leeds", "Leicester", "Lichfield", "Lincoln", "Lisburn",
  "Liverpool", "Livingston", "Llandudno", "London", "Londonderry", "Loughborough", "Lowestoft",
  "Luton",
  "Macclesfield", "Maidenhead", "Maidstone", "Manchester", "Mansfield", "Margate", "Merthyr Tydfil",
  "Middlesbrough", "Milton Keynes", "Morecambe", "Motherwell",
  "Neath", "Newbury", "Newcastle", "Newcastle-under-Lyme", "Newport", "Newry", "Northampton",
  "North Shields", "Norwich", "Nottingham", "Nuneaton",
  "Oldham", "Oxford",
  "Paisley", "Perth", "Peterborough", "Plymouth", "Poole", "Portsmouth", "Port Talbot", "Preston",
  "Reading", "Redditch", "Reigate", "Rochdale", "Rotherham", "Rugby", "Runcorn", "Ripon",
  "Salford", "Salisbury", "Scarborough", "Scunthorpe", "Sheffield", "Shrewsbury", "Sittingbourne",
  "Slough", "Solihull", "Southampton", "Southend-on-Sea", "South Shields", "Southport",
  "St Albans", "St Andrews", "St Helens", "Stafford", "Staines", "Stevenage", "Stirling",
  "Stockport", "Stockton-on-Tees", "Stoke-on-Trent", "Stourbridge", "Stratford-upon-Avon",
  "Sunderland", "Sutton Coldfield", "Swansea", "Swindon",
  "Tamworth", "Taunton", "Telford", "Torquay", "Truro", "Tunbridge Wells",
  "Wakefield", "Walsall", "Warrington", "Warwick", "Watford", "Wellingborough", "Wells",
  "Welwyn Garden City", "Weston-super-Mare", "Weymouth", "Widnes", "Wigan", "Winchester",
  "Windsor", "Woking", "Wolverhampton", "Worcester", "Worthing", "Wrexham",
  "Yeovil", "York",
];

/**
 * Major EU/EEA cities, as SUGGESTIONS only - city stays free text, so a salon
 * in a smaller town just types it. Keyed by ISO country code.
 */
const EU_CITIES: Record<string, readonly string[]> = {
  AT: ["Vienna", "Graz", "Linz", "Salzburg", "Innsbruck"],
  BE: ["Brussels", "Antwerp", "Ghent", "Liège", "Bruges"],
  CH: ["Zurich", "Geneva", "Basel", "Bern", "Lausanne"],
  DE: ["Berlin", "Hamburg", "Munich", "Cologne", "Frankfurt", "Stuttgart", "Düsseldorf", "Dortmund", "Essen", "Bremen", "Hanover", "Nuremberg"],
  DK: ["Copenhagen", "Aarhus", "Odense"],
  ES: ["Madrid", "Barcelona", "Valencia", "Seville", "Málaga"],
  FR: ["Paris", "Marseille", "Lyon", "Toulouse", "Nice", "Strasbourg"],
  IE: ["Dublin", "Cork", "Galway", "Limerick"],
  IT: ["Rome", "Milan", "Naples", "Turin", "Florence", "Bologna"],
  NL: ["Amsterdam", "Rotterdam", "The Hague", "Utrecht", "Eindhoven"],
  NO: ["Oslo", "Bergen", "Trondheim"],
  SE: ["Stockholm", "Gothenburg", "Malmö"],
};

export const cityNames: Record<CountryCode, readonly string[]> = {
  GB: GB_CITIES,
  TR: TR_CITIES,
  ...EU_CITIES,
};

/**
 * Hand-curated districts, sparse by design. A city absent from here falls back
 * to free text, which is a supported path rather than a degraded one.
 *
 * London is DERIVED from `londonBoroughs` rather than hand-written. The old
 * onboarding list said "Kensington & Chelsea" while `londonBoroughs` says
 * "Kensington and Chelsea", so /discover's `business.area === area` filter could
 * never match across the two. Deriving fixes onboarding, the profile editor,
 * /discover, SearchForm and /api/locations at once — and the borough postcode
 * lists here are strictly richer than the hand-written ones were.
 */
export const cityDetails: Record<CountryCode, Record<string, CityDetail>> = {
  GB: {
    London: {
      areas: Object.keys(londonBoroughs),
      postcodeDistricts: [...new Set(Object.values(londonBoroughs).flat())].sort(),
    },
    Manchester: {
      areas: ["City Centre", "Didsbury", "Chorlton", "Fallowfield", "Ancoats", "Northern Quarter", "Salford Quays", "Prestwich"],
      postcodeDistricts: ["M1", "M2", "M3", "M4", "M13", "M14", "M15", "M16", "M20", "M21", "M25", "M50"],
    },
    Birmingham: {
      areas: ["City Centre", "Edgbaston", "Moseley", "Harborne", "Digbeth", "Jewellery Quarter", "Solihull", "Sutton Coldfield"],
      postcodeDistricts: ["B1", "B2", "B3", "B5", "B12", "B13", "B15", "B16", "B17", "B18", "B72", "B91"],
    },
    Leeds: {
      areas: ["City Centre", "Headingley", "Chapel Allerton", "Horsforth", "Roundhay", "Morley"],
      postcodeDistricts: ["LS1", "LS2", "LS6", "LS7", "LS8", "LS17", "LS18", "LS27"],
    },
    Glasgow: {
      areas: ["City Centre", "West End", "Merchant City", "Shawlands", "Finnieston", "Dennistoun"],
      postcodeDistricts: ["G1", "G2", "G3", "G4", "G11", "G12", "G20", "G31", "G41", "G43"],
    },
    Edinburgh: {
      areas: ["New Town", "Old Town", "Leith", "Stockbridge", "Morningside", "Bruntsfield", "Portobello"],
      postcodeDistricts: ["EH1", "EH2", "EH3", "EH4", "EH6", "EH8", "EH9", "EH10", "EH15"],
    },
    Liverpool: {
      areas: ["City Centre", "Aigburth", "Allerton", "Woolton", "Baltic Triangle", "Crosby"],
      postcodeDistricts: ["L1", "L2", "L3", "L8", "L17", "L18", "L23", "L25"],
    },
    Bristol: {
      areas: ["City Centre", "Clifton", "Redland", "Bedminster", "Southville", "Stokes Croft"],
      postcodeDistricts: ["BS1", "BS2", "BS3", "BS5", "BS6", "BS7", "BS8"],
    },
    Newcastle: {
      areas: ["City Centre", "Jesmond", "Gosforth", "Heaton", "Ouseburn", "Quayside"],
      postcodeDistricts: ["NE1", "NE2", "NE3", "NE4", "NE6", "NE7"],
    },
    Belfast: {
      areas: ["City Centre", "Cathedral Quarter", "Botanic", "Stranmillis", "Titanic Quarter", "Ballyhackamore"],
      postcodeDistricts: ["BT1", "BT2", "BT4", "BT5", "BT7", "BT9", "BT15"],
    },
    Cardiff: {
      areas: ["City Centre", "Cathays", "Roath", "Pontcanna", "Canton", "Cardiff Bay"],
      postcodeDistricts: ["CF10", "CF11", "CF14", "CF23", "CF24"],
    },
    Nottingham: {
      areas: ["City Centre", "West Bridgford", "Beeston", "Sherwood", "Hockley", "Mapperley"],
      postcodeDistricts: ["NG1", "NG2", "NG3", "NG5", "NG7", "NG9"],
    },
  },
  TR: {
    Istanbul: {
      areas: ["Kadıköy", "Beşiktaş", "Şişli / Nişantaşı", "Beyoğlu", "Üsküdar", "Ataşehir", "Bakırköy", "Sarıyer", "Maltepe", "Fatih", "Göktürk", "Beykoz", "Pendik", "Zeytinburnu"],
      postcodeDistricts: ["34349", "34367", "34380", "34433", "34672", "34758", "34140", "34450", "34840"],
    },
    Ankara: {
      areas: ["Çankaya", "Kızılay", "Bahçelievler", "Etimesgut", "Keçiören", "Yenimahalle", "Gölbaşı"],
      postcodeDistricts: ["06420", "06510", "06550", "06680", "06790", "06010"],
    },
    Izmir: {
      areas: ["Konak", "Alsancak", "Karşıyaka", "Bornova", "Çeşme", "Bostanlı", "Buca"],
      postcodeDistricts: ["35220", "35330", "35540", "35600", "35930"],
    },
    Antalya: {
      areas: ["Muratpaşa", "Konyaaltı", "Lara", "Kepez", "Alanya", "Side", "Belek"],
      postcodeDistricts: ["07100", "07160", "07230", "07400", "07600"],
    },
    Bursa: {
      areas: ["Nilüfer", "Osmangazi", "Yıldırım", "Mudanya", "Gemlik"],
      postcodeDistricts: ["16110", "16140", "16200", "16320"],
    },
  },
};

/**
 * Stored area spellings that no longer match the canonical name.
 *
 * Applied on READ so a profile saved with the old onboarding list pre-fills
 * correctly and self-heals on the next save. Preferred over a jsonb backfill:
 * this field is read by exactly two client screens, and a read-side alias
 * carries no migration risk.
 */
const LEGACY_AREA_ALIASES: Record<string, string> = {
  "Kensington & Chelsea": "Kensington and Chelsea",
  "Hammersmith & Fulham": "Hammersmith and Fulham",
  "Barking & Dagenham": "Barking and Dagenham",
  "Richmond": "Richmond upon Thames",
  "Kingston": "Kingston upon Thames",
};

export function listCities(country: CountryCode): readonly string[] {
  // An unset country falls back to GB (the historical default); a real
  // country with no curated list gets none rather than UK suggestions.
  if (!country) return cityNames.GB;
  return cityNames[country] ?? [];
}

/** [] when the city has no curated districts - the caller shows free text. */
export function listAreas(country: CountryCode, city: string): readonly string[] {
  return cityDetails[country]?.[city]?.areas ?? [];
}

/**
 * Postcode districts for an area, falling back to the city's own list.
 *
 * Returns [] rather than guessing. The previous implementation fell back to a
 * hardcoded `["N1","SW1","W1","EC1","M1","B1","34349"]`, so a customer in a
 * Turkish province was offered London postcodes.
 */
export function listPostcodeDistricts(country: CountryCode, city: string, area: string): readonly string[] {
  const canonical = canonicalAreaName(area);
  if (country === "GB" && city === "London" && londonBoroughs[canonical]) {
    return londonBoroughs[canonical];
  }
  return cityDetails[country]?.[city]?.postcodeDistricts ?? [];
}

export function canonicalAreaName(area: string): string {
  const trimmed = area.trim();
  return LEGACY_AREA_ALIASES[trimmed] ?? trimmed;
}

/** Soft-validates a postcode for display hints only. Never used to block a save. */
export function isPlausiblePostcode(country: CountryCode, value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  // TR postcodes are five digits. GB is checked on the outward code only.
  // European formats vary too much to hint at - any short code passes.
  if (country === "TR") return /^\d{5}$/.test(trimmed);
  if (country === "GB" || !country) return /^[A-Z]{1,2}\d[A-Z0-9]?/i.test(trimmed);
  return /^[A-Z0-9 -]{3,10}$/i.test(trimmed);
}

/**
 * Display name for a stored city. The stored value stays ASCII ("Istanbul" -
 * it is the filter key and the URL slug source); Turkish readers see the
 * dotted capital İ their language requires.
 */
const TURKISH_CITY_DISPLAY: Record<string, string> = { Istanbul: "İstanbul", Izmir: "İzmir" };
export function cityDisplayName(name: string, locale: string): string {
  return locale === "tr" ? TURKISH_CITY_DISPLAY[name] ?? name : name;
}

/**
 * Plain comparison form for a city name: case, accents and the Turkish dotted
 * / dotless i do not matter ("İzmir", "izmir", "IZMIR" are one city).
 * NOT locale-sensitive on purpose (see the note at the top of this file).
 */
export function cityKey(name: string): string {
  return String(name || "")
    .replace(/[İIı]/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * The country a typed city belongs to, from the curated lists, or null when
 * the city is not on any list. When the name is on the `preferred` country's
 * list that country wins (a name that exists in two countries keeps the one
 * the person chose). Used to keep a customer's country in step with the city
 * they give - the site language never decides the country (r54 E5).
 */
export function countryForCity(city: string, preferred?: CountryCode): CountryCode | null {
  const key = cityKey(city);
  if (!key) return null;
  const has = (country: CountryCode) => (cityNames[country] ?? []).some((name) => cityKey(name) === key);
  if (preferred && has(preferred)) return preferred;
  for (const country of Object.keys(cityNames)) {
    if (has(country)) return country;
  }
  return null;
}
