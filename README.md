# Course Translation — Step-by-Step Manual Guide

Command အားလုံးကို `course-translation-package` folder ထဲမှာ run ပါ။ ဥပမာမှာ course `webdev-learn-html`၊ chapter `01-welcome` ကို သုံးထားပါတယ်။ ကိုယ်လုပ်မယ့် slug/chapter id နဲ့ အစားထိုးပါ။

```text
Setup → Scrape/Clean → Glossary (course တစ်ခုလုံး) → Chapter loop → Approve/Export
         (course တစ်ခုကို တစ်ကြိမ်)                   (chapter တိုင်း)
```

---

## Part 0 — Setup (တစ်ကြိမ်သာ)

- [ ] Node.js 20 နဲ့အထက် ရှိရမယ်။
- [ ] `course-translation-update.zip` ကို package folder ထဲ ဖြည်ပြီး overwrite လုပ်ပါ။
- [ ] `config/new-terms.md` ရှိသေးရင် ဖျက်ပါ။

```bash
node -v
npm install
npm run setup:browser
npm run typecheck
```

စနစ် အလုပ်လုပ်မလုပ် စမ်းပါ:

```bash
npm run validate -- --course _demo
npm run status -- --course _demo
```

မျှော်မှန်းရလဒ်: `01-good` = ok (0 error, 1 warning)၊ `02-bad` = x (9 error, 3 warning)။ `02-bad` က တမင် ပျက်ထားတာမို့ npm error ပြတာ ပုံမှန်ပါ။

> **Windows PowerShell:** `--course <slug> is required` လို့ ပြရင် `npm run` အစား `npm.cmd run` နဲ့ run ကြည့်ပါ။

---

## Part 1 — Course ပြင်ဆင်ခြင်း

### 1A. Course အသစ်ဆိုရင်

`webdev-learn-html` က scrape ပြီးသားမို့ **1C** ကို တန်းသွားပါ။

```bash
cp -r courses/_template courses/my-course
```

`courses/my-course/course.yml` မှာ `title`, `license`, `selectors`, `discover` ကို ပြင်ပါ။ ပြီးရင်:

```bash
npm run scrape -- --course my-course --discover
```

ထွက်လာတဲ့ `chapters:` စာရင်းကို `course.yml` ထဲ ထည့်ပြီး အစီအစဉ် စစ်ပါ။

### 1B. Scrape

Chapter တစ်ခု အရင်စမ်းပါ:

```bash
npm run scrape -- --course my-course --chapter 01-intro --headed --images
```

`01-source/01-intro.md` ကို ဖွင့်ပြီး code block၊ tab၊ ပုံ စုံမစုံ စစ်ပါ။ အဆင်ပြေမှ အကုန် run ပါ:

```bash
npm run scrape -- --course my-course --images
```

### 1C. Source သန့်စင်ခြင်း

```bash
npm run clean:source -- --course webdev-learn-html --dry-run
npm run clean:source -- --course webdev-learn-html
```

- [ ] Title မှာ website UI စာ မကျန်ဘူး
- [ ] "On this page"၊ Previous/Next၊ "Was this helpful?" မကျန်ဘူး

---

## Part 2 — Course Glossary (ဘာသာမပြန်ခင် တစ်ကြိမ်)

```bash
npm run glossary:prompt -- --course webdev-learn-html
```

**Google AI Studio မှာ:**

1. Chat အသစ် ဖွင့်ပါ။
2. System Instructions = `config/glossary-builder-instruction.md`
3. Search/URL tools **OFF**၊ Model = Gemini 4 Hydrogen၊ Thinking effort = Extra High
4. `courses/webdev-learn-html/reports/glossary-prompt.md` ထဲက `--- USER PROMPT ---` အောက်က စာအားလုံးကို paste ပါ။
5. YAML အဖြေကို `courses/webdev-learn-html/glossary.draft.yml` မှာ သိမ်းပါ။

**ကိုယ်တိုင် စစ်ပါ:**

- [ ] `REVIEW:` note တွေကို ဆုံးဖြတ်ပြီး note ဖျက်
- [ ] `MY` term တွေ `en (my)` ပုံစံနဲ့ ဖတ်လို့ အဆင်ပြေ

```bash
npm run glossary:finalize -- --course webdev-learn-html --dry-run
npm run glossary:finalize -- --course webdev-learn-html
```

Error ရှိရင် draft ကို ပြင်ပြီး ပြန် run ပါ။ အောင်ရင် `glossary.yml`၊ `glossary.md`၊ `glossary.lock.json` ထွက်ပါမယ်။

> Freeze ပြီးမှ ပြင်ချင်ရင် `glossary.yml` ကို ပြင်ပြီး:
>
> ```bash
> npm run glossary:finalize -- --course webdev-learn-html --input courses/webdev-learn-html/glossary.yml
> ```

---

## Part 3 — Chapter Loop (chapter တစ်ခုချင်း)

### Step 1. Prompt ထုတ်ပါ

```bash
npm run prompt -- --course webdev-learn-html --chapter 01-welcome --mode translate --placeholders --max-chars 10000
```

- Chapter တိုရင် `reports/01-welcome.prompt.md` တစ်ဖိုင် ထွက်ပါမယ်။
- ရှည်ရင် `reports/01-welcome.part-1.prompt.md`, `part-2` ... ထွက်ပါမယ်။

### Step 2. AI Studio မှာ ဘာသာပြန်ပါ

1. Chat အသစ် ဖွင့်ပါ။
2. **System Instructions ကို `config/system-instruction.md` သို့ ပြန်ပြောင်းပါ** (glossary builder မဟုတ်ပါ)။
3. Tools အားလုံး **OFF**။
4. Prompt ဖိုင်ထဲက `--- USER PROMPT ---` အောက်က စာကို paste ပါ။
5. အဖြေကို သိမ်းပါ:

