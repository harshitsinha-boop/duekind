/** DueKind app config. Everything on Home / How-it-works / footer reads from here. */

/** Where supervisor alerts and the daily brief are addressed. Slack decides the real channel when the webhook is created; this is the label the Outbox shows (SLACK_CHANNEL_LABEL overrides it). */
export const ESCALATION_CHANNEL = '#collections-escalations';

export const APP = {
  name: 'DueKind',
  /** Big line on the home hero. */
  headline: 'Meet Asha, the voice AI that collects overdue payments kindly.',
  /** The line under the headline: what it does, in one breath. */
  heroLead: 'It calls in English, Hindi, Hinglish or Arabic, confirms who it is talking to, offers plans inside the lender’s limits, and hands anyone in hardship to a person.',
  tagline: 'A polite, multilingual voice agent that collects overdue payments in India and the UAE – and never breaks the rules.',
  repoUrl: 'https://github.com/harshitsinha-boop/duekind',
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
    { href: '/queue', label: 'Call queue', icon: 'cilList' },
    { href: '/arena', label: 'Arena', icon: 'cilGraph' },
    { href: '/calls', label: 'Recordings', icon: 'cilMediaPlay' },
    { href: '/how-it-works', label: 'How it works', icon: 'cilLightbulb' },
    { href: '/automations', label: 'Automations', icon: 'cilBolt' },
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
    'Hardship, a dispute or a stop-calling request ends the selling, hands the account to a human and alerts the supervisor channel: account id, first name, reason, strategy and a link to the call, never an amount or a phone number.',
    'Offer a plan; every offer is checked against policy limits on the server before it is spoken.',
    'Close with a promise (amount, date, method), write the CRM note, and send the WhatsApp confirmation in the borrower’s language (in the demo, to the owner’s own phone: it stands in for the borrower).',
    'Every morning, summarise yesterday into a collections brief (calls, promises and ₹ promised, escalations, top objections, guard fixes), let the AI write one note on what to change tomorrow, and send it to Slack and email.',
  ],
  paidTier: [
    'Two-way WhatsApp follow-ups and payment links (Gupshup / Twilio) with payment webhooks closing the loop.',
    'Bolna’s browser web-call SDK and Indian/UAE caller IDs (DLT / TDRA registered), plus call recording consent prompts.',
    'Larger models for the hardest calls and per-lender fine-tuned tone; a real-time supervisor dashboard with barge-in.',
    'Live credit-bureau and payment data instead of a 2005 snapshot; champion/challenger tests on scripts.',
  ],
  /** What each integration does IN THIS APP (shown on /how-it-works and in the README). Edit per app. */
  integrations: {
    slack: `Alerts ${ESCALATION_CHANNEL} the moment a borrower reports hardship, disputes the debt or asks not to be called, and posts the daily collections brief. An alert carries only the account id, first name, reason, strategy and a link to the call: never amounts or phone numbers.`,
    telegram: 'The same escalation alerts and daily brief, to a personal Telegram chat (used instead of Slack when only Telegram is set up).',
    email: 'Sends the owner the daily collections brief: yesterday’s calls, promises and ₹ promised, escalations, top objections, and an AI note on what to change tomorrow.',
    whatsapp: 'After a promise to pay, sends the confirmation in the borrower’s own language to the owner’s test number only, never to a number in the dataset.',
    langfuse: 'One trace per call: a span for every turn (the engine, scripted or Gemini, with time and tokens; the guard, with the rules it flagged and whether it rewrote the reply; the tool calls), scored with the outcome and, in the Arena, whether it was the right one.',
    fx: 'Converts UAE (AED) promises into ₹ at the day’s central-bank rate, so the daily brief has one portfolio total.',
    ics: 'Gives the borrower a calendar reminder for the promised payment date (“Add to calendar” after a promise).',
    walink: 'Lets a viewer open the WhatsApp confirmation on their own phone (“Open in WhatsApp”), without DueKind messaging anyone.',
  },
  currency: 'INR' as 'INR' | 'AED' | 'USD',
};
export type AppConfig = typeof APP;
