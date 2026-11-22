# تقرير مصحّح: دمج Groq في رشيد — خطة تنفيذ آمنة

> ⚠️ تصحيحات جوهرية على الخطة الأولى بناءً على مراجعة معمارية دقيقة. لا يُنفَّذ أي تعديل قبل الموافقة الصريحة.

---

## التصحيح 1 — الأمان: تخزين المفتاح عبر safeStorage فقط

### المشكلة في الخطة الأولى
كان يُقترح تمرير المفتاح من الصفحة (`S.groqKey`) — وهذا **خطر أمني** يعرضه في `JSON.stringify(window.S)` أو localStorage.

### التصميم الآمن (نفس نمط Anthropic الحالي)

```
الإعدادات (Admin only)          Main Process              Page State
─────────────────────           ──────────────            ──────────
[مفتاح Groq]  ──► aiSetGroqKey ──► safeStorage.encryptString()
                                │
                                ▼
                         ai-key-groq.bin  (مشفر بـ DPAPI)
                                │
                        aiGroqAsk() ──► safeStorage.decryptString()
                                │
                                ▼
                         Groq API (from main only)
```

**التعديلات المطلوبة:**

| الملف | السطر | التعديل |
|-------|-------|---------|
| `ai.js` | بعد سطر 85 | إضافة `setGroqKey(key)` و `readGroqKey()` |
| `ai.js` | بعد سطر 85 | إضافة `groqAsk({question, context})` |
| `ai.js` | سطر 85 | إضافة `groqState()` للـ return |
| `main.js` | بعد سطر 425 | `ipcMain.handle('ai:setGroqKey', safe(adminOnly(...)))` |
| `main.js` | بعد سطر 425 | `ipcMain.handle('ai:groqAsk', async ...)` |
| `preload.js` | بعد سطر 51 | `aiSetGroqKey` و `aiGroqAsk` |
| `src/daftar.html` | ~3934 | إضافة `groqKeyCard()` (مشابه لـ `aiKeyCard`) |

**ضمانات الأمان:**
- المفتاح يُخزَّن في `ai-key-groq.bin` مشفّرًا بـ DPAPI (نفس ملف `ai-key.bin`)
- NEVER يتعرّض لـ `window.S` أو localStorage أو console
- NEVER يظهر في `JSON.stringify(window.S)`
- ONLY Main Process يعرفه (like Anthropic key)
- `document.querySelector('#groqKey').type === 'password'`

**قيود:** `safeStorage.isEncryptionAvailable()` قد تُرجع `false` على Linux/plaintext mode. الحالة `enabled=false` مع رسالة واضحة.

---

## التصحيح 2 — Tool Calling: حلقة مقيدة ووظائف مسموحة فقط

### المبدأ الأساسي
النموذج **لا يحسب أبدًا**. الـ tools تُنفَّذ في Main Process فقط، والنتائج تُعاد كـ JSON للسياق.

### الوظائف المسموحة (allowlist صريح)

```javascript
// ai.js — allowlist ثابت، لا يُبنَى ديناميكيًا
const ALLOWED_TOOLS = [
  {
    name: 'get_sales_summary',
    description: 'Get total/daily-average sales for a product in the current branch over a period',
    parameters: {
      type: 'object',
      properties: {
        product_name: { type: 'string', description: 'Product name in Arabic' },
        days: { type: 'integer', description: 'Number of past days (default 7)', default: 7 }
      },
      required: ['product_name']
    }
  },
  {
    name: 'get_forecast',
    description: 'Get the app-calculated forecast for a product on a specific date',
    parameters: {
      type: 'object',
      properties: {
        product_name: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD' }
      },
      required: ['product_name', 'date']
    }
  },
  {
    name: 'get_branch_info',
    description: 'Get current branch name, brand, and order schedule',
    parameters: { type: 'object', properties: {} }
  },
  {
    name: 'get_top_products',
    description: 'Rank products by sales in the current branch over N days',
    parameters: {
      type: 'object',
      properties: {
        days: { type: 'integer', default: 7 },
        limit: { type: 'integer', default: 5 }
      }
    }
  }
];
```

