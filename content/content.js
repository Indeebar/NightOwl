import { analyzeJobWithAI } from '../modules/resumeTailor.js';

window.nightowlJobs = window.nightowlJobs || {};
window.nightowlSettings = {};

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'SCAN_JOBS') {
        handleScanJobs(sendResponse);
        return true; // async response
    } else if (request.action === 'GET_CURRENT_JOB') {
        const panel = document.querySelector('.jobs-search__job-details--container') || document.querySelector('.job-details-jobs-unified-top-card__container');
        if (panel) {
            const descEl = panel.querySelector('#job-details') || panel.querySelector('.jobs-description');
            const fullDescription = descEl ? descEl.innerText.trim() : '';
            const cNameEl = panel.querySelector('.job-details-jobs-unified-top-card__company-name');
            const company = cNameEl ? cNameEl.innerText.trim() : 'Company';
            sendResponse({ fullDescription, company });
        } else {
            sendResponse(null);
        }
        return true;
    }
});

async function handleScanJobs(sendResponse) {
    window.nightowlSettings = await new Promise(resolve => {
        chrome.storage.local.get(null, resolve);
    });

    const selectors = [
        '.job-card-container',
        '.jobs-search-results__list-item',
        'li[data-occludable-job-id]'
    ];

    let cards = [];
    for (const selector of selectors) {
        cards = Array.from(document.querySelectorAll(selector));
        if (cards.length > 0) break;
    }

    const jobs = [];
    const stats = { total: 0, must: 0, good: 0, sus: 0, skip: 0 };

    cards.forEach(card => {
        if (card.dataset.nightowlProcessed === 'true') return;

        const titleEl = card.querySelector('.job-card-list__title') || card.querySelector('a.job-card-list__title') || card.querySelector('.artdeco-entity-lockup__title');
        const companyEl = card.querySelector('.job-card-container__company-name') || card.querySelector('.artdeco-entity-lockup__subtitle');
        const locationEl = card.querySelector('.job-card-container__metadata-item') || card.querySelector('.artdeco-entity-lockup__caption');
        const timeEl = card.querySelector('time');

        const title = titleEl ? titleEl.innerText.trim() : '';
        const company = companyEl ? companyEl.innerText.trim() : '';
        let location = locationEl ? locationEl.innerText.trim() : '';
        const rawTimeText = timeEl ? timeEl.innerText.trim() : '';
        const cardText = card.innerText || '';

        let timeText = rawTimeText;
        if (!timeText) {
            const match = cardText.match(/\d+\s*(minutes?|hours?|days?|weeks?|months?)\s*ago/i);
            if (match) timeText = match[0];
        }

        const promoted = cardText.includes('Promoted');

        let applicantCount = 0;
        const applicantMatch = cardText.match(/(\d+)\s+applicants?/i);
        if (applicantMatch) applicantCount = parseInt(applicantMatch[1], 10);

        let followerCount = 0;
        const followerMatch = cardText.match(/([\d,]+)\s+followers?/i);
        if (followerMatch) {
            followerCount = parseInt(followerMatch[1].replace(/,/g, ''), 10);
        }

        const jobId = card.dataset.jobId || 'job-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
        card.dataset.jobId = jobId;

        const jobData = {
            id: jobId,
            title,
            company,
            location,
            timeText,
            promoted,
            applicantCount,
            followerCount,
            cardText,
            deepScanned: false
        };

        const { score, tag, reasons, suspicion } = scoreJob(jobData, window.nightowlSettings);

        jobData.score = score;
        jobData.tag = tag;
        jobData.reasons = reasons;
        jobData.suspicion = suspicion;

        stats.total++;
        stats[tag]++;

        injectBadge(card, jobData);
        card.dataset.nightowlProcessed = 'true';

        window.nightowlJobs[jobId] = jobData;
        jobs.push(jobData);
    });

    sendResponse({ stats, jobs });
}

