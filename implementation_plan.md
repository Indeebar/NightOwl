# 🦉 NightOwl — Full Implementation Plan
> Chrome Extension | LinkedIn Job Intelligence | AI Resume Tailor  
> Stack: Manifest V3 · Vanilla JS · Gemini Pro API · pdf-lib

---

## Folder Structure

```
NightOwl/
├── manifest.json
├── .gitignore
├── README.md
├── assets/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── popup/
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── content/
│   ├── content.js
│   └── content.css
├── background/
│   └── background.js
├── modules/
│   ├── scorer.js
│   ├── fakeDetector.js
│   └── resumeTailor.js
└── pdf/
    └── pdfGenerator.js
```

---

## Phase 1 — Project Skeleton
**Goal:** Extension loads in Chrome with no errors. Popup opens.

**Cursor Prompt:**
```
Create a Chrome Extension (Manifest V3) called NightOwl. Set up the full 
folder structure with manifest.json, popup/popup.html, popup/popup.css, 
popup/popup.js, content/content.js, content/content.css, 
background/background.js, and empty stubs for modules/scorer.js, 
modules/fakeDetector.js, modules/resumeTailor.js, pdf/pdfGenerator.js.

manifest.json should have:
- manifest_version: 3
- name: "NightOwl"
- permissions: ["storage", "downloads", "tabs", "activeTab", "scripting"]
- host_permissions: ["https://www.linkedin.com/*", "https://generativelanguage.googleapis.com/*"]
- background service_worker: background/background.js
- content_scripts matching https://www.linkedin.com/jobs/* running content/content.js and content/content.css at document_idle
- action pointing to popup/popup.html

background.js should just log "NightOwl loaded" on install.
popup.html should just show a blank page with the title NightOwl for now.
```

**Done when:** Go to `chrome://extensions` → Developer Mode ON → Load Unpacked → NightOwl icon appears in toolbar with no errors.

---

## Phase 2 — Popup UI
**Goal:** Full 4-tab popup UI. All inputs save to and load from chrome.storage.local.

**Cursor Prompt:**
```
Build the full NightOwl popup UI. Requirements:

DESIGN:
- Dark theme. Background: #0d0d0f. Accent: #f5a623 (amber).
- Font: Syne from Google Fonts (weights 400, 600, 700, 800).
- Monospace numbers/inputs: JetBrains Mono from Google Fonts.
- Width: 320px. Compact but readable.

4 TABS — Scan, Filters, Resume, Keys:

TAB 1 - SCAN:
- Shows: "Jobs scanned: [number]"
- 4 stat cards in a 2x2 grid: Must Apply (🔥), Good Fit (✅), Suspicious (⚠️), Skip (❌)
- Each card shows a count number
- A primary button: "🦉 Scan This Page"
- Small hint text: "Open LinkedIn Jobs, then hit Scan"

TAB 2 - FILTERS:
- Input: "Target Roles" (placeholder: SDE, Backend, ML Engineer)
- Input: "Locations" (placeholder: Kolkata, Remote, Bengaluru)
- Textarea: "Your Skills" (placeholder: Python, React, Node.js, ML...)
- Input: "Skip if JD contains" (placeholder: Senior, 5+ years, Lead)
- Select dropdown: "Flag stale jobs after" (options: 7, 14, 21, 30 days — default 14)
- Save button

TAB 3 - RESUME:
- Dashed upload zone for PDF file
- Show filename after upload
- Input: "Your Name" (used for PDF filename like Indeebar_Ray_Resume_CompanyName.pdf)
- Save button

TAB 4 - KEYS:
- Password input: Gemini API Key (label: Primary)
- Password input: Groq API Key (label: Fallback)  
- Small note: "Keys stored locally only. Never sent anywhere except the AI provider."
- Save button

STORAGE:
- On every Save button click, save to chrome.storage.local
- On popup open, load all saved values and populate fields
- Resume PDF: read as base64 data URL, store as resumeBase64 in storage
- Show a brief "✔ Saved!" confirmation after each save (disappears after 2 seconds)

SCAN BUTTON BEHAVIOR:
- On click, use chrome.tabs.query to get active tab
- If URL doesn't include linkedin.com/jobs, show "⚠️ Open LinkedIn Jobs first"
- Otherwise send message {action: 'SCAN_JOBS'} to the content script
- On response, update the 4 stat cards with response.stats
```

