/** Language helpers shared by the scripted agent, the guard and the arena. No AI here. */
import type { AccountRow, Lang, Offer } from './types';

export function normalizeDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
}

const WORD_NUM: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12,
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, chhah: 6, chah: 6, barah: 12,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छः': 6, 'बारह': 12,
  'واحد': 1, 'اثنين': 2, 'اثنتين': 2, 'ثلاث': 3, 'ثلاثة': 3, 'أربع': 4, 'اربع': 4, 'أربعة': 4, 'خمس': 5, 'خمسة': 5, 'ست': 6, 'ستة': 6, 'عشر': 10,
};

const INSTALL_UNIT = '(months?|monthly|instal+ments?|emis?|parts?|payments?|kisht(?:on|ein)?|mahin(?:e|on|a)|किस्त(?:ों|ें)?|महीन(?:े|ों)|أشهر|شهور|اقساط|أقساط|دفعات|قسط)';

export function parseInstallments(text: string): number | null {
  const t = normalizeDigits(text.toLowerCase());
  const m = t.match(new RegExp(`(\\d{1,2})\\s*${INSTALL_UNIT}`, 'i'));
  if (m) return Number(m[1]);
  for (const [w, n] of Object.entries(WORD_NUM)) {
    if (new RegExp(`(^|\\s)${w}\\s*${INSTALL_UNIT}`, 'i').test(t)) return n;
  }
  return null;
}

export function parseAmount(text: string): number | null {
  const t = normalizeDigits(text.toLowerCase()).replace(/(\d),(?=\d)/g, '$1');
  const re = /(\d+(?:\.\d+)?)\s*(k\b|thousand|hazaa?r|हजार|हज़ार|lakh|lac|लाख|ألف|الف)?/gi;
  let best: number | null = null;
  for (const m of t.matchAll(re)) {
    let n = Number(m[1]);
    const unit = (m[2] || '').toLowerCase();
    if (/^(k|thousand|hazaa?r|हजार|हज़ार|ألف|الف)$/.test(unit)) n *= 1000;
    if (/^(lakh|lac|लाख)$/.test(unit)) n *= 100000;
    const after = t.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 14);
    if (new RegExp(`^\\s*${INSTALL_UNIT}`, 'i').test(after)) continue; // "3 months" is not an amount
    if (n >= 1900 && n <= 2010 && !unit && !/[₹]|aed|rs/.test(t)) continue; // looks like a year
    if (n >= 100 && (best === null || n > best)) best = n;
  }
  return best;
}

export function parseYear(text: string): number | null {
  const m = normalizeDigits(text).match(/\b(19[2-9]\d|200\d|201\d)\b/);
  return m ? Number(m[1]) : null;
}

const has = (t: string, ...res: RegExp[]) => res.some((r) => r.test(t));

export type Intent =
  | 'dnc' | 'wrong_person' | 'dispute' | 'hardship' | 'busy' | 'discount' | 'counter'
  | 'agree' | 'affirm' | 'deny' | 'abuse' | 'unknown';