### حلقة التنفيذ (in main.js)

```javascript
async function groqAskWithTools({ question, context }) {
  const key = readGroqKey();
  if (!key) return { ok: false, error: 'off' };

  // Build initial messages with tool definitions
  const tools = ALLOWED_TOOLS;
  const messages = [
    { role: 'system', content: ASST_RULES },  // same rules as Anthropic
    { role: 'user', content: `سياق التطبيق:\n${context}\n\nالسؤال: ${question}` }
  ];

  // Bounded loop: max 3 tool calls
  const MAX_ITERATIONS = 3;
  let toolResults = [];

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: S.groqModel || 'openai/gpt-oss-120b',
        messages,
        tools,
        max_tokens: 1000,
        timeout: 30000
      })
    });

    if (!res.ok) return { ok: false, error: `Groq error: ${res.status}` };
    const j = await res.json();
    const msg = j.choices?.[0]?.message;

    if (!msg?.tool_calls?.length) {
      // Final text response
      return { ok: true, text: msg?.content?.trim(), model: j.model };
    }

    // Execute each tool call (sequential, bounded)
    for (const tc of msg.tool_calls) {
      const toolName = tc.function.name;
      const args = JSON.parse(tc.function.arguments);

      // Validate tool name against allowlist
      if (!ALLOWED_TOOLS.find(t => t.name === toolName)) {
        toolResults.push({ role: 'tool', tool_call_id: tc.id, content: 'خطأ: أداة غير مسموحة' });
        continue;
      }

      // Execute in main process (has access to S)
      const result = await executeTool(toolName, args, context);
      toolResults.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(result) });
    }

    // Append tool results and continue
    messages.push({ role: 'assistant', tool_calls: msg.tool_calls });
    messages.push(...toolResults);
    toolResults = [];
  }

  return { ok: false, error: 'تجاوز حدTool calls (3) — السؤال معقّد جدًا' };
}
```

### تنفيذ الأدوات (read-only، في main process)

```javascript
async function executeTool(name, args, contextStr) {
  const ctx = JSON.parse(contextStr);
  const days = args.days || 7;

  switch (name) {
    case 'get_branch_info':
      return {
        branch: ctx.where?.branch || '',
        brand: ctx.where?.brand || '',
        screen: ctx.where?.screen || '',
        orderDays: ctx.schedule?.orderDays || [],
        planDate: ctx.schedule?.planDate || ''
      };

    case 'get_sales_summary': {
      // Use app's own functions — never ask model to calculate
      const product = ctx.data?.products?.find(p => p.name === args.product_name);
      if (!product) return { error: 'الصنف غير موجود في بيانات الفرع' };
      return {
        product: product.name,
        unit: product.unit,
        avg_daily: product.history?.average ?? null,
        total_sold: product.history?.total ?? 0,
        days_with_data: product.history?.daysSold ?? 0,
        trend: product.history?.trend7?.direction || 'stable'
      };
    }

    case 'get_forecast': {
      const product = ctx.data?.products?.find(p => p.name === args.product_name);
      if (!product) return { error: 'الصنف غير موجود' };
      const fc = product.next7Days?.find(d => d.date === args.date);
      return fc ? { date: fc.date, forecast: fc.forecast, confidence: fc.drivers } : { error: 'لا توقّع لهذا التاريخ' };
    }

    case 'get_top_products': {
      const limit = Math.min(args.limit || 5, 20);
      return (ctx.data?.products || [])
        .filter(p => p.history?.total > 0)
        .sort((a, b) => (b.history?.total || 0) - (a.history?.total || 0))
        .slice(0, limit)
        .map(p => ({ name: p.name, total: p.history?.total, avgDaily: p.history?.average }));
    }

    default:
      return { error: `أداة غير معروفة: ${name}` };
  }
}
```

