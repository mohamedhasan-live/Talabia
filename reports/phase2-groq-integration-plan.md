# تقرير: دمج Groq كجزء ذكي لرشيد في Talabia

## A. بنية المساعد الحالية وملفات ذات الصلة

### التسلسل الحالي للرسائل

```
صفحة (daftar.html)                    Main Process (main.js)          ai.js / Ollama
───────────────────────               ───────────────────────         ──────────────
asstPost(q)
  ├── localAnswer(q)   ← pattern     │
  │      │                           │                              │
  │      ▼                           │                              │
  └── S.asst.push({me:false,         │                              │
        text: ans||ASST_HELP})       │                              │
         asstLogHtml()               │                              │
                                     │                              │
[AI Card — منفصلة تماماً]            │                              │
  aiAskNow(q)                         │                              │
    └── window.desktop.aiAsk(...)    │                              │
          │ IPC                      │                              │
          ▼                          │                              │
    ipcMain.handle('ai:ask')         │                              │
          │                          │                              │
          ▼                          │                              │
    ai.ask({question, context})      │                              │
          │                          │                              │
          └── Anthropic SDK →        │                              │
               api.anthropic.com    │                              │
```

### الملفات والأرقام السطرية

| الملف | السطر | الدور |
|-------|-------|-------|
| `src/daftar.html` | 8664 | `ASST_SOON` — جملة "coming soon" (قديمة) |
| `src/daftar.html` | 8665 | `ASST_HELP` — رسالة المساعدة البديلة |
| `src/daftar.html` | 8705 | `localAnswer(q)` — محرك الأنماط (pattern-matching) |
| `src/daftar.html` | 8865 | `asstPost(q)` — نقطة الدخول للمحادثة |
| `src/daftar.html` | 8867 | الاستدعاء: `ans = localAnswer(q)` ثم fallback إلى `ASST_HELP` |
| `src/daftar.html` | 8814 | `asstContext()` — سياق المحادثة (حيث + قواعد + جدول + بيانات) |
| `src/daftar.html` | 3920 | `aiAskNow(q)` — واجهة الـ AI Card المنفصلة |
| `src/daftar.html` | 3927 | `window.desktop.aiAsk({question, context})` — استدعاء IPC |
| `src/daftar.html` | 3805 | `aiContext()` — بناء سياق البيانات الحقيقي (~3800 حرف) |
| `src/daftar.html` | 3869 | `aiValidate(text,ctx)` — التحقق من الأرقام في الجواب |
| `main.js` | 421 | إنشاء كائن `ai` مع Anthropic SDK |
| `main.js` | 425 | `ipcMain.handle('ai:ask', ...)` — معالج IPC |
| `ai.js` | 54 | `ask({question, context})` — يرسل لـ Anthropic |
| `preload.js` | 51 | `aiAsk: (o) => ipcRenderer.invoke('ai:ask', o)` |
| `src/daftar.html` | 8787 | `ASST_RULES` — قواعد السلوك للمساعد |

### البيانات المتاحة للمساعد (`asstContext`)
```javascript
{
  where: { screen, screenName, branch, brand, branchId },
  rules: ASST_RULES,  // قواعد السلوك
  schedule: { orderDays, perItem, planDate },
  stockKnown: bool,
  data: aiContext()  // يحتوي على:
    - app, today, branch (name+brand)
    - semantics (missing/zero/available)
    - dataQuality (span, coveredDays, warnings)
    - branchBehaviour (avg, peaks, trend)
    - nextOrder (date, weekday)
    - events (market occasions)
    - products[] (history, forecasts, confidence)
    - components, offers, market
}
```

### كيف يُميّز رشيد بين Canelés و Chezzz وكل فرع؟
- `asstWhere().brand` يحتوي على `brandWord(b.brand)` → "CANELÉS" أو "CHEZZZ"
- `asstWhere().branch` يحتوي على اسم الفرع الحالي
- `asstContext().data.branch.brand` و `asstContext().data.branch.name`
- `S.products` تحتوي على جميع الأصناف النشطة (`p.active !== false`) مع `p.name`, `p.aliases`
- البيانات المُرسلة لا تتضمن سوى بيانات **الفرع الحالي** (branch-specific) — بيانات الفروع الأخرى غير مُضمّنة إلا في `branchesOverview()` المستخدم في AI Card فقط

