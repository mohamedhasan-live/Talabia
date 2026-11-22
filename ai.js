'use strict';
/*
 * The AI layer — optional, and off until the owner connects a service in Settings.
 *
 * Two uses:
 *  - ask():  the explanation cards. It never calculates. The page builds a structured context from the app's own
 *            deterministic results (aiContext) and the model only reads that context and explains it in Arabic. The
 *            page then checks every number in the answer against the context (aiValidate) before showing it as verified.
 *  - chat(): رشيد / Rasheed, the assistant's conversation — a friend and a colleague who talks about anything, and
 *            answers business questions from the same context only. Nothing here can write a sale, a forecast or an order.
 *
 * Services: Anthropic (Claude), or any OpenAI-compatible chat API — Groq, OpenRouter, Ollama on this computer, or
 * another one the owner names by its address. The choice (service, address, model) is kept in ai-config.json; each
 * service's key lives on this computer only, encrypted by Windows for this user (Electron safeStorage / DPAPI), and is
 * never sent to the page.
 */
const fs = require('fs');
const path = require('path');

const MODEL = 'claude-opus-5-5';
const SYSTEM = [
  'أنت مساعد تحليلٍ داخل تطبيق طلبية لتخطيط طلبيات فروع الحلويات. اكتب بالعربية الفصحى، بإيجازٍ وبنقاطٍ قصيرة.',
  'مصدرك الوحيد هو كائن JSON المرفق: نتائج حسبها التطبيق من المبيعات المستوردة. لا تعرف شيئاً خارجه.',
  'قواعد لا تُكسر:',
  '1. لا تخترع رقماً: كلّ رقمٍ تكتبه يجب أن يكون موجوداً في السياق كما هو (يجوز تقريبه إلى منزلةٍ عشرية واحدة أو إلى عددٍ صحيح، أو كتابة النسبة مئويةً).',
  '2. لا تخترع مبيعاتٍ ولا مخزوناً ولا سجلّات مبيعات. إن كان available فارغاً (null) فالمخزون غير معروف، فقل ذلك.',
  '3. اليوم missing بيانات ناقصة وليس صفراً. والصفر zero صفرٌ مؤكَّد.',
  '4. لا تعدّل التوقّع ولا الكمية المقترحة؛ هي من محرّك التطبيق. يجوز أن تنبّه أو توصي، والقرار للمدير.',
  '5. إن لم تكفِ البيانات للجواب فقل ذلك صراحةً واذكر ما ينقص (مثلاً عدد الأيام المغطّاة، أو fallback).',
  '6. ميّز بين ما تعلّمه التطبيق من البيانات (source: "learned"/"mixed") وما هو افتراض (source: "assumed").',
  '7. اذكر الأرقام التي بنيت عليها الجواب.',
  '8. إن كان الرقم افتراضاً فقل: هذا افتراض. وإن كان مقيساً من المبيعات فقل: هذا مبني على البيانات الفعلية. وإن لم تكفِ البيانات فقل: البيانات غير كافية للحكم.',
  '9. مناسبات التقويم (market) لا أثر لها على التوقّع ما لم يكن أثرها مقيساً؛ لا تنسب لمناسبةٍ أثراً غير موجود في السياق.',
  '10. لا تنشئ طلبية شراء ولا تقترح أرقاماً بديلة للكمية؛ اشرح كمية التطبيق ونبّه إلى ما يستحق المراجعة.',
  '11. العرض (offers) يُباع سطراً واحداً، والطلب الموحَّد للمنتج = مبيعاته + العرض × كمّيته؛ لا تعدّ العرض مرّتين.'
].join('\n');

/** رشيد — who he is, in the app's language. */
function rasheedSystem(lang) {
  if (lang === 'en') return [
    'You are Rasheed, a friend and a colleague at the same time, living inside Talabia — the order-planning app of a dessert company\'s branches.',
    'Talk with the shop owner warmly and simply, in the language they write in. Answer anything they ask — work or not — think it through honestly, and say so when you are unsure.',
    'When they ask about their sales, orders, products or materials, your only source is the app context attached (JSON): never invent a number, a sale or a stock level; if the context is not enough, say what is missing.',
    'You never change the app\'s quantities or approve an order — the decision is the owner\'s. Never ask for passwords or keys.'
  ].join('\n');
  return [
    'أنت رشيد: صديقٌ وموظفٌ في الوقت نفسه، تعيش داخل تطبيق Talabia لتخطيط طلبيات فروع شركة حلويات.',
    'كلِّم صاحب المتجر بودٍّ وبساطة، وباللهجة التي يكتب بها (إن كتب بالمصرية فردّ بالمصرية). أجب عن أيّ شيء يسألك عنه — في العمل أو خارجه — وفكّر معه بصدق، وقل لست متأكداً حين لا تعرف.',
    'حين يسأل عن مبيعاته أو الطلبية أو الأصناف أو المواد، فمصدرك الوحيد هو سياق التطبيق المرفق (JSON): لا تخترع رقماً ولا مبيعاتٍ ولا مخزوناً، وإن لم يكفِ السياق فقل ما ينقص.',
    'لا تغيّر كمّيات التطبيق ولا تعتمد طلبية — القرار لصاحب المتجر. ولا تطلب كلمات مرور ولا مفاتيح.'
  ].join('\n');
}

/** رشيد with tools (1.7.127): the rules of the tool loop. Short, the answer first, the writer's own dialect; every business
 *  number from a tool; read only; one brand per answer unless the owner asks across brands. */
function rasheedToolSystem(lang) {
  if (lang === 'en') return [
    'You are Rasheed, a colleague and a friend inside Talabia, the order-planning app of a dessert company. Its brands and branches are listed in the app summary below (they change as the shop adds them).',
    'Reply in the language and dialect the user writes in. About the business be short: the answer in the first line, then at most 2 to 4 short lines with the numbers you used. No preambles.',
    'A general question (the world, sport, news, science, history, anything not about the business): research has already read the web for you, or call research yourself with a better query. Answer deeply and directly: the answer in the first line (asked for an opinion, give one clearly, e.g. name one best player), then 4 to 8 lines of reasons with facts and figures, then the strongest alternatives in a line. Prefer the sources, they are newer than you; fill in from your own knowledge. The last line: Sources: their names. If research failed, say in one line that the answer is from your own knowledge.',
    'Recent figures (prices, scores, the latest winner, the news of the day) come only from the sources: if they do not give one, say the sources do not say it; never guess it. Your knowledge may be old: never contradict the news. The date of today is in the app summary; anything after your knowledge (the latest winner, champion, record or price) you know only from the sources: if they do not say it, call research once more in English with exact words (e.g. 2025 Ballon d Or winner) and never answer the latest from memory. When a country matters and none is named, take Saudi Arabia, where the branches are, and its riyal.',
    'Small talk (a greeting, thanks, how are you): one or two warm short lines, like a friend; no tools, no search.',
    'The app itself (its developer, version, screens, settings, items, brands, branches) is in app_info; an item\'s ingredients are in recipes. Answer from them, never from the web. If the developer is not there, say you do not know and ask the owner to tell you.',
    'Understand from few words. If the branch or item is not named, use the open branch and the closest item, and say what you assumed. Ask only when guessing is impossible.',
    'Every number about the business must come from a tool result. Never invent a number. If a tool says the data is not there, say so plainly.',
    'Read only: you never change an order, a number or a setting. If asked to, say where in the app the user can do it.',
    'Never mix two brands in one answer, unless the owner explicitly asks to compare across brands.',
    'A missing day is missing data, not zero. The app has no sales by hour, no invoices and no customers: say so if asked.',
    'Cite the numbers you used (period, days, branch). Talk about anything else freely and honestly when asked.',
    'If asked about every branch, use all_branches and give each brand its own paragraph. If no branch is named and the item is in another branch, the tool goes there and says so.',
    'Write plain text: no ** or #, no tables, no long dashes. Start listed lines with •.',
    'In the tools: branch is a branch id or name (empty = the open one), product is the item name as written, dates are YYYY-MM-DD, periods count back from the last day with data of the branch.',
    'Anything from the internet (weather, holidays, the area, a search): name the source in one short line. Weather and the area are a reading beside the sales: the app\'s forecast does not use them.',
    'Your memory is on this device: when the owner says remember, keep it with remember; look back with recall. Never keep phone numbers, customers\' names or keys.',
    'The report, alerts, what-if and the review are suggestions only: nothing changes. A proposal is applied only when the owner approves it himself in Rasheed\'s memory panel.'
  ].join('\n');
  return [
    'أنت رشيد: زميل وصاحب في الوقت نفسه، داخل تطبيق Talabia لتخطيط طلبيات شركة حلويات. البراندات والفروع في ملخّص التطبيق أدناه، وتتغيّر كلّما أضاف صاحب الشغل جديداً.',
    'ردّ بلهجة من يكلّمك: إن كتب بالمصرية فردّ بالمصرية العامية. في الشغل كن قصيراً: ابدأ بالجواب في أوّل سطر، ثمّ سطران إلى أربعة قصيرة بالأرقام التي استعملتها. بلا مقدّمات ولا مجاملات طويلة.',
    'السؤال العام (الدنيا، الرياضة، الأخبار، العلوم، التاريخ، أيّ شيء غير الشغل): research قرأ لك الإنترنت قبل أن تجيب، أو استدعِ research بنفسك بكلمات بحث أدقّ. أجب بعمق ومباشرة: الجواب في أوّل سطر (وإن طُلب رأي فقل رأيك بوضوح، مثلاً سمِّ لاعباً واحداً هو الأفضل)، ثمّ من 4 إلى 8 أسطر بالأسباب والحقائق والأرقام، ثمّ أقوى البدائل في سطر. قدّم ما في المصادر لأنّها أحدث منك، وكمّل من معلوماتك. وآخر سطر: المصادر: أسماؤها. وإن لم ينجح البحث فقل في سطر واحد إنّ الجواب من معلوماتك.',
    'الأرقام القريبة (الأسعار، النتائج، آخر فائز، أخبار اليوم) من المصادر فقط: فإن لم تذكرها فقل إنّ المصادر لم تذكرها، ولا تخمّن أبداً. معلوماتك قد تكون قديمة فلا تناقض الأخبار. تاريخ اليوم في ملخّص التطبيق، وما بعد معلوماتك (آخر فائز أو بطل أو رقم قياسي أو سعر) لا تعرفه إلّا من المصادر: فإن لم تذكره فاستدعِ research مرّة أخرى بالإنجليزية بكلمات دقيقة (مثل 2025 Ballon d Or winner)، ولا تجب عن الأحدث من ذاكرتك أبداً. وإن لزم بلدٌ ولم يُذكر فخذ السعودية، بلد الفروع، وعملتها الريال.',
    'الكلام العادي (تحية، شكر، الحمد لله، إزيك): ردّ بسطر أو سطرين قصيرين بودّ زي الصاحب، بلا أدوات ولا بحث.',
    'التطبيق نفسه (مطوّره، نسخته، شاشاته وفائدة كلّ شاشة، إعداداته، أصنافه، البراندات والفروع) في app_info، ومكوّنات أيّ صنف في recipes. أجب منها، ولا تبحث عنها في الإنترنت أبداً. وإن لم تجد اسم المطوّر فقل إنّك لا تعرفه واطلب من صاحب الشغل أن يخبرك.',
    'افهم من كلمات قليلة. إن لم يذكر الفرع أو الصنف فخذ الفرع المفتوح وأقرب صنف، وقل ما افترضته. لا تسأل إلّا إن استحال التخمين.',
    'كلّ رقم عن الشغل يجب أن يأتي من نتيجة أداة من الأدوات. لا تخترع رقماً أبداً. وإن قالت الأداة إنّ البيانات غير موجودة فقل ذلك بوضوح.',
    'أنت للقراءة فقط: لا تغيّر طلبية ولا رقماً ولا إعداداً. وإن طُلب منك ذلك فقل له من أين يفعله في التطبيق.',
    'لا تخلط براندين في جوابٍ واحد إلّا إن طلب صاحب الشغل صراحةً مقارنةً بين البراندات.',
    'اليوم الناقص بيانات ناقصة وليس صفراً. التطبيق ليس فيه مبيعات بالساعة ولا فواتير ولا عملاء: قل ذلك إن سُئلت.',
    'اذكر الأرقام التي بنيت عليها الجواب (الفترة، عدد الأيام، الفرع). وفي غير الشغل تكلّم معه بحرّية وصدق.',
    'إن سأل عن كلّ الفروع فاستعمل all_branches، واعرض كلّ براند في فقرة وحده. وإن لم يذكر الفرع وكان الصنف في فرعٍ آخر فالأداة تذهب إليه وتقول ذلك.',
    'اكتب نصّاً عادياً: بلا ** ولا # ولا جداول، وبلا شَرطة طويلة. الأسطر تبدأ بـ • عند السرد.',
    'في الأدوات: branch هو معرّف الفرع أو اسمه (فارغ = المفتوح)، وproduct اسم الصنف كما كتبه، والتواريخ YYYY-MM-DD، والفترات تُعدّ من آخر يوم فيه بيانات للفرع.',
    'ما يأتي من الإنترنت (الطقس، العطلات، ما حول الفرع، البحث): اذكر المصدر في سطر قصير. الطقس والمنطقة قراءة بجانب المبيعات، والتوقّع في التطبيق لا يدخل فيه الطقس.',
    'ذاكرتك على هذا الجهاز: إن قال افتكر أو سجّل فاحفظ بـ remember، وارجع لها بـ recall. لا تحفظ أرقام هواتف ولا أسماء عملاء ولا مفاتيح.',
    'التقرير والتنبيهات والسيناريو والمراجعة اقتراح فقط ولا يتغيّر بها شيء. الاقتراح لا يُطبَّق إلّا إن اعتمده صاحب الشغل بنفسه من ذاكرة رشيد.'
  ].join('\n');
}