function scoreJob(job, settings) {
    let score = 50;
    let suspicion = job.suspicion || 0;
    const reasons = { good: [...(job.reasons?.good || [])], bad: [...(job.reasons?.bad || [])] };

    // Clear previous non-deep reasons if calculating from scratch, 
    // but for simplicity we will just recalculate the base score here and add deep score.
    if (!job.deepScanned) {
        reasons.good = [];
        reasons.bad = [];

        const roles = (settings.filterRoles || '').split(',').map(s => s.trim().toLowerCase()).filter(s => s);
        const locations = (settings.filterLocations || '').split(',').map(s => s.trim().toLowerCase()).filter(s => s);
        const blacklist = (settings.filterBlacklist || '').split(',').map(s => s.trim().toLowerCase()).filter(s => s);
        const staleDaysLimit = parseInt(settings.filterStaleDays || '14', 10);

        const titleLower = job.title.toLowerCase();
        const companyLower = job.company.toLowerCase();
        const locationLower = job.location.toLowerCase();
        const textLower = job.cardText.toLowerCase();

        if (roles.length > 0) {
            if (roles.some(r => titleLower.includes(r))) {
                score += 25; reasons.good.push("Role match");
            } else {
                score -= 15; reasons.bad.push("Role mismatch");
            }
        }

        if (locations.length > 0) {
            let locMatch = locations.some(l => locationLower.includes(l));
            if (!locMatch && locations.includes("remote") && textLower.includes("remote")) locMatch = true;
            if (locMatch) { score += 15; reasons.good.push("Location match"); }
            else { score -= 10; reasons.bad.push("Location mismatch"); }
        }

        if (blacklist.length > 0) {
            if (blacklist.some(b => titleLower.includes(b) || companyLower.includes(b))) {
                score -= 40; reasons.bad.push("Contains blacklisted term");
            }
        }

        let daysOld = 0;
        if (job.timeText) {
            const timeT = job.timeText.toLowerCase();
            if (timeT.includes('now') || timeT.includes('minute') || timeT.includes('hour')) {
                score += 20; reasons.good.push("Posted today");
            } else if (timeT.includes('yesterday') || timeT.includes('1 day')) {
                score += 10;
            } else {
                const dMatch = timeT.match(/(\d+)\s+(day|week|month)s?/);
                if (dMatch) {
                    let val = parseInt(dMatch[1], 10);
                    if (dMatch[2] === 'week') val *= 7; else if (dMatch[2] === 'month') val *= 30;
                    if (val >= staleDaysLimit) { score -= 20; reasons.bad.push(`Stale — ${val} days old`); }
                }
            }
        }

        if (job.applicantCount > 200) { score -= 10; reasons.bad.push(`${job.applicantCount} applicants`); }
        else if (job.applicantCount <= 25 && job.applicantCount > 0) { score += 10; reasons.good.push("Low competition"); }

        if (job.promoted && job.applicantCount > 500) { score -= 15; reasons.bad.push("Promoted + crowded"); }

        if (!job.company) suspicion += 30;
        if (job.followerCount > 0 && job.followerCount < 50) suspicion += 25;
        if (textLower.includes('invest') || textLower.includes('fee') || textLower.includes('deposit')) suspicion += 40;
    } else {
        // If deep scanned, preserve existing base score adjustments or recalculate full. 
        // Usually it's easier to just use the stored score and add deep edits.
        score = job.baseScore;
    }

    // Deep Scan Fake Signals
    if (job.deepScanned) {
        const descLower = (job.fullDescription || '').toLowerCase();

        if (job.externalApply) { suspicion += 20; reasons.bad.push("External apply link"); }
        const wordCount = descLower.split(/\s+/).length;
        if (wordCount > 0 && wordCount < 100) { suspicion += 20; reasons.bad.push("Vague description"); }
        if (descLower.includes('no experience needed') && descLower.includes('$')) { suspicion += 25; reasons.bad.push("Too good to be true"); }
        if (job.empCount === '1-10' && (job.title.toLowerCase().includes('director') || job.title.toLowerCase().includes('vp'))) { suspicion += 15; }

        if (/[A-Z]{4,}/.test(job.title) || (job.title.match(/[!?-_]/g) || []).length > 3) { suspicion += 15; }
    } else {
        job.baseScore = score; // store base score before deep modifications
    }

    let tag = 'skip';
    if (suspicion >= 40) {
        score -= 30;
        if (!reasons.bad.find(r => r.includes('Suspicious'))) reasons.bad.push(`Suspicious (${suspicion}% risk)`);
        tag = 'sus';
    } else {
        if (score > 100) score = 100;
        if (score < 0) score = 0;
        if (score >= 75) tag = 'must';
        else if (score >= 50) tag = 'good';
    }
    if (tag === 'sus') {
        if (score > 100) score = 100;
        if (score < 0) score = 0;
    }

    return { score, tag, reasons, suspicion };
}

