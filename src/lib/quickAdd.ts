// LAZY (only QuickSheet uses it). Turns a spoken or typed sentence, or the text read from a bill, into spending to check
// before it is saved. Pure, and it only suggests: anything it isn't sure about is left blank or marked.
import type { SpendItem } from './types.ts';
import { addDays, daysBetween } from './daily.ts';

export type Cur = 'gbp' | 'inr' | 'other';
export interface Draft { amt: number | null; cur: Cur; note: string; cat: string; date: string; sure: boolean }
type Cat = { k: string; label: string };

// ── Category ──
const WORDS: [string, RegExp][] = [
  ['eating', /\b(uber ?eats|lunch|dinner|breakfast|brunch|coffees?|latte|cappuccino|cafe|café|restaurant|pret|costa|starbucks|greggs|nando'?s|mcdonald'?s|kfc|burgers?|pizzas?|deliveroo|just ?eat|take ?away|pub|beers?|drinks|snacks?|meals?|curry|dishoom|wagamama|subway|sandwich|ice cream|service charge)\b/gi],
  ['groceries', /\b(tesco|sainsbury'?s?|asda|aldi|lidl|morrisons|waitrose|co-?op|iceland|ocado|grocer(?:y|ies)|supermarket|milk|bread|eggs|vegetables|veg|fruit|bananas?|butcher|clubcard|nectar)\b/gi],
  ['transport', /\b(bus|train|tube|uber|bolt|taxi|cab|tfl|oyster|petrol|fuel|diesel|parking|rail(?:card|way)?|trainline|shell|esso|metro|tram|ferry|ola|flight)\b/gi],
  ['shopping', /\b(amazon|clothes|shoes|shirt|jacket|primark|zara|h ?& ?m|ikea|argos|currys|boots|superdrug|ebay|uniqlo|john lewis|marks (?:and|&) spencer|m ?& ?s|tk ?maxx|gift|books?|flipkart|myntra|decathlon|sports direct)\b/gi],
];
/** A category the person has: the one they named, what they chose for the same note before, then common words. */
export function categoryOf(text: string, cats: Cat[], past: SpendItem[] = []): string {
  const has = (k: string) => cats.some(c => c.k === k), t = text.toLowerCase();
  const named = cats.find(c => c.k !== 'other' && c.label && new RegExp(`(^|\\W)${c.label.toLowerCase().replace(/[^\w ]/g, '.')}($|\\W)`).test(t));
  if (named) return named.k;
  const same = past.filter(x => x.note && x.note.toLowerCase() === t.trim() && has(x.cat)).sort((a, b) => (b.created ?? 0) - (a.created ?? 0))[0];
  if (same) return same.cat;
  let best = '', n = 0;
  for (const [k, re] of WORDS) { const hits = text.match(re)?.length ?? 0; if (hits > n && has(k)) { best = k; n = hits; } }
  return best || (has('other') ? 'other' : cats[0]?.k ?? 'other');
}

// ── Dates ──
const MON = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const monthNo = (s: string) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(s.slice(0, 3).toLowerCase()) + 1;
const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const p2 = (n: number) => String(n).padStart(2, '0');
/** A real day, not in the future and at most a year old, or null. Without a year: the last time that day came round. */
function dayOf(y: number | null, m: number, d: number, today: string): string | null {
  const make = (yy: number) => { const s = `${yy}-${p2(m)}-${p2(d)}`; return m >= 1 && m <= 12 && d >= 1 && d <= new Date(yy, m, 0).getDate() ? s : null; };
  let s = make(y ?? +today.slice(0, 4));
  if (s && y === null && s > today) s = make(+today.slice(0, 4) - 1);
  return s && s <= today && daysBetween(s, today) <= 366 ? s : null;
}
const SAID: [RegExp, (m: RegExpExecArray, today: string) => string | null][] = [
  [/\b(?:the )?day before yesterday\b/i, (_, t) => addDays(t, -2)],
  [/\b(?:yesterday(?: (?:morning|afternoon|evening|night))?|last night)\b/i, (_, t) => addDays(t, -1)],
  [/\b(?:today|tonight|this (?:morning|afternoon|evening)|just now)\b/i, (_, t) => t],
  [/\b(\d{1,3}) days? ago\b/i, (m, t) => (+m[1] <= 366 ? addDays(t, -m[1]) : null)],
  [/\b(?:a|1) week ago\b/i, (_, t) => addDays(t, -7)],
  [new RegExp(`\\b(?:on )?(last )?(${WEEK.join('|')})\\b`, 'i'), (m, t) => {
    const back = (new Date(t + 'T12:00').getDay() - WEEK.indexOf(m[2].toLowerCase()) + 7) % 7;
    return addDays(t, -(back || (m[1] ? 7 : 0)));
  }],
  [new RegExp(`\\b(?:on )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${MON})\\b(?:,? (20\\d\\d))?`, 'i'), (m, t) => dayOf(m[3] ? +m[3] : null, monthNo(m[2]), +m[1], t)],
  [new RegExp(`\\b(?:on )?(${MON}) (?:the )?(\\d{1,2})(?:st|nd|rd|th)\\b`, 'i'), (m, t) => dayOf(null, monthNo(m[1]), +m[2], t)],
  [/(?:\bon )?\b(\d{1,2})\/(\d{1,2})(?:\/(?:20)?(\d\d))?\b/i, (m, t) => dayOf(m[3] ? 2000 + +m[3] : null, +m[2], +m[1], t)],
  [/\bon the (\d{1,2})(?:st|nd|rd|th)\b/i, (m, t) => { const mo = +t.slice(5, 7), last = +m[1] > +t.slice(8); return dayOf(last && mo === 1 ? +t.slice(0, 4) - 1 : +t.slice(0, 4), last ? (mo + 10) % 12 + 1 : mo, +m[1], t); }],
];

// ── Spoken numbers ──
const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const NUM = new RegExp(`\\b(?:an? (?=hundred|thousand))?(?:${[...UNITS, ...TENS.slice(2), 'hundred', 'thousand'].join('|')})\\b(?:(?:[ -]|(?<=hundred|thousand) and )(?:${[...UNITS, ...TENS.slice(2), 'hundred', 'thousand'].join('|')})\\b)*`, 'gi');
/** "a hundred and twenty" -> 120. Two numbers side by side are pounds and pence: "twelve fifty" -> 12.50. */
function digits(words: string): string {
  const groups: number[] = []; let cur = 0, open: 'none' | 'tens' | 'unit' | 'big' = 'none', total = 0;
  const close = () => { if (open !== 'none') groups.push(total + cur); cur = total = 0; open = 'none'; };
  for (const w of words.toLowerCase().split(/[ -]+/)) {
    const u = UNITS.indexOf(w), t = TENS.indexOf(w);
    if (w === 'hundred') { cur = (cur || 1) * 100; open = 'big'; }
    else if (w === 'thousand') { total += (cur || 1) * 1000; cur = 0; open = 'big'; }
    else if (u >= 0) { if (open === 'unit' || (open === 'tens' && (u > 9 || !u))) close(); cur += u; open = 'unit'; }
    else if (t >= 2) { if (open === 'unit' || open === 'tens') close(); cur += t * 10; open = 'tens'; }
  }
  close();
  if (groups.length === 2 && groups[1] >= 10 && groups[1] < 100) return `${groups[0]}.${groups[1]}`;
  return groups.join(' ');
}

// ── Said or typed ──
const PREP = 'on|for|at|in|from|to|and|then|plus|yesterday|today';
/** What the browser heard, piece by piece. Some phones send each piece again with more words: those replace the earlier one. */
export function joinHeard(pieces: string[]): string {
  const out: string[] = [];
  for (const p of pieces.map(x => x.trim()).filter(Boolean)) {
    const last = out[out.length - 1];
    if (last && (p + ' ').toLowerCase().startsWith(last.toLowerCase() + ' ')) out[out.length - 1] = p; else out.push(p);
  }
  return out.join(' ');
}
/** Browsers often write spoken "pounds" as the weight: "12.5 lb in Tesco". It is money unless that part has a price too,
 *  or another part has one and this reads like goods: "£12 at Tesco and 2 lb potatoes". */
const PRICED = /[£₹$€]|\b(?:pounds?|quid|pence|rupees?|dollars?|euros?)\b/i;
const lbIsMoney = (t: string) => t.split(/(,\s|;|\band\b|\bthen\b|\bplus\b)/i)
  .map(c => (PRICED.test(c) ? c : c.replace(PRICED.test(t) ? /(\d) ?lbs?\b\.?(?=\s*$| (?:on|for|at|in|\d|\u0001))/gi : /(\d) ?lbs?\b\.?/gi, '$1 pounds'))).join('');
/** Every amount as £12.50, ₹500 or $20, however it was said. */
function markAmounts(t: string): string {
  return t.replace(/(\d),(?=\d{2,3}\b)/g, '$1')
    .replace(/\ba? ?fiver\b/gi, ' £5 ').replace(/\ba? ?tenner\b/gi, ' £10 ')
    .replace(/([£₹$€]) (?=\d)/g, '$1')
    .replace(new RegExp(`£?(\\d+) ?(?:pounds?|quid|gbp)(?: and)? (\\d{1,2}) ?(?:p|pence|pennies)\\b`, 'gi'), (_, a, b) => `£${a}.${p2(+b)}`)
    .replace(new RegExp(`£?(\\d+) ?(?:pounds?|quid) (\\d{2})(?= (?:${PREP})\\b|\\s*[,.;]|\\s*$)`, 'gi'), '£$1.$2')
    .replace(/£?(\d+(?:\.\d{1,2})?) ?(?:pounds?|quid|gbp)\b/gi, '£$1')
    .replace(/(^|[^\d.£])(\d{1,2}) ?(?:p|pence|pennies)\b/gi, (_, a, b) => `${a}£0.${p2(+b)}`)
    .replace(/₹?(\d+(?:\.\d{1,2})?) ?(?:rupees?|rs\b\.?|inr)/gi, '₹$1').replace(/\b(?:rupees|rs\.?|inr) ?(\d+(?:\.\d{1,2})?)/gi, '₹$1')
    .replace(/\$?(\d+(?:\.\d{1,2})?) ?(?:dollars?|usd)\b/gi, '$$$1').replace(/€?(\d+(?:\.\d{1,2})?) ?(?:euros?|eur)\b/gi, '€$1');
}
const AMT = /([£₹$€])(\d+(?:\.\d+)?)/g;
const CUR: Record<string, Cur> = { '£': 'gbp', '₹': 'inr', $: 'other', '€': 'other' };
/** A number said without a currency. `must`: nothing else in the sentence has one, so one of these is the amount. */
function markBare(c: string, must: boolean): string {
  const num = '(?<![\\d.:£])(\\d+(?:\\.\\d{1,2}|:\\d{2})?)(?![\\d.:%]|\\s*(?:am|pm)\\b)';
  const put = (re: RegExp) => { const m = re.exec(c); return m && c.slice(0, m.index) + '£' + m[1].replace(':', '.') + c.slice(m.index + m[1].length); };
  const c2 = c.replace(new RegExp(`(?<![\\d.])(\\d{1,3}) (\\d{2})(?= (?:${PREP})\\b|\\s*$)`), '$1.$2');   // "12 50 on lunch"
  if (c2 !== c) return markBare(c2, must);
  const each = new RegExp(num + '(?= (?:on|for|at)\\b)', 'g');
  if (must && (c.match(each)?.length ?? 0) > 1) return c.replace(each, (_, n: string) => '£' + n.replace(':', '.'));   // "20 on petrol 5 on parking"
  return put(new RegExp(num + '(?= (?:on|for|at)\\b)')) ?? put(new RegExp('(?<![\\d£])(\\d+[.:]\\d{2})(?!\\d)')) ?? put(new RegExp(num + '\\s*$'))
    ?? (must ? put(new RegExp(num + '(?!.*\\d)')) : null) ?? c;
}
const LEAD = /^(?:[\s,.:;–-]+|(?:i|we|i'?ve|have|just|also|and|spent|spend|spending|paid|pay|bought|buy|got|had|add|added|log|put|record|for|on|at|in|from|to|an?|the|some|of|my|was|it|cost|costs|please|about|around|um+|uh+|er+|that|is|me)\b)+/i;
const TRAIL = /(?:[\s,.:;–-]+|\b(?:for|on|at|in|from|to|was|were|cost|costs|me|came|is|the|an?|spent|paid|of|and|also|then|please|each)\b)+$/i;
const tidy = (s: string) => { const t = s.replace(/[£₹$€]/g, ' ').replace(/\s+/g, ' ').trim().replace(LEAD, '').replace(TRAIL, '').trim().slice(0, 60); return t && t[0].toUpperCase() + t.slice(1); };

/** "£12.50 at Tesco and 3 pounds on the bus yesterday" -> two entries. No amount anywhere -> one entry to complete. */
export function parseSpeech(said: string, today: string, cats: Cat[], past: SpendItem[] = []): Draft[] {
  let t = said.replace(/[’‘]/g, "'").replace(/[\u0001\u0002\ue000-\uefff]/g, '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  t = t.replace(/\b(h|m) and (m|s)\b/gi, '$1&$2').replace(/(?<!half )\ba pound\b(?! of)/gi, '1 pound').replace(NUM, digits);
  // Dates become \u0001n\u0002 so their numbers are never taken for money
  const dates: string[] = [];
  for (const [re, day] of SAID) for (let m; (m = re.exec(t)); ) {
    dates.push(day(m, today) ?? today);
    t = `${t.slice(0, m.index)} \u0001${String.fromCharCode(0xe000 + dates.length - 1)}\u0002 ${t.slice(m.index + m[0].length)}`;
  }
  t = markAmounts(lbIsMoney(t.replace(/\s+/g, ' ').trim()));

  const must = !t.match(AMT);
  // Clauses, each with the word that joined it to the one before
  const parts = t.split(/(\s*(?:,|;|\.(?=\s|$)|\s&\s|\band then\b|\band also\b|\band\b|\bthen\b|\bplus\b)\s*)/i);
  const found: { text: string }[] = []; let wait = '', endsInAmt = false;
  for (let i = 0; i < parts.length; i += 2) {
    const join = i ? parts[i - 1] : ''; let c = parts[i].trim();
    if (!c) continue;
    if (!c.match(AMT)) c = markBare(c, must && parts.length === 1);
    const n = c.match(AMT)?.length ?? 0;
    if (!n) {
      const next = (parts[i + 2] ?? '').trim(), nextAmt = next && (next.match(AMT) || markBare(next, false) !== next);
      const toPrev = found.length > 0 && !wait && (!nextAmt || /^(?:\W*(?:another|then|also)\s+)?[£₹$€\d]/.test(next) || !endsInAmt);
      if (toPrev) found[found.length - 1].text += join + c; else wait += (wait ? join : '') + c;
      continue;
    }
    const full = (wait ? wait + join : '') + c; wait = '';
    if (n === 1) found.push({ text: full });
    else for (const s of full.split(/^\W*(?:i |we )?(?:spent |paid )?[£₹$€]/i.test(full) ? /(?=[£₹$€]\d)/ : /(?<=[£₹$€]\d+(?:\.\d+)?)(?![\d.])/)) {
      if (s.match(AMT)) found.push({ text: s }); else if (s.trim() && found.length) found[found.length - 1].text += s;
    }
    endsInAmt = /[£₹$€][\d.]+[\s\u0001\ue000-\uefff\u0002]*$/.test(full);
  }
  if (wait && found.length) found[found.length - 1].text += ' ' + wait;
  else if (wait) {   // no clause had a clear amount
    const c = markBare(wait, true); found.push({ text: c });
  }
  return found.map(({ text }) => {
    const m = [...text.matchAll(AMT)][0], own = /\u0001(.)\u0002/.exec(text), at = own ? own[1].charCodeAt(0) - 0xe000 : dates.length === 1 ? 0 : -1;
    const note = tidy(text.replace(/\u0001.\u0002/g, ' ').replace(AMT, ' ')), amt = m ? Math.round(+m[2] * 100) / 100 : 0;
    return { amt: amt > 0 ? amt : null, cur: m ? CUR[m[1]] : 'gbp', note, cat: categoryOf(note, cats, past), date: dates[at] ?? today, sure: amt > 0 };
  });
}

// ── Read from a picture ──
const SHOPS = ['Tesco', "Sainsbury's", 'Asda', 'Aldi', 'Lidl', 'Morrisons', 'Waitrose', 'Co-op', 'Iceland', 'Ocado', 'Pret', 'Costa', 'Starbucks', 'Greggs', "Nando's", "McDonald's", 'KFC', 'Deliveroo', 'Just Eat',
  'Uber Eats', 'Uber', 'Bolt', 'Trainline', 'Amazon', 'Primark', 'Zara', 'IKEA', 'Argos', 'Currys', 'Boots', 'Superdrug', 'eBay', 'Uniqlo', 'John Lewis', 'Dishoom', 'Wagamama', 'Swiggy', 'Zomato', 'Flipkart'];
const BILL_AMT = /([£₹$€]|\b(?:gbp|rs\.?|inr|usd|eur)(?=[\s\d]))?\s?(\d{1,3}(?:,\d{2,3})+|\d+)(?: ?[.,] ?(\d{2}))?(?![\d%]|[.,:/-]\d)/gi;
const NOT_TOTAL = /sub ?-?total|\bitems?\b|sav(?:ing|ed)|discount|\bvat\b|\btax\b|points|\bqty\b|excl|before|change|tender|\bcash\b|balance (?!due|to pay)|available|limit|earned|card n/i;
const RANK: [number, RegExp][] = [
  [3, /grand total|total to pay|(?:amount|total|balance) (?:due|paid|payable)|\bto pay\b|you paid|order total|total amount|net payable|bill total|total inc/i],
  [2, /\bt[o0]ta[l1i]\b|^\s*balance to pay/i],
  [1, /visa|master ?card|contactless|amex|apple pay|google pay|\bdebit\b|\bcard\b|\bsale\b|\bpaid\b|\bpayment\b|\bupi\b/i],
];
type Money = { v: number; sym: string; pence: boolean };
const moneyIn = (l: string): Money[] => [...l.matchAll(BILL_AMT)].map(m => ({ v: +(m[2].replace(/,/g, '') + '.' + (m[3] ?? '00')), sym: (m[1] ?? '').toLowerCase(), pence: !!m[3] }))
  .filter(a => a.v > 0 && a.v < 1e6 && (a.pence || a.sym));
const curOf = (sym: string): Cur | null => (!sym ? null : /£|gbp/.test(sym) ? 'gbp' : /₹|rs|inr/.test(sym) ? 'inr' : 'other');

/** Words only an Indian bill has. The reader can't read ₹: it drops it, or takes it for another character. */
const INDIAN = /₹|\binr\b|\brs\.? ?\d|gstin|\b[cs]gst\b|\bupi\b|paytm|phonepe/i;

function billDate(text: string, today: string): string | null {
  // Without a year, a day more than 3 months back is more likely still to come: a delivery, or when it's due
  const near = (d: string | null, year?: string) => (d && !year && daysBetween(d, today) > 92 ? null : d);
  for (const l of text.split('\n')) {
    let m = /\b(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(l), d: string | null = null;
    if (m) d = dayOf(+m[1], +m[2], +m[3], today);
    if (!d && (m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d\d|\d\d)\b/.exec(l))) { const y = +m[3] % 100 + 2000; d = dayOf(y, +m[2], +m[1], today) ?? (+m[2] > 12 ? dayOf(y, +m[1], +m[2], today) : null); }
    if (!d && (m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[ -]?(${MON})\\b[ ,-]*(20\\d\\d|\\d\\d(?![:\\d]))?`, 'i').exec(l))) d = near(dayOf(m[3] ? +m[3] % 100 + 2000 : null, monthNo(m[2]), +m[1], today), m[3]);
    if (!d && (m = new RegExp(`\\b(${MON}) (\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? (20\\d\\d))?`, 'i').exec(l))) d = near(dayOf(m[3] ? +m[3] : null, monthNo(m[1]), +m[2], today), m[3]);
    if (!d && /\byesterday\b/i.test(l)) d = addDays(today, -1);
    if (d) return d;
  }
  return null;
}
function shopOf(lines: string[], text: string): string {
  const esc = (s: string) => s.replace(/['’]/g, "['’]?").replace(/[- ]/g, '[- ]?');
  const at = SHOPS.map(s => ({ s, i: text.search(new RegExp(`\\b${esc(s)}`, 'i')) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i || b.s.length - a.s.length)[0];
  if (at) return at.s;
  const paid = /\b(?:paid to|payment to|you paid)\s+([a-z][\w&' .-]{2,40})/i.exec(text);
  const line = paid?.[1] ?? lines.find(l => (l.match(/[a-z]/gi)?.length ?? 0) >= 3 && (l.match(/[a-z ]/gi)?.length ?? 0) / l.length > .7
    && !moneyIn(l).length && !/receipt|invoice|\bitems?\b|welcome|thank|\bdate\b|\btime\b|\btel\b|phone|vat|www|http|address|order|table|server|total|payment|successful|complete|details|merchant|customer|copy|visa|master ?card|debit|balance|\bdue\b|amount/i.test(l));
  const s = (line ?? '').replace(/[^\w&'’ .-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[ -])[a-z]/g, c => c.toUpperCase()) : s;
}
/** The text of a bill, receipt or payment screen -> one entry. `sure` is false when no line said it was the total. */
export function parseBill(text: string, today: string, cats: Cat[], past: SpendItem[] = []): Draft {
  const indian = !/£|\bgbp\b/i.test(text) && INDIAN.test(text);
  // A whole amount alone on its line is the only sign of the price on many Indian payment screens
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean).map(l => (indian && /^[^\w₹]{0,2}\s?(?:\d{1,3}(?:,\d{2,3})+|\d{1,6})$/.test(l) ? '₹' + l.replace(/^\D+/, '') : l));
  let best: (Money & { rank: number }) | null = null;
  lines.forEach((l, i) => {
    if (NOT_TOTAL.test(l)) return;
    const rank = RANK.find(([, re]) => re.test(l))?.[0] ?? 0;
    if (!rank) return;
    // On the same line, or alone on one of the next two
    const here = moneyIn(l), a = here[here.length - 1] ?? (rank > 1 ? lines.slice(i + 1, i + 3).filter(x => !/[a-z]{3}/i.test(x)).flatMap(moneyIn)[0] : undefined);
    if (a && (!best || rank >= best.rank)) best = { ...a, rank };
  });
  const pick = best as (Money & { rank: number }) | null;
  const all = lines.filter(l => !NOT_TOTAL.test(l)).flatMap(moneyIn), signed = all.filter(a => a.sym);
  const guess = pick ?? (signed.length ? signed : all).reduce<Money | null>((m, a) => (!m || a.v > m.v ? a : m), null);
  const cur = curOf(guess?.sym ?? '') ?? (/£|\bgbp\b/i.test(text) ? 'gbp' : indian ? 'inr' : /[$€]\s?\d|\b(?:usd|eur)\b/i.test(text) ? 'other' : 'gbp');
  const note = shopOf(lines, text), byNote = categoryOf(note, cats, past);
  return { amt: guess?.v ?? null, cur, note, cat: byNote !== 'other' ? byNote : categoryOf(text, cats), date: billDate(text, today) ?? today, sure: !!pick && cur !== 'inr' };
}

/** Spending already saved that this would repeat: same day, same amount. */
export const alreadyThere = (items: SpendItem[], amt: number, date: string): SpendItem | undefined => items.find(x => x.date === date && Math.abs(x.amt - amt) < 0.005);
