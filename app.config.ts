/** DueKind app config. Everything on Home / How-it-works / footer reads from here. */
export const APP = {
  name: 'DueKind',
  tagline: 'A polite, multilingual voice agent that collects overdue payments in India and the UAE – and never breaks the rules.',
  repoUrl: 'https://github.com/YOUR-USER/duekind',
  problem: 'Lenders chase thousands of overdue borrowers by phone. Calls are slow, scripts are rigid, and one rude or careless call can mean a regulator complaint.',
  agent: 'DueKind picks who to call first, calls in the borrower’s language (English, Hinglish, Hindi, Arabic), verifies identity, negotiates a plan inside policy, and hands hardship cases to a human.',
  dataNote: {
    source: 'UCI “Default of Credit Card Clients” (30,000 real card holders, Taiwan 2005; Yeh & Lien 2009).',
    license: 'CC BY 4.0. Code MIT.',
    real: 'Payment histories, bills, repayments and who actually defaulted next month are real; the risk model is trained on them.',
    simulated: 'Names, phone numbers, city, India/UAE market, language and product are generated; amounts are converted from NT$ for illustration. Calls in the arena are with simulated borrowers.',
  },
  nav: [
    { href: '/', label: 'Home', icon: 'cilHome' },
    { href: '/queue', label: 'Today’s call queue', icon: 'cilList' },
    { href: '/arena', label: 'Arena (AI vs script)', icon: 'cilGraph' },
    { href: '/calls', label: 'Call recordings', icon: 'cilMediaPlay' },
    { href: '/how-it-works', label: 'How it works', icon: 'cilLightbulb' },
    { href: '/evals', label: 'Evals', icon: 'cilChartLine' },
  ],
  tour: [
    { selector: '[data-tour="hero"]', title: 'The story in 3 lines', text: 'The problem, what the agent does, and how well it works – measured, not claimed.' },
    { selector: '[data-tour="try"]', title: 'Talk to the agent now', text: 'Play the borrower. Type, or speak in your browser. Try being difficult – the agent stays polite and inside policy.' },
    { selector: '[data-tour="kpis"]', title: 'Today’s portfolio', text: 'How many people are overdue, how much is owed, and how much the agent expects to recover. Hover ⓘ for definitions.' },
    { selector: '[data-tour="flow"]', title: 'Every call follows the rules', text: 'Identity first, no threats, offers inside limits, hardship goes to a human. A server-side guard checks every sentence before it is spoken.' },
    { selector: '[data-tour="strategy"]', title: 'A different approach per borrower', text: 'Someone 1 month late gets a gentle reminder; someone 90+ days late may get a settlement offer.' },
    { selector: '[data-tour="nav-how"]', title: 'Want the engineering?', text: 'Architecture, models, guardrails and eval results live on How it works.' },
  ],
  models: [
    { role: 'Conversation (AI agent)', env: 'GEMINI_FAST_MODEL', why: 'Fast and cheap – each reply must come back in about a second for voice.' },
    { role: 'Scripted bot (baseline + offline mode)', env: 'lib/duekind/scripted.ts', why: 'Fixed lines in 4 languages; runs with no key and is the yardstick the AI must beat.' },
    { role: 'Phone calls', env: 'Bolna (BOLNA_API_KEY)', why: 'Real calls on Bolna’s free credit; Bolna’s agent calls our tools for identity, offers and promises.' },
    { role: 'Risk model', env: 'LightGBM (pipeline/)', why: 'Trained offline on 30,000 real payment histories; explains each score in plain words.' },
  ],
  agentSteps: [
    'Rank today’s overdue accounts by expected money recovered × urgency (offline LightGBM risk model).',
    'Check the calling window for the borrower’s country (08:00–19:00 local) before any call.',
    'Greet in the borrower’s language and confirm the name – without saying why we are calling.',
    'Verify identity (year of birth, checked by the server – never by the AI).',
    'Listen, classify the situation (forgot, short of cash, hardship, dispute, busy, stop calling).',
    'Offer a plan; every offer is checked against policy limits on the server before it is spoken.',
    'Close with a promise (amount, date, method), then write the CRM note and a WhatsApp confirmation.',
  ],
  paidTier: [
    'Two-way WhatsApp follow-ups and payment links (Gupshup / Twilio) with payment webhooks closing the loop.',
    'Bolna’s browser web-call SDK and Indian/UAE caller IDs (DLT / TDRA registered), plus call recording consent prompts.',
    'Larger models for the hardest calls and per-lender fine-tuned tone; a real-time supervisor dashboard with barge-in.',
    'Live credit-bureau and payment data instead of a 2005 snapshot; champion/challenger tests on scripts.',
  ],
  currency: 'INR' as 'INR' | 'AED' | 'USD',
};
export type AppConfig = typeof APP;