**Done when:** All 4 tabs render correctly. Inputs save and reload after closing/reopening popup.

---

## Phase 3 — LinkedIn Job Card Reader
**Goal:** Content script reads all job cards on the LinkedIn Jobs page and returns count.

**Cursor Prompt:**
```
In content/content.js, implement the following:

1. Listen for chrome.runtime.onMessage. When action is 'SCAN_JOBS':
   - Query job cards using these selectors (try each):
     '.job-card-container'
     '.jobs-search-results__list-item'  
     'li[data-occludable-job-id]'
   - For each card, extract:
     - title: from '.job-card-list__title' or any anchor with job title text
     - company: from '.job-card-container__company-name' or subtitle element
     - location: from '.job-card-container__metadata-item'
     - timeText: from 'time' element or any element with "ago" text
     - promoted: check if card innerText includes "Promoted"
     - applicantCount: regex match for "(\d+) applicants?" in card innerText, parse as int
     - followerCount: regex match for "(\d+[\d,]*) followers?" in card innerText, parse as int (remove commas)
   
   - Return sendResponse({ stats: { total: N, must: 0, good: 0, sus: 0, skip: 0 }, jobs: [...extractedData] })
   - Return true at end of listener for async response

2. Also load chrome.storage.local settings inside the message handler before extraction.

Log each extracted job to console so we can verify during testing.
```

**Done when:** Open LinkedIn Jobs search results → click Scan → browser console shows extracted job data → popup shows total count > 0.

---

## Phase 4 — Scoring Engine + Badge Injection
**Goal:** Every job card on LinkedIn gets a colored score badge injected onto it.

**Cursor Prompt:**
```
In content/content.js, after extracting job data, implement a scoring 
function scoreJob(job, settings) that returns {score, tag, reasons}.

SCORING LOGIC (score starts at 50, clamp 0-100):

Role Match (uses settings.filterRoles, comma-separated):
  - Any role keyword found in title → +25, push "Role match" to reasons.good
  - No match → -15, push "Role mismatch" to reasons.bad

Location Match (uses settings.filterLocations, comma-separated):
  - Location matches → +15, push "Location match" to reasons.good
  - Also match "remote" anywhere in text if "Remote" is in filterLocations
  - No match → -10, push "Location mismatch" to reasons.bad

Blacklist (uses settings.filterBlacklist, comma-separated):
  - Any blacklist word found in title or company → -40, push "Contains blacklisted term" to reasons.bad

Freshness (parse job.timeText):
  - "just now", "minute", "hour" → daysOld = 0 → +20, push "Posted today"
  - "1 day" or "yesterday" → daysOld = 1 → +10
  - X days → daysOld = X → if >= settings.filterStaleDays: -20, push "Stale — X days old", add flag 'stale'
  - X weeks → daysOld = X*7
  - X months → daysOld = X*30

Applicant Count:
  - > 200 applicants → -10, push "X applicants"
  - <= 25 applicants → +10, push "Low competition"
  - Promoted AND > 500 applicants → additional -15, push "Promoted + crowded"

Fake Signals (suspicion score separate):
  - No company name → suspicion +30
  - followerCount < 50 (when available) → suspicion +25
  - JD contains "invest", "fee", "deposit" → suspicion +40
  - If total suspicion >= 40: score -30, push "Suspicious (X% risk)", tag = 'sus' override

TAG ASSIGNMENT:
  - tag 'sus' if suspicion >= 40
  - tag 'must' if score >= 75
  - tag 'good' if score >= 50
  - tag 'skip' otherwise

BADGE INJECTION:
After scoring each card, inject a div.nightowl-badge onto the card:
  - Position: absolute, top: 8px, right: 8px
  - Must: background #f5a623, text #0d0d0f, label "🔥 Must Apply"
  - Good: background dark green, text light green, border green, label "✅ Good Fit"  
  - Sus: background dark orange, text light orange, label "⚠️ Suspicious"
  - Skip: background #1f2937, text #9ca3af, label "❌ Skip"
  - Show score number in a small pill inside the badge
  - On hover: show a tooltip listing reasons.good (green) and reasons.bad (red)
  - Set card position: relative
  - Skip cards already processed (use card.dataset.nightowlProcessed = 'true')

Return stats counting each tag.
```

