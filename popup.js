/**
 * popup.js — JobHarvest Chrome Extension
 * Complete version with pagination support and enhanced UI
 */

// ─── State ───────────────────────────────────────────────────────────────────
let scrapedJobs  = [];
let isScraping   = false;
let activeTabId  = null;
let currentPage  = 0;
let totalPages   = 0;

// ─── DOM refs ────────────────────────────────────────────────────────────────
const btnStart       = document.getElementById('btnStart');
const btnStop        = document.getElementById('btnStop');
const btnDownload    = document.getElementById('btnDownload');
const btnDownloadMain= document.getElementById('btnDownloadMain');
const controlRow     = document.getElementById('controlRow');
const statusText     = document.getElementById('statusText');
const progressBar    = document.getElementById('progressBar');
const jobCount       = document.getElementById('jobCount');
const footerCount    = document.getElementById('footerCount');
const logStream      = document.getElementById('logStream');
const platformName   = document.getElementById('platformName');
const platformDot    = document.getElementById('platformDot');
const maxJobsInput   = document.getElementById('maxJobs');
const scrollFirstChk = document.getElementById('scrollFirst');

// ─── Platform detection map ───────────────────────────────────────────────────
const PLATFORMS = [
  { host: 'linkedin.com',    label: 'LinkedIn'      },
  { host: 'indeed.com',      label: 'Indeed'        },
  { host: 'glassdoor.com',   label: 'Glassdoor'     },
  { host: 'glassdoor.co.uk', label: 'Glassdoor UK'  },
  { host: 'seek.com.au',     label: 'Seek'          },
  { host: 'monster.com',     label: 'Monster'       },
  { host: 'ziprecruiter.com',label: 'ZipRecruiter'  },
  { host: 'lever.co',        label: 'Lever'         },
  { host: 'greenhouse.io',   label: 'Greenhouse'    },
  { host: 'wellfound.com',   label: 'Wellfound'     },
  { host: 'workatastartup.com',label:'Work at a Startup'},
  { host: 'remoteok.com',    label: 'RemoteOK'      },
  { host: 'weworkremotely.com',label:'We Work Remotely'},
  { host: 'workday.com',     label: 'Workday'       },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────
function detectPlatform(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    const found = PLATFORMS.find(p => host.includes(p.host));
    return found ? found.label : null;
  } catch {
    return null;
  }
}

function updatePlatformBadge(url) {
  const label = detectPlatform(url);
  if (label) {
    platformName.textContent = label;
    platformDot.className = 'platform-dot';
  } else {
    platformName.textContent = 'Unsupported page';
    platformDot.className = 'platform-dot unknown';
  }
}

function setStatus(msg, type = '') {
  statusText.textContent = msg;
  statusText.className = 'status-text ' + type;
}

function setProgress(pct, indeterminate = false) {
  if (indeterminate) {
    progressBar.className = 'progress-bar indeterminate';
  } else {
    progressBar.className = 'progress-bar';
    progressBar.style.width = Math.min(pct, 100) + '%';
  }
}

function appendLog(msg, type = '') {
  logStream.classList.add('visible');
  const line = document.createElement('div');
  line.className = 'log-line ' + type;
  line.textContent = msg;
  logStream.appendChild(line);
  logStream.scrollTop = logStream.scrollHeight;
  // Keep log to 50 lines max
  if (logStream.children.length > 50) {
    logStream.removeChild(logStream.firstChild);
  }
}

function updateCount(n) {
  const count = n || 0;
  jobCount.textContent = count + (count === 1 ? ' job' : ' jobs');
  footerCount.textContent = count > 0 ? count + ' harvested' : '';
}

function enterScrapingState() {
  isScraping = true;
  btnStart.disabled = true;
  btnStart.innerHTML = '<span>⏳</span> Scraping...';
  controlRow.style.display = 'flex';
  btnDownloadMain.style.display = 'none';
  setProgress(0, true);
  logStream.innerHTML = '';
  logStream.classList.add('visible');
  currentPage = 0;
  totalPages = 0;
}