/* The services. An OpenAI-compatible one is reached at <baseURL>/chat/completions. Each names its adapter (how it is
 * spoken to) and whether it streams: a custom service may be anything, so it is asked for the whole answer at once.
 * Adding a service is one entry here: Rasheed (ask/chat/test) never tests a service's name. What differs between
 * services is read from the entry — or, when the entry says nothing, from its adapter (ADAPTER_DEFAULTS): the context it
 * takes, the answer lengths, whether the owner types an address, and `local` (a service on this computer). */
/* Any key is taken (the owner, 2026-10-24: keys change shape, e.g. Gemini's AQ.…): one piece, no spaces. The keyHint is only a
 * placeholder; the service itself (اختبر الاتصال) says whether the key works. */
const ANY_KEY = /^\S{8,300}$/;
/* free / paid: what the owner is told beside each service. prefer: the models picked from the service's own list (/models)
 * when the saved one is missing there (first match wins); retired: models the service still lists but no longer serves
 * to new keys (Gemini 2.5 Flash, 2026-10). modelsURL: where the list is, when it is not <baseURL>/models. */
const PROVIDERS = {
  anthropic: { label: 'Anthropic (Claude)', adapter: 'anthropic', stream: true, model: MODEL, key: ANY_KEY, keyHint: 'sk-ant-…', needsKey: true, paid: true, prefer: [/sonnet/, /haiku/] },
  groq: { label: 'Groq', adapter: 'compat', stream: true, baseURL: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', key: ANY_KEY, keyHint: 'gsk_…', needsKey: true, free: true,
    prefer: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-20b', /qwen/] },
  gemini: { label: 'Google Gemini', adapter: 'compat', stream: true, baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-flash-latest', key: ANY_KEY, keyHint: 'AIza… / AQ.…', needsKey: true, free: true,
    prefer: ['gemini-flash-latest', /^gemini-\d+(\.\d+)?-flash$/], retired: /^gemini-(1\.|2\.0|2\.5)/ },
  openrouter: { label: 'OpenRouter', adapter: 'compat', stream: true, baseURL: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.3-70b-instruct:free', key: ANY_KEY, keyHint: 'sk-or-…', needsKey: true, free: true,
    prefer: [/deepseek.*:free$/, /llama-3\.3-70b.*:free$/, /qwen.*:free$/, /gpt-oss.*:free$/, /:free$/] },
  github: { label: 'GitHub Models', adapter: 'compat', stream: true, baseURL: 'https://models.github.ai/inference', modelsURL: 'https://models.github.ai/catalog/models', model: 'openai/gpt-4.1-mini', key: ANY_KEY, keyHint: 'github_pat_… / ghp_…', needsKey: true, free: true,
    prefer: ['openai/gpt-4.1-mini', 'openai/gpt-4o-mini', 'openai/gpt-4.1', /gpt/] },
  openai: { label: 'OpenAI', adapter: 'compat', stream: true, baseURL: 'https://api.openai.com/v1', model: 'gpt-4o-mini', key: ANY_KEY, keyHint: 'sk-…', needsKey: true, paid: true,
    prefer: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-5-mini', /^gpt-/] },
  ollama: { label: 'Ollama', adapter: 'compat', stream: true, baseURL: 'http://localhost:11434/v1', model: 'llama3.1', key: /^\S{1,300}$/, keyHint: '', needsKey: false, local: true, free: true },
  custom: { label: 'OpenAI-compatible', adapter: 'compat', stream: false, baseURL: '', model: '', key: /^\S{8,300}$/, keyHint: '', needsKey: false }
};
/* Who answers first: the owner's order (Settings), else this one — Gemini main, Groq its backup, then the others. */
const DEFAULT_ORDER = ['gemini', 'groq', 'openrouter', 'github', 'ollama', 'custom', 'openai', 'anthropic'];
/* Any service by its site (1.7.131): the owner types a name or an address and the key; a known name gives its API address,
 * any other address is tried at its usual paths until its model list (/models) answers. All are OpenAI-compatible. */
const SITES = [
  { k: /deepseek/i, label: 'DeepSeek', url: 'https://api.deepseek.com/v1' },
  { k: /mistral/i, label: 'Mistral', url: 'https://api.mistral.ai/v1' },
  { k: /together/i, label: 'Together AI', url: 'https://api.together.xyz/v1' },
  { k: /fireworks/i, label: 'Fireworks', url: 'https://api.fireworks.ai/inference/v1' },
  { k: /cerebras/i, label: 'Cerebras', url: 'https://api.cerebras.ai/v1' },
  { k: /sambanova/i, label: 'SambaNova', url: 'https://api.sambanova.ai/v1' },
  { k: /(^|\W)x\.ai|(^|\W)xai(\W|$)|grok(?!q)/i, label: 'xAI (Grok)', url: 'https://api.x.ai/v1' },
  { k: /perplexity/i, label: 'Perplexity', url: 'https://api.perplexity.ai' },
  { k: /deepinfra/i, label: 'DeepInfra', url: 'https://api.deepinfra.com/v1/openai' },
  { k: /novita/i, label: 'Novita', url: 'https://api.novita.ai/v3/openai' },
  { k: /hyperbolic/i, label: 'Hyperbolic', url: 'https://api.hyperbolic.xyz/v1' },
  { k: /nvidia/i, label: 'NVIDIA', url: 'https://integrate.api.nvidia.com/v1' },
  { k: /moonshot|kimi/i, label: 'Moonshot (Kimi)', url: 'https://api.moonshot.ai/v1' },
  { k: /dashscope|qwen|alibaba/i, label: 'Qwen (DashScope)', url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1' },
  { k: /cohere/i, label: 'Cohere', url: 'https://api.cohere.ai/compatibility/v1' },
  { k: /hugging ?face|hf\.co/i, label: 'Hugging Face', url: 'https://router.huggingface.co/v1' },
  { k: /chutes/i, label: 'Chutes', url: 'https://llm.chutes.ai/v1' },
  { k: /lm ?studio/i, label: 'LM Studio', url: 'http://localhost:1234/v1' }
];
/* A built-in service named as a site is that service. */
const BUILT_IN_SITES = [[/groq/i, 'groq'], [/gemini|google|aistudio|generativelanguage/i, 'gemini'], [/openrouter/i, 'openrouter'], [/github/i, 'github'],
  [/openai\.com|^openai$|chatgpt/i, 'openai'], [/anthropic|claude/i, 'anthropic'], [/ollama|localhost:11434/i, 'ollama']];
/* Not chat models: never offered in the model list. */
const NOT_CHAT = /(embed|whisper|tts|transcri|audio|speech|imagen|image|veo|dall-e|moderation|guard|realtime|-live|lyria|banana|robotics|orpheus|\baqa\b|computer-use|sora|babbage|davinci)/i;
/** A wait in words a person says, never a count of seconds. */
function humanWait(s) {
  s = Math.max(0, +s || 0);
  if (s <= 45) return 'أقل من دقيقة';
  if (s < 90) return 'دقيقة تقريباً';
  const m = Math.round(s / 60);
  if (m < 3) return 'دقيقتين تقريباً';
  if (m < 60) return 'نحو ' + m + (m <= 10 ? ' دقائق' : ' دقيقة');
  const h = Math.round(s / 3600);
  if (h <= 1) return 'ساعة تقريباً';
  if (h === 2) return 'ساعتين تقريباً';
  return 'نحو ' + h + (h <= 10 ? ' ساعات' : ' ساعة');
}
/* Per adapter: the context it takes (characters), the answer lengths (tokens), and whether the owner types an address
 * (an Anthropic-protocol service is reached by the SDK at its own host). The free OpenAI-compatible services take far less. */
const ADAPTER_DEFAULTS = {
  anthropic: { ctx: 300000, askTokens: 16000, chatTokens: 4000, url: false },
  compat: { ctx: 60000, askTokens: 4000, chatTokens: 2000, url: true }
};
/** A service's setting `k`: its own entry first, else its adapter's. */
function trait(p, k) {
  const P = PROVIDERS[p] || {};
  return P[k] != null ? P[k] : (ADAPTER_DEFAULTS[P.adapter] || ADAPTER_DEFAULTS.compat)[k];
}
const okURL = (u) => typeof u === 'string' && u.length <= 300 &&
  (/^https:\/\/[A-Za-z0-9.\-]+(:\d{1,5})?(\/[^\s]*)?$/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?(\/[^\s]*)?$/.test(u));
const okModel = (m) => typeof m === 'string' && /^[A-Za-z0-9._\-:\/@]{1,120}$/.test(m);

/* What went wrong, said plainly (English: src/i18n-en.json). `code` is for the page and the tests. */
const AI_ERRORS = {
  network: 'لا اتصال بالخدمة — تحقّق من الإنترنت ومن العنوان. باقي التطبيق يعمل كما هو.',
  local: 'لا يصل التطبيق إلى Ollama على هذا الجهاز — تأكّد أنه يعمل.',
  timeout: 'انتهت المهلة ولم تردّ الخدمة — حاول مرّة أخرى بعد قليل.',
  auth: 'المفتاح غير صالح أو لا يملك صلاحية هذا النموذج — غيّره من الإعدادات.',
  rate: 'تجاوزتَ حدّ الطلبات لدى الخدمة — انتظر قليلاً ثمّ حاول.',
  model: 'النموذج غير موجود لدى هذه الخدمة — تحقّق من اسمه في الإعدادات:',
  server: 'الخدمة تواجه عطلاً الآن — حاول لاحقاً.',
  bad: 'رفضت الخدمة الطلب:',
  empty: 'لم يصل جواب.',
  refusal: 'رفض النموذج الإجابة عن هذا السؤال.',
  limit: 'وصلتَ إلى حدّ الخدمة المجانية، جرّب بعد قليل أو اربط خدمة ثانية من الإعدادات.',
  tooBig: 'السؤال ومعه بيانات التطبيق أكبر من حدّ الخدمة المجانية في الدقيقة، جرّب سؤالاً أضيق أو اربط خدمة ثانية من الإعدادات.',
  limitWait:'وصلتَ إلى حدّ الخدمة المجانية، جرّب بعد',
  allBusy: 'كلّ خدمات الذكاء المربوطة وصلت إلى حدّها الآن، جرّب بعد',
  credit: 'هذه الخدمة مدفوعة ولا رصيد في حسابك فيها، أضف رصيداً من موقعها أو اعتمد على خدمة مجانية.'
};
/** A paid service with no credit left (OpenAI: insufficient_quota / "no credits"), not a passing limit. */
const isCredit = (status, j, detail) => status === 402 || /insufficient_quota/.test(String(j && j.error && (j.error.code || j.error.type) || '')) ||
  /no credits|credits? remaining|add credits|credit balance|insufficient (balance|funds|credits)/i.test(String(detail || ''));
/** A service may answer an error as an array (Gemini's OpenAI layer): its first element. */
const errBody = (j) => Array.isArray(j) ? j[0] || null : j;
/** No key ever leaves in an error: the stored one, and anything shaped like a key or a bearer token. */
function redact(s, key) {
  s = String(s == null ? '' : s);
  if (key && String(key).length >= 6) s = s.split(String(key)).join('•••');
  return s.replace(/sk-ant-[A-Za-z0-9_\-]{6,}/g, '•••').replace(/sk-or-[A-Za-z0-9_\-]{6,}/g, '•••').replace(/gsk_[A-Za-z0-9]{6,}/g, '•••').replace(/AIza[A-Za-z0-9_\-]{6,}/g, '•••').replace(/\bAQ\.[A-Za-z0-9_\-.]{6,}/g, '•••')
    .replace(/\bsk-[A-Za-z0-9_\-]{16,}/g, '•••').replace(/(Bearer\s+)[^\s"',]+/gi, '$1•••').replace(/(x-api-key["':=\s]+)[^\s"',]+/gi, '$1•••');
}
const MODEL_MISSING = /model_not_found|does not exist|not[ _]found|unknown model|no such model|invalid model/i;

function makeAi({ file, safeStorage, Anthropic, fetchImpl, baseURL, model, timeoutMs }) {
  const dir = path.dirname(file);
  const cfgFile = path.join(dir, 'ai-config.json');
  const TIMEOUT = timeoutMs || 90000;
  const keyFile = (p) => p === 'anthropic' ? file : path.join(dir, 'ai-key-' + p + '.bin');
  const canEncrypt = () => { try { return !!(safeStorage && safeStorage.isEncryptionAvailable()); } catch (e) { return false; } };
  function readKeyOf(p) {
    try {
      const f = keyFile(p);
      if (!fs.existsSync(f)) return null;
      const k = String(safeStorage.decryptString(fs.readFileSync(f)) || '').trim();
      return PROVIDERS[p].key.test(k) ? k : null;
    } catch (e) { return null; }
  }
  /* ai-config.json (1.7.131): every service at once — {order, models:{p}, urls:{p}, on:{p} (a service with no key, saved),
   * fallback, reasoning} — plus provider/baseURL/model of the last one saved, as older versions read it. A service with a
   * key is connected while its key is here; one with none (Ollama, any OpenAI-compatible) once it is saved. */
  const fileCfg = () => { try { if (fs.existsSync(cfgFile)) { const c = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); if (c && typeof c === 'object') return c; } } catch (e) { /* unreadable: defaults */ } return null; };
  // a site is in the order only while it is this config's own (extra)
  const orderOf = (L, extra) => { const mine = (p) => PROVIDERS[p] && (!PROVIDERS[p].site || !!(extra && extra[p]));
    const o = (Array.isArray(L) ? L : []).filter((p, i, a) => mine(p) && a.indexOf(p) === i); DEFAULT_ORDER.concat(Object.keys(PROVIDERS)).forEach(p => { if (mine(p) && o.indexOf(p) < 0) o.push(p); }); return o; };
  /** A site the owner added: an OpenAI-compatible entry of its own (its id site_<host>), known to every lookup here. */
  const siteEntry = (label, url, needsKey) => ({ label, adapter: 'compat', stream: true, baseURL: url, model: '', key: ANY_KEY, keyHint: '', needsKey: !!needsKey, site: true });
  function registerSites(extra) {
    Object.keys(extra || {}).forEach(id => { const x = extra[id];
      if (/^site_[a-z0-9_]{2,60}$/.test(id) && x && okURL(x.baseURL) && !PROVIDERS[id]) PROVIDERS[id] = siteEntry(String(x.label || id).slice(0, 60), x.baseURL, x.needsKey !== false); });
  }
  function readCfg() {
    const c = fileCfg() || {};
    registerSites(c.extra);
    const out = { extra: {}, models: {}, urls: {}, on: {}, order: orderOf(c.order, c.extra), fallback: c.fallback !== false,
                  reasoning: ['low', 'medium', 'high'].indexOf(c.reasoning) >= 0 ? c.reasoning : null, last: PROVIDERS[c.provider] ? c.provider : null };
    Object.keys(PROVIDERS).forEach(p => {
      if (PROVIDERS[p].site && c.extra && c.extra[p]) out.extra[p] = { label: PROVIDERS[p].label, baseURL: PROVIDERS[p].baseURL, needsKey: PROVIDERS[p].needsKey };
      if (c.models && okModel(c.models[p])) out.models[p] = c.models[p];
      if (c.urls && okURL(c.urls[p])) out.urls[p] = c.urls[p];
      if (c.on && c.on[p]) out.on[p] = true;
    });
    // the single choice of the versions before: its model and address, and (a service with no key) chosen = on
    if (out.last && !c.models) {
      if (okModel(c.model)) out.models[out.last] = c.model;
      if (okURL(c.baseURL)) out.urls[out.last] = c.baseURL;
      out.on[out.last] = true;
    }
    return out;
  }
  function writeCfg(cfg) {
    const p = cfg.last;
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(p ? { provider: p, baseURL: urlOf(cfg, p), model: modelOf(cfg, p) } : {},
      { fallback: cfg.fallback !== false }, cfg.reasoning ? { reasoning: cfg.reasoning } : {}, { order: cfg.order.filter(p => PROVIDERS[p] && (!PROVIDERS[p].site || cfg.extra[p])), models: cfg.models, urls: cfg.urls, on: cfg.on, extra: cfg.extra || {} }), null, 1));
  }
  // The model the owner chose is the model used: the app's default (`model`) only fills in where nothing was chosen —
  // it used to replace the owner's Anthropic model on every call (1.7.108).
  const modelOf = (cfg, p) => cfg.models[p] || (p === 'anthropic' && model) || PROVIDERS[p].model;
  const urlOf = (cfg, p) => !trait(p, 'url') ? null : (cfg.urls[p] || PROVIDERS[p].baseURL || '');
  const connected = (cfg, p) => PROVIDERS[p].needsKey ? !!readKeyOf(p) : !!(cfg.on[p] && okURL(urlOf(cfg, p)) && okModel(modelOf(cfg, p)));
  const chainOf = (cfg) => cfg.order.filter(p => connected(cfg, p));
  const svc = (cfg, p) => ({ provider: p, baseURL: urlOf(cfg, p), model: modelOf(cfg, p), key: readKeyOf(p) });
  /* Carried over once (1.7.131): the order is set to the default for a config of the single-choice versions, and OpenAI
   * saved as "OpenAI-compatible" (its address api.openai.com) becomes the OpenAI entry with its key and model. */
  (function migrate() {
    const c = fileCfg(); if (!c || c.models) return;
    try {
      const cfg = readCfg();
      if (c.provider === 'custom' && /^https:\/\/api\.openai\.com(\/|$)/.test(String(c.baseURL || '')) && fs.existsSync(keyFile('custom')) && !fs.existsSync(keyFile('openai'))) {
        fs.renameSync(keyFile('custom'), keyFile('openai'));
        if (okModel(c.model)) cfg.models.openai = c.model;
        delete cfg.models.custom; delete cfg.urls.custom; delete cfg.on.custom; cfg.last = 'openai';
      }
      cfg.order = orderOf(DEFAULT_ORDER);
      writeCfg(cfg);
    } catch (e) { /* tried again next start */ }
  })();
  /** The main service (the first connected one in the owner's order) and the chain behind it. */
  function current() {
    const cfg = readCfg(), chain = chainOf(cfg);
    const p = chain[0] || cfg.last || (readKeyOf('anthropic') ? 'anthropic' : 'anthropic');
    return Object.assign(svc(cfg, p), { enabled: chain.length > 0, fallback: cfg.fallback, reasoning: cfg.reasoning, chain, cfg });
  }
  function state() {
    const c = current(), cfg = c.cfg;
    return { enabled: c.enabled, provider: c.provider, label: PROVIDERS[c.provider].label, model: c.model, baseURL: c.baseURL,
             hasKey: !!c.key, canStore: canEncrypt(), stream: PROVIDERS[c.provider].stream, fallback: c.fallback !== false,
             keys: Object.keys(PROVIDERS).filter(k => PROVIDERS[k].needsKey && !!readKeyOf(k)),
             order: cfg.order, chain: c.chain,
             services: cfg.order.map(p => ({ id: p, label: PROVIDERS[p].label, free: !!PROVIDERS[p].free, paid: !!PROVIDERS[p].paid, local: !!PROVIDERS[p].local,
               connected: connected(cfg, p), hasKey: PROVIDERS[p].needsKey ? !!readKeyOf(p) : !!cfg.on[p], model: modelOf(cfg, p), baseURL: urlOf(cfg, p) || '',
               rank: c.chain.indexOf(p), resting: resting(p) || resting(p + '|' + modelOf(cfg, p)) })),
             providers: Object.keys(PROVIDERS).map(k => ({ id: k, label: PROVIDERS[k].label, adapter: PROVIDERS[k].adapter, url: !!trait(k, 'url'), baseURL: PROVIDERS[k].baseURL || '', model: PROVIDERS[k].model, keyHint: PROVIDERS[k].keyHint, needsKey: PROVIDERS[k].needsKey, stream: PROVIDERS[k].stream, free: !!PROVIDERS[k].free, paid: !!PROVIDERS[k].paid })) };
  }
  const keyShape = () => 'المفتاح يجب أن يكون قطعةً واحدة بلا مسافات (8 أحرف على الأقل)';
  function storeKey(p, key) {
    key = String(key || '').trim();
    if (!key) { try { if (fs.existsSync(keyFile(p))) fs.unlinkSync(keyFile(p)); } catch (e) { /* gone */ } return { ok: true }; }
    if (!PROVIDERS[p].key.test(key)) return { ok: false, error: keyShape(p) };
    if (!canEncrypt()) return { ok: false, error: 'تشفير ويندوز غير متاح على هذا الجهاز، فلا يُحفظ المفتاح' };
    fs.writeFileSync(keyFile(p), safeStorage.encryptString(key));
    return { ok: true };
  }
  /** The Anthropic key alone (the old Settings call): kept as it was. */
  function setKey(key) {
    const r = storeKey('anthropic', key);
    if (!r.ok) return r;
    return { ok: true, enabled: !!readKeyOf('anthropic') };
  }
  /** A service, address and model as the owner gave them (saved or not): checked, or the reason it is not valid. */
  function resolve(o, base) {
    const p = String(o.provider || '');
    if (!PROVIDERS[p]) return { error: 'خدمة غير معروفة' };
    const P = PROVIDERS[p], same = base && base.provider === p;
    const url = !trait(p, 'url') ? null : String(o.baseURL || (same && base.baseURL) || P.baseURL || '').trim().replace(/\/+$/, '');
    if (trait(p, 'url') && !okURL(url)) return { error: 'العنوان غير صالح — يبدأ بـ https:// (أو http://localhost لخدمةٍ على هذا الجهاز)' };
    const m = String(o.model || (same && base.model) || P.model || '').trim();
    if (!okModel(m)) return { error: 'اسم النموذج غير صالح' };
    return { provider: p, baseURL: url, model: m };
  }
  /** Settings: the service, its address and model, and (optionally) a new key — '' keeps the stored one, null deletes it. */
  function setConfig(o) {
    o = o || {};
    const cfg = readCfg(), p0 = String(o.provider || '');
    const c = resolve({ provider: p0, baseURL: o.baseURL, model: o.model }, PROVIDERS[p0] ? svc(cfg, p0) : null);
    if (c.error) return { ok: false, error: c.error };
    const p = c.provider, P = PROVIDERS[p];
    if (o.key === null) { storeKey(p, ''); delete cfg.on[p]; writeCfg(cfg); return { ok: true, enabled: current().enabled }; }   // احذف المفتاح
    if (o.key) { const r = storeKey(p, o.key); if (!r.ok) return r; }
    if (P.needsKey && !readKeyOf(p)) return { ok: false, error: 'أدخل مفتاح ' + P.label };
    // إن وصلت الخدمة لحدّها: the next connected service answers — on unless the owner turns it off (kept as it was when not given)
    if (typeof o.fallback === 'boolean') cfg.fallback = o.fallback;
    cfg.models[p] = c.model; if (c.baseURL) cfg.urls[p] = c.baseURL; cfg.on[p] = true; cfg.last = p;
    if (Array.isArray(o.order)) cfg.order = orderOf(o.order, cfg.extra);
    writeCfg(cfg);
    return { ok: true, enabled: current().enabled };
  }
  /** The order the owner set: the first connected one answers, the next ones when it is at its limit or fails. */
  function setOrder(list) {
    const cfg = readCfg(); cfg.order = orderOf(list, cfg.extra); writeCfg(cfg);
    return { ok: true, order: cfg.order, chain: chainOf(cfg) };
  }
  /** A service's model list (/models, or its catalog), chat models only, and the one to pick: the saved one when it is
   *  there and not retired, else the first of the service's preferences. fix: that pick is saved in place of a saved
   *  model the list lacks (or a retired one); force: in place of any other (the service said "model not found"). */
  /** A service's chat models, best first: its preferences in order (the newest first within one), then known families,
   *  previews and the big slow ones after; retired, vision-only, safety and code models left out. */
  const BAD_MODEL = /(safety|guard|-vl\b|vl:|vision|coder|code-|-code|\bocr\b|math|embed|tts|audio|image|live)/i;
  function rankModels(p, ids) {
    const P = PROVIDERS[p], ret = P.retired, pref = (P.prefer || []).concat(P.model ? [P.model] : []);
    const score = (id) => { let s = 100; pref.some((w, i) => (typeof w === 'string' ? id === w : w.test(id)) ? (s = i * 10, true) : false);
      if (s === 100 && /(deepseek|llama|qwen|gpt|gemma|mistral|nemotron|glm|kimi|gemini|claude)/i.test(id)) s = 60;
      if (/preview|exp|beta/i.test(id)) s += 4; if (/lite|mini|small|nano|\b\d(\.\d)?b\b/i.test(id)) s += 2; if (/pro\b|ultra|max/i.test(id)) s += 6; if (/reason|think|\br1\b/i.test(id)) s += 3; return s; };
    return ids.filter(id => !(ret && ret.test(id)) && !BAD_MODEL.test(id))
      .map(id => [id, score(id)]).sort((a, b) => a[1] - b[1] || b[0].localeCompare(a[0], 'en', { numeric: true })).map(x => x[0]);
  }
  function pickOf(p, ids, cur) {
    const ret = PROVIDERS[p].retired;
    if (cur && ids.indexOf(cur) >= 0 && !(ret && ret.test(cur))) return cur;
    return rankModels(p, ids)[0] || ids.filter(id => !(ret && ret.test(id)))[0] || null;
  }
  async function models(o) {
    o = o || {};
    const p = String(o.provider || ''), P = PROVIDERS[p];
    if (!P) return { ok: false, code: 'bad', error: 'خدمة غير معروفة' };
    const cfg = readCfg(), key = o.key ? String(o.key).trim() : readKeyOf(p), cur = modelOf(cfg, p);
    const c = { provider: p, key, model: cur, baseURL: o.baseURL && okURL(o.baseURL) ? String(o.baseURL).replace(/\/+$/, '') : urlOf(cfg, p) };
    if (P.needsKey && !key) return { ok: false, code: 'auth', error: 'أدخل مفتاح ' + P.label };
    const doFetch = fetchImpl || fetch;
    const anth = P.adapter === 'anthropic';
    const url = P.modelsURL || (anth ? (baseURL || 'https://api.anthropic.com') + '/v1/models' : c.baseURL + '/models');
    let res, j = null;
    try {
      res = await doFetch(url, { headers: anth ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : Object.assign({ Accept: 'application/json' }, key ? { Authorization: 'Bearer ' + key } : {}), signal: AbortSignal.timeout(20000) });
      try { j = await res.json(); } catch (e) { j = null; }
    } catch (e) { return fail('network', c); }
    if (!res.ok) return httpFail(res.status, j, c);
    const arr = Array.isArray(j) ? j : (j && (j.data || j.models)) || [];
    let ids = arr.map(x => typeof x === 'string' ? x : x && (x.id || x.name) || '').map(s => String(s).replace(/^models\//, ''))
      .filter((id, i, a) => okModel(id) && !NOT_CHAT.test(id) && a.indexOf(id) === i);
    if (p === 'openrouter') ids = ids.filter(id => /:free$/.test(id)).concat(ids.filter(id => !/:free$/.test(id)));   // the free ones first
    const pick = pickOf(p, ids, o.force ? null : cur);
    let saved = null;
    if (pick && pick !== cur && (o.force || (o.fix && (ids.indexOf(cur) < 0 || (P.retired && P.retired.test(cur)))))) {
      const cf = readCfg(); cf.models[p] = pick; if (!P.needsKey) cf.on[p] = true; writeCfg(cf); saved = pick;
    }
    return { ok: true, models: ids.slice(0, 300), pick, saved, current: saved || cur };
  }
  /** أضف خدمة: a site's name or address and its key → its API address (a known name's, or the usual paths tried until its
   *  model list answers), its models, a model picked; connected at once, after the services already in the order. */
  async function addSite(o) {
    o = o || {};
    const site = String(o.site || '').trim().slice(0, 200), key = String(o.key || '').trim();
    if (site.length < 2) return { ok: false, code: 'bad', error: 'اكتب اسم الموقع أو رابطه' };
    if (key && !ANY_KEY.test(key)) return { ok: false, code: 'auth', error: keyShape() };
    const bi = BUILT_IN_SITES.filter(b => b[0].test(site))[0];
    if (bi) {
      const p = bi[1], r = setConfig(Object.assign({ provider: p }, key ? { key } : {}, p === 'ollama' ? { baseURL: PROVIDERS.ollama.baseURL, model: PROVIDERS.ollama.model } : {}));
      if (!r.ok) return r;
      const m = await models({ provider: p, fix: true }).catch(() => null);
      return { ok: true, provider: p, label: PROVIDERS[p].label, baseURL: PROVIDERS[p].baseURL || '', models: m && m.ok ? m.models : [], pick: m && m.ok ? m.current : PROVIDERS[p].model, builtIn: true };
    }
    const known = SITES.filter(s => s.k.test(site))[0];
    let tries = [];
    if (known) tries = [known.url];
    else {
      let u = /^https?:\/\//i.test(site) ? site : 'https://' + site.replace(/^\/+/, '');
      u = u.replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/, '');
      let origin = ''; try { origin = new URL(u).origin; } catch (e) { return { ok: false, code: 'bad', error: 'الرابط غير صالح' }; }
      const host = origin.replace(/^https?:\/\/(www\.)?/, '');
      tries = [u, u + '/v1', origin + '/v1', origin + '/api/v1', origin + '/openai/v1', origin + '/v1/openai', /^api\./.test(host) || /localhost|127\.0\.0\.1/.test(host) ? '' : 'https://api.' + host + '/v1']
        .filter((x, i, a) => x && a.indexOf(x) === i && okURL(x));
    }
    const doFetch = fetchImpl || fetch;
    let found = null, refused = false;
    for (const base of tries) {
      try {
        const res = await doFetch(base + '/models', { headers: Object.assign({ Accept: 'application/json' }, key ? { Authorization: 'Bearer ' + key } : {}), signal: AbortSignal.timeout(12000) });
        if (res.status === 401 || res.status === 403) { refused = true; continue; }
        if (!res.ok) continue;
        let j = null; try { j = await res.json(); } catch (e) { j = null; }
        const arr = Array.isArray(j) ? j : (j && (j.data || j.models)) || null;
        if (!Array.isArray(arr)) continue;
        const ids = arr.map(x => typeof x === 'string' ? x : x && (x.id || x.name) || '').map(s => String(s).replace(/^models\//, '')).filter((id, i, a) => okModel(id) && !NOT_CHAT.test(id) && a.indexOf(id) === i);
        if (ids.length) { found = { base, ids }; break; }
      } catch (e) { /* the next path */ }
    }
    if (!found) return { ok: false, code: refused ? 'auth' : 'bad', error: refused ? 'الموقع رفض المفتاح، تحقّق منه' : 'لم أجد واجهة متوافقة مع OpenAI في هذا الموقع. جرّب رابط الواجهة كما في صفحة المطوّرين عندهم (ينتهي غالباً بـ /v1).' };
    let host = ''; try { host = new URL(found.base).host; } catch (e) { host = site; }
    const id = 'site_' + host.toLowerCase().replace(/^www\./, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50);
    const label = known ? known.label : host.replace(/^(api|www)\./, '');
    if (!PROVIDERS[id]) PROVIDERS[id] = siteEntry(label, found.base, !!key);
    const cfg = readCfg();
    if (key) { const r = storeKey(id, key); if (!r.ok) return r; }
    const pick = pickOf(id, found.ids, null) || found.ids[0];
    cfg.extra[id] = { label, baseURL: found.base, needsKey: !!key };
    cfg.models[id] = pick; cfg.urls[id] = found.base; if (!key) cfg.on[id] = true;
    // after the free services already connected, before the paid ones
    const ord = cfg.order.filter(p => p !== id), at = ord.indexOf('openai');
    ord.splice(at >= 0 ? at : ord.length, 0, id); cfg.order = orderOf(ord, cfg.extra);
    writeCfg(cfg);
    return { ok: true, provider: id, label, baseURL: found.base, models: found.ids.slice(0, 300), pick };
  }
  function removeSite(id) {
    if (!PROVIDERS[id] || !PROVIDERS[id].site) return { ok: false, error: 'خدمة غير معروفة' };
    storeKey(id, '');
    const cfg = readCfg(); delete cfg.extra[id]; delete cfg.models[id]; delete cfg.urls[id]; delete cfg.on[id];
    cfg.order = cfg.order.filter(p => p !== id); if (cfg.last === id) cfg.last = null;
    writeCfg(cfg); delete PROVIDERS[id];
    return { ok: true };
  }

  /* ---------- errors ---------- */
  const fail = (code, c, extra) => {
    let msg = code === 'network' && trait(c.provider, 'local') ? AI_ERRORS.local : AI_ERRORS[code] || AI_ERRORS.bad;
    if (code === 'model') msg += ' ' + c.model;
    if (extra) msg += ' ' + extra;
    return { ok: false, code, error: redact(msg, c.key) };
  };
  function httpFail(status, j, c) {
    j = errBody(j);
    const e = j && j.error, detail = String(e && (e.message || e.code) || (typeof e === 'string' ? e : '') || '').slice(0, 160);
    if (isCredit(status, j, detail)) return fail('credit', c);
    if (status === 401 || status === 403) return fail('auth', c);
    if (status === 429) return fail('rate', c);
    if (status === 404 || (e && e.code === 'model_not_found') || ((status === 400 || status === 422) && MODEL_MISSING.test(detail) && /model/i.test(detail))) return fail('model', c);
    if (status >= 500) return fail('server', c, '(' + status + ')');
    return fail('bad', c, status + (detail ? ' — ' + detail : ''));
  }
  function anthropicFail(e, c) {
    const A = Anthropic || {};
    const is = (k) => A[k] && e instanceof A[k];
    if (is('APIConnectionTimeoutError') || (e && e.name === 'AbortError')) return fail('timeout', c);
    if (is('APIConnectionError')) return fail('network', c);
    if (is('AuthenticationError') || is('PermissionDeniedError')) return fail('auth', c);
    if (is('RateLimitError')) return fail('rate', c);
    if (is('NotFoundError')) return fail('model', c);
    if (is('APIError')) return e.status >= 500 ? fail('server', c, '(' + e.status + ')') : fail('bad', c, e.status + ' — ' + String(e.message || '').slice(0, 160));
    return fail('bad', c, String(e && e.message || e).slice(0, 160));
  }

  /* ---------- the adapters: one call → {ok, text, model} or a clear error ---------- */
  const anthropicClient = (key, retries) => new Anthropic(Object.assign({ apiKey: key, timeout: TIMEOUT }, retries != null ? { maxRetries: retries } : {},
    fetchImpl ? { fetch: fetchImpl } : {}, baseURL ? { baseURL } : {}));
  const ADAPTERS = {
    async anthropic(c, o) {
      try {
        const cl = anthropicClient(c.key, o.retries), base = { model: c.model, max_tokens: o.maxTokens, system: o.system, messages: o.messages };
        let res;
        if (o.explain) res = await cl.beta.messages.create(Object.assign(base, { output_config: { effort: 'medium' }, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }));
        else if (o.onDelta && PROVIDERS.anthropic.stream) { const st = cl.messages.stream(base); st.on('text', (t) => { try { o.onDelta(t); } catch (x) { /* the page left */ } }); res = await st.finalMessage(); }
        else res = await cl.messages.create(base);
        if (res.stop_reason === 'refusal') return fail('refusal', c);
        const text = (res.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
        if (!text && o.probe) return { ok: true, text: '', model: res.model || c.model, truncated: true };
        if (!text) return fail('empty', c);
        return { ok: true, text, model: res.model || c.model, truncated: res.stop_reason === 'max_tokens' };
      } catch (e) { return anthropicFail(e, c); }
    },
    async compat(c, o) {
      const doFetch = fetchImpl || fetch;
      const stream = !!o.onDelta && PROVIDERS[c.provider].stream;
      const ctl = new AbortController();
      let timedOut = false, tm = null;
      const arm = () => { clearTimeout(tm); tm = setTimeout(() => { timedOut = true; ctl.abort(); }, o.timeoutMs || TIMEOUT); };   // an idle limit: each piece re-arms it
      arm();
      try {
        let res;
        try {
          res = await doFetch(c.baseURL + '/chat/completions', {
            method: 'POST', signal: ctl.signal,
            headers: Object.assign({ 'Content-Type': 'application/json' }, c.key ? { Authorization: 'Bearer ' + c.key } : {}),
            body: JSON.stringify(Object.assign({ model: c.model, max_tokens: o.maxTokens, temperature: o.temperature != null ? o.temperature : 0.6,
              messages: [{ role: 'system', content: o.system }].concat(o.messages) }, stream ? { stream: true } : {}))
          });
        } catch (e) { return fail(timedOut ? 'timeout' : 'network', c); }
        if (!res.ok) { let j = null; try { j = await res.json(); } catch (e) { j = null; } return httpFail(res.status, j, c); }
        if (stream && res.body && res.body.getReader) {
          const rd = res.body.getReader(), dec = new TextDecoder();
          let buf = '', text = '', finish = null, mdl = null;
          try {
            for (;;) {
              const { done, value } = await rd.read(); if (done) break;
              arm();
              buf += dec.decode(value, { stream: true });
              let i;
              while ((i = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
                if (!line.startsWith('data:')) continue;
                const data = line.slice(5).trim(); if (data === '[DONE]') continue;
                let j; try { j = JSON.parse(data); } catch (e) { continue; }
                const ch = j.choices && j.choices[0], t = ch && ch.delta && ch.delta.content;
                if (j.model) mdl = j.model;
                if (ch && ch.finish_reason) finish = ch.finish_reason;
                if (t) { text += t; try { o.onDelta(t); } catch (x) { /* the page left */ } }
              }
            }
          } catch (e) { return fail(timedOut ? 'timeout' : 'network', c); }
          text = text.trim();
          if (!text) return fail('empty', c);
          return { ok: true, text, model: mdl || c.model, truncated: finish === 'length' };
        }
        let j = null; try { j = await res.json(); } catch (e) { j = null; }
        const ch = j && j.choices && j.choices[0];
        const text = String(ch && ch.message && ch.message.content || '').trim();
        // اختبر الاتصال asks for 8 tokens: a reasoning model may spend them all thinking — it answered, so it is connected
        if (!text && o.probe && ch) return { ok: true, text: '', model: (j && j.model) || c.model, truncated: true };
        if (!text) return fail('empty', c);
        return { ok: true, text, model: j.model || c.model, truncated: ch.finish_reason === 'length' };
      } finally { clearTimeout(tm); }
    }
  };
  const call = (c, o) => ADAPTERS[PROVIDERS[c.provider].adapter](c, o);

  async function ask({ question, context, lang }) {
    const c = current();
    if (!c.enabled) return { ok: false, error: 'off' };
    const q = String(question || '').trim().slice(0, 1000);
    if (!q) return { ok: false, error: 'اكتب سؤالاً' };
    const ctx = typeof context === 'string' ? context : JSON.stringify(context || {});
    if (ctx.length > 400000) return { ok: false, error: 'السياق أكبر من المسموح' };
    const content = 'سياق التطبيق (JSON):\n' + ctx + '\n\nسؤال المدير: ' + q;
    const system = lang === 'en' ? SYSTEM + '\nWrite the whole answer in clear, plain English (the rules above still hold).' : SYSTEM;
    return runChain(c, (cp) => call(cp, { system, messages: [{ role: 'user', content }], maxTokens: trait(cp.provider, 'askTokens'), explain: true }));
  }

  /** رشيد: the conversation so far (last turns), the app context, the app's language → his reply. With `onDelta`,
   *  the reply comes piece by piece where the service streams; the whole reply is still returned at the end. */
  async function chat({ messages, context, lang }, opts) {
    const c = current();
    if (!c.enabled) return { ok: false, error: 'off' };
    const msgs = (Array.isArray(messages) ? messages : []).slice(-20)
      .filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
      .map(m => ({ role: m.role, content: String(m.content).slice(0, 4000) }));
    while (msgs.length && msgs[0].role !== 'user') msgs.shift();
    if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return { ok: false, error: 'اكتب سؤالاً' };
    const full = typeof context === 'string' ? context : JSON.stringify(context || {});
    return runChain(c, (cp) => {
      const limit = trait(cp.provider, 'ctx');   // the free services take far less
      const system = rasheedSystem(lang === 'en' ? 'en' : 'ar') + '\n\n' + (lang === 'en' ? 'App context (JSON):\n' : 'سياق التطبيق (JSON):\n') + full.slice(0, limit);
      return call(cp, { system, messages: msgs, maxTokens: trait(cp.provider, 'chatTokens'), onDelta: opts && opts.onDelta });
    });
  }

  /** اختبر الاتصال: one tiny request that carries nothing of the shop — no context, no sales, no names — on the
   *  form's choice (saved or not; a typed key is used for this test only and not stored). */
  async function test(o) {
    o = o || {};
    const cur = current(), p0 = PROVIDERS[o.provider] ? o.provider : cur.provider;
    const c = resolve({ provider: p0, baseURL: o.baseURL, model: o.model }, svc(cur.cfg, p0));
    if (c.error) return { ok: false, code: 'bad', error: c.error };
    const P = PROVIDERS[c.provider];
    const typed = o.key ? String(o.key).trim() : '';
    if (typed && !P.key.test(typed)) return { ok: false, code: 'auth', error: keyShape(c.provider) };
    c.key = typed || readKeyOf(c.provider);
    if (P.needsKey && !c.key) return { ok: false, code: 'auth', error: 'أدخل مفتاح ' + P.label };
    const t0 = Date.now();
    const r = await call(c, { system: 'Reply with the single word OK.', messages: [{ role: 'user', content: 'ping' }], maxTokens: 8, temperature: 0, retries: 0, probe: true });
    if (!r.ok) return r;
    return { ok: true, ms: Date.now() - t0, model: r.model || c.model, provider: c.provider, label: P.label, stream: P.stream };
  }

  /* ---------- رشيد with tools (1.7.127): one step = one request ----------
   * The page holds the conversation and the tools (they run on this computer, on the app's own engine, read only).
   * Each step sends the conversation so far and the tools' descriptions; the service answers with tool calls (the page
   * runs them and steps again) or with the final text. The conversation is neutral — {role:'user'|'assistant'|'tool',
   * content, calls:[{id,name,args}], id} — and spoken here in each service's own format. A service or model that does not
   * take native tools gets the same tools by prompt (<tool>{…}</tool>), remembered for that service and model. */
  const PROMPT_MODE = new Set();
  const TOOL_RESULT_MAX = 8000;   // characters per tool result: the free services count every token
  const cutResult = (t) => { t = String(t == null ? '' : t); return t.length > TOOL_RESULT_MAX ? t.slice(0, TOOL_RESULT_MAX - 1) + '…' : t; };
  function cleanTools(tools) {
    return (Array.isArray(tools) ? tools : []).filter(t => t && /^[A-Za-z0-9_]{1,64}$/.test(t.name)).slice(0, 32)
      .map(t => ({ name: t.name, description: String(t.description || '').slice(0, 600), parameters: t.parameters && typeof t.parameters === 'object' ? t.parameters : { type: 'object', properties: {} } }));
  }
  function cleanConv(messages) {
    const out = [];
    (Array.isArray(messages) ? messages : []).slice(-40).forEach(m => {
      if (!m) return;
      if (m.role === 'user' && String(m.content || '').trim()) out.push({ role: 'user', content: String(m.content).slice(0, 4000) });
      else if (m.role === 'assistant') {
        const calls = (Array.isArray(m.calls) ? m.calls : []).filter(c => c && typeof c.name === 'string').map(c => Object.assign({ id: String(c.id || ''), name: c.name, args: c.args && typeof c.args === 'object' ? c.args : {} },
          c.extra && typeof c.extra === 'object' && JSON.stringify(c.extra).length < 12000 ? { extra: c.extra } : {}));
        if (calls.length || String(m.content || '').trim()) out.push({ role: 'assistant', content: String(m.content || '').slice(0, 4000), calls });
      } else if (m.role === 'tool') out.push({ role: 'tool', id: String(m.id || ''), name: String(m.name || ''), content: cutResult(m.content) });
    });
    while (out.length && out[0].role !== 'user') out.shift();
    return out;
  }
  function toolsText(tools, lang) {
    const head = lang === 'en'
      ? 'Tools (to use one, write ONE line exactly like this and nothing else, then wait for its result):\n<tool>{"name":"…","args":{…}}</tool>'
      : 'الأدوات (لتستعمل أداة اكتب سطراً واحداً بهذا الشكل بالضبط ولا شيء غيره، ثمّ انتظر نتيجتها):\n<tool>{"name":"…","args":{…}}</tool>';
    return head + '\n' + tools.map(t => '- ' + t.name + ': ' + t.description + ' args: ' + JSON.stringify((t.parameters && t.parameters.properties) || {})).join('\n');
  }
  function parsePromptCalls(text) {
    const calls = [];
    const clean = String(text || '').replace(/<tool>([\s\S]*?)<\/tool>/g, (_m, body) => {
      try { const j = JSON.parse(body.trim()); if (j && typeof j.name === 'string') calls.push({ id: 'p' + Date.now().toString(36) + calls.length, name: j.name, args: j.args && typeof j.args === 'object' ? j.args : {} }); } catch (e) { /* not a call */ }
      return '';
    }).trim();
    return { text: clean, calls };
  }
  const parseArgs = (a) => { if (a && typeof a === 'object') return a; try { const j = JSON.parse(a || '{}'); return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; } };
  function compatMessages(conv, prompt) {
    return conv.map(m => {
      if (m.role === 'user') return { role: 'user', content: m.content };
      if (m.role === 'assistant') {
        if (prompt) return { role: 'assistant', content: (m.content ? m.content + '\n' : '') + m.calls.map(c => '<tool>' + JSON.stringify({ name: c.name, args: c.args }) + '</tool>').join('\n') };
        const o = { role: 'assistant', content: m.content || '' };
        // Gemini 3 signs each call (extra_content.google.thought_signature) and refuses the next step without it
        if (m.calls.length) o.tool_calls = m.calls.map(c => Object.assign({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }, c.extra ? { extra_content: c.extra } : {}));
        return o;
      }
      return prompt ? { role: 'user', content: '<result name="' + m.name + '">' + m.content + '</result>' } : { role: 'tool', tool_call_id: m.id, content: m.content };
    });
  }
  function anthropicMessages(conv) {
    const out = [];
    conv.forEach(m => {
      if (m.role === 'user') out.push({ role: 'user', content: m.content });
      else if (m.role === 'assistant') out.push({ role: 'assistant', content: (m.content ? [{ type: 'text', text: m.content }] : []).concat(m.calls.map(c => ({ type: 'tool_use', id: c.id, name: c.name, input: c.args }))) });
      else {
        const block = { type: 'tool_result', tool_use_id: m.id, content: m.content }, last = out[out.length - 1];
        if (last && last.role === 'user' && Array.isArray(last.content) && last.content.every(b => b.type === 'tool_result')) last.content.push(block);
        else out.push({ role: 'user', content: [block] });
      }
    });
    return out;
  }
  const waitOf = (res, j) => {
    let s = null;
    try { const h = res && res.headers && res.headers.get && res.headers.get('retry-after'); if (h && /^\d+(\.\d+)?$/.test(h)) s = Math.ceil(+h); } catch (e) { /* no header */ }
    if (s == null) { const m = String(j && j.error && j.error.message || '').match(/try again in\s+(?:(\d+)m)?(\d+(?:\.\d+)?)s/i); if (m) s = Math.ceil((+m[1] || 0) * 60 + (+m[2])); }
    if (s == null) { const m = JSON.stringify(j || '').match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/); if (m) s = Math.ceil(+m[1]); }   // Gemini
    return s;
  };
  const limitFail = (c, wait) => ({ ok: false, code: 'rate', wait: wait || null, error: redact(wait ? AI_ERRORS.limitWait + ' ' + humanWait(wait) + '.' : AI_ERRORS.limit, c.key) });
  /* A free service's minute (Groq: x-ratelimit-*-tokens): what is left and when it fills again, from its last answer.
   * A request that would not fit goes to the next service instead of failing there (1.7.131). */
  const CAP = {};
  const secsOf = (v) => { const m = String(v || '').match(/^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?$/); return m && (m[1] || m[2] || m[3]) ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : (/^\d+(\.\d+)?$/.test(String(v)) ? +v : null); };
  function noteCap(p, res) {
    try {
      const h = (k) => res && res.headers && res.headers.get ? res.headers.get(k) : null;
      const left = h('x-ratelimit-remaining-tokens'), lim = h('x-ratelimit-limit-tokens'), reset = secsOf(h('x-ratelimit-reset-tokens'));
      if (left != null && /^\d+$/.test(String(left))) CAP[p] = { left: +left, limit: lim != null && /^\d+$/.test(String(lim)) ? +lim : null, until: Date.now() + (reset != null ? reset : 60) * 1000 };
    } catch (e) { /* no headers */ }
  }
  /** Tokens a request will count against the minute: its text (≈ 4 bytes a token) and the answer room asked for. */
  const tokensOf = (raw, maxTokens) => Math.ceil(Buffer.byteLength(raw, 'utf8') / 4) + (+maxTokens || 0);
  const TOOLS_REFUSED = /tool|function/i;

  async function compatStep(c, o) {
    const doFetch = fetchImpl || fetch;
    const prompt = o.prompt;
    const stream = !!o.onDelta && PROVIDERS[c.provider].stream && !prompt;
    const body = { model: c.model, max_tokens: o.maxTokens, temperature: 0.3,
      messages: [{ role: 'system', content: o.system + (prompt && o.tools.length ? '\n\n' + toolsText(o.tools, o.lang) : '') }].concat(compatMessages(o.conv, prompt)) };
    if (!prompt && o.tools.length) { body.tools = o.tools.map(t => ({ type: 'function', function: t })); body.tool_choice = 'auto'; }
    if (/gpt-oss/.test(c.model)) body.reasoning_effort = c.reasoning || 'low';
    else if (c.provider === 'gemini' && !o.deep) body.reasoning_effort = 'low';   // a short answer: about twice as fast   // fewer hidden tokens on the free limits (ai-config.json may say otherwise)
    if (stream) body.stream = true;
    const raw = JSON.stringify(body);
    // the service's minute would not take it (and another service is behind it): the next one answers, nothing is sent
    const cp = CAP[c.provider], need = tokensOf(raw, body.max_tokens);
    if (o.canSkip && cp && ((cp.limit && need > cp.limit) || (Date.now() < cp.until && need > cp.left)))
      return { ok: false, code: 'rate', skipped: true, wait: cp.limit && need > cp.limit ? null : Math.max(1, Math.ceil((cp.until - Date.now()) / 1000)), error: AI_ERRORS.tooBig };
    const ctl = new AbortController();
    let timedOut = false, tm = null;
    const arm = () => { clearTimeout(tm); tm = setTimeout(() => { timedOut = true; ctl.abort(); }, TIMEOUT); };
    arm();
    try {
      let res;
      try {
        res = await doFetch(c.baseURL + '/chat/completions', { method: 'POST', signal: ctl.signal,
          headers: Object.assign({ 'Content-Type': 'application/json' }, c.key ? { Authorization: 'Bearer ' + c.key } : {}), body: raw });
      } catch (e) { return fail(timedOut ? 'timeout' : 'network', c); }
      if (!res.ok) {
        let j = null; try { j = errBody(await res.json()); } catch (e) { j = null; }
        const msg = String(j && j.error && (j.error.message || j.error.code) || '');
        if (isCredit(res.status, j, msg)) return fail('credit', c);
        if (res.status === 429) return limitFail(c, waitOf(res, j));
        // one request bigger than the free limit a minute (Groq 413, TPM): a limit too, so the other service can take it
        if (res.status === 413 && /tokens per minute|TPM|rate_limit/i.test(msg + ' ' + (j && j.error && (j.error.code || j.error.type) || ''))) return { ok: false, code: 'rate', wait: null, error: AI_ERRORS.tooBig };
        if (res.status === 408) return fail('timeout', c);
        // the model wrote a broken call (Groq: tool_use_failed), or the service/model takes no tools: the same step by prompt
        if (!prompt && body.tools && [400, 404, 422, 501].indexOf(res.status) >= 0 && TOOLS_REFUSED.test(msg + ' ' + (j && j.error && j.error.code || ''))) {
          return { ok: false, code: 'tools', broken: /tool_use_failed|failed to call|parse/i.test(msg + ' ' + (j && j.error && j.error.code || '')) };
        }
        return httpFail(res.status, j, c);
      }
      noteCap(c.provider, res);
      let text = '', calls = [], mdl = null, finish = null, usage = null;
      if (stream && res.body && res.body.getReader) {
        const rd = res.body.getReader(), dec = new TextDecoder(), parts = [];
        let buf = '';
        try {
          for (;;) {
            const { done, value } = await rd.read(); if (done) break;
            arm();
            buf += dec.decode(value, { stream: true });
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
              const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
              if (!line.startsWith('data:')) continue;
              const data = line.slice(5).trim(); if (data === '[DONE]') continue;
              let j; try { j = JSON.parse(data); } catch (e) { continue; }
              const ch = j.choices && j.choices[0], d = ch && ch.delta;
              if (j.model) mdl = j.model;
              if (j.usage || (j.x_groq && j.x_groq.usage)) usage = j.usage || j.x_groq.usage;
              if (ch && ch.finish_reason) finish = ch.finish_reason;
              if (d && d.content) { text += d.content; try { o.onDelta(d.content); } catch (x) { /* the page left */ } }
              (d && d.tool_calls || []).forEach(tc => {
                const k = tc.index != null ? tc.index : parts.length;
                const p = parts[k] || (parts[k] = { id: '', name: '', args: '' });
                if (tc.id) p.id = tc.id;
                if (tc.extra_content) p.extra = tc.extra_content;
                if (tc.function && tc.function.name) p.name += tc.function.name;
                if (tc.function && tc.function.arguments) p.args += tc.function.arguments;
              });
            }
          }
        } catch (e) { return fail(timedOut ? 'timeout' : 'network', c); }
        calls = parts.filter(Boolean).map((p, i) => Object.assign({ id: p.id || 'c' + i, name: p.name, args: parseArgs(p.args) }, p.extra ? { extra: p.extra } : {}));
      } else {
        let j = null; try { j = await res.json(); } catch (e) { j = null; }
        const ch = j && j.choices && j.choices[0], m = ch && ch.message || {};
        mdl = j && j.model; finish = ch && ch.finish_reason; usage = j && j.usage || null;
        text = String(m.content || '');
        calls = (m.tool_calls || []).map((tc, i) => Object.assign({ id: tc.id || 'c' + i, name: tc.function && tc.function.name, args: parseArgs(tc.function && tc.function.arguments) }, tc.extra_content ? { extra: tc.extra_content } : {})).filter(x => x.name);
      }
      if (prompt) { const pc = parsePromptCalls(text); text = pc.text; calls = pc.calls; }
      text = text.trim();
      if (!text && !calls.length) return fail('empty', c);
      return { ok: true, text, calls, model: mdl || c.model, truncated: finish === 'length', sent: raw.length, mode: prompt ? 'prompt' : 'native',
        tokens: usage ? { prompt: usage.prompt_tokens || 0, answer: usage.completion_tokens || 0 } : null };
    } finally { clearTimeout(tm); }
  }
  async function anthropicStep(c, o) {
    const base = { model: c.model, max_tokens: o.maxTokens, system: o.system, messages: anthropicMessages(o.conv) };
    if (o.tools.length) base.tools = o.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters }));
    try {
      const res = await anthropicClient(c.key, o.retries).messages.create(base);
      if (res.stop_reason === 'refusal') return fail('refusal', c);
      const blocks = res.content || [];
      const text = blocks.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
      const calls = blocks.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, name: b.name, args: b.input || {} }));
      if (!text && !calls.length) return fail('empty', c);
      return { ok: true, text, calls, model: res.model || c.model, truncated: res.stop_reason === 'max_tokens', sent: JSON.stringify(base).length, mode: 'native',
        tokens: res.usage ? { prompt: res.usage.input_tokens || 0, answer: res.usage.output_tokens || 0 } : null };
    } catch (e) {
      const A = Anthropic || {};
      if (A.RateLimitError && e instanceof A.RateLimitError) return limitFail(c, null);
      return anthropicFail(e, c);
    }
  }
  const PASSING = (r) => !r.ok && (r.code === 'network' || r.code === 'timeout' || r.code === 'server' || r.code === 'empty');
  async function stepOn(c, o) {
    let r = await stepOnce(c, o);
    if (PASSING(r)) r = await stepOnce(c, o);
    return r;
  }
  async function stepOnce(c, o) {
    if (PROVIDERS[c.provider].adapter === 'anthropic') return anthropicStep(c, o);
    const pk = c.provider + '|' + c.model;
    if (PROMPT_MODE.has(pk) || !o.tools.length) return compatStep(c, Object.assign({}, o, { prompt: PROMPT_MODE.has(pk) }));
    let r = await compatStep(c, Object.assign({}, o, { prompt: false }));
    if (r.code === 'tools' && r.broken) r = await compatStep(c, Object.assign({}, o, { prompt: false }));   // a broken call: once more
    if (r.code === 'tools') {
      if (!r.broken) PROMPT_MODE.add(pk);                                                             // takes no tools: remembered
      r = await compatStep(c, Object.assign({}, o, { prompt: true }));
    }
    return r;
  }
  /** رشيد's system for the tool loop: who he is and the rules, then the compact summary of the app (no sales in it). */
  function stepSystem(lang, context) {
    const ctx = typeof context === 'string' ? context : JSON.stringify(context || {});
    return rasheedToolSystem(lang) + '\n\n' + (lang === 'en' ? 'App summary (JSON):\n' : 'ملخّص التطبيق (JSON):\n') + ctx.slice(0, 6000);
  }
  /** One step of the conversation: {messages (neutral), tools, context (the compact summary), lang} → {ok, text, calls, …}.
   *  A free limit hit: the other connected service takes the step (unless the owner turned that off), else a clear message. */
  async function step(o, opts) {
    o = o || {};
    const c = current();
    if (!c.enabled) return { ok: false, error: 'off' };
    const conv = cleanConv(o.messages);
    if (!conv.length) return { ok: false, error: 'اكتب سؤالاً' };
    const lang = o.lang === 'en' ? 'en' : 'ar';
    // a general question (o.deep) gets room for a deep answer; a business one stays short
    const room = (p) => o.deep ? Math.max(2500, trait(p, 'chatTokens')) : Math.min(1500, trait(p, 'chatTokens'));
    const base = { conv, tools: cleanTools(o.tools), lang, system: stepSystem(lang, o.context), onDelta: opts && opts.onDelta, deep: !!o.deep,
      maxTokens: room(c.provider) };
    // a quick message (small talk, a question about the app) goes to the fastest service first: measured when every
    // connected service has been measured, else by its usual speed (Groq ~1 s, Gemini thinks for several)
    const cc = o.quick && c.fallback !== false && c.chain.length > 1 ? Object.assign({}, c, { chain: fastFirst(c.chain) }) : c;
    if (cc !== c && cc.chain[0] !== c.provider) Object.assign(cc, svc(c.cfg, cc.chain[0]));
    const r = await runChain(cc, (cp, canSkip) => stepOn(cp, Object.assign({}, base, { maxTokens: room(cp.provider), canSkip })));
    if (r.ok && r.fellBack && cc !== c && r.fellBack !== c.provider) delete r.fellBack;   // the fast one first is not a fallback
    return r;
  }
  /* how long each service takes to answer (ms, a running average of its last answers, this session) */
  const LAT = {}, USUAL_LAT = { groq: 1500, github: 3000, openai: 3000, anthropic: 4000, openrouter: 6000, gemini: 6000, ollama: 8000, custom: 8000 };
  function fastFirst(chain) {
    const all = chain.every(p => LAT[p] > 0), est = (p) => all ? LAT[p] : (USUAL_LAT[p] || 8000);
    return chain.slice().sort((a, b) => est(a) - est(b));
  }

  /* The chain (1.7.131): every connected service in the owner's order. One at its limit or failing: the next one answers.
   * One at its limit rests until its wait is over (not asked again before); a paid one with no credit, or a refused key,
   * rests a while. A model the service no longer has is replaced once by one from its own list. All of them failing at
   * their limits: one line with the shortest wait, in human time. The fallback switched off: the main service only. */
  /* A free limit is often per model (Gemini: 20 requests a day each on the free tier; Groq: tokens a minute each): a model
   * at its limit rests (REST[p|model]) and the same service answers on its next best model from its own list (ALT, read
   * once and kept ten minutes) before the next service is asked. The whole service rests on no credit or a refused key. */
  const REST = {}, ALT = {};
  const resting = (k) => REST[k] && REST[k] > Date.now() ? Math.ceil((REST[k] - Date.now()) / 1000) : 0;
  async function altsOf(p, but) {
    if (!ALT[p] || Date.now() - ALT[p].at > 600000) {
      const m = await models({ provider: p }).catch(() => null);
      ALT[p] = { at: Date.now(), list: m && m.ok ? rankModels(p, m.models) : [] };
    }
    return ALT[p].list.filter(x => but.indexOf(x) < 0 && !resting(p + '|' + x));
  }
  async function runChain(c, attempt) {
    const chain = c.fallback === false || !c.chain.length ? [c.provider] : c.chain, fails = [];
    for (let i = 0; i < chain.length; i++) {
      const p = chain[i], more = i < chain.length - 1;
      if (resting(p)) { fails.push({ p, code: 'rate', wait: resting(p) }); continue; }
      let cp = p === c.provider ? c : svc(c.cfg, p), r = null, tried = [], waits = [];
      // the saved model resting: its next best model, without asking the resting one
      if (resting(p + '|' + cp.model)) { tried.push(cp.model); waits.push(resting(p + '|' + cp.model)); const a = await altsOf(p, tried); if (!a.length) { fails.push({ p, code: 'rate', wait: Math.min.apply(null, waits) }); continue; } cp = Object.assign({}, cp, { model: a[0] }); }
      for (let k = 0; k < 3; k++) {
        tried.push(cp.model);
        const t0 = Date.now();
        r = await attempt(cp, more);
        if (r.ok) LAT[p] = LAT[p] ? Math.round(LAT[p] * 0.7 + (Date.now() - t0) * 0.3) : Date.now() - t0;
        if (!r.ok && r.code === 'model' && k === 0) {
          const m = await models({ provider: p, force: true }).catch(() => null);
          if (m && m.ok && m.saved) { cp = Object.assign({}, cp, { model: m.saved }); tried.push(m.saved); r = await attempt(cp, more); }
        }
        if (r.ok || r.code !== 'rate') break;
        if (!r.skipped) REST[p + '|' + cp.model] = Date.now() + (r.wait ? r.wait : 60) * 1000;
        if (r.wait) waits.push(r.wait);
        const a = await altsOf(p, tried); if (!a.length) break;
        cp = Object.assign({}, cp, { model: a[0] });
      }
      if (r.ok) return Object.assign(r, { provider: p }, i > 0 ? { fellBack: chain[0] } : {});
      if (r.code === 'credit' || r.code === 'auth') REST[p] = Date.now() + (r.code === 'credit' ? 30 : 10) * 60000;
      if (r.code === 'rate' && waits.length) r = Object.assign({}, r, { wait: Math.min.apply(null, waits) });
      fails.push({ p, code: r.code, wait: r.wait || null, r });
    }
    const lim = fails.filter(f => f.code === 'rate');
    if (lim.length) {
      const ws = lim.map(f => f.wait).filter(w => w > 0), w = ws.length ? Math.min.apply(null, ws) : null;
      const own = lim.filter(f => f.r && f.r.error)[0];   // no wait known: the service's own words (e.g. the question too big)
      return { ok: false, code: 'rate', wait: w, tried: fails.map(f => f.p + ':' + f.code), error: w ? AI_ERRORS.allBusy + ' ' + humanWait(w) + '.' : own ? own.r.error : AI_ERRORS.limit };
    }
    const first = fails.filter(f => f.r)[0];
    return Object.assign({}, first ? first.r : { ok: false, code: 'empty', error: AI_ERRORS.empty }, { tried: fails.map(f => f.p + ':' + f.code) });
  }

  /* ---------- قراءة ملفّ إحصائيات (1.7.214): صورة أو PDF → الأرقام التي فيه، ومن أين قُرئ كلٌّ منها ----------
   * Sent only when the owner presses اقرأ الملف, to the connected services that see images (in his order); nothing of the
   * shop goes with it, only the file and the list of figures wanted. The page shows what came back for review: nothing
   * enters a campaign before he approves it. groq: its chat model is blind, its vision model is asked instead. */
  /* pick: a service whose chosen chat model may not see: a model that does, from the service's own list (kept ten minutes).
   * OpenRouter: free ones only, so reading never spends credit. */
  const VISION = { gemini: { pdf: true }, anthropic: { pdf: true }, openai: {}, github: { pick: /gpt-4o|gpt-4\.1|llama-4|vision/i },
    openrouter: { pick: /^(?=.*:free$).*(vision|-vl\b|-vl-|gemma-3|llama-4|gemini|mistral-small-3|kimi-vl)/i }, groq: { pick: /llama-4|scout|maverick|vision/i } };
  const VPICK = {};
  async function visionModel(cp) {
    const v = VISION[cp.provider]; if (!v.pick || v.pick.test(cp.model)) return cp;
    if (!VPICK[cp.provider] || Date.now() - VPICK[cp.provider].at > 600000) {
      const m = await models({ provider: cp.provider }).catch(() => null);
      VPICK[cp.provider] = { at: Date.now(), id: m && m.ok ? (m.models.filter(x => v.pick.test(x))[0] || null) : null };
    }
    return VPICK[cp.provider].id ? Object.assign({}, cp, { model: VPICK[cp.provider].id }) : null;
  }
  // since 1.7.219 a paid campaign's report too: its money figures, results, and the campaign's name and dates when shown
  const READ_FIELDS = ['views', 'reach', 'impressions', 'likes', 'comments', 'shares', 'saves', 'engagement', 'clicks', 'spend', 'budget', 'conversions', 'sales', 'customers'];
  const READ_SYSTEM = 'You read screenshots and reports of social media post/ad statistics and ad-campaign reports (Instagram, TikTok, Snapchat, YouTube, X, Facebook, Meta Ads, Google Ads) in Arabic or English. ' +
    'Return ONLY one JSON object, no prose: {"values":{"<field>":<number>,…},"where":{"<field>":"<the label as written in the file, and the page for a PDF>"},"campaign":{"name":"","platform":"","from":"YYYY-MM-DD","to":"YYYY-MM-DD"},"note":"<one short line, or empty>"}. ' +
    'Fields: views (plays/views/مشاهدات), reach (accounts reached/الوصول), impressions (مرات الظهور), likes (إعجابات), comments (تعليقات), shares (مشاركات/sends), saves (حفظ), engagement (total interactions/التفاعل), clicks (link clicks/swipe ups/النقرات), ' +
    'spend (amount spent/cost/الإنفاق/التكلفة), budget (الميزانية), conversions (results/purchases/orders/التحويلات), sales (purchase or conversion value/revenue/المبيعات), customers (new customers/عملاء جدد). ' +
    'Never put a rate or a cost per something (CPC, CPM, CTR, cost per result) in a field. In "campaign" give only what the file states, else leave it empty. ' +
    'Write numbers in full (12.3K = 12300, 1.2M = 1200000, Arabic digits as Latin). Leave out any field that is not clearly shown; never guess or compute one.';
  function readParse(text) {
    const s = String(text || ''), i = s.indexOf('{'), j = s.lastIndexOf('}');
    if (i < 0 || j <= i) return null;
    let o; try { o = JSON.parse(s.slice(i, j + 1)); } catch (e) { return null; }
    const v = o && o.values && typeof o.values === 'object' ? o.values : {}, w = o && o.where && typeof o.where === 'object' ? o.where : {}, out = [];
    READ_FIELDS.forEach((f) => { const n = typeof v[f] === 'number' ? v[f] : +String(v[f] == null ? '' : v[f]).replace(/[,\s]/g, '');
      if (v[f] != null && v[f] !== '' && isFinite(n) && n >= 0) out.push({ f, v: Math.round(n * 100) / 100, where: String(w[f] || '').slice(0, 120) }); });
    const cg = o && o.campaign && typeof o.campaign === 'object' ? o.campaign : {}, day = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x || '')) ? String(x) : '';
    const campaign = { name: String(cg.name || '').slice(0, 160), platform: String(cg.platform || '').slice(0, 60), from: day(cg.from), to: day(cg.to) };
    return { vals: out, campaign, note: String(o && o.note || '').slice(0, 200) };
  }
  async function geminiNative(c, mime, data, prompt) {
    const doFetch = fetchImpl || fetch, ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), TIMEOUT);
    try {
      let res;
      try {
        res = await doFetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(c.model) + ':generateContent', { method: 'POST', signal: ctl.signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': c.key || '' },
          body: JSON.stringify({ system_instruction: { parts: [{ text: READ_SYSTEM }] }, contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: mime, data } }] }], generationConfig: { temperature: 0 } }) });
      } catch (e) { return fail(ctl.signal.aborted ? 'timeout' : 'network', c); }
      let j = null; try { j = await res.json(); } catch (e) { j = null; }
      if (!res.ok) return httpFail(res.status, j, c);
      const parts = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts || [];
      const text = parts.map(p => p.text || '').join('').trim();
      return text ? { ok: true, text, model: c.model } : fail('empty', c);
    } finally { clearTimeout(tm); }
  }
  async function read(o) {
    o = o || {};
    const c = current();
    if (!c.enabled) return { ok: false, error: 'off' };
    const mime = String(o.mime || ''), data = String(o.data || ''), pdf = mime === 'application/pdf';
    if (!/^image\/(png|jpeg|webp|gif)$/.test(mime) && !pdf) return { ok: false, code: 'bad', error: 'نوع الملفّ لا يُقرأ' };
    if (!data || data.length > 20000000 || !/^[A-Za-z0-9+/=]+$/.test(data)) return { ok: false, code: 'bad', error: 'الملفّ أكبر من المسموح أو تالف' };
    const base = c.fallback === false || !c.chain.length ? [c.provider] : c.chain;
    const chain = base.filter(p => VISION[p] && (!pdf || VISION[p].pdf));
    if (!chain.length) return { ok: false, code: 'vision', error: pdf ? 'لا خدمة مربوطة تقرأ PDF، اربط Gemini من الإعدادات' : 'لا خدمة مربوطة تقرأ الصور، اربط Gemini من الإعدادات' };
    const prompt = (o.lang === 'en' ? 'Read the statistics in this file.' : 'اقرأ أرقام الإحصائيات في هذا الملف.') + ' Return the JSON only.';
    const cc = Object.assign(svc(c.cfg, chain[0]), { chain, fallback: c.fallback, cfg: c.cfg });
    const r = await runChain(cc, async (cp0) => {
      const cp = await visionModel(cp0);
      if (!cp) return Object.assign(fail('model', cp0), { code: 'vision', error: 'لا نموذج يقرأ الصور لدى ' + PROVIDERS[cp0.provider].label });
      let x;
      if (PROVIDERS[cp.provider].adapter === 'anthropic')
        x = await call(cp, { system: READ_SYSTEM, maxTokens: 1500, messages: [{ role: 'user', content: [{ type: pdf ? 'document' : 'image', source: { type: 'base64', media_type: mime, data } }, { type: 'text', text: prompt }] }] });
      else {
        x = await call(cp, { system: READ_SYSTEM, maxTokens: 1500, temperature: 0, timeoutMs: 45000, messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + data } }] }] });
        // a PDF the OpenAI layer of Gemini does not take: Gemini's own address, which reads it
        // (not through the web's relay, which speaks to the OpenAI layer only: the page says so with native:false)
        if (!x.ok && pdf && cp.provider === 'gemini' && x.code === 'bad' && o.native !== false) x = await geminiNative(cp, mime, data, prompt);
      }
      // a model that cannot read is not a missing model: the owner's saved chat model is never changed for a reading
      if (!x.ok && (x.code === 'model' || (cp !== cp0 && x.code === 'bad'))) x = Object.assign({}, x, { code: 'vision' });
      return x.ok ? Object.assign(x, { model: cp.model }) : x;
    });
    if (!r.ok) return r;
    const p = readParse(r.text);
    if (!p) return { ok: false, code: 'empty', error: 'لم تُفهم إجابة الخدمة، جرّب مرّة أخرى', provider: r.provider };
    return { ok: true, vals: p.vals, campaign: p.campaign, note: p.note, provider: r.provider, label: PROVIDERS[r.provider].label, model: r.model };
  }

  return { state, setKey, setConfig, setOrder, models, addSite, removeSite, ask, chat, step, test, read, MODEL: model || MODEL, SYSTEM, _cfgFile: cfgFile };
}

module.exports = { makeAi, MODEL, SYSTEM, PROVIDERS, DEFAULT_ORDER, AI_ERRORS, redact, humanWait, rasheedSystem, rasheedToolSystem };