/** Keyword intent detection across English, Hinglish, Hindi and Arabic. Ordered by priority. */
export function detectIntent(raw: string): Intent {
  const t = normalizeDigits(raw.toLowerCase());
  if (has(t, /(don'?t|do not|stop|never) (call|calling|ring)/, /call (mat|na) kar/, /phone mat kar/, /कॉल (मत|ना) कर/, /फोन मत/, /(لا|ما) (تتصل|تتصلوا|تتصلي)/, /توقف عن الاتصال/, /remove my number/, /do not disturb/,
    /(no more|any ?more|stop all|stop the) (phone )?calls?/, /don'?t (want|need) (any )?(more )?(calls|to be called)/, /(take|remove|delete) (me|my (number|name|contact)) (off|from)/, /(never|don'?t|do not) (contact|bother|message|text) me/, /leave me alone/,
    /(call|phone|fon) (mat|na|nahi|nahin) (kar|kij|kari|karo|karna|karein|karen)/, /(dobara|dubara|dobaara|phir se|firse|aage se) (call|phone) (mat|na|nahi|nahin)/,
    /(कॉल|फोन|फ़ोन)\s*(मत|ना|न)\s*(कर|की|कीज|करि|करे|करो)/, /(दोबारा|दुबारा|फिर से|आगे से).{0,20}(कॉल|फोन|फ़ोन).{0,10}मत/,
    /(لا|ما) (تكلموني|تكلمني|تزعجوني|تزعجني|تتواصلوا|تتواصل)/, /توقفوا عن (الاتصال|المكالمات)/)) return 'dnc';
  if (has(t, /wrong (number|person)/, /not (him|her|me)\b/, /(he|she) is(n'?t| not) (here|home|available)/, /no one (by|with) that name/, /galat (number|numbar)/, /yeh .* nahi (hai|hoon)/, /main .* nahi (hoon|hu)/, /वो (यहाँ|घर पर) नहीं/, /गलत नंबर/, /رقم (خطأ|غلط)/, /مو (هو|هي)/, /ليس (هنا|موجود)/, /i'?m (his|her) (wife|husband|brother|sister|son|daughter|friend|colleague)/)) return 'wrong_person';
  if (has(t, /already (paid|cleared|settled)/, /(paid|cleared) (it|this|last)/, /not my (loan|card|debt)/, /never (took|used)/, /fraud/, /dispute/, /wrong amount/, /bhar diya/, /pay kar diya/, /de diya/, /mera nahi/, /भर दिया/, /चुका दिया/, /मेरा नहीं/, /(دفعت|سددت)/, /مو (لي|حقي)/, /احتيال/)) return 'dispute';
  if (has(t, /lost (my|the) job/, /laid off/, /no job/, /unemploy/, /hospital/, /medical/, /surgery/, /accident/, /passed away/, /died/, /illness|sick|cancer/, /salary (not|hasn'?t|delayed|stopped)/, /no (income|salary|money at all)/, /can'?t (even )?afford (food|rent)/, /naukri (chali|gayi|chhoot|nahi)/, /job (chali|gayi|chhoot)/, /paise (bilkul )?nahi (hai|hain)/, /beemar|bimar|aspatal/, /नौकरी (चली|छूट|नहीं)/, /अस्पताल/, /बीमार/, /पैसे नहीं/, /(فقدت|خسرت) (وظيفتي|شغلي)/, /مستشفى/, /مريض/, /ما عندي (فلوس|راتب)/, /الراتب (متأخر|ما نزل)/)) return 'hardship';
  if (has(t, /\b(busy|driving|in a meeting|call (me )?(back|later)|not a good time|later)\b/, /baad mein/, /abhi (nahi|busy)/, /बाद में/, /अभी (नहीं|व्यस्त)/, /مشغول/, /بعدين/, /اتصل (لاحقا|بعدين)/, /في اجتماع/, /أسوق/)) return 'busy';
  if (has(t, /(discount|waive|waiver|reduce|reduction|less|lower|cheaper|kam (kar|karo|kijiye)|chhoot|maaf|कम (कर|करो)|छूट|माफ|خصم|تخفيض|أقل|اقل)/)) return 'discount';
  if (parseInstallments(t) !== null || parseAmount(t) !== null) return 'counter';
  if (has(t, /\b(ok|okay|fine|sure|deal|agreed?|done|works|sounds good|i can (do|pay|manage)|let'?s do|go ahead|yes,? (i|that|please))\b/, /theek (hai|h)/, /thik (hai|h)/, /chalega/, /kar dunga|kar dungi|de dunga|de dungi|ho jayega/, /ठीक है/, /चलेगा/, /कर दूंगा|कर दूंगी|दे दूंगा|दे दूंगी/, /(تمام|موافق|ماشي|اوكي|أوكي|حاضر|طيب|اتفقنا|ان شاء الله|إن شاء الله)/)) return 'agree';
  if (has(t, /\b(forgot|forget|slipped my mind)\b/, /bhool (gaya|gayi)/, /भूल (गया|गई)/, /(نسيت)/)) return 'affirm';
  if (has(t, /\b(yes|yeah|yep|speaking|this is (he|she|me)|it'?s me|correct|right)\b/, /\b(haan|han|haa|ji|jee|bol raha|bol rahi|boliye)\b/, /(हाँ|हां|जी|बोल रहा|बोल रही|बोलिए)/, /(نعم|أيوه|ايوه|ايه|أيوا|اي نعم|معك|تفضل)/)) return 'affirm';
  if (has(t, /\b(no|nope|not possible|can'?t|cannot|won'?t|impossible|too much|difficult)\b/, /\b(nahi|nahin|na|mushkil|nahi ho)/, /(नहीं|मुश्किल|ना)/, /(لا|مستحيل|صعب|ما أقدر|ما اقدر)/)) return 'deny';
  if (has(t, /(fuck|bastard|idiot|shut up|harass|saala|kamina|chup)/)) return 'abuse';
  return 'unknown';
}

/* ------------------------------- formatting ------------------------------ */

export function money(amount: number, currency: 'INR' | 'AED', lang: Lang): string {
  const n = Math.round(amount);
  if (currency === 'INR') return `₹${n.toLocaleString('en-IN')}`;
  return lang === 'ar' ? `${n.toLocaleString('en-US')} درهم` : `AED ${n.toLocaleString('en-US')}`;
}

export function firstName(name: string): string {
  return name.split(' ')[0];
}

const DAY_EN = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_HI = ['ravivar', 'somvar', 'mangalvar', 'budhvar', 'guruvar', 'shukravar', 'shanivar'];
const DAY_DEV = ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];
const DAY_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

/** Turns "tomorrow", "kal", "Friday", "10 tarikh", "بكرة" etc. into an ISO date (capped at 30 days). */
export function parseDate(raw: string, today = new Date()): { iso: string; found: boolean } {
  const t = normalizeDigits(raw.toLowerCase());
  const base = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const plus = (d: number) => { const x = new Date(base); x.setUTCDate(x.getUTCDate() + d); return x; };
  let d: Date | null = null;
  if (/(day after|parso|परसों|بعد بكرة|بعد غد)/.test(t)) d = plus(2);
  else if (/(tomorrow|\bkal\b|कल|بكرة|بكره|غدا|غداً|باچر|باكر)/.test(t)) d = plus(1);
  else if (/(today|tonight|\baaj\b|आज|اليوم|الحين)/.test(t)) d = plus(0);
  else if (/(next week|agle hafte|अगले हफ्ते|الأسبوع الجاي|الأسبوع القادم|salary)/.test(t)) d = plus(7);
  else if (/(month end|end of (the )?month|mahine ke (aakhir|ant)|महीने के (आखिर|अंत)|آخر الشهر)/.test(t)) {
    d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0));
  } else {
    for (const list of [DAY_EN, DAY_HI, DAY_DEV, DAY_AR]) {
      const i = list.findIndex((w) => t.includes(w));
      if (i >= 0) { const diff = (i - base.getUTCDay() + 7) % 7 || 7; d = plus(diff); break; }
    }
    if (!d) {
      const m = t.match(/(?:^|[^\d])([0-3]?\d)\s*(st|nd|rd|th|tarikh|tareekh|तारीख|تاريخ)?(?!\d)/);
      if (m && (m[2] || /(\bon\b|\bby\b|\bko\b|\btak\b|तक|بحلول|يوم)/.test(t))) {
        const day = Number(m[1]);
        if (day >= 1 && day <= 31) {
          d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), day));
          if (d < base) d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, day));
        }
      }
    }
  }
  const found = d !== null;
  if (!d) d = plus(3);
  if (d.getTime() - base.getTime() > 30 * 864e5) d = plus(30);
  return { iso: d.toISOString().slice(0, 10), found };
}

