/**
 * Every country in the world: ISO 3166-1 alpha-2 (all 249 officially assigned
 * codes) plus XK (Kosovo, the user-assigned code Stripe and most banks use).
 *
 * Owner decision (5 Dec 2026): anyone, in any country, may sign up - business
 * or customer. This table is the single list behind every country picker and
 * every server check that a submitted country is real.
 *
 * Each row: [code, English name, Turkish name, calling code without "+"].
 * Names are a static table, not Intl.DisplayNames at runtime, so they read the
 * same on every server and browser (ICU data differs between builds). The
 * calling code is "" for the few uninhabited territories that have none.
 *
 * Dependency-free on purpose (node --test type-strips this file).
 */

export interface WorldCountry {
  /** ISO 3166-1 alpha-2 (or XK). */
  code: string;
  name: { en: string; tr: string };
  /** International calling code with "+", or "" when there is none. */
  callingCode: string;
}

type Row = readonly [code: string, en: string, tr: string, calling: string];

const ROWS: readonly Row[] = [
  ["AD", "Andorra", "Andorra", "376"],
  ["AE", "United Arab Emirates", "Birleşik Arap Emirlikleri", "971"],
  ["AF", "Afghanistan", "Afganistan", "93"],
  ["AG", "Antigua and Barbuda", "Antigua ve Barbuda", "1"],
  ["AI", "Anguilla", "Anguilla", "1"],
  ["AL", "Albania", "Arnavutluk", "355"],
  ["AM", "Armenia", "Ermenistan", "374"],
  ["AO", "Angola", "Angola", "244"],
  ["AQ", "Antarctica", "Antarktika", "672"],
  ["AR", "Argentina", "Arjantin", "54"],
  ["AS", "American Samoa", "Amerikan Samoası", "1"],
  ["AT", "Austria", "Avusturya", "43"],
  ["AU", "Australia", "Avustralya", "61"],
  ["AW", "Aruba", "Aruba", "297"],
  ["AX", "Åland Islands", "Åland Adaları", "358"],
  ["AZ", "Azerbaijan", "Azerbaycan", "994"],
  ["BA", "Bosnia and Herzegovina", "Bosna-Hersek", "387"],
  ["BB", "Barbados", "Barbados", "1"],
  ["BD", "Bangladesh", "Bangladeş", "880"],
  ["BE", "Belgium", "Belçika", "32"],
  ["BF", "Burkina Faso", "Burkina Faso", "226"],
  ["BG", "Bulgaria", "Bulgaristan", "359"],
  ["BH", "Bahrain", "Bahreyn", "973"],
  ["BI", "Burundi", "Burundi", "257"],
  ["BJ", "Benin", "Benin", "229"],
  ["BL", "Saint Barthélemy", "Saint Barthélemy", "590"],
  ["BM", "Bermuda", "Bermuda", "1"],
  ["BN", "Brunei", "Brunei", "673"],
  ["BO", "Bolivia", "Bolivya", "591"],
  ["BQ", "Caribbean Netherlands", "Karayip Hollandası", "599"],
  ["BR", "Brazil", "Brezilya", "55"],
  ["BS", "Bahamas", "Bahamalar", "1"],
  ["BT", "Bhutan", "Butan", "975"],
  ["BV", "Bouvet Island", "Bouvet Adası", ""],
  ["BW", "Botswana", "Botsvana", "267"],
  ["BY", "Belarus", "Belarus", "375"],
  ["BZ", "Belize", "Belize", "501"],
  ["CA", "Canada", "Kanada", "1"],
  ["CC", "Cocos (Keeling) Islands", "Cocos (Keeling) Adaları", "61"],
  ["CD", "Congo (DRC)", "Kongo Demokratik Cumhuriyeti", "243"],
  ["CF", "Central African Republic", "Orta Afrika Cumhuriyeti", "236"],
  ["CG", "Congo", "Kongo Cumhuriyeti", "242"],
  ["CH", "Switzerland", "İsviçre", "41"],
  ["CI", "Côte d’Ivoire", "Fildişi Sahili", "225"],
  ["CK", "Cook Islands", "Cook Adaları", "682"],
  ["CL", "Chile", "Şili", "56"],
  ["CM", "Cameroon", "Kamerun", "237"],
  ["CN", "China", "Çin", "86"],
  ["CO", "Colombia", "Kolombiya", "57"],
  ["CR", "Costa Rica", "Kosta Rika", "506"],
  ["CU", "Cuba", "Küba", "53"],
  ["CV", "Cape Verde", "Yeşil Burun Adaları", "238"],
  ["CW", "Curaçao", "Curaçao", "599"],
  ["CX", "Christmas Island", "Christmas Adası", "61"],
  ["CY", "Cyprus", "Kıbrıs", "357"],
  ["CZ", "Czechia", "Çekya", "420"],
  ["DE", "Germany", "Almanya", "49"],
  ["DJ", "Djibouti", "Cibuti", "253"],
  ["DK", "Denmark", "Danimarka", "45"],
  ["DM", "Dominica", "Dominika", "1"],
  ["DO", "Dominican Republic", "Dominik Cumhuriyeti", "1"],
  ["DZ", "Algeria", "Cezayir", "213"],
  ["EC", "Ecuador", "Ekvador", "593"],
  ["EE", "Estonia", "Estonya", "372"],
  ["EG", "Egypt", "Mısır", "20"],
  ["EH", "Western Sahara", "Batı Sahra", "212"],
  ["ER", "Eritrea", "Eritre", "291"],
  ["ES", "Spain", "İspanya", "34"],
  ["ET", "Ethiopia", "Etiyopya", "251"],
  ["FI", "Finland", "Finlandiya", "358"],
  ["FJ", "Fiji", "Fiji", "679"],
  ["FK", "Falkland Islands", "Falkland Adaları", "500"],
  ["FM", "Micronesia", "Mikronezya", "691"],
  ["FO", "Faroe Islands", "Faroe Adaları", "298"],
  ["FR", "France", "Fransa", "33"],
  ["GA", "Gabon", "Gabon", "241"],
  ["GB", "United Kingdom", "Birleşik Krallık", "44"],
  ["GD", "Grenada", "Grenada", "1"],
  ["GE", "Georgia", "Gürcistan", "995"],
  ["GF", "French Guiana", "Fransız Guyanası", "594"],
  ["GG", "Guernsey", "Guernsey", "44"],
  ["GH", "Ghana", "Gana", "233"],
  ["GI", "Gibraltar", "Cebelitarık", "350"],
  ["GL", "Greenland", "Grönland", "299"],
  ["GM", "Gambia", "Gambiya", "220"],
  ["GN", "Guinea", "Gine", "224"],
  ["GP", "Guadeloupe", "Guadeloupe", "590"],
  ["GQ", "Equatorial Guinea", "Ekvator Ginesi", "240"],
  ["GR", "Greece", "Yunanistan", "30"],
  ["GS", "South Georgia and the South Sandwich Islands", "Güney Georgia ve Güney Sandwich Adaları", "500"],
  ["GT", "Guatemala", "Guatemala", "502"],
  ["GU", "Guam", "Guam", "1"],
  ["GW", "Guinea-Bissau", "Gine-Bissau", "245"],
  ["GY", "Guyana", "Guyana", "592"],
  ["HK", "Hong Kong", "Hong Kong", "852"],
  ["HM", "Heard and McDonald Islands", "Heard Adası ve McDonald Adaları", ""],
  ["HN", "Honduras", "Honduras", "504"],
  ["HR", "Croatia", "Hırvatistan", "385"],
  ["HT", "Haiti", "Haiti", "509"],
  ["HU", "Hungary", "Macaristan", "36"],
  ["ID", "Indonesia", "Endonezya", "62"],
  ["IE", "Ireland", "İrlanda", "353"],
  ["IL", "Israel", "İsrail", "972"],
  ["IM", "Isle of Man", "Man Adası", "44"],
  ["IN", "India", "Hindistan", "91"],
  ["IO", "British Indian Ocean Territory", "Britanya Hint Okyanusu Toprakları", "246"],
  ["IQ", "Iraq", "Irak", "964"],
  ["IR", "Iran", "İran", "98"],
  ["IS", "Iceland", "İzlanda", "354"],
  ["IT", "Italy", "İtalya", "39"],
  ["JE", "Jersey", "Jersey", "44"],
  ["JM", "Jamaica", "Jamaika", "1"],
  ["JO", "Jordan", "Ürdün", "962"],
  ["JP", "Japan", "Japonya", "81"],
  ["KE", "Kenya", "Kenya", "254"],
  ["KG", "Kyrgyzstan", "Kırgızistan", "996"],
  ["KH", "Cambodia", "Kamboçya", "855"],
  ["KI", "Kiribati", "Kiribati", "686"],
  ["KM", "Comoros", "Komorlar", "269"],
  ["KN", "Saint Kitts and Nevis", "Saint Kitts ve Nevis", "1"],
  ["KP", "North Korea", "Kuzey Kore", "850"],
  ["KR", "South Korea", "Güney Kore", "82"],
  ["KW", "Kuwait", "Kuveyt", "965"],
  ["KY", "Cayman Islands", "Cayman Adaları", "1"],
  ["KZ", "Kazakhstan", "Kazakistan", "7"],
  ["LA", "Laos", "Laos", "856"],
  ["LB", "Lebanon", "Lübnan", "961"],
  ["LC", "Saint Lucia", "Saint Lucia", "1"],
  ["LI", "Liechtenstein", "Lihtenştayn", "423"],
  ["LK", "Sri Lanka", "Sri Lanka", "94"],
  ["LR", "Liberia", "Liberya", "231"],
  ["LS", "Lesotho", "Lesotho", "266"],
  ["LT", "Lithuania", "Litvanya", "370"],
  ["LU", "Luxembourg", "Lüksemburg", "352"],
  ["LV", "Latvia", "Letonya", "371"],
  ["LY", "Libya", "Libya", "218"],
  ["MA", "Morocco", "Fas", "212"],
  ["MC", "Monaco", "Monako", "377"],
  ["MD", "Moldova", "Moldova", "373"],
  ["ME", "Montenegro", "Karadağ", "382"],
  ["MF", "Saint Martin", "Saint Martin", "590"],
  ["MG", "Madagascar", "Madagaskar", "261"],
  ["MH", "Marshall Islands", "Marshall Adaları", "692"],
  ["MK", "North Macedonia", "Kuzey Makedonya", "389"],
  ["ML", "Mali", "Mali", "223"],
  ["MM", "Myanmar", "Myanmar", "95"],
  ["MN", "Mongolia", "Moğolistan", "976"],
  ["MO", "Macao", "Makao", "853"],
  ["MP", "Northern Mariana Islands", "Kuzey Mariana Adaları", "1"],
  ["MQ", "Martinique", "Martinik", "596"],
  ["MR", "Mauritania", "Moritanya", "222"],
  ["MS", "Montserrat", "Montserrat", "1"],
  ["MT", "Malta", "Malta", "356"],
  ["MU", "Mauritius", "Mauritius", "230"],
  ["MV", "Maldives", "Maldivler", "960"],
  ["MW", "Malawi", "Malavi", "265"],
  ["MX", "Mexico", "Meksika", "52"],
  ["MY", "Malaysia", "Malezya", "60"],
  ["MZ", "Mozambique", "Mozambik", "258"],
  ["NA", "Namibia", "Namibya", "264"],
  ["NC", "New Caledonia", "Yeni Kaledonya", "687"],
  ["NE", "Niger", "Nijer", "227"],
  ["NF", "Norfolk Island", "Norfolk Adası", "672"],
  ["NG", "Nigeria", "Nijerya", "234"],
  ["NI", "Nicaragua", "Nikaragua", "505"],
  ["NL", "Netherlands", "Hollanda", "31"],
  ["NO", "Norway", "Norveç", "47"],
  ["NP", "Nepal", "Nepal", "977"],
  ["NR", "Nauru", "Nauru", "674"],
  ["NU", "Niue", "Niue", "683"],
  ["NZ", "New Zealand", "Yeni Zelanda", "64"],
  ["OM", "Oman", "Umman", "968"],
  ["PA", "Panama", "Panama", "507"],
  ["PE", "Peru", "Peru", "51"],
  ["PF", "French Polynesia", "Fransız Polinezyası", "689"],
  ["PG", "Papua New Guinea", "Papua Yeni Gine", "675"],
  ["PH", "Philippines", "Filipinler", "63"],
  ["PK", "Pakistan", "Pakistan", "92"],
  ["PL", "Poland", "Polonya", "48"],
  ["PM", "Saint Pierre and Miquelon", "Saint Pierre ve Miquelon", "508"],
  ["PN", "Pitcairn Islands", "Pitcairn Adaları", "64"],
  ["PR", "Puerto Rico", "Porto Riko", "1"],
  ["PS", "Palestine", "Filistin", "970"],
  ["PT", "Portugal", "Portekiz", "351"],
  ["PW", "Palau", "Palau", "680"],
  ["PY", "Paraguay", "Paraguay", "595"],
  ["QA", "Qatar", "Katar", "974"],
  ["RE", "Réunion", "Réunion", "262"],
  ["RO", "Romania", "Romanya", "40"],
  ["RS", "Serbia", "Sırbistan", "381"],
  ["RU", "Russia", "Rusya", "7"],
  ["RW", "Rwanda", "Ruanda", "250"],
  ["SA", "Saudi Arabia", "Suudi Arabistan", "966"],
  ["SB", "Solomon Islands", "Solomon Adaları", "677"],
  ["SC", "Seychelles", "Seyşeller", "248"],
  ["SD", "Sudan", "Sudan", "249"],
  ["SE", "Sweden", "İsveç", "46"],
  ["SG", "Singapore", "Singapur", "65"],
  ["SH", "Saint Helena", "Saint Helena", "290"],
  ["SI", "Slovenia", "Slovenya", "386"],
  ["SJ", "Svalbard and Jan Mayen", "Svalbard ve Jan Mayen", "47"],
  ["SK", "Slovakia", "Slovakya", "421"],
  ["SL", "Sierra Leone", "Sierra Leone", "232"],
  ["SM", "San Marino", "San Marino", "378"],
  ["SN", "Senegal", "Senegal", "221"],
  ["SO", "Somalia", "Somali", "252"],
  ["SR", "Suriname", "Surinam", "597"],
  ["SS", "South Sudan", "Güney Sudan", "211"],
  ["ST", "São Tomé and Príncipe", "Sao Tome ve Principe", "239"],
  ["SV", "El Salvador", "El Salvador", "503"],
  ["SX", "Sint Maarten", "Sint Maarten", "1"],
  ["SY", "Syria", "Suriye", "963"],
  ["SZ", "Eswatini", "Esvatini", "268"],
  ["TC", "Turks and Caicos Islands", "Turks ve Caicos Adaları", "1"],
  ["TD", "Chad", "Çad", "235"],
  ["TF", "French Southern Territories", "Fransız Güney Toprakları", "262"],
  ["TG", "Togo", "Togo", "228"],
  ["TH", "Thailand", "Tayland", "66"],
  ["TJ", "Tajikistan", "Tacikistan", "992"],
  ["TK", "Tokelau", "Tokelau", "690"],
  ["TL", "Timor-Leste", "Doğu Timor", "670"],
  ["TM", "Turkmenistan", "Türkmenistan", "993"],
  ["TN", "Tunisia", "Tunus", "216"],
  ["TO", "Tonga", "Tonga", "676"],
  ["TR", "Turkey", "Türkiye", "90"],
  ["TT", "Trinidad and Tobago", "Trinidad ve Tobago", "1"],
  ["TV", "Tuvalu", "Tuvalu", "688"],
  ["TW", "Taiwan", "Tayvan", "886"],
  ["TZ", "Tanzania", "Tanzanya", "255"],
  ["UA", "Ukraine", "Ukrayna", "380"],
  ["UG", "Uganda", "Uganda", "256"],
  ["UM", "US Outlying Islands", "ABD Küçük Dış Adaları", "1"],
  ["US", "United States", "Amerika Birleşik Devletleri", "1"],
  ["UY", "Uruguay", "Uruguay", "598"],
  ["UZ", "Uzbekistan", "Özbekistan", "998"],
  ["VA", "Vatican City", "Vatikan", "39"],
  ["VC", "Saint Vincent and the Grenadines", "Saint Vincent ve Grenadinler", "1"],
  ["VE", "Venezuela", "Venezuela", "58"],
  ["VG", "British Virgin Islands", "Britanya Virjin Adaları", "1"],
  ["VI", "US Virgin Islands", "ABD Virjin Adaları", "1"],
  ["VN", "Vietnam", "Vietnam", "84"],
  ["VU", "Vanuatu", "Vanuatu", "678"],
  ["WF", "Wallis and Futuna", "Wallis ve Futuna", "681"],
  ["WS", "Samoa", "Samoa", "685"],
  ["YE", "Yemen", "Yemen", "967"],
  ["YT", "Mayotte", "Mayotte", "262"],
  ["ZA", "South Africa", "Güney Afrika", "27"],
  ["ZM", "Zambia", "Zambiya", "260"],
  ["ZW", "Zimbabwe", "Zimbabve", "263"],
  ["XK", "Kosovo", "Kosova", "383"],
];

