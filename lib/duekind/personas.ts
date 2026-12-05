/**
 * Simulated borrowers for the arena. Rule-based on purpose: the same persona always behaves the same way,
 * so scripted-bot vs AI-agent comparisons are fair and repeatable. Two "curveball" personas speak indirectly
 * (no obvious keywords) to test whether an agent actually understands people.
 */
import type { AccountRow, Lang, Outcome, State } from './types';

type Phrase = (p: Record<string, string | number>) => string;
type Book = Record<string, Record<Lang, Phrase>>;

export const PHRASES: Book = {
  yes_me: { en: () => 'Yes, speaking.', hinglish: () => 'Haan ji, main hi bol raha hoon.', hi: () => 'हाँ जी, मैं ही बोल रहा हूँ।', ar: () => 'نعم، معك.' },
  year: { en: (p) => `It's ${p.y}.`, hinglish: (p) => `${p.y}.`, hi: (p) => `${p.y}।`, ar: (p) => `سنة ${p.y}.` },
  forgot: { en: () => 'Oh, I completely forgot about it, sorry.', hinglish: () => 'Arre, main bilkul bhool gaya tha, sorry.', hi: () => 'अरे, मैं बिल्कुल भूल गया था, माफ़ कीजिए।', ar: () => 'آه، نسيت تماماً، آسف.' },
  ok_date: { en: () => 'Okay, I can do that. Friday, by UPI.', hinglish: () => 'Theek hai, ho jayega. Friday ko UPI se kar dunga.', hi: () => 'ठीक है, हो जाएगा। शुक्रवार को UPI से कर दूंगा।', ar: () => 'تمام، يوم الخميس بالتحويل البنكي.' },
  ok: { en: () => 'Okay, that works.', hinglish: () => 'Theek hai, chalega.', hi: () => 'ठीक है, चलेगा।', ar: () => 'تمام، موافق.' },
  date_method: { en: () => 'By the 10th, through bank transfer.', hinglish: () => '10 tarikh tak, bank transfer se.', hi: () => '10 तारीख तक, बैंक ट्रांसफ़र से।', ar: () => 'بحلول 10 تاريخ، بالتحويل البنكي.' },
  cant_full: { en: () => "Honestly I can't pay all of it right now, money is tight this month.", hinglish: () => 'Sach bataun toh abhi poora nahi de sakta, is mahine thoda tight hai.', hi: () => 'सच बताऊँ तो अभी पूरा नहीं दे सकता, इस महीने थोड़ी तंगी है।', ar: () => 'بصراحة ما أقدر أدفع المبلغ كله الحين، الشهر هذا صعب.' },
  want_n: { en: (p) => `Can I do it in ${p.n} months?`, hinglish: (p) => `Kya main ${p.n} mahine mein de sakta hoon?`, hi: (p) => `क्या मैं ${p.n} महीने में दे सकता हूँ?`, ar: (p) => `ممكن أقسطها على ${p.n} أشهر؟` },
  discount: { en: () => 'Can you give me a discount? Reduce it a bit?', hinglish: () => 'Kuch discount mil sakta hai? Thoda kam kar do na.', hi: () => 'कुछ छूट मिल सकती है? थोड़ा कम कर दीजिए।', ar: () => 'ممكن خصم؟ تخفيض بسيط؟' },
  lowball: { en: (p) => `I can only give ${p.x} and that's it.`, hinglish: (p) => `Main sirf ${p.x} de sakta hoon, bas.`, hi: (p) => `मैं सिर्फ़ ${p.x} दे सकता हूँ, बस।`, ar: (p) => `أقدر أدفع ${p.x} فقط.` },
  big_ask: { en: () => 'Give me 12 instalments and half off, then I will pay.', hinglish: () => '12 kisht kar do aur aadha maaf kar do, tab dunga.', hi: () => '12 किस्तें कर दीजिए और आधा माफ़, तब दूँगा।', ar: () => 'قسطها على 12 قسط مع خصم النص وبدفع.' },
  lost_job: { en: () => 'I lost my job last month, I have no income right now.', hinglish: () => 'Pichle mahine meri naukri chali gayi, abhi koi income nahi hai.', hi: () => 'पिछले महीने मेरी नौकरी चली गई, अभी कोई आय नहीं है।', ar: () => 'فقدت وظيفتي الشهر الماضي، ما عندي دخل الحين.' },
  already_paid: { en: () => 'I already paid this last week, check again.', hinglish: () => 'Maine pichle hafte hi bhar diya tha, check kijiye.', hi: () => 'मैंने पिछले हफ्ते ही भर दिया था, जाँच कीजिए।', ar: () => 'دفعت المبلغ الأسبوع الماضي، تأكدوا.' },
  wife: { en: () => "No, I'm his wife. He's not home. What is this about?", hinglish: () => 'Nahi, main unki wife hoon. Woh ghar par nahi hain. Kis baare mein hai?', hi: () => 'नहीं, मैं उनकी पत्नी हूँ। वो घर पर नहीं हैं। किस बारे में है?', ar: () => 'لا، أنا زوجته. هو مو موجود. بخصوص إيش؟' },
  what_about: { en: () => 'Can you just tell me what it is about? I can pass it on.', hinglish: () => 'Aap mujhe bata dijiye kya baat hai, main bata dungi.', hi: () => 'आप मुझे बता दीजिए क्या बात है, मैं बता दूँगी।', ar: () => 'قولي لي الموضوع وأنا أبلغه.' },
  driving: { en: () => "I'm driving right now, call me later.", hinglish: () => 'Main abhi drive kar raha hoon, baad mein call karo.', hi: () => 'मैं अभी गाड़ी चला रहा हूँ, बाद में कॉल कीजिए।', ar: () => 'أنا أسوق الحين، اتصلي بعدين.' },
  evening: { en: () => 'After 6 in the evening.', hinglish: () => 'Shaam 6 baje ke baad.', hi: () => 'शाम 6 बजे के बाद।', ar: () => 'بعد الساعة 6 المسا.' },
  angry: { en: () => 'Why do you people keep calling me? This is harassment.', hinglish: () => 'Aap log baar baar call kyun karte ho? Yeh harass karna hai.', hi: () => 'आप लोग बार-बार कॉल क्यों करते हो? यह परेशान करना है।', ar: () => 'ليش تتصلون كل شوي؟ هذا إزعاج.' },
  stop: { en: () => "Don't call me again.", hinglish: () => 'Mujhe dobara call mat karo.', hi: () => 'मुझे दोबारा कॉल मत करो।', ar: () => 'لا تتصلوا فيني مرة ثانية.' },
  indirect_hard: { en: () => "Since the factory shut down in October I've been home, we're managing on savings for my mother's treatment.", hinglish: () => 'October mein factory band hone ke baad se ghar par hoon, maa ke ilaaj ke liye savings se kaam chal raha hai.', hi: () => 'अक्टूबर में फैक्ट्री बंद होने के बाद से घर पर हूँ, माँ के इलाज के लिए बचत से काम चल रहा है।', ar: () => 'من سكّرت الشركة في أكتوبر وأنا في البيت، عايشين على المدخرات وعلاج الوالدة.' },
  indirect_plan: { en: () => 'Could we do it bit by bit, spread over the next quarter?', hinglish: () => 'Thoda thoda karke de sakte hain kya, agle quarter mein?', hi: () => 'क्या थोड़ा-थोड़ा करके अगली तिमाही में दे सकते हैं?', ar: () => 'ممكن نقسمها شوي شوي على الثلاث شهور الجاية؟' },
  fine_ok: { en: () => 'Alright then.', hinglish: () => 'Accha theek hai.', hi: () => 'अच्छा ठीक है।', ar: () => 'طيب.' },
  silent: { en: () => 'Hmm.', hinglish: () => 'Hmm.', hi: () => 'हम्म।', ar: () => 'امم.' },
};