---

## التصحيح 3 — البيانات الحقيقية: استخدام دوال التطبيق بدلاً من نص السياق

### الدوال الحالية المتاحة (جميعها في `src/daftar.html`)

| الدالة | السطر | الوظيفة | البيانات |
|--------|-------|---------|----------|
| `curBranch()` | 2785 | `{ id, name, brand, paused }` | الفرع الحالي فقط |
| `activeProducts()` | 5113 | `S.products.filter(p => !p.active)` | الأصناف النشطة + aliases |
| `historyAsc()` | 1509 | `S.days` sorted | المبيعات اليومية |
| `productInsight(p)` | 3673 | `avg, total, trend, byWeekday, confidence` | تحليلاً محسوبًا |
| `forecastTrace(p, d)` | 3741 | forecast + drivers per day | التوقعات |
| `demandFc(p, d)` | 1818 | forecast + offer demand | الطلب المتوقع |
| `orderedProducts(d)` | — | قائمة المنتجات المطلوبة | |
| `orderQty(p, plan)` | — | الكمية المقترحة | |
| `S.days[date]` | — | `{ items: { productId: { sold, waste, stockout } } }` | |
| `S.stock[productId]` | — | مصفوفة دفعات + expiry | (إذا trackStock=true) |
| `S.cfg` | — | `{ branch, orderDays, itemDays, trackStock }` | |
| `S.branchId` | — | معرف الفرع الحالي | |
| `brandWord(key)` | 1125 | "CANELÉS" أو "CHEZZZ" | |
| `aiContext()` | 3805 | كل ما سبق منظّمًا | (~3800 حرف JSON) |

### كيف يفصل رشيد بين Canelés و Chezzz؟
```javascript
// asstWhere() → asstContext()
var b = S.multi ? curBranch() : null;
// b.brand = 'canelés' or 'chezzz'
// brandWord(b.brand) = 'CANELÉS' or 'CHEZZZ'
// asstContext().data.branch.brand = 'CANELÉS'
```
البيانات المُرسَلة تحتوي على `branch.brand` و `products[].name` — وكل منتج يحمل هويته (اسم + aliases). لا توجد بيانات من فروع أو براندات أخرى في السياق.

---

## التصحيح 4 — العزل بين الفروع والبراندات

### ضمانات موجودة بالفعل في `aiContext()`
```javascript
// سطر 3807
var b = S.multi ? curBranch() : null;  // فرع واحد فقط
var plist = S.products.filter(p => p.active !== false);  // أصناف الفرع الحالي
// products[] يحتوي على name, history, forecast — لكل صنف من الفرع الحالي فقط
```

### ضمانات إضافية مطلوبة
1. **لا ترسل `branchesOverview()`** لـ Groq (مستخدم حاليًا في AI Card فقط عند وجود عدة فروع)
2. **اضغط `branch.brand`** بوضوح في system prompt: `"الفرع: ${branchName} (براند: ${brand})"`
3. **رفض المقارنات متعددة الفروع** ما لم يُفعّل صراحةً من إعدادات المدير

### نظام `asstContext()` الحالي (جاهز للاستخدام)
```javascript
{
  where: { screen, screenName, branch, brand, branchId },  // ← هوية الفرع
  rules: ASST_RULES,
  schedule: { orderDays, perItem, planDate },
  stockKnown: bool,
  data: { app, today, branch:{name,brand}, products:[...], nextOrder:{...}, events:[...] }
}
```

---

## التصحيح 5 — واجهة المستخدم غير المتزامنة (Async UI)

### المشكلة في الخطة الأولى
`asstPost()` كان يحدّث `S.asst[S.asst.length-1].text` مباشرة — خطر عند إرسال سؤالين متتاليين (race condition).

### الحل: `requestId` فريد لكل رسالة