**Done when:** LinkedIn Jobs page shows colored badges on every job card. Hovering a badge shows why it got that score.

---

## Phase 5 — Fake Job Detector (Deep)
**Goal:** Expand fake detection beyond what's visible on the card by checking company signals.

**Cursor Prompt:**
```
In content/content.js, expand the fake detection logic. When a job card 
is clicked/opened and the full job detail panel loads on the right side, 
run additional checks on the detail panel:

Read from the job detail panel (right side panel on LinkedIn):
- Full job description text
- "About the company" section if visible
- Number of company employees if shown
- Whether there's an external "Apply" link (not LinkedIn Easy Apply)
- Whether the apply button says "Easy Apply" or redirects externally

Additional fake signals:
- External apply link (not Easy Apply) → suspicion +20, flag "External apply link"
- Job description under 100 words → suspicion +20, flag "Vague description"
- Job description mentions "no experience needed" + salary sounds too good → suspicion +25
- Company employees listed as "1-10" with a job that seems large-scale → suspicion +15
- Job title has excessive punctuation or ALL CAPS → suspicion +15
- Description copy-pasted feel: check if same 3+ consecutive words appear 3+ times → suspicion +10

Update the badge on the card with refreshed suspicion score when detail panel is read.

Listen for clicks on job cards using event delegation on the jobs list container.
After a 1500ms delay (wait for panel to load), re-read and re-score that specific job.
```

**Done when:** Clicking a job card updates its badge with deeper analysis from the full job description.

---

## Phase 6 — Gemini API Integration
**Goal:** AI-powered match scoring and reasoning using the actual job description text.

**Cursor Prompt:**
```
In modules/resumeTailor.js, implement an async function 
analyzeJobWithAI(jobDescription, userSkills, userRoles) that:

1. Gets geminiKey from chrome.storage.local
2. If no key, return null

3. Makes a fetch POST to:
   https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key={geminiKey}

4. Request body:
{
  "contents": [{
    "parts": [{
      "text": "You are a job application assistant. Analyze this job description and tell me how well it matches a candidate.\n\nCANDIDATE SKILLS: {userSkills}\nTARGET ROLES: {userRoles}\n\nJOB DESCRIPTION:\n{jobDescription}\n\nRespond in this exact JSON format only, no markdown:\n{\n  \"matchScore\": 0-100,\n  \"matchReasons\": [\"reason1\", \"reason2\"],\n  \"missingSkills\": [\"skill1\", \"skill2\"],\n  \"verdict\": \"must_apply | good_fit | skip\",\n  \"oneLineSummary\": \"brief summary of why or why not\"\n}"
    }]
  }],
  "generationConfig": { "temperature": 0.2 }
}

5. Parse response.candidates[0].content.parts[0].text as JSON
6. Return the parsed object

7. If Gemini fails (network error or bad key), fall back to Groq:
   - Get groqKey from storage
   - POST to https://api.groq.com/openai/v1/chat/completions
   - Headers: Authorization: Bearer {groqKey}, Content-Type: application/json
   - Model: "llama-3.3-70b-versatile"
   - Same prompt as above in messages[0].content
   - Parse response.choices[0].message.content as JSON
   - Return parsed object

8. Export the function so content.js can import it

In content/content.js, when a job card is clicked and detail panel loads:
- Extract the full job description text from the panel
- Call analyzeJobWithAI with the JD text and user's saved skills/roles
- Update the badge score and reasons with AI result
- Show a small loading spinner on the badge while waiting
```

**Done when:** Clicking a job shows an AI-powered score with specific matched/missing skills listed in the tooltip.

---

## Phase 7 — Dynamic Resume Generator (Crown Jewel)
**Goal:** One click generates a tailored PDF resume named after the company.

