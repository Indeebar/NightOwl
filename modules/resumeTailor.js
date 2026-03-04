export async function analyzeJobWithAI(jobDescription, userSkills, userRoles) {
    const { geminiKey, groqKey } = await new Promise(resolve => {
        chrome.storage.local.get(['geminiKey', 'groqKey'], resolve);
    });

    if (!geminiKey && !groqKey) return null;

    const promptText = `You are a job application assistant. Analyze this job description and tell me how well it matches a candidate.

CANDIDATE SKILLS: ${userSkills}
TARGET ROLES: ${userRoles}

JOB DESCRIPTION:
${jobDescription.substring(0, 4000)}

Respond in this exact JSON format only, no markdown:
{
  "matchScore": 0-100,
  "matchReasons": ["reason1", "reason2"],
  "missingSkills": ["skill1", "skill2"],
  "verdict": "must_apply | good_fit | skip",
  "oneLineSummary": "brief summary of why or why not"
}`;

    if (geminiKey) {
        try {
            const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${geminiKey}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: promptText }] }],
                    generationConfig: { temperature: 0.2 }
                })
            });
            const data = await resp.json();
            if (data.candidates && data.candidates[0].content.parts[0].text) {
                let text = data.candidates[0].content.parts[0].text;
                text = text.replace(/```json/g, '').replace(/```/g, '').trim();
                return JSON.parse(text);
            }
        } catch (e) {
            console.error('Gemini fell back to Groq', e);
        }
    }

    if (groqKey) {
        try {
            const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${groqKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: 'llama-3.3-70b-versatile',
                    messages: [{ role: 'user', content: promptText }],
                    temperature: 0.2
                })
            });
            const data = await resp.json();
            if (data.choices && data.choices[0].message.content) {
                let text = data.choices[0].message.content;
                text = text.replace(/```json/g, '').replace(/```/g, '').trim();
                return JSON.parse(text);
            }
        } catch (e) {
            console.error('Groq failed too', e);
        }
    }

    return null;
}

export async function tailorResumeWithAI(jobDescription, resumeBase64, ownerName, companyName, generateTailoredResume) {
    const { geminiKey } = await new Promise(resolve => {
        chrome.storage.local.get(['geminiKey'], resolve);
    });

    if (!geminiKey) throw new Error('Missing Gemini Key');

    const pdfData = atob(resumeBase64.split(',')[1]);
    const pdf = await window.pdfjsLib.getDocument({ data: pdfData }).promise;
    let resumeText = '';
    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        resumeText += content.items.map(o => o.str).join(' ') + '\n';
    }

    const promptText = `You are an expert resume consultant. I have a job description and a candidate's resume. 
Rewrite and reorder the resume to best match this job. Emphasize relevant skills and projects. 
Rewrite bullet points to use keywords from the JD. Keep it truthful.

JOB DESCRIPTION:
${jobDescription.substring(0, 3000)}

CANDIDATE RESUME TEXT:
${resumeText.substring(0, 5000)}

Respond in this exact JSON only, no markdown:
{
  "summary": "rewritten 2-3 sentence summary tailored to this role",
  "skills": ["most relevant skill first", "other skills"],
  "projects": [
    {
      "name": "project name",
      "description": "rewritten description emphasizing relevance to this JD",
      "tech": ["tech1", "tech2"]
    }
  ],
  "experience": [
    {
      "role": "job title",
      "company": "company name", 
      "duration": "dates",
      "bullets": ["rewritten bullet 1", "rewritten bullet 2"]
    }
  ],
  "education": [
    {
      "degree": "degree name",
      "institution": "institution name",
      "year": "graduation year"
    }
  ]
}`;

    const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${geminiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            contents: [{ parts: [{ text: promptText }] }],
            generationConfig: { temperature: 0.2 }
        })
    });

    const data = await resp.json();
    if (data.candidates && data.candidates[0].content.parts[0].text) {
        let text = data.candidates[0].content.parts[0].text;
        text = text.replace(/```json/g, '').replace(/```/g, '').trim();
        const parsed = JSON.parse(text);

        await generateTailoredResume(parsed, ownerName, companyName);
    } else {
        throw new Error('AI generation failed');
    }
}