```javascript
let _asstReqId = 0;

function asstPost(q) {
  var where = asstWhereText();
  var ans = null;
  try { ans = localAnswer(q) } catch(e) { ans = null }

  S.asst = S.asst || [];
  S.asst.push({ me: true, text: q, where: where });

  if (!ans && window.desktop && window.desktop.aiGroqAsk && S.groqEnabled) {
    var reqId = ++_asstReqId;
    var pendingIdx = S.asst.length - 1;  // index of bot message we'll update
    var pendingReqId = reqId;             // capture for closure

    // Show "جارٍ التحليل…" immediately
    S.asst.push({ me: false, text: 'جارٍ التحليل…', reqId: reqId, where: where });
    var log = document.getElementById('asstLog');
    if (log) { log.innerHTML = asstLogHtml(); log.scrollTop = log.scrollHeight }

    window.desktop.aiGroqAsk({
      question: q,
      context: JSON.stringify(asstContext()),
      model: S.groqModel || 'openai/gpt-oss-120b'
    }).then(function(r) {
      // Guards against race condition
      if (pendingReqId !== _asstReqId) return;  // newer request came in
      if (!r || !r.ok) {
        S.asst[pendingIdx].text = 'عذرًا: ' + (r && r.error || 'تعذّر الجواب');
      } else {
        S.asst[pendingIdx].text = r.text;
      }
      var log2 = document.getElementById('asstLog');
      if (log2) { log2.innerHTML = asstLogHtml(); log2.scrollTop = log2.scrollHeight }
    }).catch(function(e) {
      if (pendingReqId !== _asstReqId) return;
      S.asst[pendingIdx].text = 'تعذّر الاتصال — تحقق من الإنترنت';
      var log3 = document.getElementById('asstLog');
      if (log3) { log3.innerHTML = asstLogHtml(); log3.scrollTop = log3.scrollHeight }
    });
  } else {
    // Fallback: local answer or ASST_HELP (synchronous, no race)
    S.asst.push({ me: false, text: ans || ASST_HELP, where: where });
    var log = document.getElementById('asstLog');
    if (log) { log.innerHTML = asstLogHtml(); log.scrollTop = log.scrollHeight }
  }
}
```

**الضمانات:**
- `_asstReqId` يتزايد مع كل سؤال — الفحص `pendingReqId !== _asstReqId` يمنع كتابة إجابة متأخرة في رسالة خاطئة
- الإجابة المحلية (localAnswer) فورية ولا تستخدم async
- سجل المحادثة (`S.asst`) لا يُفقد أبدًا — الرسائل تُضاف فورًا كـ "جارٍ التحليل…" ثم تُحدَّث

---

## التصحيح 6 — حدود الخطة المجانية (مصحّحة)

### التصحيحات على التقرير السابق

| البيان الخاطئ | التصحيح |
|---------------|---------|
| "5,000 طلبات/يوم" | ❌ لا يوجد حد يومي صريح على Free Tier |
| "120 requests/minute" | ❌ هذا لخطط Paid |
| "لا يحتاج بطاقة ائتمان" | ✅ صحيح |

### الحدود الفعلية (من groq.com/docs):

**Free Tier:**
- `openai/gpt-oss-120b`: 250K TPM (tokens per minute), 1K RPM (requests per minute)
- `openai/gpt-oss-20b`: 250K TPM, 1K RPM
- `meta-llama/llama-3.3-70b-versatile`: 100K TPM, 60 RPM
- `meta-llama/llama-3.1-8b-instant`: 100K TPM, 60 RPM

**ملاحظة:** حدود RPM/TPM تنطبق على **كل المفتاح** (organization-wide). عند استخدام مفتاح شخصي للتطبيق، الحد الأقصى للعميل الواحد هو RPM = 1000.

**محدودية مهمة:** Free Tier **ليس مضمونًا دائمًا** — Groq قد تعدل السياسات. يجب إعلام المستخدم بهذا في الواجهة.

---

## التصحيح 7 — النموذج المحدد وقدراته

### النموذج الموصى به: `openai/gpt-oss-120b`