| Prompt | သိမ်းရမယ့်ဖိုင် |
|---|---|
| တစ်ဖိုင်တည်း | `02-translated/01-welcome.md` |
| Part ခွဲထား | `02-translated/01-welcome.part-1.md`, `part-2.md` ... |

အဖြေမှာ `<!-- TRUNCATED-AFTER: ... -->` ပါရင် `--max-chars 7000` နဲ့ Step 1 ပြန်စပါ။ အရင် part ဖိုင်ဟောင်းတွေကို ဖျက်ပါ။

### Step 3. Finalize + Validate

```bash
npm run finalize -- --course webdev-learn-html --chapter 01-welcome --stage translated
npm run validate -- --course webdev-learn-html --chapter 01-welcome
```

Part ခွဲထားရင် ပေါင်းပြီးတာနဲ့ part ဖိုင်တွေ ဖျက်ပါ။ မဖျက်ရင် နောက်တစ်ခါ finalize လုပ်တဲ့အခါ လက်နဲ့ပြင်ထားတာကို ပြန်ဖုံးသွားပါမယ်။

```bash
rm courses/webdev-learn-html/02-translated/01-welcome.part-*.md
```

### Step 4. Review (VS Code Copilot Chat)

```text
/review-chapter course: webdev-learn-html chapter: 01-welcome
```

`reports/01-welcome.review.md` ကို ဖတ်ပါ။ ပြင်စရာရှိရင်:

```text
/apply-fixes course: webdev-learn-html chapter: 01-welcome
```

Tech Section ထည့်ချင်ရင် (optional):

```text
/add-tech-section course: webdev-learn-html chapter: 01-welcome
```

Mermaid/format ပျက်နေရင် (optional):

```text
/polish-mermaid course: webdev-learn-html chapter: 01-welcome
```

**ပြင်စရာ မရှိလို့ `03-reviewed` ဖိုင် မထွက်ရင်** ကိုယ်တိုင် copy ကူးပါ (ရှိပြီးသားဆို မကူးပါနဲ့):

```bash
cp courses/webdev-learn-html/02-translated/01-welcome.md courses/webdev-learn-html/03-reviewed/01-welcome.md
```

### Step 5. Human Gate

`03-reviewed/01-welcome.md` ကို ဖတ်ပါ:

- [ ] အဓိပ္ပာယ် မှန်ပြီး စာကြောင်း မကျန်ဘူး
- [ ] `MY` = `en (my)`၊ `EN` = original
- [ ] "only / never / may / must" အလေးအနက် မပြောင်းဘူး
- [ ] `#anchor` link၊ ပုံ၊ table ပုံမှန်
- [ ] Quiz အဖြေ မပေါက်ဘူး၊ Tech Section မှာ real-life analogy မပါဘူး

```bash
npm run validate -- --course webdev-learn-html --chapter 01-welcome --stage reviewed --strict
```

`--strict` က warning ကိုပါ fail ပြပါတယ်။ Warning တစ်ခုချင်း ကြည့်ပြီး လက်ခံနိုင်ရင် ဆက်သွားလို့ရပါတယ်။ Error ကတော့ ရှင်းရပါမယ်။

### Step 6. Approve + Obsidian Export

`<vault-folder>` နေရာမှာ ကိုယ့် Obsidian folder လမ်းကြောင်း ထည့်ပါ:

```bash
npm run finalize -- --course webdev-learn-html --chapter 01-welcome --stage approved --export "<vault-folder>"
npm run status -- --course webdev-learn-html
```

Export မလုပ်ချင်ရင် `--export` အပိုင်းကို ဖြုတ်ပါ။ **နောက် chapter အတွက် Step 1 ကို ပြန်စပါ။**

---

## ပြဿနာဖြေရှင်းခြင်း

| Message | ဖြေရှင်းနည်း |
|---|---|
| `GLOSSARY_MY_REVERSED` | `my(en)` ကို `en (my)` ပြောင်း |
| `GLOSSARY_MY_MISSING_MY` | English နောက်မှာ `(my)` ထည့် |
| `GLOSSARY_MY_MISSING_EN` | Burmese ရှေ့မှာ English ထည့်ပြီး ကွင်းထဲ ရွှေ့ |
| `TRUNCATED` / `HEADING_COUNT` | ကျန်ခဲ့တဲ့အပိုင်း ပြန်ဘာသာပြန်၊ `--max-chars` လျှော့ |
| `CODE_MISSING` / `CODE_COUNT` | `--placeholders` နဲ့ prompt ပြန်ထုတ် |
| `LINKS` / `IMAGES` | URL ကို `01-source` အတိုင်း ပြန်ထား |
| `ZAWGYI` | Unicode နဲ့ ပြန်ရေး |
| `STALE_TRANSLATION` | Source ပြောင်းသွားပြီ၊ Step 1 က ပြန်လုပ် |
| `! glossary: no frozen course glossary` | Part 2 လုပ် |
| `! glossary: ... changed after it was frozen` | `glossary:finalize` ပြန် run |

---

## မဖြစ်မနေ မှတ်ထားရန်

- `01-source` နဲ့ `00-raw` ကို လက်နဲ့ မပြင်ပါနဲ့။
- `prompt` နဲ့ `finalize` ကြား `reports/` ထဲက `.json` ဖိုင်တွေ မဖျက်ပါနဲ့။
- Chapter ဘာသာပြန်ရင်း glossary term အသစ် မထည့်ပါနဲ့။
- Public မတင်ခင် course ရဲ့ license နဲ့ attribution စစ်ပါ။ Next.js Learn အတွက် ခွင့်ပြုချက် လိုမလို အရင်အတည်ပြုပါ။