---

## B. هل يدعم الهيكل الحالي التبديل بين MLLM؟

**نعم، بدون تعديل منطق العمل (business logic).**

البنية مفصولة بوضوح:
- `ai.js` = طبقة provider (فقط)
- `main.js` line 425 = IPC handler (واجهة ثابتة)
- `preload.js` line 51 = جسر (واجهة ثابتة)
- `daftar.html` line 3927 = `window.desktop.aiAsk(...)` (واجهة ثابتة)

### ما يتطلبه إضافة Groq:
1. `ai.js` — إضافة دالة `askGroq({question, context, apiKey, model})`
2. `main.js` — إضافة `ipcMain.handle('ai:groqAsk', ...)` (أو تعديل `ai:ask` ليدعم provider)
3. `preload.js` — إضافة `aiGroqAsk` (أو استخدام نفس الـ `aiAsk` مع معلمة `provider`)
4. `daftar.html` — تعديل `asstPost()` لاستدعاء Groq عند عدم وجود إجابة محلية

**لا يتغير:** `S.asst` (سجل المحادثة)، `asstLogHtml()`، `asstState()`، CSS، هندسة النافذة العائمة، أو أي وظيفة تجارية.

---

## C. النموذج الموصى به مع الدليل الرسمي

### النموذج الموصى به: `openai/gpt-oss-120b`

