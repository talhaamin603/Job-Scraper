/**
 * content.js — JobHarvest Chrome Extension
 * Enhanced with pagination support and better extraction
 */

(function () {
  'use strict';

  // ─── Guard: prevent double-injection ──────────────────────────────────────
  if (window.__jobHarvestActive) return;
  window.__jobHarvestActive = true;

  // ─── Mutable scraping state ───────────────────────────────────────────────
  let stopRequested = false;
  let scrapedJobs   = [];
  let totalPagesScraped = 0;

  // ─── Utility: sleep with randomised jitter ────────────────────────────────
  function sleep(minMs = 1800, maxMs = 3500) {
    const ms = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function shortSleep() { return sleep(400, 900); }

  // ─── Utility: safe text extraction ───────────────────────────────────────
  function getText(root, selectors) {
    for (const sel of selectors) {
      try {
        const el = root.querySelector(sel);
        if (el) {
          const text = (el.innerText || el.textContent || '').trim();
          if (text) return text;
        }
      } catch { /* skip */ }
    }
    return '';
  }

  function getHref(root, selectors) {
    for (const sel of selectors) {
      try {
        const el = root.querySelector(sel);
        if (el) {
          const href = el.href || el.getAttribute('href') || '';
          if (href) return href.startsWith('http') ? href : location.origin + href;
        }
      } catch { /* skip */ }
    }
    return location.href;
  }

  // ─── ENHANCED: Extract company website from description ──────────────────
  function extractCompanyWebsite(description) {
    if (!description) return 'N/A';
    
    const cleanDesc = description.replace(/\s+/g, ' ');
    
    const patterns = [
      /(?:website|site|company site|our site|visit|check out)\s*[:.]?\s*(?:https?:\/\/)?(?:www\.)?([a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\.[a-zA-Z]{2,})?)/i,
      /(?:https?:\/\/)?(?:www\.)?([a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\.[a-zA-Z]{2,})?)\s*(?:is our|is the|our|website|site|homepage|company)/i,
      /\b([a-zA-Z0-9-]+\.(?:com|org|net|io|ai|co|us|uk|ca|au|de|fr|jp|cn|in|br|mx|it|es|nl|se|no|fi|dk|ch|at|be|ie|nz|sg|hk|il|za|ru|pl|cz|gr|pt|hu|ro|sa|ae|my|ph|vn|th|id|tr|eg|ng|ke))\b/i,
      /\(?\s*(?:www\.)?([a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\.[a-zA-Z]{2,})?)\s*\)?/i,
      /at\s+(?:www\.)?([a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\.[a-zA-Z]{2,})?)/i,
    ];
    
    for (const pattern of patterns) {
      const match = cleanDesc.match(pattern);
      if (match) {
        let domain = match[1] || match[0];
        domain = domain.replace(/^www\./, '').replace(/^https?:\/\//, '');
        domain = domain.replace(/[.,;:!?)]$/, '');
        if (!domain.startsWith('http')) {
          domain = 'https://' + domain;
        }
        return domain;
      }
    }
    
    return 'N/A';
  }

  // ─── ENHANCED: Extract salary from description ──────────────────────────
  function extractSalary(description) {
    if (!description) return 'N/A';
    
    const cleanDesc = description.replace(/\s+/g, ' ');
    
    const patterns = [
      /\$\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})?\s*-\s*\$\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})?\s*(?:per year|annually|annual|year|\/year|p\.?a\.?|p\/a)/i,
      /\$\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})?\s*(?:per year|annually|annual|year|\/year|p\.?a\.?|p\/a)/i,
      /\$\s*\d{1,3}(?:\.\d{1,2})?\s*k\s*-\s*\$\s*\d{1,3}(?:\.\d{1,2})?\s*k/i,
      /\$\s*\d{1,3}(?:\.\d{1,2})?\s*k/i,
      /(?:salary|pay|compensation|range)\s*[:.]?\s*\$\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})?\s*-\s*\$\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})?/i,
      /(?:salary|pay|compensation|range)\s*[:.]?\s*\$\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})?/i,
      /(?:national|market|pay)\s+range\s*[:.]?\s*\$\s*[\d,]+\s*-\s*\$\s*[\d,]+/i,
      /\$\s*\d{1,3}(?:\.\d{2})?\s*-\s*\$\s*\d{1,3}(?:\.\d{2})?\s*(?:per hour|hourly|hr|\/hr)/i,
      /\$\s*[\d,]+(?:\.\d{2})?\s*\/\s*m(?:o|onth)\s*-\s*\$\s*[\d,]+(?:\.\d{2})?\s*\/\s*m(?:o|onth)/i,
      /\$\s*[\d,]+(?:\.\d{2})?\s*\/\s*m(?:o|onth)/i,
      /compensation\s+(?:range|ranges)?\s*(?:from)?\s*\$\s*[\d,]+\s*(?:to|-)\s*\$\s*[\d,]+/i,
      /\$\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})?\s*[-–]\s*\$\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})?/,
      /\$\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})?(?=\s*(?:per|annually|annual|year|salary|pay|compensation|k))/i,
    ];
    
    for (const pattern of patterns) {
      const match = cleanDesc.match(pattern);
      if (match) {
        return match[0].trim();
      }
    }
    
    return 'N/A';
  }

  // ─── ENHANCED: Extract company name from description ─────────────────────
  function extractCompanyNameFromDescription(description) {
    if (!description) return null;
    
    const cleanDesc = description.replace(/\s+/g, ' ');
    
    const patterns = [
      /(?:about|join|work at)\s+(?:the\s+)?(?:company|firm)?\s*[:.]?\s*([A-Z][A-Za-z0-9\s&.,'-]{2,50}?)(?:\s+(?:is|are|has|was|will|we|company|founded|headquartered|since|for|\(|,|\.|and|with|of|in|to))/i,
      /(?:company|firm|organization)\s+[:.]?\s+([A-Z][A-Za-z0-9\s&.,'-]{2,50}?)(?:\s+\(|\.|,|and|is|was|has|will|for|with|of|in|to)/i,
      /(?:we are|we're)\s+([A-Z][A-Za-z0-9\s&.,'-]{2,50}?)(?:\s+[,.]|$|\.)/i,
      /^([A-Z][A-Za-z0-9\s&.,'-]{2,50}?)\s+(?:is|are|has|was|will|we|company|founded|headquartered|since|for|\(|,)/i,
    ];
    
    for (const pattern of patterns) {
      const match = cleanDesc.match(pattern);
      if (match && match[1] && match[1].length < 100 && match[1].length > 2) {
        return match[1].trim();
      }
    }
    
    return null;
  }

  // ─── ENHANCED: Extract seniority level from description ──────────────────
  function extractSeniorityFromDescription(description) {
    if (!description) return 'N/A';
    
    const cleanDesc = description.toLowerCase();
    
    const levels = [
      { pattern: /\b(entry[- ]?level|junior|associate|0[-–]2 years|recent graduate|early career)\b/, value: 'Entry Level' },
      { pattern: /\b(mid[- ]?level|intermediate|3[-–]5 years|2[-–]5 years)\b/, value: 'Mid Level' },
      { pattern: /\b(senior|sr\.?|lead|principal|staff|5\+ years|7\+ years|experienced)\b/, value: 'Senior Level' },
      { pattern: /\b(manager|director|head of|vp|vice president|executive|chief)\b/, value: 'Management' },
    ];
    
    for (const level of levels) {
      if (level.pattern.test(cleanDesc)) {
        return level.value;
      }
    }
    
    return 'N/A';
  }

  // ─── ENHANCED: Extract job type from description ─────────────────────────
  function extractJobTypeFromDescription(description) {
    if (!description) return 'N/A';
    
    const cleanDesc = description.toLowerCase();
    
    const types = [
      { pattern: /\b(remote|work from home|virtual|telecommute|home[- ]?based|fully remote)\b/, value: 'Remote' },
      { pattern: /\b(hybrid|flexible|mixed|partially remote|some remote|3 days|2 days)\b/, value: 'Hybrid' },
      { pattern: /\b(on[- ]?site|on[- ]?premises|in[- ]?person|office|onsite|in office)\b/, value: 'On-site' },
      { pattern: /\b(full[- ]?time|fulltime|permanent)\b/, value: 'Full-time' },
      { pattern: /\b(part[- ]?time|parttime|flexible hours)\b/, value: 'Part-time' },
      { pattern: /\b(contract|consultant|freelance|temporary|temp|fixed[- ]?term)\b/, value: 'Contract' },
      { pattern: /\b(internship|intern|trainee|apprentice|co[- ]?op)\b/, value: 'Internship' },
    ];
    
    for (const type of types) {
      if (type.pattern.test(cleanDesc)) {
        return type.value;
      }
    }
    
    return 'N/A';
  }

  // ─── NEW: Find and click next page button ────────────────────────────────
  function findAndClickNextPage() {
    // LinkedIn next page selectors
    const selectors = [
      // LinkedIn
      'button[aria-label="Next"]',
      'button[data-test-pagination-next-btn]',
      '.artdeco-pagination__button--next',
      'button[aria-label*="next"]',
      'a[aria-label="Next"]',
      
      // Indeed
      'a[data-testid="pagination-next"]',
      'a[aria-label="Next Page"]',
      '.pagination-next a',
      
      // Generic
      'a.next:not([disabled])',
      'a[rel="next"]',
      'button.next:not([disabled])',
      '[class*="pagination"] a:last-child:not([disabled])',
      '[class*="pagination"] button:last-child:not([disabled])',
      'a:contains("Next")',
      'button:contains("Next")',
    ];
    
    for (const selector of selectors) {
      try {
        // Try exact match
        let el = document.querySelector(selector);
        if (el && !el.disabled && el.offsetParent !== null) {
          el.click();
          return true;
        }
        
        // Try finding by text content
        const allButtons = document.querySelectorAll('button, a');
        for (const btn of allButtons) {
          const text = (btn.textContent || '').toLowerCase().trim();
          if ((text === 'next' || text.includes('next page') || text.includes('next ›') || text.includes('›')) && 
              !btn.disabled && btn.offsetParent !== null) {
            btn.click();
            return true;
          }
        }
      } catch { /* skip */ }
    }
    
    return false;
  }

  // ─── NEW: Check if there's a next page ──────────────────────────────────
  function hasNextPage() {
    const selectors = [
      'button[aria-label="Next"]:not([disabled])',
      'button[data-test-pagination-next-btn]:not([disabled])',
      '.artdeco-pagination__button--next:not([disabled])',
      'a[data-testid="pagination-next"]:not([disabled])',
      'a[rel="next"]',
      'button.next:not([disabled])',
      '[class*="pagination"] a:last-child:not([disabled])',
      '[class*="pagination"] button:last-child:not([disabled])',
    ];
    
    for (const selector of selectors) {
      try {
        const el = document.querySelector(selector);
        if (el && !el.disabled && el.offsetParent !== null) {
          return true;
        }
      } catch { /* skip */ }
    }
    
    // Check by text
    try {
      const allButtons = document.querySelectorAll('button, a');
      for (const btn of allButtons) {
        const text = (btn.textContent || '').toLowerCase().trim();
        if ((text === 'next' || text.includes('next page') || text.includes('next ›') || text.includes('›')) && 
            !btn.disabled && btn.offsetParent !== null) {
          return true;
        }
      }
    } catch { /* skip */ }
    
    return false;
  }

  // ─── NEW: Wait for page to load after navigation ──────────────────────────
  async function waitForPageLoad(timeoutMs = 10000) {
    const startTime = Date.now();
    
    // Wait for network to be idle
    while (Date.now() - startTime < timeoutMs) {
      // Check if new content has loaded
      const cards = document.querySelectorAll('.jobs-search-results__list-item, .job-card-container, .job_seen_beacon');
      if (cards.length > 0) {
        await sleep(1000, 2000); // Extra wait for lazy loading
        return true;
      }
      await sleep(500, 1000);
    }
    return false;
  }

  // ─── Smooth scrolling helper ──────────────────────────────────────────────
  async function smoothScrollToBottom(el) {
    if (!el) return;
    const step = Math.floor(el.scrollHeight / 12) || 300;
    let current = el.scrollTop;

    while (current < el.scrollHeight - el.clientHeight - 5) {
      current = Math.min(current + step, el.scrollHeight);
      el.scrollTo({ top: current, behavior: 'smooth' });
      await sleep(280, 600);
    }
  }

  // ─── Progress reporter ────────────────────────────────────────────────────
  function report(text, pct, log, logType, count) {
    chrome.runtime.sendMessage({
      type: 'SCRAPE_PROGRESS',
      text,
      pct,
      log,
      logType,
      count: count !== undefined ? count : scrapedJobs.length,
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  PLATFORM SELECTOR CONFIGS
  // ═══════════════════════════════════════════════════════════════════════════

  const PLATFORM_CONFIGS = {
    LinkedIn: {
      listContainer: [
        '.jobs-search-results-list',
        '.scaffold-layout__list',
        '[data-view-name="job-search-results-list"]',
        '.jobs-search__results-list',
      ],
      cardItems: [
        '.jobs-search-results__list-item',
        '.job-card-container',
        'li.ember-view.occludable-update',
        '.jobs-search-results-list li',
      ],
      detailPane: [
        '.jobs-search__job-details--container',
        '.job-view-layout',
        '.jobs-details',
        '.jobs-unified-top-card',
      ],
      title: [
        '.job-card-list__title',
        '.job-card-container__link strong',
        '.artdeco-entity-lockup__title',
        'h3.job-card-list__title',
      ],
      company: [
        '.job-card-container__primary-description',
        '.artdeco-entity-lockup__subtitle span',
        '.job-card-list__company-name',
      ],
      location: [
        '.job-card-container__metadata-item',
        '.artdeco-entity-lockup__caption',
        '.job-card-list__insight-text',
      ],
      link: [
        '.job-card-container__link',
        '.job-card-list__title a',
        'a.job-card-container__link',
      ],
      description: [
        '.jobs-description-content__text',
        '.jobs-description__content',
        '.job-view-layout .jobs-box__html-content',
        '#job-details',
        '.jobs-description',
      ],
      datePosted: [
        '.jobs-unified-top-card__posted-date',
        '.tvm__text--positive',
        'span[aria-label*="ago"]',
        '.jobs-details-top-card__listed-status',
      ],
      seniority: [
        '.jobs-unified-top-card__job-insight span',
        '[data-test-id="workplaceTypes"]',
        '.job-criteria-item__text',
        'li.jobs-unified-top-card__job-insight span',
      ],
      salary: [
        '.compensation__salary-info',
        '.salary-main-rail__formatted-salary',
        '.jobs-unified-top-card__salary-info',
      ],
      jobType: [
        '.jobs-unified-top-card__workplace-type',
        '.job-criteria__text--criteria',
      ],
      clickTarget: [
        '.job-card-container__link',
        '.job-card-list__title',
        'a.job-card-container__link',
      ],
      waitAfterClick: 2200,
    },
    // Add other platforms as needed...
  };

  // ─── Platform config resolver ─────────────────────────────────────────────
  function getConfig(platform) {
    return PLATFORM_CONFIGS[platform] || null;
  }

  // ─── List container finder ────────────────────────────────────────────────
  function findListContainer(config) {
    for (const sel of config.listContainer) {
      try {
        const el = document.querySelector(sel);
        if (el) return el;
      } catch { /* skip */ }
    }
    return null;
  }

  // ─── Card item finder ─────────────────────────────────────────────────────
  function findCardItems(container, config, max) {
    for (const sel of config.cardItems) {
      try {
        const items = (container || document).querySelectorAll(sel);
        if (items.length > 0) {
          return Array.from(items).slice(0, max);
        }
      } catch { /* skip */ }
    }
    return [];
  }

  // ─── Detail pane waiter ───────────────────────────────────────────────────
  async function waitForDetailPane(config, timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      for (const sel of config.detailPane) {
        try {
          const el = document.querySelector(sel);
          if (el && (el.innerText || '').trim().length > 30) return el;
        } catch { /* skip */ }
      }
      await shortSleep();
    }
    return null;
  }

  // ─── Detail pane reader ──────────────────────────────────────────────────
  function readDetailPane(config) {
    const desc = getText(document, config.description);
    
    const companyWebsite = extractCompanyWebsite(desc);
    const salaryFromDesc = extractSalary(desc);
    const companyFromDesc = extractCompanyNameFromDescription(desc);
    const seniorityFromDesc = extractSeniorityFromDescription(desc);
    const jobTypeFromDesc = extractJobTypeFromDescription(desc);
    
    const datePosted = getText(document, config.datePosted);
    const seniority = getText(document, config.seniority);
    const salary = getText(document, config.salary);
    const jobType = getText(document, config.jobType);
    
    return { 
      description: desc, 
      datePosted, 
      seniorityLevel: seniority || seniorityFromDesc,
      salary: salary || salaryFromDesc,
      jobType: jobType || jobTypeFromDesc,
      companyWebsite,
      companyFromDesc
    };
  }

  // ─── Card data extractor ──────────────────────────────────────────────────
  function extractCardData(card, config) {
    const title = getText(card, config.title);
    const company = getText(card, config.company);
    const location = getText(card, config.location);
    const url = getHref(card, config.link);
    const salary = getText(card, config.salary);
    const jobType = getText(card, config.jobType);
    return { title, company, location, url, salary, jobType };
  }

  // ─── Click a card ─────────────────────────────────────────────────────────
  function clickCard(card, config) {
    for (const sel of config.clickTarget) {
      try {
        const el = card.querySelector(sel);
        if (el) { el.click(); return true; }
      } catch { /* skip */ }
    }
    card.click();
    return true;
  }

  // ─── Scroll card into view ────────────────────────────────────────────────
  function scrollIntoViewSmooth(el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // ─── NEW: Scrape a single page ──────────────────────────────────────────
  async function scrapePage(config, maxJobs, pageNum) {
    const listContainer = findListContainer(config);
    
    if (!listContainer && pageNum === 1) {
      return { cards: [], hasNext: false };
    }
    
    if (!listContainer) {
      return { cards: [], hasNext: false };
    }
    
    // Scroll to load all jobs on this page
    report(`Scrolling page ${pageNum} to load jobs…`, Math.min(5 + (pageNum - 1) * 2, 15), `Page ${pageNum}: scrolling…`, '');
    await smoothScrollToBottom(listContainer);
    listContainer.scrollTo({ top: 0, behavior: 'smooth' });
    await sleep(700, 1200);
    
    // Find cards
    let cards = findCardItems(listContainer, config, maxJobs);
    if (cards.length === 0) {
      cards = findCardItems(document, config, maxJobs);
    }
    
    // Check if there's a next page
    const hasNext = hasNextPage();
    
    return { cards, hasNext };
  }

  // ─── NEW: Process cards on a page ────────────────────────────────────────
  async function processPageCards(cards, config, pageNum, startIndex, maxJobs) {
    let processedCount = 0;
    
    for (let i = 0; i < cards.length; i++) {
      if (stopRequested) {
        return false;
      }
      
      // Check if we've reached max jobs
      if (scrapedJobs.length >= maxJobs) {
        report(`Reached max jobs limit (${maxJobs})`, 100, `✓ Reached limit of ${maxJobs} jobs`, 'ok');
        return false;
      }

      const card = cards[i];
      const globalIndex = startIndex + i;
      const totalCards = Math.min(maxJobs, cards.length * 5); // Estimate
      const pct = Math.round(10 + (globalIndex / totalCards) * 80);
      
      report(`Scraping job ${scrapedJobs.length + 1} of ${maxJobs} (Page ${pageNum})…`, 
             pct, `Page ${pageNum}, card ${i + 1}: clicking…`);

      try {
        scrollIntoViewSmooth(card);
        await shortSleep();

        const cardData = extractCardData(card, config);
        clickCard(card, config);

        await sleep(
          Math.max(config.waitAfterClick - 400, 600),
          config.waitAfterClick + 800,
        );

        await waitForDetailPane(config);
        const detailData = readDetailPane(config);

        const finalCompany = cardData.company !== 'N/A' && cardData.company !== '' ? cardData.company : 
                           (detailData.companyFromDesc || 'N/A');
        
        const finalSalary = detailData.salary !== 'N/A' ? detailData.salary : 
                           (cardData.salary || 'N/A');
        
        const finalJobType = detailData.jobType !== 'N/A' ? detailData.jobType : 
                            (cardData.jobType || 'N/A');

        const job = {
          no: scrapedJobs.length + 1,
          date: new Date().toISOString().split('T')[0],
          siteLink: location.origin,
          company: finalCompany,
          jobTitle: cardData.title || 'N/A',
          companyLink: detailData.companyWebsite || 'N/A',
          location: cardData.location || 'N/A',
          jobUrl: cardData.url || location.href,
          datePosted: detailData.datePosted || 'N/A',
          seniorityLevel: detailData.seniorityLevel || 'N/A',
          salary: finalSalary,
          jobType: finalJobType,
          description: detailData.description || 'N/A',
          platform: config.platform || 'LinkedIn',
          page: pageNum,
          scrapedAt: new Date().toISOString(),
        };

        scrapedJobs.push(job);
        processedCount++;

        report(
          `Scraped: "${job.jobTitle}" at ${job.company}`,
          pct,
          `✓ ${job.jobTitle} — ${job.company} [Page ${pageNum}]`,
          'ok',
          scrapedJobs.length,
        );

      } catch (err) {
        report(
          `Error on card ${i + 1}: ${err.message}`,
          pct,
          `✗ Card ${i + 1} failed: ${err.message}`,
          'err',
        );
      }

      if (i < cards.length - 1) {
        await sleep(1800, 3800);
      }
    }
    
    return true;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  MAIN SCRAPE FUNCTION WITH PAGINATION
  // ═══════════════════════════════════════════════════════════════════════════

  async function startScrape(options) {
    const { maxJobs = 50, scrollFirst = true, platform } = options;
    stopRequested = false;
    scrapedJobs = [];
    totalPagesScraped = 0;

    const config = getConfig(platform);
    if (!config) {
      chrome.runtime.sendMessage({
        type: 'SCRAPE_ERROR',
        error: `No scraping configuration found for platform: ${platform}`,
      });
      return;
    }
    
    // Add platform to config for reporting
    config.platform = platform;

    report(`Initialising scraper for ${platform}…`, 0, `Platform: ${platform}`, 'ok');

    // Wait for page to be ready
    await sleep(800, 1500);

    let pageNum = 1;
    let hasNextPage = true;
    let totalScraped = 0;

    // Main pagination loop
    while (hasNextPage && !stopRequested && scrapedJobs.length < maxJobs) {
      report(`Processing page ${pageNum}…`, Math.min(5 + (pageNum - 1) * 2, 15), `📄 Page ${pageNum}: loading cards…`, '');
      
      // Scrape current page
      const { cards, hasNext } = await scrapePage(config, maxJobs - scrapedJobs.length, pageNum);
      hasNextPage = hasNext;
      
      if (cards.length === 0) {
        if (pageNum === 1) {
          chrome.runtime.sendMessage({
            type: 'SCRAPE_ERROR',
            error: 'No job cards found on page.',
          });
          return;
        }
        break;
      }

      report(`Found ${cards.length} cards on page ${pageNum}`, 
             Math.min(10 + (pageNum - 1) * 3, 20), 
             `📄 Page ${pageNum}: ${cards.length} cards found`, 'ok');

      // Process cards on this page
      const continueScraping = await processPageCards(
        cards, 
        config, 
        pageNum, 
        totalScraped,
        maxJobs
      );
      
      totalScraped += cards.length;
      
      if (!continueScraping || stopRequested) {
        break;
      }

      // Check if we have enough jobs
      if (scrapedJobs.length >= maxJobs) {
        report(`Reached max jobs limit (${maxJobs})`, 100, `✓ Reached limit of ${maxJobs} jobs`, 'ok');
        break;
      }

      // Go to next page if available
      if (hasNextPage && scrapedJobs.length < maxJobs) {
        report(`Navigating to page ${pageNum + 1}…`, 
               Math.min(20 + (pageNum - 1) * 3, 25), 
               `➡️ Going to page ${pageNum + 1}…`, '');
        
        // Click next page
        const clicked = findAndClickNextPage();
        
        if (!clicked) {
          report('Could not find next page button.', 25, '⚠️ No next page button found', 'warn');
          break;
        }
        
        // Wait for page to load
        await sleep(2000, 4000);
        const loaded = await waitForPageLoad(10000);
        
        if (!loaded) {
          report('Page did not load properly.', 25, '⚠️ Page load timeout', 'warn');
          break;
        }
        
        // Extra wait for lazy loading
        await sleep(1500, 3000);
        pageNum++;
        totalPagesScraped++;
        
        // Update progress
        const progressPct = Math.min(30 + (pageNum - 1) * 5, 90);
        report(`Page ${pageNum} loaded. Continuing…`, progressPct, `📄 Page ${pageNum}: loaded`, 'ok');
      }
    }

    // ─── Done ───────────────────────────────────────────────────────────────
    if (stopRequested) {
      chrome.runtime.sendMessage({ 
        type: 'SCRAPE_STOPPED', 
        jobs: scrapedJobs,
        pagesScraped: totalPagesScraped + 1
      });
    } else {
      chrome.runtime.sendMessage({
        type: 'SCRAPE_DONE',
        jobs: scrapedJobs,
        pagesScraped: totalPagesScraped + 1
      });
    }
  }

  // ─── Message listener ─────────────────────────────────────────────────────
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'START_SCRAPE') {
      sendResponse({ ok: true });
      startScrape(msg.options).catch(err => {
        chrome.runtime.sendMessage({
          type: 'SCRAPE_ERROR',
          error: err.message || String(err),
        });
      });
      return true;
    }

    if (msg.type === 'STOP_SCRAPE') {
      stopRequested = true;
      sendResponse({ ok: true });
      return true;
    }
  });

  console.log('[JobHarvest] Content script ready with pagination support!');

})();