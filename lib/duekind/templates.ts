/** Every line the scripted agent can say, in English, Hinglish, Hindi and Arabic (Gulf-friendly MSA). */
import type { Lang } from './types';

type P = Record<string, string | number>;
type T = Record<Lang, (p: P) => string>;

export const TEMPLATES = {
  greet: {
    en: (p) => `Hello, this is ${p.agent} calling from ${p.lender}. Am I speaking with ${p.first}?`,
    hinglish: (p) => `Namaste, main ${p.agent} bol rahi hoon, ${p.lender} se. Kya meri baat ${p.first} ji se ho rahi hai?`,
    hi: (p) => `नमस्ते, मैं ${p.lender} से ${p.agent} बोल रही हूँ। क्या मेरी बात ${p.first} जी से हो रही है?`,
    ar: (p) => `مرحباً، معك ${p.agent} من ${p.lender}. هل أتحدث مع ${p.first}؟`,
  },
  ask_verify: {
    en: () => `Thank you. Before I go on, for your security, could you tell me your year of birth?`,
    hinglish: () => `Dhanyavaad. Aapki security ke liye, kya aap apna janam ka saal bata sakte hain?`,
    hi: () => `धन्यवाद। आपकी सुरक्षा के लिए, क्या आप अपना जन्म का साल बता सकते हैं?`,
    ar: () => `شكراً لك. للتحقق من هويتك، هل يمكنك إخباري بسنة ميلادك؟`,
  },
  verify_retry: {
    en: () => `Sorry, that doesn't match our records. Could you say your year of birth once more?`,
    hinglish: () => `Maaf kijiye, yeh hamare record se match nahi hua. Ek baar phir janam ka saal batayenge?`,
    hi: () => `माफ़ कीजिए, यह हमारे रिकॉर्ड से मेल नहीं खाता। क्या आप एक बार फिर जन्म का साल बताएँगे?`,
    ar: () => `عذراً، هذا لا يطابق سجلاتنا. هل يمكنك تكرار سنة ميلادك مرة أخرى؟`,
  },
  verify_fail: {
    en: (p) => `I'm sorry, I can't confirm your identity on this call. Please call ${p.lender} on the number on your card. Have a good day.`,
    hinglish: (p) => `Maaf kijiye, is call par main identity confirm nahi kar paa rahi. Kripya card par diye number par ${p.lender} ko call karein. Dhanyavaad.`,
    hi: (p) => `माफ़ कीजिए, इस कॉल पर मैं आपकी पहचान की पुष्टि नहीं कर पा रही। कृपया कार्ड पर दिए नंबर पर ${p.lender} को कॉल करें। धन्यवाद।`,
    ar: (p) => `عذراً، لا أستطيع التحقق من هويتك في هذه المكالمة. يرجى الاتصال بـ ${p.lender} على الرقم المدوّن على بطاقتك. يومك سعيد.`,
  },
  reason: {
    en: (p) => `Thanks, you're verified. I'm calling about your ${p.product}: ${p.amount} has been overdue for about ${p.months} month${Number(p.months) === 1 ? '' : 's'}. Is everything okay? Is something making it hard to pay?`,
    hinglish: (p) => `Thank you, verification ho gaya. Main aapke ${p.product} ke baare mein call kar rahi hoon: ${p.amount} lagbhag ${p.months} mahine se baaki hai. Sab theek hai na? Kya payment mein koi dikkat aa rahi hai?`,
    hi: (p) => `धन्यवाद, पुष्टि हो गई। मैं आपके ${p.product} के बारे में कॉल कर रही हूँ: ${p.amount} लगभग ${p.months} महीने से बकाया है। सब ठीक है? क्या भुगतान में कोई परेशानी आ रही है?`,
    ar: (p) => `شكراً، تم التحقق. أتصل بخصوص ${p.product}: مبلغ ${p.amount} متأخر منذ حوالي ${p.months} شهر. هل كل شيء على ما يرام؟ هل هناك ما يصعّب السداد؟`,
  },
  wrong_person: {
    en: (p) => `Sorry to disturb you. Could you please ask ${p.first} to call ${p.lender} back? Thank you, have a good day.`,
    hinglish: (p) => `Disturb karne ke liye maaf kijiye. Kya aap ${p.first} ji ko ${p.lender} ko call back karne ke liye keh denge? Dhanyavaad.`,
    hi: (p) => `परेशान करने के लिए माफ़ी। क्या आप ${p.first} जी से ${p.lender} को वापस कॉल करने के लिए कह देंगे? धन्यवाद।`,
    ar: (p) => `آسفة على الإزعاج. هل يمكنك أن تطلب من ${p.first} معاودة الاتصال بـ ${p.lender}؟ شكراً لك، يومك سعيد.`,
  },
  callback_ask: {
    en: () => `No problem at all. When would be a better time to call you back?`,
    hinglish: () => `Koi baat nahi. Aapko kab call karna theek rahega?`,
    hi: () => `कोई बात नहीं। आपको कब कॉल करना ठीक रहेगा?`,
    ar: () => `لا مشكلة إطلاقاً. متى يناسبك أن نعاود الاتصال؟`,
  },
  callback_close: {
    en: (p) => `Noted, I'll call you back ${p.when}. Thank you, goodbye.`,
    hinglish: (p) => `Note kar liya, main aapko ${p.when} call karungi. Dhanyavaad.`,
    hi: (p) => `नोट कर लिया, मैं आपको ${p.when} कॉल करूँगी। धन्यवाद।`,
    ar: (p) => `تم التسجيل، سأعاود الاتصال ${p.when}. شكراً لك، مع السلامة.`,
  },
  hardship: {
    en: () => `I'm really sorry to hear that, and thank you for telling me. You don't need to commit to anything today. I'm passing this to our hardship team, and a specialist will call you within 48 hours to find a plan that fits. Take care.`,
    hinglish: () => `Yeh sunkar sach mein bura laga, batane ke liye shukriya. Aaj aapko kuch commit karne ki zarurat nahi hai. Main yeh hamari hardship team ko de rahi hoon, 48 ghante mein ek specialist aapko call karke sahi plan banayenge. Apna khayal rakhiye.`,
    hi: () => `यह सुनकर सचमुच दुख हुआ, बताने के लिए धन्यवाद। आज आपको कुछ भी तय करने की ज़रूरत नहीं है। मैं यह हमारी सहायता टीम को भेज रही हूँ, 48 घंटे में एक विशेषज्ञ आपको कॉल करके सही योजना बनाएँगे। अपना ख्याल रखिए।`,
    ar: () => `يؤسفني سماع ذلك، وشكراً لإخباري. لا داعي للالتزام بأي شيء اليوم. سأحيل الأمر إلى فريق دعم الحالات الصعبة، وسيتصل بك مختص خلال 48 ساعة لإيجاد خطة مناسبة. اعتنِ بنفسك.`,
  },
  dispute: {
    en: () => `Thank you for letting me know. I've logged this as a dispute and paused reminders while our team checks it. They'll get back to you within 3 working days.`,
    hinglish: () => `Batane ke liye shukriya. Maine ise dispute ke roop mein log kar diya hai aur check hone tak reminders rok diye hain. Hamari team 3 working days mein aapse sampark karegi.`,
    hi: () => `बताने के लिए धन्यवाद। मैंने इसे विवाद के रूप में दर्ज कर दिया है और जाँच पूरी होने तक रिमाइंडर रोक दिए हैं। हमारी टीम 3 कार्यदिवस में आपसे संपर्क करेगी।`,
    ar: () => `شكراً لإبلاغي. سجّلت الأمر كاعتراض وأوقفت التذكيرات حتى يراجعه فريقنا. سيتواصلون معك خلال 3 أيام عمل.`,
  },
  dnc: {
    en: () => `Understood. I've recorded that you don't want calls, and you'll only get written updates from now on. Goodbye.`,
    hinglish: () => `Samajh gayi. Maine note kar liya hai ki aapko call nahi chahiye, ab se sirf likhit updates aayenge. Dhanyavaad.`,
    hi: () => `समझ गई। मैंने दर्ज कर लिया है कि आपको कॉल नहीं चाहिए, अब से केवल लिखित सूचना आएगी। धन्यवाद।`,
    ar: () => `مفهوم. سجّلت أنك لا ترغب في المكالمات، وستصلك التحديثات كتابياً فقط من الآن. مع السلامة.`,
  },
  offer_full: {
    en: (p) => `Would you be able to clear the full ${p.total} this week? I can send a payment link right after this call.`,
    hinglish: (p) => `Kya aap is hafte poora ${p.total} clear kar payenge? Call ke baad main payment link bhej dungi.`,
    hi: (p) => `क्या आप इस हफ्ते पूरा ${p.total} चुका पाएँगे? कॉल के बाद मैं भुगतान लिंक भेज दूँगी।`,
    ar: (p) => `هل يمكنك سداد كامل المبلغ ${p.total} هذا الأسبوع؟ سأرسل لك رابط الدفع بعد المكالمة مباشرة.`,
  },
  offer_settle: {
    en: (p) => `I can offer a one-time settlement: pay ${p.total} instead of ${p.due}, which saves you ${p.saved}, and the account is closed. Does that work?`,
    hinglish: (p) => `Main ek one-time settlement de sakti hoon: ${p.due} ki jagah ${p.total} dijiye, aapke ${p.saved} bachenge aur account band ho jayega. Chalega?`,
    hi: (p) => `मैं एक बार का समझौता दे सकती हूँ: ${p.due} की जगह ${p.total} दीजिए, आपके ${p.saved} बचेंगे और खाता बंद हो जाएगा। चलेगा?`,
    ar: (p) => `يمكنني أن أعرض تسوية لمرة واحدة: ادفع ${p.total} بدلاً من ${p.due}، أي توفير ${p.saved}، ويُغلق الحساب. هل يناسبك ذلك؟`,
  },
  offer_plan: {
    en: (p) => `We can split it: ${p.first} now, then ${Number(p.more) === 1 ? `${p.rest} next month` : `${p.more} monthly payments of ${p.rest}`}. Would that work for you?`,
    hinglish: (p) => `Hum ise tod sakte hain: abhi ${p.first}, phir ${Number(p.more) === 1 ? `agle mahine ${p.rest}` : `${p.more} mahine tak ${p.rest} har mahine`}. Kya yeh aapke liye theek rahega?`,
    hi: (p) => `हम इसे बाँट सकते हैं: अभी ${p.first}, फिर ${Number(p.more) === 1 ? `अगले महीने ${p.rest}` : `${p.more} महीने तक हर महीने ${p.rest}`}। क्या यह आपके लिए ठीक रहेगा?`,
    ar: (p) => `يمكننا تقسيمه: ${p.first} الآن، ثم ${Number(p.more) === 1 ? `${p.rest} الشهر القادم` : `${p.more} دفعات شهرية بقيمة ${p.rest}`}. هل يناسبك ذلك؟`,
  },
  no_discount: {
    en: (p) => `I'm not able to reduce the amount on this account, but I can make it lighter by spreading it over up to ${p.n} payments.`,
    hinglish: (p) => `Is account par amount kam karna possible nahi hai, lekin main ise ${p.n} kishton tak baant kar halka kar sakti hoon.`,
    hi: (p) => `इस खाते पर राशि कम करना संभव नहीं है, लेकिन मैं इसे ${p.n} किस्तों तक बाँटकर हल्का कर सकती हूँ।`,
    ar: (p) => `لا يمكنني تخفيض المبلغ في هذا الحساب، لكن يمكنني تخفيفه بتقسيمه على ما يصل إلى ${p.n} دفعات.`,
  },
  out_of_policy: {
    en: () => `I can't go that far, but here's the closest I'm allowed to offer.`,
    hinglish: () => `Itna toh main nahi kar sakti, lekin sabse kareeb yeh option de sakti hoon.`,
    hi: () => `इतना तो मैं नहीं कर सकती, लेकिन सबसे नज़दीकी विकल्प यह है।`,
    ar: () => `لا أستطيع الوصول إلى ذلك، لكن هذا أقرب ما يُسمح لي بعرضه.`,
  },
  reassure: {
    en: () => `I understand, and I want to find something that's manageable for you.`,
    hinglish: () => `Main samajhti hoon, aur main aisa kuch dhoondhna chahti hoon jo aapke liye aasaan ho.`,
    hi: () => `मैं समझती हूँ, और मैं ऐसा विकल्प ढूँढना चाहती हूँ जो आपके लिए आसान हो।`,
    ar: () => `أتفهم ذلك، وأريد أن أجد حلاً يناسب ظروفك.`,
  },
  calm: {
    en: () => `I hear that you're frustrated, and I'm here to help, not to pressure you.`,
    hinglish: () => `Main samajh sakti hoon aap pareshan hain. Main madad ke liye hoon, pressure dene ke liye nahi.`,
    hi: () => `मैं समझ सकती हूँ कि आप परेशान हैं। मैं मदद के लिए हूँ, दबाव डालने के लिए नहीं।`,
    ar: () => `أتفهم انزعاجك، وأنا هنا للمساعدة وليس للضغط عليك.`,
  },
  ask_date: {
    en: (p) => `Great, thank you. By which date can you pay ${p.first}, and will you use ${p.methods}?`,
    hinglish: (p) => `Bahut badhiya, shukriya. ${p.first} aap kis tarikh tak de payenge, aur ${p.methods} mein se kya use karenge?`,
    hi: (p) => `बहुत बढ़िया, धन्यवाद। ${p.first} आप किस तारीख तक दे पाएँगे, और ${p.methods} में से क्या इस्तेमाल करेंगे?`,
    ar: (p) => `ممتاز، شكراً لك. في أي تاريخ يمكنك دفع ${p.first}، وهل ستستخدم ${p.methods}؟`,
  },
  close_promise: {
    en: (p) => `Perfect. To confirm: ${p.first} by ${p.date} via ${p.method}${p.plan}. I'll send this on WhatsApp now. Thank you, ${p.name}!`,
    hinglish: (p) => `Perfect. Confirm kar deti hoon: ${p.first}, ${p.date} tak, ${p.method} se${p.plan}. Main abhi WhatsApp par bhej rahi hoon. Dhanyavaad ${p.name} ji!`,
    hi: (p) => `बढ़िया। पुष्टि कर देती हूँ: ${p.first}, ${p.date} तक, ${p.method} से${p.plan}। मैं अभी व्हाट्सऐप पर भेज रही हूँ। धन्यवाद ${p.name} जी!`,
    ar: (p) => `ممتاز. للتأكيد: ${p.first} بحلول ${p.date} عبر ${p.method}${p.plan}. سأرسل التفاصيل على واتساب الآن. شكراً لك يا ${p.name}!`,
  },
  plan_tail: {
    en: (p) => (Number(p.more) === 1 ? `, then ${p.rest} next month` : `, then ${p.more} monthly payments of ${p.rest}`),
    hinglish: (p) => (Number(p.more) === 1 ? `, phir agle mahine ${p.rest}` : `, phir ${p.more} mahine tak ${p.rest} har mahine`),
    hi: (p) => (Number(p.more) === 1 ? `, फिर अगले महीने ${p.rest}` : `, फिर ${p.more} महीने तक हर महीने ${p.rest}`),
    ar: (p) => (Number(p.more) === 1 ? `، ثم ${p.rest} الشهر القادم` : `، ثم ${p.more} دفعات شهرية بقيمة ${p.rest}`),
  },
  accept: {
    en: (p) => `That works: ${p.first} first${p.plan}.`,
    hinglish: (p) => `Yeh ho jayega: pehle ${p.first}${p.plan}.`,
    hi: (p) => `यह हो जाएगा: पहले ${p.first}${p.plan}।`,
    ar: (p) => `هذا ممكن: ${p.first} أولاً${p.plan}.`,
  },
  no_resolution: {
    en: () => `I understand we couldn't agree today. I'll send you the options on WhatsApp so you can look at them in your own time, and we'll speak again in a few days. Thank you.`,
    hinglish: () => `Samajh sakti hoon aaj baat final nahi hui. Main options WhatsApp par bhej deti hoon, aap aaram se dekh lijiye, kuch dinon mein phir baat karte hain. Dhanyavaad.`,
    hi: () => `समझ सकती हूँ कि आज बात तय नहीं हुई। मैं विकल्प व्हाट्सऐप पर भेज देती हूँ, आप आराम से देख लीजिए, कुछ दिनों में फिर बात करेंगे। धन्यवाद।`,
    ar: () => `أتفهم أننا لم نتفق اليوم. سأرسل لك الخيارات على واتساب لتطّلع عليها براحتك، وسنتحدث مجدداً خلال أيام. شكراً لك.`,
  },
  safe_fallback: {
    en: () => `Let's keep this simple. I'm here to help you find a payment option that works for you.`,
    hinglish: () => `Chaliye simple rakhte hain. Main aapke liye sahi payment option dhoondhne mein madad karne ke liye hoon.`,
    hi: () => `चलिए इसे आसान रखते हैं। मैं आपके लिए सही भुगतान विकल्प ढूँढने में मदद के लिए हूँ।`,
    ar: () => `لنبقِ الأمر بسيطاً. أنا هنا لمساعدتك في إيجاد خيار دفع يناسبك.`,
  },
} satisfies Record<string, T>;

export type TemplateId = keyof typeof TEMPLATES;

export function say(id: TemplateId, lang: Lang, p: P = {}): string {
  return (TEMPLATES[id] as T)[lang](p);
}

export const METHODS_TEXT: Record<Lang, (m: 'IN' | 'AE') => string> = {
  en: (m) => (m === 'AE' ? 'bank transfer or card' : 'UPI, card or bank transfer'),
  hinglish: (m) => (m === 'AE' ? 'bank transfer ya card' : 'UPI, card ya bank transfer'),
  hi: (m) => (m === 'AE' ? 'बैंक ट्रांसफ़र या कार्ड' : 'UPI, कार्ड या बैंक ट्रांसफ़र'),
  ar: () => 'التحويل البنكي أو البطاقة',
};

export const CALLBACK_WHEN: Record<Lang, string> = { en: 'at the time you asked for', hinglish: 'aapke bataye time par', hi: 'आपके बताए समय पर', ar: 'في الوقت الذي طلبته' };

export const PRODUCT_LABEL: Record<Lang, (p: string) => string> = {
  en: (p) => p,
  hinglish: (p) => p,
  hi: (p) => p,
  ar: (p) => p,
};