**Cursor Prompt:**
```
In pdf/pdfGenerator.js, implement resume PDF generation using pdf-lib 
loaded from CDN: https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js

Add this script tag to popup.html before popup.js.

Implement async function generateTailoredResume(tailoredData, ownerName, companyName):

tailoredData is an object with:
{
  summary: "rewritten summary",
  skills: ["skill1", "skill2", ...],  // reordered by relevance
  projects: [{ name, description, tech }],  // reordered
  experience: [{ role, company, duration, bullets }],
  education: [{ degree, institution, year }]
}

PDF layout (clean, single page preferred, max 2 pages):
- Name as large header (20pt, bold)
- Contact line below name (smaller, gray)
- Section: Summary
- Section: Skills (comma separated or tag-style)
- Section: Experience  
- Section: Projects
- Section: Education

Styling:
- Font: use PDFLib's built-in Helvetica (bold for headers, regular for body)
- Section headers: 11pt bold, uppercase, with a thin line underneath
- Body text: 9pt
- Margins: 40pt all sides
- Line spacing: 14pt

Filename: {ownerName}_Resume_{companyName}.pdf (spaces replaced with underscores)

Use chrome.downloads.download with a blob URL to save to downloads folder.

---

In modules/resumeTailor.js, add a second function 
tailorResumeWithAI(jobDescription, resumeBase64, ownerName, companyName):

1. Get geminiKey and resumeBase64 from chrome.storage.local
2. Since we can't send PDF binary to Gemini easily, extract text from the 
   base64 PDF first using pdf.js (loaded from CDN). Get the text content of all pages.
3. Call Gemini API with this prompt:

"You are an expert resume consultant. I have a job description and a candidate's resume. 
Rewrite and reorder the resume to best match this job. Emphasize relevant skills and 
projects. Rewrite bullet points to use keywords from the JD. Keep it truthful — only 
use information that exists in the original resume, just reorder and rephrase.

JOB DESCRIPTION:
{jobDescription}

CANDIDATE RESUME TEXT:
{resumeText}

Respond in this exact JSON only, no markdown:
{
  'summary': 'rewritten 2-3 sentence summary tailored to this role',
  'skills': ['most relevant skill first', ...all skills reordered],
  'projects': [
    {
      'name': 'project name',
      'description': 'rewritten description emphasizing relevance to this JD',
      'tech': ['tech1', 'tech2']
    }
  ],
  'experience': [
    {
      'role': 'job title',
      'company': 'company name', 
      'duration': 'dates',
      'bullets': ['rewritten bullet 1', 'rewritten bullet 2']
    }
  ],
  'education': [
    {
      'degree': 'degree name',
      'institution': 'institution name',
      'year': 'graduation year'
    }
  ]
}"

4. Parse the JSON response
5. Call generateTailoredResume(parsedData, ownerName, companyName)
6. This triggers a PDF download automatically

---

In popup.html, add a 5th section to the job detail area (or a button in the 
Scan tab) that appears when a job is selected:
- Button: "✨ Generate Tailored Resume"
- On click: call tailorResumeWithAI with current job's description
- Show loading state: "🦉 Tailoring your resume..."
- On complete: "✔ Downloaded!" 
```

**Done when:** Clicking "Generate Tailored Resume" on any job downloads a PDF named `YourName_Resume_CompanyName.pdf` with content reordered and rewritten for that specific job.

---

## Phase 8 — Polish & Final Testing
**Goal:** Smooth UX, no bugs, ready to show people.