function exitScrapingState() {
  isScraping = false;
  btnStart.disabled = false;
  btnStart.innerHTML = '<span>▶</span> Start Scraping';
  controlRow.style.display = 'none';
  btnDownloadMain.style.display = '';
  setProgress(0);
}

// ─── CSV generation with new format ────────────────────────────────────────
function csvEscape(val) {
  if (val === null || val === undefined) return '';
  const str = String(val).replace(/\r\n/g, '\n').replace(/\n/g, ' ');
  // Handle formula injection
  const formulaPrefix = ['=', '+', '-', '@'];
  if (formulaPrefix.includes(str.trim().charAt(0))) {
    return '"' + "'" + str.replace(/"/g, '""') + '"';
  }
  return '"' + str.replace(/"/g, '""') + '"';
}

function jobsToCSV(jobs) {
  const headers = [
    'No',
    'Date',
    'Site Link',
    'Company',
    'Job Title',
    'Company Link',
    'Location',
    'Job URL',
    'Date Posted',
    'Seniority Level',
    'Salary',
    'Job Type',
    'Job Description',
    'Platform',
    'Page',
    'Scraped At'
  ];
  
  const rows = [headers.map(csvEscape).join(',')];

  for (const job of jobs) {
    rows.push([
      job.no || '',
      job.date || '',
      job.siteLink || '',
      job.company || '',
      job.jobTitle || '',
      job.companyLink || '',
      job.location || '',
      job.jobUrl || '',
      job.datePosted || '',
      job.seniorityLevel || '',
      job.salary || '',
      job.jobType || '',
      job.description || '',
      job.platform || '',
      job.page || '',
      job.scrapedAt || '',
    ].map(csvEscape).join(','));
  }

  return rows.join('\r\n');
}

function downloadCSV(jobs) {
  if (!jobs || jobs.length === 0) {
    setStatus('No jobs to download.', 'warning');
    return;
  }
  const csv = jobsToCSV(jobs);
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const ts = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  a.href = url;
  a.download = `jobs-harvest-${ts}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ─── Messaging ────────────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender) => {
  switch (msg.type) {
    case 'SCRAPE_PROGRESS':
      setStatus(msg.text || 'Working…', 'active');
      if (typeof msg.pct === 'number') setProgress(msg.pct);
      if (msg.log) appendLog(msg.log, msg.logType || '');
      if (typeof msg.count === 'number') {
        updateCount(msg.count);
        btnDownload.disabled = msg.count === 0;
        btnDownloadMain.disabled = msg.count === 0;
      }
      break;

    case 'SCRAPE_DONE':
      scrapedJobs = msg.jobs || [];
      const pages = msg.pagesScraped || 1;
      exitScrapingState();
      setStatus(`✅ Done — ${scrapedJobs.length} jobs from ${pages} page(s).`, 'success');
      setProgress(100);
      updateCount(scrapedJobs.length);
      appendLog(`✅ Finished. ${scrapedJobs.length} jobs from ${pages} pages.`, 'ok');
      btnDownload.disabled = scrapedJobs.length === 0;
      btnDownloadMain.disabled = scrapedJobs.length === 0;
      chrome.storage.local.set({ lastScrape: scrapedJobs });
      break;

    case 'SCRAPE_ERROR':
      exitScrapingState();
      setStatus('❌ Error: ' + (msg.error || 'Unknown error'), 'error');
      setProgress(0);
      appendLog('❌ ' + (msg.error || 'Unknown error'), 'err');
      break;

    case 'SCRAPE_STOPPED':
      scrapedJobs = msg.jobs || [];
      const stoppedPages = msg.pagesScraped || 1;
      exitScrapingState();
      setStatus(`⏹ Stopped — ${scrapedJobs.length} jobs from ${stoppedPages} page(s).`, 'warning');
      setProgress(0);
      appendLog(`⏹ Stopped by user. ${scrapedJobs.length} jobs retained.`, 'warn');
      btnDownload.disabled = scrapedJobs.length === 0;
      btnDownloadMain.disabled = scrapedJobs.length === 0;
      chrome.storage.local.set({ lastScrape: scrapedJobs });
      break;
  }
});

// ─── Button handlers ──────────────────────────────────────────────────────────
btnStart.addEventListener('click', async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) { 
      setStatus('❌ No active tab found.', 'error'); 
      return; 
    }

    activeTabId = tab.id;
    const platform = detectPlatform(tab.url || '');

    if (!platform) {
      setStatus('⚠️ Navigate to a supported job board first.', 'warning');
      return;
    }

    // Reset state
    scrapedJobs = [];
    currentPage = 0;
    totalPages = 0;
    updateCount(0);
    btnDownload.disabled = true;
    btnDownloadMain.disabled = true;

    enterScrapingState();
    setStatus('🔄 Injecting scraper…', 'active');

    // Inject content script if needed
    try {
      await chrome.scripting.executeScript({
        target: { tabId: activeTabId },
        files: ['content.js'],
      });
      await new Promise(resolve => setTimeout(resolve, 500));
    } catch (err) {
      // Script likely already injected
    }

    const options = {
      maxJobs: parseInt(maxJobsInput.value, 10) || 50,
      scrollFirst: scrollFirstChk.checked,
      platform,
    };

    // Send start message
    chrome.tabs.sendMessage(activeTabId, { type: 'START_SCRAPE', options }, (response) => {
      if (chrome.runtime.lastError) {
        exitScrapingState();
        setStatus('❌ Could not reach content script. Refresh the page and try again.', 'error');
        appendLog('❌ Content script not responding. Please refresh the page.', 'err');
      }
    });

  } catch (err) {
    exitScrapingState();
    setStatus('❌ Unexpected error: ' + err.message, 'error');
    appendLog('❌ ' + err.message, 'err');
  }
});

btnStop.addEventListener('click', () => {
  if (activeTabId) {
    chrome.tabs.sendMessage(activeTabId, { type: 'STOP_SCRAPE' });
    setStatus('⏹ Stopping…', 'warning');
    appendLog('⏹ Stop requested...', 'warn');
  }
});

btnDownload.addEventListener('click', () => downloadCSV(scrapedJobs));
btnDownloadMain.addEventListener('click', () => downloadCSV(scrapedJobs));

// ─── Init ─────────────────────────────────────────────────────────────────────
(async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) updatePlatformBadge(tab.url);
  } catch { /* ignore */ }

  // Restore previous session
  chrome.storage.local.get('lastScrape', ({ lastScrape }) => {
    if (lastScrape && lastScrape.length > 0) {
      scrapedJobs = lastScrape;
      updateCount(scrapedJobs.length);
      btnDownloadMain.disabled = false;
      appendLog(`↩ Previous session: ${scrapedJobs.length} jobs available for download.`, 'ok');
      logStream.classList.add('visible');
    }
  });

  // Validate maxJobs input
  maxJobsInput.addEventListener('change', () => {
    let val = parseInt(maxJobsInput.value, 10);
    if (isNaN(val) || val < 5) maxJobsInput.value = 5;
    if (val > 500) maxJobsInput.value = 500;
  });
})();

// ─── Keyboard shortcuts ──────────────────────────────────────────────────────
document.addEventListener('keydown', (e) => {
  // Ctrl+Enter to start
  if (e.ctrlKey && e.key === 'Enter' && !btnStart.disabled) {
    btnStart.click();
  }
  // Escape to stop
  if (e.key === 'Escape' && isScraping) {
    btnStop.click();
  }
});

console.log('[JobHarvest] Popup ready!');