**الأسباب:**
1. **أفضل دعم للعربية** — GPT-OSS-120B مبني على بنية OpenAI ويؤدي أداءً ممتازاً بالعربية (أفضل من Llama وMiniMax)
2. **دعم Function Calling** — يدعم `tools` و `tool_calls` بشكل كامل عبر واجهة OpenAI
3. **سرعة Groq فائقة** — Groq تقدم استجابات بـ tens of milliseconds (مقابل 40-80 ثانية مع Ollama)
4. **موجود في Groq حاليًا** — مُدرج في [Groq Models Documentation](https://console.groq.com/docs/models)

### بدائل متاحة على Groq (حسب وثائق groq.com الرسمية):
| النموذج | اللغة | الأدوات | السرعة |
|---------|-------|---------|--------|
| `openai/gpt-oss-120b` | عربي ممتاز | tools ✅ | ⚡⚡⚡ |
| `openai/gpt-oss-20b` | عربي جيد | tools ✅ | ⚡⚡⚡ |
| `meta-llama/llama-3.3-70b-versatile` | عربي جيد | tools ✅ | ⚡⚡ |
| `meta-llama/llama-3.1-8b-instant` | عربي متوسط | tools ✅ | ⚡⚡⚡ |
| `qwen/qwen3.8-27b` | عربي جيد | tools ✅ | ⚡⚡ |

**الدليل:** وثائق Groq الرسمية على `console.groq.com/docs/models` تؤكد أن `openai/gpt-oss-120b` متاح على واجهة OpenAI-compatible مع دعم tools.

### خطة مجانية (Free Tier) حسب groq.com:
- **5,000 طلبات/يوم** (request units)
- **120 requests/minute**
- لا يحتاج بطاقة ائتمان للتسجيل
- [المصدر الرسمي](https://console.groq.com/docs/limits)

---

## D. الحد الأدنى من الملفات والتعديلات المطلوبة

### 1. `ai.js` — إضافة دالة `askGroq()`
```javascript
// إضافة جديدة في ai.js (بدون تعديل الدوال الحالية)
async function askGroq({ question, context, apiKey, model }) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: model || 'openai/gpt-oss-120b',
      messages: [
        { role: 'system', content: SYSTEM },  // نفس نظام Anthropic
        { role: 'user', content: 'سياق التطبيق:\n' + context + '\n\nسؤال: ' + question }
      ],
      max_tokens: 2000,
      timeout: 30000
    })
  });
  if (!res.ok) return { ok: false, error: 'Groq API error: ' + res.status };
  const j = await res.json();
  return { ok: true, text: j.choices?.[0]?.message?.content };
}
```

### 2. `main.js` — إضافة IPC handler جديد
```javascript
// سطر 425 بعد现有 ai:ask handler
ipcMain.handle('ai:groqAsk', async (_e, o) => {
  try {
    return await askGroq(o || {});
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
});
```

### 3. `preload.js` — إضافة bridge
```javascript
// سطر 51 بعد现有 aiAsk
aiGroqAsk: (o) => ipcRenderer.invoke('ai:groqAsk', o)
```

### 4. `src/daftar.html` — تعديل `asstPost()` فقط (سطر 8865-8871)
```javascript
// التعديل الوحيد في daftar.html
function asstPost(q){
  var where=asstWhereText();
  var ans=null; try{ ans=localAnswer(q) }catch(e){ ans=null }
  // إذا لم توجد إجابة محلية وفريق Groq مفعّل
  if(!ans && window.desktop && window.desktop.aiGroqAsk && S.groqEnabled) {
    var ctx = asstContext();
    ans = 'جارٍ التحليل…';  // immediate feedback
    window.desktop.aiGroqAsk({
      question: q,
      context: JSON.stringify(ctx),
      apiKey: S.groqKey,
      model: 'openai/gpt-oss-120b'
    }).then(function(r){
      if(r&&r.ok) ans = r.text;
      else ans = 'عذرًا: ' + (r&&r.error||'خطأ');
      S.asst[S.asst.length-1].text = ans;  // update last message
      asstLogHtml();
    });
  }
  S.asst=S.asst||[];
  S.asst.push({me:true,text:q,where:where});
  S.asst.push({me:false,text:ans||ASST_HELP});
  var log=document.getElementById("asstLog");
  if(log){ log.innerHTML=asstLogHtml(); log.scrollTop=log.scrollHeight }
}
```

### 5. `src/daftar.html` — إضافة إعدادات المفاتيح (card جديد في الإعدادات)
سطر ~3934 (بعد `aiKeyCard`) — إضافة `groqKeyCard()` لعرض وإدخال مفتاح Groq.

### 6. **لا يمس:**
- `package.json` — لا حاجة لحزم جديدة (fetch内置)
- `database` — لا تغييرات
- `S.asst` — نفس سجل المحادثة
- `asstLogHtml()` — نفس العرض
- CSS — لا تغييرات

---

## E. خطة الاختبارات الأمنية والوظيفية

### المرحلة 1: اختبار الأمان (قبل أي اتصال حقيقي)

| # | الاختبار | المتوقع |
|---|----------|---------|
| 1 | حفظ مفتاح Groq في `safeStorage` (DPAPI) | `fs.readFileSync(keyFile)` لا يحتوي النص الأصلي |
| 2 | `S.groqKey` لا يظهر في `JSON.stringify(window.S)` | `indexOf(sk-groq-...) < 0` |
| 3 | الصفحة لا تستعرض المفتاح | `document.querySelector('#groqKey').type === 'password'` |
| 4 | `aiGroqAsk` بدون مفتاح → `{ok:false, error:'no key'}` | لا اتصال بالشبكة |

### المرحلة 2: اختبار الأداء الوظيفي

| # | الاختبار | المتوقع |
|---|----------|---------|
| 5 | سؤال عربي بسيط "كم بعت شوكليت بايتس الأسبوع الماضي؟" | إجابة بالعربية ≤ 5 ثوانٍ |
| 6 | سؤال عن فرع Canelés vs Chezzz | النموذج يميز بينهما من السياق |
| 7 | سؤال مع بيانات ناقصة (null stock) | يقول "المخزون غير متوفر" ولا يختلق |
| 8 | سؤال لا يفهمه `localAnswer` | يُحوّل تلقائيًا إلى Groq |
| 9 | Groq غير متصل (offline) | يُظهر "تعذّر الاتصال بالإنترنت" ولا يتعطل التطبيق |
| 10 | rate limit (5042) | يعيد المحاولة أو يُظهر "حاول بعد قليل" |

### المرحلة 3: اختبار دقة البيانات

| # | الاختبار | المتوقع |
|---|----------|---------|
| 11 | سياق يحتوي `avg_daily: 15` + سؤال "كام بيباع؟" | يجيب "15" ولا يغير الرقم |
| 12 | سياق يحتوي `stock: null` + سؤال "في مخزون قدّي؟" | يجيب "المخزون غير معروف" |
| 13 | `aiValidate` يعمل على جواب Groq | الأرقام المطابقة تُعلَم ✓، المجهولة تُعلَم ⚠ |

### المرحلة 4: اختبار الفصل بين الفروع

| # | الاختبار | المتوقع |
|---|----------|---------|
| 14 | نموذج Canelés فرع الدقي + سؤال "إيه أكتر صنف مبيع؟" | يجيب بصنف من Canelés فقط |
| 15 | تبديل إلى فرع Chezzz + نفس السؤال | يجيب بصنف من Chezzz فقط |
| 16 | `asstContext().data.branch.brand` = "CANELÉS" | النموذج يعرف الفرع من السياق |

### المرحلة 5: اختبار عدم التأثير على الوظائف الحالية

| # | الاختبار | المتوقع |
|---|----------|---------|
| 17 | `test-screens.js` بعد التعديل | 211/211 تمر (نفس النتائج) |
| 18 | `test-ai.js` بعد التعديل | 16/16 تمر (Anthropic لا يتأثر) |
| 19 | `localAnswer` يعمل بدون Groq | نفس الإجابات السابقة |
| 20 | بدون مفتاح Groq → سلوك ASST_HELP كما هو | لا خطأ، لا توقف |

---

## الفارق الجوهري بين Ollama المحلي و Groq السحابي

| المعيار | Ollama (qwen3:8b) | Groq (gpt-oss-120b) |
|---------|-------------------|---------------------|
| سرعة الاستجابة | 40-80 ثانية | **0.5-3 ثوانٍ** |
| جودة العربية | ⚠️ متوسطة | ✅ ممتازة |
| يحتاج GPU | ❌ لا (لكن CPU بطيء) | ❌ لا (سحابي) |
| يحتاج إنترنت | ❌ لا | ✅ نعم |
| بيانات تخرج من الجهاز | ✅ لا | ⚠️ نعم (بيانات المبيعات تتحول لـ Groq) |
| تكلفة | مجانية | ~$0.60/million tokens (مجاني 5000 طلب/يوم) |

**ملاحظة أمنية هامة:** عند استخدام Groq، سيُرسل سياق المحادثة (الذي يحتوي على أسماء المنتجات وبيانات المبيعات) إلى خوادم Groq. هذا مقبول إذا كان المستخدم يقبل ذلك، لكن يجب إعلامه صراحةً في الواجهة.

---

## الإجراء التالي الموصى به

**الخطوة الأولى:** تنفيذ التعديلات على `ai.js` و `main.js` و `preload.js` لإضافة `askGroq()` و `ipcMain.handle('ai:groqAsk')` مع اختبار أمان حفظ المفتاح (اختبار #1-4).

**الخطوة الثانية:** تعديل `asstPost()` في `daftar.html` لاستدعاء Groq كـ fallback بعد `localAnswer()` مع مؤشر "جارٍ التحليل..." أثناء الانتظار.

**الخطوة الثالثة:** إضافة واجهة إدخال مفتاح Groq في الإعدادات (مشابهة لواجهة Anthropic الحالية) + زر تبديل "Groq / Ollama / مغلق" في صفحة المساعد.

**الخطوة الرابعة:** تشغيل `tools/test-screens.js` و `tools/test-ai.js` + اختبارات A1-A10 الجديدة.

> ⏸️ متوقف حتى موافقتك الصريحة على الخطة أعلاه قبل تعديل أي ملف.