function injectBadge(card, job) {
    let badge = card.querySelector('.nightowl-badge');
    if (!badge) {
        badge = document.createElement('div');
        card.style.position = 'relative';
        card.appendChild(badge);
    }

    badge.className = `nightowl-badge tg-${job.tag}`;

    let label = '❌ Skip';
    if (job.tag === 'must') label = '🔥 Must Apply';
    else if (job.tag === 'good') label = '✅ Good Fit';
    else if (job.tag === 'sus') label = '⚠️ Suspicious';

    const scorePill = `<span class="score-pill">${Math.round(job.score)}</span>`;

    badge.innerHTML = `${label} ${scorePill}
    <div class="nightowl-tooltip">
      ${job.aiLoading ? `<div style="color:#f5a623">🦉 AI Analyzing...</div>` : ''}
      ${job.aiSummary ? `<div style="margin-bottom:6px;font-weight:bold;color:#f5a623">${job.aiSummary}</div>` : ''}
      ${job.reasons.good.map(r => `<div class="rt-good">✓ ${r}</div>`).join('')}
      ${job.reasons.bad.map(r => `<div class="rt-bad">✗ ${r}</div>`).join('')}
      ${job.aiMissing ? `<div class="rt-bad" style="margin-top:4px">Missing: ${job.aiMissing.join(', ')}</div>` : ''}
    </div>
  `;

    badge.addEventListener('mouseenter', () => { badge.querySelector('.nightowl-tooltip').style.display = 'block'; });
    badge.addEventListener('mouseleave', () => { badge.querySelector('.nightowl-tooltip').style.display = 'none'; });
}

// Phase 5 & 6: Job card click listener
document.addEventListener('click', (e) => {
    const card = e.target.closest('.job-card-container') || e.target.closest('.jobs-search-results__list-item') || e.target.closest('li[data-occludable-job-id]');
    if (!card) return;

    const jobId = card.dataset.jobId;
    const job = window.nightowlJobs[jobId];
    if (!job || job.deepScanned) return;

    // Set loading state for AI
    job.aiLoading = true;
    injectBadge(card, job);

    // Wait 1500ms for detail panel to load
    setTimeout(async () => {
        const panel = document.querySelector('.jobs-search__job-details--container') || document.querySelector('.job-details-jobs-unified-top-card__container');
        if (!panel) {
            job.aiLoading = false;
            injectBadge(card, job);
            return;
        }

        // Extract deep info
        const descEl = panel.querySelector('#job-details') || panel.querySelector('.jobs-description');
        const fullDescription = descEl ? descEl.innerText.trim() : '';

        const applyBtn = panel.querySelector('.jobs-apply-button');
        const externalApply = applyBtn && !applyBtn.innerText.includes('Easy Apply');

        const empCountEl = panel.querySelector('.jobs-company__inline-information');
        const empCount = empCountEl ? (empCountEl.innerText.match(/([\d,-]+)\s+employees/i) || [])[1] : '';

        job.fullDescription = fullDescription;
        job.externalApply = externalApply;
        job.empCount = empCount;
        job.deepScanned = true;

        // Rescore with deep info
        const { score, tag, reasons, suspicion } = scoreJob(job, window.nightowlSettings);
        job.score = score;
        job.tag = tag;
        job.reasons = reasons;
        job.suspicion = suspicion;

        // Call AI if we have descriptions
        if (fullDescription) {
            try {
                const aiResult = await analyzeJobWithAI(
                    fullDescription,
                    window.nightowlSettings.filterSkills || '',
                    window.nightowlSettings.filterRoles || ''
                );

                if (aiResult) {
                    job.score = (job.score + aiResult.matchScore) / 2; // Average the scores
                    if (job.score >= 75) job.tag = 'must';
                    else if (job.score >= 50) job.tag = 'good';
                    else job.tag = 'skip';

                    if (aiResult.matchReasons) job.reasons.good.push(...aiResult.matchReasons);
                    job.aiSummary = aiResult.oneLineSummary;
                    job.aiMissing = aiResult.missingSkills;
                }
            } catch (err) {
                console.error('AI Analysis failed:', err);
            }
        }


        job.aiLoading = false;
        injectBadge(card, job);

    }, 1500);
});

// Phase 8: MutationObserver for infinite scroll
const observer = new MutationObserver((mutations) => {
    let hasNewNodes = false;
    for (const m of mutations) {
        if (m.addedNodes.length > 0) hasNewNodes = true;
    }
    if (hasNewNodes && window.nightowlSettings && Object.keys(window.nightowlSettings).length > 0) {
        clearTimeout(window.nightowlDebounce);
        window.nightowlDebounce = setTimeout(() => {
            handleScanJobs((res) => {
                if (chrome.runtime?.sendMessage) {
                    chrome.runtime.sendMessage({ action: 'UPDATE_STATS', stats: res.stats }).catch(() => { });
                }
            });
        }, 1500);
    }
});
observer.observe(document.body, { childList: true, subtree: true });