**Cursor Prompt:**
```
Polish the NightOwl extension with these improvements:

1. CONTENT SCRIPT RESILIENCE:
   - LinkedIn updates their DOM often. Add a MutationObserver in content.js 
     that watches for new job cards being added to the list (infinite scroll).
   - When new cards appear, auto-score and badge them without requiring 
     a manual Scan click.
   - Re-run selectors with fallbacks: if primary selector finds 0 elements, 
     try alternate selectors before giving up.

2. POPUP UX:
   - Add a "Last scanned: X minutes ago" line under the scan button
   - Add a small jobs list in the Scan tab showing top 5 Must Apply jobs 
     with company name and score, each clickable (opens that job in the tab)
   - Scan button should show a spinner while scanning

3. ERROR HANDLING:
   - If Gemini API key is missing when trying to use AI features, 
     show a toast notification: "Add your Gemini key in the Keys tab"
   - If LinkedIn DOM structure changed and no cards found, show: 
     "No job cards detected. LinkedIn may have updated. Check console."
   - Wrap all API calls in try/catch with fallback to Groq

4. SETTINGS:
   - Add a "Reset All Data" button at the bottom of Keys tab
   - Add a toggle: "Auto-scan when page loads" (default off)
   - If auto-scan is on, content.js should trigger a scan 2 seconds 
     after linkedin.com/jobs/* loads

5. GITIGNORE:
   Ensure .gitignore includes:
   config.js, .env, *.env, secrets.js, *.crx, *.pem, *.zip, .DS_Store
```

**Done when:** Extension works smoothly end to end. New jobs auto-badge on scroll. Errors are handled gracefully.

---

## API Reference

### Gemini API (Primary)
```
Endpoint: https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=YOUR_KEY
Method: POST
Headers: Content-Type: application/json
Body: {
  "contents": [{ "parts": [{ "text": "your prompt" }] }],
  "generationConfig": { "temperature": 0.2 }
}
Response: data.candidates[0].content.parts[0].text
```

### Groq API (Fallback)
```
Endpoint: https://api.groq.com/openai/v1/chat/completions
Method: POST
Headers: Authorization: Bearer YOUR_KEY, Content-Type: application/json
Body: {
  "model": "llama-3.3-70b-versatile",
  "messages": [{ "role": "user", "content": "your prompt" }],
  "temperature": 0.2
}
Response: data.choices[0].message.content
```

### pdf-lib CDN
```html
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js"></script>
```

### pdf.js CDN (for reading uploaded resume)
```html
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
```

---

## Chrome Storage Keys Reference

| Key | Type | What it stores |
|-----|------|----------------|
| `geminiKey` | string | Gemini API key |
| `groqKey` | string | Groq API key |
| `filterRoles` | string | Comma-separated target roles |
| `filterLocations` | string | Comma-separated locations |
| `filterSkills` | string | Comma-separated skills |
| `filterBlacklist` | string | Comma-separated blacklist words |
| `filterStaleDays` | string | "7", "14", "21", or "30" |
| `resumeBase64` | string | Full PDF as base64 data URL |
| `resumeName` | string | Original filename |
| `resumeOwnerName` | string | Your name for PDF filename |
| `scanStats` | object | `{total, must, good, sus, skip}` |
| `autoScan` | boolean | Auto-scan on page load toggle |

---

## Testing Checklist

- [ ] Extension loads in Chrome with no console errors
- [ ] Popup opens, all 4 tabs render correctly
- [ ] Inputs save and reload after closing popup
- [ ] API keys save correctly (password field, not visible)
- [ ] Open LinkedIn Jobs → Scan → badges appear on job cards
- [ ] Must Apply badge is amber, Good Fit is green, Suspicious is orange, Skip is gray
- [ ] Hovering badge shows reasons tooltip
- [ ] Clicking a job updates badge with deeper AI analysis
- [ ] "Generate Tailored Resume" downloads a correctly named PDF
- [ ] PDF content is reordered/rewritten to match the job
- [ ] New jobs appearing on scroll get auto-badged (Phase 8)
- [ ] Works on LinkedIn job search, LinkedIn job recommendations
- [ ] No LinkedIn account warnings or flags after normal use

---

## Resume Tips for This Project

**One-liner:**
> "Built NightOwl — a Chrome Extension (MV3) that overlays AI-powered job scoring, fake company detection, and Gemini-based dynamic resume generation directly onto LinkedIn Jobs. Stack: JavaScript, Chrome Extension APIs, Gemini Pro API, pdf-lib."

**Interview talking points:**
- Why you built it (personal need, job hunt problem)
- The fake job detection heuristics you designed
- How the AI resume tailoring works (JD → Gemini → reordered JSON → PDF)
- MutationObserver for handling LinkedIn's infinite scroll
- Fallback architecture (Gemini → Groq) for reliability