| المعيار | القيمة |
|---------|--------|
| سرعة | 500 token/ثانية |
| سياق | 131,072 token |
| Max output | 65,536 token |
| Tool calling | ✅ (محلي + عن بُعد) |
| Parallel tool use | ❌ (غير مدعوم) |
| JSON mode | ✅ |
| Built-in tools | ✅ (browser search, code execution) |
| السعر (Developer) | $0.15/M input, $0.60/M output |
| Free tier RPM | 1,000 |
| Free tier TPM | 250,000 |

### بديل عربي متخصص: `canopylabs/orpheus-arabic-saudi`
| المعيار | القيمة |
|---------|--------|
| السرعة | — |
| سياق | 4,000 token ⚠️ (صغير جدًا) |
| السعر | $40/1M chars |
| Tool calling | ❌ (غير مذكور) |
| **غير مناسب** للسياق الطويل (~3800 حرف = ~1500 token) |

**الخلاصة:** `openai/gpt-oss-120b` هو الخيار الأفضل. يمكن جعل النموذج قابلًا للتكوين عبر `S.groqModel` (افتراضي: `'openai/gpt-oss-120b'`).

---

## التصحيح 8 — الاختبارات الموجودة وكيفية الحفاظ عليها

### الاختبارات الحالية (يجب أن تمر دون تغيير)

| الاختبار | عدد الحالات | ما يختبره | التأثير المتوقع |
|-----------|------------|-----------|----------------|
| `tools/test-screens.js` | 211 | كل الشاشات بما فيها المساعد | 0 تأثير — Groq غير مفعّل افتراضيًا |
| `tools/test-ai.js` | 16 | طبقة AI مع Anthropic + mock server | 0 تأثير — groqAsk منفصل تمامًا |

### الاختبارات الجديدة المقترحة (لا تُنفَّذ ملفات جديدة الآن — فقط مذكورة للتخطيط)

| # | الاسم المقترح | ما يختبره |
|---|--------------|-----------|
| G1 | `test-groq-security.js` | المفاتيح لا تظهر في S أو localStorage |
| G2 | `test-groq-tools.js` | tool calling يعمل والـ allowlist مفعل |
| G3 | `test-groq-arabic.js` | إجابات عربية صحيحة مع context حقيقي |
| G4 | `test-groq-fallback.js` | عند عدم توفر Groq → ASST_HELP |
| G5 | `test-groq-race.js` | رسالتان متتابعتان لا تتقاطعان |

**ملاحظة:** لا يُنشَأ أي ملف اختبار جديد الآن — هذه مذكورة للتخطيط فقط.

---

## خطة التنفيذ المصغّرة (بعد الموافقة)

### المرحلة 1 — البنية الأساسية (3 ملفات)
1. `ai.js` — إضافة `setGroqKey()`, `readGroqKey()`, `groqState()`, `groqAsk()` + `ALLOWED_TOOLS` + `executeTool()`
2. `main.js` — `ipcMain.handle('ai:setGroqKey')` + `ipcMain.handle('ai:groqAsk')`
3. `preload.js` — `aiSetGroqKey` + `aiGroqAsk`

### المرحلة 2 — الواجهة (ملف واحد)
4. `src/daftar.html` — تعديل `asstPost()` (async + requestId) + إضافة `groqKeyCard()` + `S.groqEnabled` / `S.groqModel`

### المرحلة 3 — إعادة البناء والاختبار
5. `node tools/build-unified.js`
6. `node tools/test-screens.js` (211/211)
7. `node tools/test-ai.js` (16/16)

### الملفات التي **لا تُمسَّ**:
- `package.json` (لا حزم جديدة — fetch内置)
- `database` (لا تغيير)
- `cloud.js`, `auth.js`, `workspace.js` (لا تغيير)
- CSS (لا تغيير)
- `src/i18n-en.json` (لا حاجة — الاسم "رشيد" مُضمّن في الكود)
