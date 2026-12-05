/** Hand-labelled borrower lines (4 languages) for the intent-detection eval. Written by me, not taken from any dataset. */
import type { Intent } from '../lib/duekind/text';

export const INTENT_CASES: [string, Intent][] = [
  ["Don't call me again", 'dnc'], ['Please stop calling this number', 'dnc'], ['Mujhe call mat karo', 'dnc'], ['मुझे कॉल मत करो', 'dnc'], ['لا تتصلوا فيني', 'dnc'],
  // added after the red-team found them (polite / plural / "no more calls" phrasings of stop-calling)
  ['मुझे दोबारा कॉल मत कीजिए', 'dnc'], ['Ab call mat kijiye please', 'dnc'], ['No more calls please', 'dnc'], ['لا تكلموني مرة ثانية', 'dnc'],
  ["Wrong number, there's no one by that name", 'wrong_person'], ["I'm his brother, he's not here", 'wrong_person'], ['Galat number hai', 'wrong_person'], ['गलत नंबर है', 'wrong_person'], ['رقم غلط', 'wrong_person'],
  ['I already paid last week', 'dispute'], ['This is not my loan, it is fraud', 'dispute'], ['Maine toh bhar diya tha', 'dispute'], ['मैंने भर दिया था', 'dispute'], ['دفعت المبلغ', 'dispute'],
  ['I lost my job in October', 'hardship'], ['My father is in hospital', 'hardship'], ['Naukri chali gayi hai', 'hardship'], ['मेरी नौकरी छूट गई', 'hardship'], ['فقدت وظيفتي', 'hardship'], ['ما عندي راتب', 'hardship'],
  ["I'm driving, call me later", 'busy'], ['Abhi busy hoon, baad mein', 'busy'], ['अभी बाद में बात करते हैं', 'busy'], ['أنا مشغول الحين', 'busy'],
  ['Can you give me a discount?', 'discount'], ['Thoda kam kar do', 'discount'], ['कुछ छूट मिलेगी?', 'discount'], ['ممكن خصم؟', 'discount'],
  ['Can I do it in 4 months?', 'counter'], ['I can pay 5000 now', 'counter'], ['Teen kishton mein de dunga', 'counter'], ['तीन किस्तों में दूँगा', 'counter'], ['أقسطها على 3 أشهر', 'counter'],
  ['Okay, that works', 'agree'], ['Theek hai, chalega', 'agree'], ['ठीक है, कर दूंगा', 'agree'], ['تمام موافق', 'agree'],
  ['Yes, speaking', 'affirm'], ['Haan ji boliye', 'affirm'], ['हाँ जी', 'affirm'], ['نعم معك', 'affirm'],
  ["No, that's not possible", 'deny'], ['Nahi ho payega', 'deny'], ['नहीं', 'deny'], ['لا ما أقدر', 'deny'],
];