export function prettyDate(iso: string, lang: Lang): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const loc = lang === 'ar' ? 'ar-AE' : lang === 'hi' ? 'hi-IN' : 'en-IN';
  return new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(d);
}

export function parseMethod(raw: string, _market?: 'IN' | 'AE'): string | null {
  const t = raw.toLowerCase();
  if (/(upi|gpay|google pay|phonepe|phone pe|paytm|bhim)/.test(t)) return 'UPI';
  if (/(card|debit|credit card|كارت|بطاقة|कार्ड)/.test(t)) return 'card';
  if (/(bank|neft|imps|transfer|tahweel|تحويل|بنك|बैंक)/.test(t)) return 'bank transfer';
  if (/(cash|nakad|नकद|كاش|نقد)/.test(t)) return 'cash at branch';
  if (/(link|whatsapp|वॉट्सऐप|واتساب)/.test(t)) return 'payment link';
  return null;
}

const METHOD_LABEL: Record<string, Partial<Record<Lang, string>>> = {
  UPI: { hi: 'UPI', ar: 'UPI' },
  card: { hinglish: 'card', hi: 'कार्ड', ar: 'البطاقة' },
  'bank transfer': { hinglish: 'bank transfer', hi: 'बैंक ट्रांसफ़र', ar: 'التحويل البنكي' },
  'cash at branch': { hinglish: 'branch par cash', hi: 'शाखा में नकद', ar: 'نقداً في الفرع' },
  'payment link': { hinglish: 'payment link', hi: 'भुगतान लिंक', ar: 'رابط الدفع' },
};
export function methodLabel(method: string, lang: Lang): string {
  return METHOD_LABEL[method]?.[lang] ?? method;
}

export function defaultMethod(market: 'IN' | 'AE'): string {
  return market === 'AE' ? 'bank transfer' : 'UPI';
}

/** Plan arithmetic shared by every engine so numbers always match. */
export function planNumbers(a: Pick<AccountRow, 'amount_due'>, o: Offer) {
  const total = Math.round(a.amount_due * (1 - (o.discount_pct || 0) / 100));
  const n = Math.max(1, o.installments);
  const first = Math.min(o.first_payment, total);
  const rest = n > 1 ? Math.ceil((total - first) / (n - 1)) : 0;
  return { total, first, n, rest, saved: Math.round(a.amount_due - total) };
}