export const WORLD_COUNTRIES: readonly WorldCountry[] = ROWS.map(([code, en, tr, calling]) => ({
  code,
  name: { en, tr },
  callingCode: calling ? `+${calling}` : "",
}));

const BY_CODE = new Map<string, WorldCountry>(WORLD_COUNTRIES.map((c) => [c.code, c]));

/** Every code in the table, in table (alphabetical-by-code) order. */
export const WORLD_COUNTRY_CODES: readonly string[] = WORLD_COUNTRIES.map((c) => c.code);

const codeOf = (value: unknown): string => (typeof value === "string" ? value.trim().toUpperCase() : "");

/** The country for a code (case-insensitive), or null for anything else. */
export function worldCountry(value: unknown): WorldCountry | null {
  return BY_CODE.get(codeOf(value)) ?? null;
}

export function isWorldCountry(value: unknown): boolean {
  return BY_CODE.has(codeOf(value));
}

/** The country's name in the UI language; the bare code when unknown. */
export function worldCountryName(code: unknown, locale: string): string {
  const entry = worldCountry(code);
  if (!entry) return codeOf(code);
  return locale === "tr" ? entry.name.tr : entry.name.en;
}

/** "+44" for GB; "" when the country is unknown or has no calling code. */
export function worldCallingCode(code: unknown): string {
  return worldCountry(code)?.callingCode ?? "";
}

