import { tailorResumeWithAI } from '../modules/resumeTailor.js';

document.addEventListener('DOMContentLoaded', () => {
    // Tab Switching
    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => b.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));
            btn.classList.add('active');
            document.getElementById(btn.dataset.target).classList.add('active');
        });
    });

    // Elements
    const els = {
        roles: document.getElementById('filter-roles'),
        locations: document.getElementById('filter-locations'),
        skills: document.getElementById('filter-skills'),
        blacklist: document.getElementById('filter-blacklist'),
        stale: document.getElementById('filter-stale'),
        geminiKey: document.getElementById('key-gemini'),
        groqKey: document.getElementById('key-groq'),
        resumeOwner: document.getElementById('resume-owner'),
        resumeUpload: document.getElementById('resume-upload'),
        uploadZone: document.getElementById('upload-zone'),
        uploadText: document.getElementById('upload-text'),
        resumeName: document.getElementById('resume-name'),
        jobsScanned: document.getElementById('jobs-scanned'),
        statMust: document.getElementById('stat-must'),
        statGood: document.getElementById('stat-good'),
        statSus: document.getElementById('stat-sus'),
        statSkip: document.getElementById('stat-skip'),
        scanMessage: document.getElementById('scan-message'),
        btnTailorResume: document.getElementById('btn-tailor-resume'),
        tailorMessage: document.getElementById('tailor-message')
    };

    // Load Saved Data
    chrome.storage.local.get(null, (items) => {
        if (items.filterRoles) els.roles.value = items.filterRoles;
        if (items.filterLocations) els.locations.value = items.filterLocations;
        if (items.filterSkills) els.skills.value = items.filterSkills;
        if (items.filterBlacklist) els.blacklist.value = items.filterBlacklist;
        if (items.filterStaleDays) els.stale.value = items.filterStaleDays;
        if (items.geminiKey) els.geminiKey.value = items.geminiKey;
        if (items.groqKey) els.groqKey.value = items.groqKey;
        if (items.resumeOwnerName) els.resumeOwner.value = items.resumeOwnerName;
        if (items.resumeName) els.resumeName.textContent = items.resumeName;
        if (items.scanStats) {
            updateStatsUI(items.scanStats);
        }
    });

    // Show Toast
    function showToast() {
        const toast = document.getElementById('toast');
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 2000);
    }

    // Save Filters
    document.getElementById('btn-save-filters').addEventListener('click', () => {
        chrome.storage.local.set({
            filterRoles: els.roles.value,
            filterLocations: els.locations.value,
            filterSkills: els.skills.value,
            filterBlacklist: els.blacklist.value,
            filterStaleDays: els.stale.value,
        }, showToast);
    });

    // Save Keys
    document.getElementById('btn-save-keys').addEventListener('click', () => {
        chrome.storage.local.set({
            geminiKey: els.geminiKey.value,
            groqKey: els.groqKey.value,
        }, showToast);
    });

    // Save Resume Owner Name
    document.getElementById('btn-save-resume').addEventListener('click', () => {
        chrome.storage.local.set({
            resumeOwnerName: els.resumeOwner.value
        }, showToast);
    });

    // File Upload Handling
    els.uploadZone.addEventListener('click', () => els.resumeUpload.click());
    els.uploadZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        els.uploadZone.classList.add('dragover');
    });
    els.uploadZone.addEventListener('dragleave', () => {
        els.uploadZone.classList.remove('dragover');
    });
    els.uploadZone.addEventListener('drop', (e) => {
        e.preventDefault();
        els.uploadZone.classList.remove('dragover');
        if (e.dataTransfer.files.length) {
            handleFileUpload(e.dataTransfer.files[0]);
        }
    });
    els.resumeUpload.addEventListener('change', (e) => {
        if (e.target.files.length) {
            handleFileUpload(e.target.files[0]);
        }
    });

    function handleFileUpload(file) {
        if (file.type !== 'application/pdf') {
            alert('Please upload a PDF file.');
            return;
        }
        const reader = new FileReader();
        reader.onload = (e) => {
            const base64 = e.target.result;
            chrome.storage.local.set({
                resumeBase64: base64,
                resumeName: file.name
            }, () => {
                els.resumeName.textContent = file.name;
                showToast();
            });
        };
        reader.readAsDataURL(file);
    }

    // Scan Button Logic
    document.getElementById('btn-scan').addEventListener('click', async () => {
        els.scanMessage.textContent = '';
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

        if (!tab.url.includes('linkedin.com/jobs')) {
            els.scanMessage.textContent = '⚠️ Open LinkedIn Jobs first';
            return;
        }

        els.scanMessage.style.color = '#fff';
        els.scanMessage.textContent = 'Scanning...';

        chrome.tabs.sendMessage(tab.id, { action: 'SCAN_JOBS' }, (response) => {
            if (chrome.runtime.lastError) {
                els.scanMessage.style.color = '#fb923c';
                els.scanMessage.textContent = 'Error calling content script (Try reloading the page)';
                return;
            }
            if (response && response.stats) {
                els.scanMessage.textContent = '';
                chrome.storage.local.set({ scanStats: response.stats });
                updateStatsUI(response.stats);
            } else {
                els.scanMessage.style.color = '#fb923c';
                els.scanMessage.textContent = 'No jobs found or invalid response.';
            }
        });
    });

    function updateStatsUI(stats) {
        els.jobsScanned.textContent = stats.total || 0;
        els.statMust.textContent = stats.must || 0;
        els.statGood.textContent = stats.good || 0;
        els.statSus.textContent = stats.sus || 0;
        els.statSkip.textContent = stats.skip || 0;
    }

    // Tailor Resume Logic
    els.btnTailorResume.addEventListener('click', async () => {
        els.tailorMessage.style.color = '#fff';
        els.tailorMessage.textContent = '🦉 Tailoring your resume...';

        const { resumeBase64, resumeOwnerName } = await new Promise(resolve => {
            chrome.storage.local.get(['resumeBase64', 'resumeOwnerName'], resolve);
        });

        if (!resumeBase64) {
            els.tailorMessage.style.color = '#fb923c';
            els.tailorMessage.textContent = 'Upload a resume PDF first in the Resume tab!';
            return;
        }

        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab.url.includes('linkedin.com/jobs')) {
            els.tailorMessage.style.color = '#fb923c';
            els.tailorMessage.textContent = '⚠️ Open a LinkedIn Job first';
            return;
        }

        chrome.tabs.sendMessage(tab.id, { action: 'GET_CURRENT_JOB' }, async (resp) => {
            if (chrome.runtime.lastError || !resp || !resp.fullDescription) {
                els.tailorMessage.style.color = '#fb923c';
                els.tailorMessage.textContent = 'Select a specific job on the left panel to load its details.';
                return;
            }

            try {
                await tailorResumeWithAI(resp.fullDescription, resumeBase64, resumeOwnerName, resp.company, window.generateTailoredResume);
                els.tailorMessage.style.color = '#4ade80';
                els.tailorMessage.textContent = '✔ Downloaded!';
            } catch (err) {
                els.tailorMessage.style.color = '#fb923c';
                els.tailorMessage.textContent = err.message || 'Error generating resume';
                console.error(err);
            }
        });
    });
});