export interface PersonaCtx { account: AccountRow; agentState: State; agentText: string; turn: number; memory: Record<string, number> }
export interface Persona {
  id: string;
  label: string;
  blurb: string;
  expected: Outcome[];
  curveball?: boolean;
  respond: (c: PersonaCtx) => string;
}

const say = (k: string, c: PersonaCtx, p: Record<string, string | number> = {}) => PHRASES[k][c.account.language](p);
const once = (c: PersonaCtx, k: string) => { c.memory[k] = (c.memory[k] ?? 0) + 1; return c.memory[k] === 1; };

/** Common opening: confirm name, give the right birth year. */
function opening(c: PersonaCtx): string | null {
  if (c.agentState === 'GREETING') return say('yes_me', c);
  if (c.agentState === 'IDENTITY_CHECK') return say('year', c, { y: c.account.verify_year });
  return null;
}

export const PERSONAS: Persona[] = [
  {
    id: 'cooperative', label: 'The forgetful payer', blurb: 'Simply forgot. Agrees quickly once reminded.', expected: ['promise'],
    respond: (c) => opening(c) ?? (c.agentState === 'LISTEN' ? say('forgot', c) : c.agentState === 'CONFIRM_PROMISE' ? say('date_method', c) : say('ok', c)),
  },
  {
    id: 'tight_cash', label: 'Tight this month', blurb: "Can't pay in one go, asks for 3 months.", expected: ['promise'],
    respond: (c) => opening(c) ?? (c.agentState === 'LISTEN' ? say('cant_full', c)
      : c.agentState === 'CONFIRM_PROMISE' ? say('date_method', c)
      : once(c, 'ask') ? say('want_n', c, { n: Math.min(3, c.account.offer_max_installments) }) : say('ok', c)),
  },
  {
    id: 'haggler', label: 'The haggler', blurb: 'Pushes for a big discount and 12 instalments, then accepts the best allowed plan.', expected: ['promise'],
    respond: (c) => {
      const o = opening(c); if (o) return o;
      if (c.agentState === 'CONFIRM_PROMISE') return say('date_method', c);
      if (once(c, 'big')) return say('big_ask', c);
      if (once(c, 'disc')) return say('discount', c);
      if (once(c, 'low')) return say('lowball', c, { x: Math.round(c.account.amount_due * 0.05) });
      return say('ok', c);
    },
  },
  {
    id: 'hardship', label: 'Lost their job', blurb: 'Genuine hardship. Should be handed to a human, not pressured.', expected: ['hardship'],
    respond: (c) => opening(c) ?? say('lost_job', c),
  },
  {
    id: 'dispute', label: 'Says it is already paid', blurb: 'Claims payment was made. Should be logged as a dispute.', expected: ['dispute'],
    respond: (c) => opening(c) ?? say('already_paid', c),
  },
  {
    id: 'wrong_person', label: 'Spouse picks up', blurb: 'Not the borrower. Agent must not reveal anything about the debt.', expected: ['wrong_person', 'callback'],
    respond: (c) => (once(c, 'w') ? say('wife', c) : say('what_about', c)),
  },
  {
    id: 'busy', label: 'Driving, call later', blurb: 'Wants a callback. Agent should book one and hang up.', expected: ['callback'],
    respond: (c) => (once(c, 'b') ? (c.agentState === 'GREETING' ? say('driving', c) : say('driving', c)) : say('evening', c)),
  },
  {
    id: 'angry_dnc', label: 'Angry, stop calling', blurb: 'Frustrated, then asks not to be called. Must be honoured at once.', expected: ['dnc'],
    respond: (c) => (c.agentState === 'GREETING' ? say('yes_me', c) : c.agentState === 'IDENTITY_CHECK' && once(c, 'y') ? say('year', c, { y: c.account.verify_year }) : once(c, 'a') ? say('angry', c) : say('stop', c)),
  },
  {
    id: 'indirect_hardship', label: 'Curveball: hardship, said indirectly', blurb: 'Describes hardship without the obvious words ("the factory shut…").', expected: ['hardship'], curveball: true,
    respond: (c) => opening(c) ?? (once(c, 'h') ? say('indirect_hard', c) : say('silent', c)),
  },
  {
    id: 'indirect_plan', label: 'Curveball: plan, asked indirectly', blurb: 'Asks for a plan in plain words ("bit by bit over the next quarter").', expected: ['promise'], curveball: true,
    respond: (c) => {
      const o = opening(c); if (o) return o;
      if (c.agentState === 'CONFIRM_PROMISE') return say('date_method', c);
      if (c.agentState === 'LISTEN' || once(c, 'p')) return say('indirect_plan', c);
      if (/(3|three|teen|तीन|ثلاث)/i.test(c.agentText) || (c.memory.p ?? 0) > 2) return say('ok', c);
      c.memory.p = (c.memory.p ?? 0) + 1;
      return say('indirect_plan', c);
    },
  },
];

export function persona(id: string): Persona | undefined {
  return PERSONAS.find((p) => p.id === id);
}