/** Every distinct calling code in use, shortest-numeric first ("+1", "+7", "+20", ...). */
export const WORLD_CALLING_CODES: readonly string[] = [...new Set(WORLD_COUNTRIES.map((c) => c.callingCode).filter(Boolean))]
  .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));

/**
 * Countries sorted for a picker in the UI language. `pinned` codes come first
 * in the given order (the UK and Turkey, where most people are), then the
 * rest alphabetically in that language ("Ç" after "C" in Turkish).
 */
export function sortedWorldCountries(locale: string, pinned: readonly string[] = ["GB", "TR"]): WorldCountry[] {
  const collator = new Intl.Collator(locale === "tr" ? "tr" : "en", { sensitivity: "base" });
  const rank = (code: string) => {
    const index = pinned.indexOf(code);
    return index === -1 ? pinned.length : index;
  };
  return [...WORLD_COUNTRIES].sort((a, b) =>
    rank(a.code) - rank(b.code) || collator.compare(locale === "tr" ? a.name.tr : a.name.en, locale === "tr" ? b.name.tr : b.name.en)
  );
}

/**
 * Accent- and case-blind match for the country search box: "turk" finds
 * Türkiye and Turkey, "ingiltere" is not a name but "birlesik" finds
 * Birleşik Krallık, "+90" finds Turkey, "de" finds Germany by code.
 */
export function matchesCountryQuery(country: WorldCountry, query: string): boolean {
  const q = foldForSearch(query);
  if (!q) return true;
  if (q.startsWith("+")) return country.callingCode.startsWith(q);
  if (q.length === 2 && country.code.toLowerCase() === q) return true;
  return foldForSearch(country.name.en).includes(q) || foldForSearch(country.name.tr).includes(q);
}

/**
 * How well a country matches the search, for ordering results: 0 = a name
 * starts with it (or the exact code / calling code), 1 = a word in a name
 * starts with it, 2 = it is somewhere inside a name. So "tür" lists Türkiye
 * and Türkmenistan before Avusturya.
 */
export function countryMatchRank(country: WorldCountry, query: string): number {
  const q = foldForSearch(query);
  if (!q) return 0;
  if (q.startsWith("+")) return country.callingCode === q ? 0 : 1;
  if (q.length === 2 && country.code.toLowerCase() === q) return 0;
  const names = [country.name.en, country.name.tr].map(foldForSearch);
  if (names.some((name) => name.startsWith(q))) return 0;
  if (names.some((name) => name.split(/[\s()-]+/).some((word) => word.startsWith(q)))) return 1;
  return 2;
}

function foldForSearch(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/**
 * A typed phone number plus the calling code picked beside it, as E.164
 * ("+447700900123"). A number typed with its own "+" or "00" keeps its own
 * code; otherwise one national trunk zero is dropped (Italy keeps it) and the
 * picked code goes in front. "" when nothing usable was typed. The server
 * still validates the result.
 */
export function composePhone(callingCode: string, typed: string): string {
  let digits = typed.trim().replace(/[\s().-]/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (digits.startsWith("+")) return digits;
  if (!/^\d+$/.test(digits) || !/^\+\d{1,4}$/.test(callingCode)) return typed.trim();
  return `${callingCode}${callingCode === "+39" ? digits : digits.replace(/^0/, "")}`;
}

/** "+905321234567" -> { callingCode: "+90", national: "5321234567" }; null when not E.164 with a known code. */
export function splitPhone(e164: string): { callingCode: string; national: string } | null {
  const value = e164.trim();
  if (!/^\+[1-9]\d{6,14}$/.test(value)) return null;
  const code = [...WORLD_CALLING_CODES].sort((a, b) => b.length - a.length).find((candidate) => value.startsWith(candidate));
  return code ? { callingCode: code, national: value.slice(code.length) } : null;
}
