// app.js - Smartcoin BOT Dashboard Controller

// Guard access check: Redirect unauthenticated clients/admins to login.html
if (sessionStorage.getItem('isAdmin') !== 'true' && sessionStorage.getItem('isClient') !== 'true') {
    window.location.href = 'login.html';
}

// Global Application State
let allLogs = [];
let filteredLogs = [];
let tableFilteredLogs = [];
let currentPage = 1;
let pageSize = 25;
let isMdnMasked = true;

// ApexCharts Instances
let chartDispositionInstance = null;

// Error Code Mappings
const ERROR_CODE_MAP = {
    0: 'Success (Call Completed & Connected)',
    16: 'Normal Clearing (Call hung up normally by party)',
    19: 'No Answer / User Busy (User alerted but did not pick up / busy)',
    34: 'Network Congestion (No circuit or network path available)'
};

/**
 * Preprocesses logs to sort chronologically and compute sequential attempt numbers per MDN
 */
function preprocessLogs() {
    if (!allLogs || allLogs.length === 0) return;

    // 1. Sort chronologically by created_on ascending to ensure correct attempt sequence
    allLogs.sort((a, b) => {
        const dateA = a.created_on || '';
        const dateB = b.created_on || '';
        return dateA.localeCompare(dateB);
    });

    // 2. Compute running attempt counts per MDN unless already provided in Excel log
    const counters = {};
    allLogs.forEach(log => {
        if (log.attempt !== undefined && log.attempt !== null) {
            log.attempt_no = log.attempt;
        } else if (log.mdn) {
            const key = String(log.mdn);
            counters[key] = (counters[key] || 0) + 1;
            log.attempt_no = counters[key];
        } else {
            log.attempt_no = 1;
        }
    });
}

// Initialize Application on Window Load
window.addEventListener('DOMContentLoaded', async () => {
    // Set up splash screen event listeners
    window.addEventListener('db-init-status', (event) => {
        const msgEl = document.getElementById('splash-message');
        if (msgEl) {
            msgEl.textContent = event.detail.message;
        }
    });

    try {
        // Load or initialize DB
        allLogs = await checkAndInitializeDB();
        preprocessLogs();
        
        // Calculate and initialize date range filter bounds
        initializeDateFilters();
        
        // Apply initial filters to sync metrics with filter panel defaults
        applyFilters();
        
        // Hide loader splash screen
        const splashEl = document.getElementById('splash-loader');
        if (splashEl) {
            splashEl.classList.add('fade-out');
            setTimeout(() => splashEl.remove(), 600); // Remove from DOM after fade-out transition
        }

        // Configure Admin Navigation Elements
        setupAdminNav();

        // Initialize Lucide Icons
        lucide.createIcons();

        // Populate Bucket Filter Options
        populateBucketFilter();

        // Bind DOM Event Handlers
        setupEventBindings();

        // Initialize Charts
        initCharts();

        // Render Dashboard Content
        updateDashboard();

    } catch (err) {
        console.error('Initialization error:', err);
        
        // Hide the loading spinner
        const spinner = document.querySelector('#splash-loader .spinner');
        if (spinner) {
            spinner.style.display = 'none';
        }
        
        const msgEl = document.getElementById('splash-message');
        if (msgEl) {
            msgEl.innerHTML = `
                <div style="margin-bottom: 24px; text-align: center;">
                    <span style="color: var(--color-danger); font-weight: 700; font-size: 1.15rem; display: block; margin-bottom: 8px;">
                        Database Initialization Failed
                    </span>
                    <span style="font-size: 0.9rem; opacity: 0.85; display: block; max-width: 420px; margin: 0 auto 16px auto; line-height: 1.5; color: var(--text-secondary);">
                        ${err.message}
                    </span>
                    <p style="font-size: 0.85rem; color: var(--text-muted); max-width: 380px; margin: 0 auto;">
                        The default log file could not be downloaded automatically. Please select an Excel log file (.xlsx, .xls) from your computer to initialize the database manually.
                    </p>
                </div>
                
                <div style="display: flex; flex-direction: column; align-items: center; gap: 12px; width: 100%;">
                    <input type="file" id="fallback-file-input" accept=".xlsx, .xls" style="display: none;">
                    <button class="btn btn-primary" id="btn-splash-upload" style="padding: 12px 24px; font-weight: 600; display: inline-flex; align-items: center; gap: 8px; border: none; border-radius: var(--radius-md); cursor: pointer;">
                        <i data-lucide="upload-cloud"></i> Select Excel Log File
                    </button>
                    <button class="btn btn-secondary" onclick="window.location.reload()" style="padding: 8px 16px; font-size: 0.85rem; cursor: pointer; border-radius: var(--radius-md);">
                        Retry Loading
                    </button>
                </div>
                
                <div id="splash-upload-progress" style="margin-top: 24px; font-size: 0.85rem; display: none; width: 100%; max-width: 300px; text-align: center;">
                    <div style="margin-bottom: 8px; color: var(--text-secondary);" id="splash-progress-status">Reading file...</div>
                    <div style="width: 100%; height: 6px; background: rgba(255, 255, 255, 0.1); border-radius: 3px; overflow: hidden; margin: 0 auto;">
                        <div id="splash-progress-fill" style="width: 0%; height: 100%; background: var(--color-primary); transition: width 0.1s ease;"></div>
                    </div>
                </div>
            `;
            
            // Re-render lucide icons inside splash message
            if (window.lucide) {
                lucide.createIcons();
            }
            
            const fileInput = document.getElementById('fallback-file-input');
            const uploadBtn = document.getElementById('btn-splash-upload');
            
            if (uploadBtn && fileInput) {
                uploadBtn.addEventListener('click', () => fileInput.click());
                
                fileInput.addEventListener('change', async (e) => {
                    if (e.target.files.length === 0) return;
                    const file = e.target.files[0];
                    
                    const validExtensions = ['.xlsx', '.xls'];
                    const fileName = file.name.toLowerCase();
                    const isValid = validExtensions.some(ext => fileName.endsWith(ext));
                    if (!isValid) {
                        alert('Invalid file format. Please upload an Excel spreadsheet (.xlsx or .xls file).');
                        return;
                    }
                    
                    const progressEl = document.getElementById('splash-upload-progress');
                    const progressStatus = document.getElementById('splash-progress-status');
                    const progressFill = document.getElementById('splash-progress-fill');
                    
                    if (progressEl) progressEl.style.display = 'block';
                    if (uploadBtn) {
                        uploadBtn.disabled = true;
                        uploadBtn.style.opacity = '0.6';
                        uploadBtn.style.cursor = 'not-allowed';
                    }
                    
                    const reader = new FileReader();
                    reader.onload = function(evt) {
                        if (progressStatus) progressStatus.textContent = 'Parsing Excel sheets...';
                        if (progressFill) progressFill.style.width = '40%';
                        
                        setTimeout(async () => {
                            try {
                                const arrayBuffer = evt.target.result;
                                const data = new Uint8Array(arrayBuffer);
                                const workbook = XLSX.read(data, { type: 'array', cellDates: true });
                                
                                if (progressStatus) progressStatus.textContent = 'Normalizing rows...';
                                if (progressFill) progressFill.style.width = '70%';
                                
                                const firstSheetName = workbook.SheetNames[0];
                                const worksheet = workbook.Sheets[firstSheetName];
                                const rawRows = XLSX.utils.sheet_to_json(worksheet);
                                
                                if (rawRows.length === 0) {
                                    throw new Error('Spreadsheet appears to contain no data rows.');
                                }
                                
                                const normalizedLogs = rawRows.map(row => normalizeLogData(row));
                                
                                if (progressStatus) progressStatus.textContent = 'Saving records...';
                                if (progressFill) progressFill.style.width = '90%';
                                
                                await saveLogs(normalizedLogs);
                                
                                if (progressStatus) progressStatus.textContent = 'Success! Reloading...';
                                if (progressFill) progressFill.style.width = '100%';
                                
                                setTimeout(() => {
                                    window.location.reload();
                                }, 800);
                            } catch (error) {
                                console.error(error);
                                alert('Failed to parse and save file: ' + error.message);
                                if (progressEl) progressEl.style.display = 'none';
                                if (uploadBtn) {
                                    uploadBtn.disabled = false;
                                    uploadBtn.style.opacity = '1';
                                    uploadBtn.style.cursor = 'pointer';
                                }
                            }
                        }, 100);
                    };
                    reader.onerror = () => {
                        alert('Error reading file.');
                        if (progressEl) progressEl.style.display = 'none';
                        if (uploadBtn) {
                            uploadBtn.disabled = false;
                            uploadBtn.style.opacity = '1';
                            uploadBtn.style.cursor = 'pointer';
                        }
                    };
                    reader.readAsArrayBuffer(file);
                });
            }
        }
    }
});

/**
 * Configure dynamic admin visibility gates
 */
function setupAdminNav() {
    const isAdmin = sessionStorage.getItem('isAdmin') === 'true';
    const isClient = sessionStorage.getItem('isClient') === 'true';
    const uploadBtn = document.getElementById('nav-upload-btn');
    const loginBtn = document.getElementById('nav-login-btn');
    const logoutBtn = document.getElementById('nav-logout-btn');

    if (uploadBtn && loginBtn && logoutBtn) {
        if (isAdmin) {
            uploadBtn.style.display = 'inline-flex';
            loginBtn.style.display = 'none';
            logoutBtn.style.display = 'inline-flex';
        } else if (isClient) {
            uploadBtn.style.display = 'none';
            loginBtn.style.display = 'none';
            logoutBtn.style.display = 'inline-flex';
        } else {
            uploadBtn.style.display = 'none';
            loginBtn.style.display = 'inline-flex';
            logoutBtn.style.display = 'none';
        }
    }
}

/**
 * Bucket filter is now static DPD ranges in HTML — no dynamic population needed.
 */
function populateBucketFilter() {
    // Static DPD range options are defined in index.html; nothing to populate dynamically.
}

/**
 * Setup DOM event listeners
 */
function setupEventBindings() {
    // Filter controls
    document.getElementById('search-filter').addEventListener('input', debounce(handleFilterChange, 250));
    document.getElementById('date-start-filter').addEventListener('change', handleFilterChange);
    document.getElementById('date-end-filter').addEventListener('change', handleFilterChange);
    document.getElementById('status-filter').addEventListener('change', handleFilterChange);
    document.getElementById('payment-filter').addEventListener('change', handleFilterChange);
    document.getElementById('bkt-filter').addEventListener('change', handleFilterChange);
    
    // Table-specific filter controls
    document.getElementById('table-date-filter').addEventListener('change', () => {
        currentPage = 1;
        renderLogsTable();
    });
    document.getElementById('table-duration-filter').addEventListener('change', () => {
        currentPage = 1;
        renderLogsTable();
    });
    document.getElementById('unique-filter').addEventListener('change', () => {
        currentPage = 1;
        renderLogsTable();
    });

    // Excel Download button
    document.getElementById('btn-download-excel').addEventListener('click', exportTableToExcel);

    // Page controls
    document.getElementById('page-size-selector').addEventListener('change', (e) => {
        pageSize = parseInt(e.target.value);
        currentPage = 1;
        renderLogsTable();
    });

    document.getElementById('btn-reset-filters').addEventListener('click', resetFilters);
    document.getElementById('btn-refresh-data').addEventListener('click', refreshData);
    
    // MDN mask toggle
    document.getElementById('btn-toggle-global-mask').addEventListener('click', toggleMdnMasking);

    // Logout button handler
    const logoutBtn = document.getElementById('nav-logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
            sessionStorage.removeItem('isAdmin');
            sessionStorage.removeItem('isClient');
            window.location.reload();
        });
    }

    // Modal drawer close
    document.getElementById('btn-close-modal').addEventListener('click', closeModal);
    document.getElementById('details-modal').addEventListener('click', (e) => {
        if (e.target.id === 'details-modal') closeModal();
    });

    // Handle Escape key to close modal
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeModal();
    });

    // Listen to theme changed events to redraw ApexCharts
    window.addEventListener('theme-changed', (e) => {
        const theme = e.detail.theme;
        const themeMode = theme;
        const gridColor = theme === 'light' ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.04)';
        const foreColor = theme === 'light' ? '#475569' : '#94a3b8';

        if (chartDispositionInstance) {
            chartDispositionInstance.updateOptions({
                theme: { mode: themeMode },
                chart: { foreColor: foreColor }
            });
        }
    });
}

/**
 * Filter handling logic
 */
function handleFilterChange() {
    currentPage = 1;
    applyFilters();
    updateDashboard();
}

/**
 * Reset all filter inputs to default values
 */
function resetFilters() {
    document.getElementById('search-filter').value = '';
    const startInput = document.getElementById('date-start-filter');
    const endInput = document.getElementById('date-end-filter');
    if (startInput && endInput) {
        startInput.value = startInput.min;
        endInput.value = startInput.max;
    }
    document.getElementById('status-filter').value = 'all';
    document.getElementById('payment-filter').value = 'all';
    document.getElementById('bkt-filter').value = 'all';
    
    // Clear table-specific filters
    const tableDateInput = document.getElementById('table-date-filter');
    if (tableDateInput) tableDateInput.value = '';
    const tableDurInput = document.getElementById('table-duration-filter');
    if (tableDurInput) tableDurInput.value = 'all';
    const uniqueInput = document.getElementById('unique-filter');
    if (uniqueInput) uniqueInput.checked = false;

    handleFilterChange();
}

/**
 * Reload logs from database and refresh dashboard
 */
async function refreshData() {
    const refreshBtn = document.getElementById('btn-refresh-data');
    refreshBtn.disabled = true;
    refreshBtn.innerHTML = '<i data-lucide="refresh-cw" class="spinning"></i> Loading...';
    lucide.createIcons();

    try {
        allLogs = await getLogs();
        preprocessLogs();
        populateBucketFilter();
        applyFilters();
        updateDashboard();
        console.log('Logs refreshed from database.');
    } catch (err) {
        alert('Failed to refresh data: ' + err.message);
    } finally {
        refreshBtn.disabled = false;
        refreshBtn.innerHTML = '<i data-lucide="refresh-cw"></i> Refresh Data';
        lucide.createIcons();
    }
}

/**
 * Filter logic runner
 */
function applyFilters() {
    const searchQuery = document.getElementById('search-filter').value.trim().toLowerCase();
    const dateStart = document.getElementById('date-start-filter').value;
    const dateEnd = document.getElementById('date-end-filter').value;
    const statusVal = document.getElementById('status-filter').value;
    const paymentVal = document.getElementById('payment-filter').value;
    const bktVal = document.getElementById('bkt-filter').value;

    filteredLogs = allLogs.filter(log => {
        // 1. Search filter (MDN or CRN)
        if (searchQuery) {
            const mdnStr = String(log.mdn || '');
            const crnStr = String(log.CRN || '').toLowerCase();
            if (!mdnStr.includes(searchQuery) && !crnStr.includes(searchQuery)) {
                return false;
            }
        }

        // 1b. Date range filter
        if (log.created_on) {
            const logDate = log.created_on.substring(0, 10);
            if (dateStart && logDate < dateStart) return false;
            if (dateEnd && logDate > dateEnd) return false;
        }

        // 2. Call status filter
        if (statusVal !== 'all' && log.call_status !== statusVal) {
            return false;
        }

        // 3. PTP Status filter
        // PTP category logic based on when_date and payment_mode columns:
        //   ptp          = when_date is a valid date, payment_mode is NA (promise, not yet paid)
        //   already_paid = payment_mode has a method (CASH/GPAY/PHONEPE/PAYTM) — paid
        //   rtp          = call succeeded but both when_date and payment_mode are NA (refused)
        //   na           = call failed and both fields are NA (no response / not connected)
        if (paymentVal !== 'all') {
            const hasWhenDate = log.when_date && log.when_date !== 'NA';
            const hasPaymentMode = log.payment_mode && log.payment_mode !== 'NA';
            const callSucc = log.call_status === 'succ';

            let category;
            if (hasPaymentMode) {
                category = 'already_paid';   // payment method set = payment confirmed
            } else if (hasWhenDate) {
                category = 'ptp';            // date promised, no payment yet
            } else if (callSucc) {
                category = 'rtp';            // connected but refused to commit
            } else {
                category = 'na';             // failed call, no PTP data
            }

            if (category !== paymentVal) return false;
        }

        // 4. Bucket DPD range filter
        if (bktVal !== 'all') {
            const bkt = log.bkt || 0;
            if (bktVal === '1-30'  && !(bkt >= 1   && bkt <= 30))  return false;
            if (bktVal === '31-60' && !(bkt >= 31  && bkt <= 60))  return false;
            if (bktVal === '61-90' && !(bkt >= 61  && bkt <= 90))  return false;
            if (bktVal === '91+'   && !(bkt >= 91))                 return false;
        }

        return true;
    });

    // Update the date banner text
    updateDashboardDateRangeText(dateStart, dateEnd);
}

/**
 * Update all cards, graphs, and tables on dashboard
 */
function updateDashboard() {
    updateKpiCards();
    renderLogsTable();
    updateCharts();
}

/**
 * Compute and render metric cards
 */
function updateKpiCards() {
    const totalCalls = filteredLogs.length;
    const successCalls = filteredLogs.filter(l => l.call_status === 'succ').length;
    // Count PTP if either when_date OR payment_mode is a valid non-NA value
    // Count PTP: includes records that promised a date OR already confirmed payment
    // (i.e., category = 'ptp' or 'already_paid'; excludes rtp and na)
    const paidCollections = filteredLogs.filter(l => {
        const hasWhenDate = l.when_date && l.when_date !== 'NA';
        const hasPaymentMode = l.payment_mode && l.payment_mode !== 'NA';
        return hasWhenDate || hasPaymentMode; // ptp or already_paid
    }).length;
    
    // Duration stats
    let totalDuration = 0;
    filteredLogs.forEach(l => totalDuration += (l.duration || 0));
    const avgDuration = totalCalls > 0 ? (totalDuration / totalCalls) : 0;

    // Set numbers
    document.getElementById('kpi-total-calls').textContent = formatNumber(totalCalls);
    document.getElementById('kpi-success-calls').textContent = formatNumber(successCalls);
    document.getElementById('kpi-payments-collected').textContent = formatNumber(paidCollections);
    document.getElementById('kpi-avg-duration').textContent = `${avgDuration.toFixed(1)}s`;

    // Success percentage rate
    const successRate = totalCalls > 0 ? ((successCalls / totalCalls) * 100) : 0;
    document.getElementById('kpi-success-rate').textContent = `${successRate.toFixed(2)}%`;

    // Payment conversion rate
    const paymentRate = totalCalls > 0 ? ((paidCollections / totalCalls) * 100) : 0;
    document.getElementById('kpi-payment-rate').textContent = `${paymentRate.toFixed(2)}%`;

    // Format Total Duration
    const totalHrs = totalDuration / 3600;
    if (totalHrs >= 1) {
        document.getElementById('kpi-total-duration').textContent = `${totalHrs.toFixed(1)} hrs`;
    } else {
        const totalMins = totalDuration / 60;
        document.getElementById('kpi-total-duration').textContent = `${totalMins.toFixed(1)} mins`;
    }
}

/**
 * Toggle privacy phone masking
 */
function toggleMdnMasking() {
    isMdnMasked = !isMdnMasked;
    
    const textEl = document.getElementById('global-mask-text');
    const iconEl = document.getElementById('global-mask-icon');
    
    if (isMdnMasked) {
        textEl.textContent = 'Reveal MDNs';
        iconEl.setAttribute('data-lucide', 'eye-off');
    } else {
        textEl.textContent = 'Mask MDNs';
        iconEl.setAttribute('data-lucide', 'eye');
    }
    
    lucide.createIcons();
    renderLogsTable();
}

/**
 * Render standard tabular records
 */
function renderLogsTable() {
    const tableBody = document.getElementById('table-body');
    if (!tableBody) return;

    tableBody.innerHTML = '';

    // 1. Get the base filtered logs from the global filters
    let tableLogs = [...filteredLogs];

    // 2. Apply table-specific filters
    // A. Date Filter
    const tableDateFilter = document.getElementById('table-date-filter');
    if (tableDateFilter && tableDateFilter.value) {
        const filterDate = tableDateFilter.value; // YYYY-MM-DD
        tableLogs = tableLogs.filter(log => log.created_on && log.created_on.substring(0, 10) === filterDate);
    }

    // B. Duration Filter
    const tableDurationFilter = document.getElementById('table-duration-filter');
    if (tableDurationFilter && tableDurationFilter.value !== 'all') {
        const durVal = tableDurationFilter.value;
        tableLogs = tableLogs.filter(log => {
            const dur = log.duration || 0;
            if (durVal === 'missed') return dur === 0;
            if (durVal === 'short') return dur >= 1 && dur <= 10;
            if (durVal === 'medium') return dur >= 11 && dur <= 30;
            if (durVal === 'long') return dur >= 31 && dur <= 60;
            if (durVal === 'very-long') return dur > 60;
            return true;
        });
    }

    // C. Unique Number Filter
    const uniqueFilter = document.getElementById('unique-filter');
    const isUniqueChecked = uniqueFilter && uniqueFilter.checked;

    if (isUniqueChecked) {
        const seen = new Set();
        const uniqueLogs = [];
        tableLogs.forEach(log => {
            if (log.mdn && !seen.has(log.mdn)) {
                seen.add(log.mdn);
                uniqueLogs.push(log);
            }
        });
        tableLogs = uniqueLogs;
    }

    // Save current table logs for Excel Export
    tableFilteredLogs = tableLogs;
    const totalRecords = tableLogs.length;
    
    if (totalRecords === 0) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="8" style="text-align: center; color: var(--text-muted); padding: 40px;">
                    <i data-lucide="search-code" style="width: 32px; height: 32px; margin-bottom: 8px; opacity: 0.5;"></i>
                    <p>No matching call records found. Adjust filters and try again.</p>
                </td>
            </tr>
        `;
        document.getElementById('pagination-stats-text').textContent = 'Showing 0 to 0 of 0 entries';
        document.getElementById('pagination-buttons').innerHTML = '';
        lucide.createIcons();
        return;
    }

    const totalPages = Math.ceil(totalRecords / pageSize);
    if (currentPage > totalPages) currentPage = totalPages;

    const startIdx = (currentPage - 1) * pageSize;
    const endIdx = Math.min(startIdx + pageSize, totalRecords);
    const paginatedSlice = tableLogs.slice(startIdx, endIdx);

    paginatedSlice.forEach(log => {
        const tr = document.createElement('tr');
        
        const mdnStr = String(log.mdn || '');
        const displayMdn = isMdnMasked 
            ? `+91 ******${mdnStr.slice(-4)}` 
            : `+91 ${mdnStr}`;

        const statusBadge = log.call_status === 'succ'
            ? '<span class="badge badge-success">Success</span>'
            : '<span class="badge badge-danger">Failed</span>';

        const hasPaymentMode = log.payment_mode && log.payment_mode !== 'NA';
        const hasWhenDate = log.when_date && log.when_date !== 'NA';
        const callSucc = log.call_status === 'succ';
        let paymentBadge;
        if (hasPaymentMode && hasWhenDate) {
            // Already paid — mode + date both known
            paymentBadge = `<span class="badge badge-payment" title="Already Paid via ${log.payment_mode} on ${log.when_date}"><i data-lucide="check-circle"></i> Paid · ${log.payment_mode} · ${log.when_date}</span>`;
        } else if (hasPaymentMode) {
            // Already paid — method confirmed, no specific date
            paymentBadge = `<span class="badge badge-payment" title="Already Paid via ${log.payment_mode}"><i data-lucide="check-circle"></i> Paid · ${log.payment_mode}</span>`;
        } else if (hasWhenDate) {
            // PTP — date promised, payment not yet made
            paymentBadge = `<span class="badge badge-ptp" title="Promise to Pay on ${log.when_date}"><i data-lucide="calendar-check"></i> PTP · ${log.when_date}</span>`;
        } else if (callSucc) {
            // RTP — call connected, client refused / no commitment
            paymentBadge = `<span class="badge badge-rtp" title="Refused to Pay — call connected but no PTP"><i data-lucide="x-circle"></i> RTP</span>`;
        } else {
            // NA — failed call, no PTP data
            paymentBadge = `<span class="badge badge-na" title="No response — call not connected"><i data-lucide="minus-circle"></i> NA</span>`;
        }

        const callTime = log.created_on ? formatDateTime(log.created_on) : '-';
        const attempts = log.attempt_no || 1;

        tr.innerHTML = `
            <td>
                <div class="phone-cell">
                    <span>${displayMdn}</span>
                </div>
            </td>
            <td><code>${log.CRN || '-'}</code></td>
            <td>${statusBadge}</td>
            <td>${log.duration}s</td>
            <td><span class="badge btn-secondary">${attempts}</span></td>
            <td><span class="badge btn-secondary">BKT ${log.bkt}</span></td>
            <td>${paymentBadge}</td>
            <td>${callTime}</td>
        `;

        tr.addEventListener('click', () => openDetailModal(log));
        tableBody.appendChild(tr);
    });

    document.getElementById('pagination-stats-text').textContent = `Showing ${startIdx + 1} to ${endIdx} of ${totalRecords} entries`;
    renderPaginationControls(totalPages);
    lucide.createIcons();
}

/**
 * Convert filtered table logs into an Excel worksheet and trigger download
 */
function exportTableToExcel() {
    if (tableFilteredLogs.length === 0) {
        alert('No records available to export.');
        return;
    }

    const wb = XLSX.utils.book_new();

    const dataToExport = tableFilteredLogs.map(log => {
        const attempts = log.attempt_no || 1;
        const hasPaymentMode = log.payment_mode && log.payment_mode !== 'NA';
        const hasWhenDate = log.when_date && log.when_date !== 'NA';
        const ptpStatus = (hasPaymentMode || hasWhenDate) ? 'Yes' : 'No';
        return {
            'Mobile (MDN)': log.mdn ? String(log.mdn) : '',
            'Reference (CRN)': log.CRN || '',
            'Dial Status': log.call_status === 'succ' ? 'Success' : 'Failed',
            'Call Duration (sec)': log.duration || 0,
            'Dialed Attempts': attempts,
            'Bucket': log.bkt || 0,
            'PTP Status': ptpStatus,
            'Disposition': hasPaymentMode ? log.payment_mode : '-',
            'PTP Promise Date': hasWhenDate ? log.when_date : '-',
            'Dial Timestamp': log.created_on ? formatDateTime(log.created_on) : ''
        };
    });

    const ws = XLSX.utils.json_to_sheet(dataToExport);

    // Auto-fit columns
    const maxLens = {};
    dataToExport.forEach(row => {
        Object.keys(row).forEach(key => {
            const val = String(row[key] || '');
            maxLens[key] = Math.max(maxLens[key] || key.length, val.length);
        });
    });
    ws['!cols'] = Object.keys(maxLens).map(key => ({ wch: maxLens[key] + 3 }));

    XLSX.utils.book_append_sheet(wb, ws, 'Call Records');

    const dateStr = new Date().toISOString().substring(0, 10);
    XLSX.writeFile(wb, `Smartcoin_Call_Records_${dateStr}.xlsx`);
}

/**
 * Handle details drawer overlay showing raw fields
 */
function openDetailModal(log) {
    const modal = document.getElementById('details-modal');
    if (!modal) return;

    const mdnStr = String(log.mdn || '');
    document.getElementById('drawer-mdn-masked').textContent = isMdnMasked 
        ? `+91 ******${mdnStr.slice(-4)}` 
        : `+91 ${mdnStr}`;
    
    document.getElementById('drawer-crn').textContent = `CRN: ${log.CRN || 'N/A'}`;

    const statusEl = document.getElementById('drawer-status-badge');
    statusEl.textContent = log.call_status === 'succ' ? 'Success' : 'Failed';
    statusEl.className = log.call_status === 'succ' ? 'badge badge-success' : 'badge badge-danger';

    const avatarEl = document.getElementById('detail-avatar');
    avatarEl.style.background = log.call_status === 'succ' ? 'var(--gradient-success)' : 'var(--gradient-danger)';
    avatarEl.innerHTML = log.call_status === 'succ' ? '<i data-lucide="phone-incoming"></i>' : '<i data-lucide="phone-off"></i>';

    document.getElementById('detail-start-time').textContent = log.created_on ? formatDateTime(log.created_on) : 'N/A';
    document.getElementById('detail-duration').textContent = `${log.duration} seconds`;
    document.getElementById('detail-error-code').textContent = log.error_code;
    document.getElementById('detail-bkt').textContent = `Bucket ${log.bkt}`;
    document.getElementById('detail-attempts').textContent = log.attempt_no || 1;
    document.getElementById('detail-error-msg').textContent = ERROR_CODE_MAP[log.error_code] || 'Unrecognized telecom resolution code.';

    const pmtSection = document.getElementById('drawer-payment-section');
    const hasPaymentMode = log.payment_mode && log.payment_mode !== 'NA';
    const hasWhenDate = log.when_date && log.when_date !== 'NA';
    const isPTP = hasPaymentMode || hasWhenDate;
    if (isPTP) {
        pmtSection.style.display = 'block';
        // Show payment mode (or a fallback if only date was provided)
        document.getElementById('detail-payment-mode').textContent = hasPaymentMode ? log.payment_mode : '(Mode not specified)';
        // Show promised date (or a fallback if only mode was provided)
        document.getElementById('detail-payment-date').textContent = hasWhenDate ? log.when_date : '(Date not specified)';
    } else {
        pmtSection.style.display = 'none';
    }

    modal.classList.add('active');
    lucide.createIcons();
}

function closeModal() {
    const modal = document.getElementById('details-modal');
    if (modal) modal.classList.remove('active');
}

/**
 * Generate pagination links list
 */
function renderPaginationControls(totalPages) {
    const container = document.getElementById('pagination-buttons');
    container.innerHTML = '';

    if (totalPages <= 1) return;

    const prevBtn = document.createElement('button');
    prevBtn.className = 'btn-page';
    prevBtn.disabled = currentPage === 1;
    prevBtn.innerHTML = '<i data-lucide="chevron-left" style="width:16px;height:16px;"></i>';
    prevBtn.addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage--;
            renderLogsTable();
        }
    });
    container.appendChild(prevBtn);

    let startPage = Math.max(1, currentPage - 2);
    let endPage = Math.min(totalPages, startPage + 4);
    
    if (endPage - startPage < 4) {
        startPage = Math.max(1, endPage - 4);
    }

    if (startPage > 1) {
        const firstBtn = document.createElement('button');
        firstBtn.className = 'btn-page';
        firstBtn.textContent = '1';
        firstBtn.addEventListener('click', () => {
            currentPage = 1;
            renderLogsTable();
        });
        container.appendChild(firstBtn);

        if (startPage > 2) {
            const ellipsis = document.createElement('span');
            ellipsis.textContent = '...';
            ellipsis.style.color = 'var(--text-muted)';
            ellipsis.style.padding = '0 4px';
            container.appendChild(ellipsis);
        }
    }

    for (let i = startPage; i <= endPage; i++) {
        const pageBtn = document.createElement('button');
        pageBtn.className = `btn-page ${currentPage === i ? 'active' : ''}`;
        pageBtn.textContent = i;
        pageBtn.addEventListener('click', () => {
            currentPage = i;
            renderLogsTable();
        });
        container.appendChild(pageBtn);
    }

    if (endPage < totalPages) {
        if (endPage < totalPages - 1) {
            const ellipsis = document.createElement('span');
            ellipsis.textContent = '...';
            ellipsis.style.color = 'var(--text-muted)';
            ellipsis.style.padding = '0 4px';
            container.appendChild(ellipsis);
        }

        const lastBtn = document.createElement('button');
        lastBtn.className = 'btn-page';
        lastBtn.textContent = totalPages;
        lastBtn.addEventListener('click', () => {
            currentPage = totalPages;
            renderLogsTable();
        });
        container.appendChild(lastBtn);
    }

    const nextBtn = document.createElement('button');
    nextBtn.className = 'btn-page';
    nextBtn.disabled = currentPage === totalPages;
    nextBtn.innerHTML = '<i data-lucide="chevron-right" style="width:16px;height:16px;"></i>';
    nextBtn.addEventListener('click', () => {
        if (currentPage < totalPages) {
            currentPage++;
            renderLogsTable();
        }
    });
    container.appendChild(nextBtn);
}

/**
 * Initialize charts structures
 */
function initCharts() {
    const isLight = document.documentElement.classList.contains('light-theme');
    const currentTheme = isLight ? 'light' : 'dark';
    const gridColor = isLight ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.04)';
    const foreColor = isLight ? '#475569' : '#94a3b8';

    const baseChartOptions = {
        theme: { mode: currentTheme },
        chart: {
            background: 'transparent',
            foreColor: foreColor,
            toolbar: { show: false }
        },
        grid: {
            borderColor: gridColor,
            strokeDashArray: 4
        }
    };

    // Payment Modes (Donut Chart)
    const paymentOptions = {
        ...baseChartOptions,
        chart: {
            type: 'donut',
            height: 320
        },
        stroke: { colors: [isLight ? '#ffffff' : '#0d0c15'], width: 2 },
        colors: ['#10b981', '#6366f1', '#f59e0b', '#ef4444'],
        series: [],
        labels: [],
        legend: {
            position: 'bottom',
            labels: { colors: foreColor }
        },
        dataLabels: { enabled: false },
        plotOptions: {
            pie: {
                donut: {
                    size: '72%',
                    labels: {
                        show: true,
                        name: { show: true, fontSize: '13px', color: foreColor, offsetY: -5 },
                        value: { show: true, fontSize: '22px', fontWeight: '800', color: isLight ? '#0f172a' : '#ffffff', offsetY: 5 },
                        total: {
                            show: true,
                            label: 'Total Calls',
                            color: foreColor,
                            formatter: function (w) {
                                return w.globals.seriesTotals.reduce((a, b) => a + b, 0);
                            }
                        }
                    }
                }
            }
        }
    };
    chartDispositionInstance = new ApexCharts(document.querySelector("#chart-disposition-breakdown"), paymentOptions);
    chartDispositionInstance.render();
}

/**
 * Update charts visual data
 */
function updateCharts() {
    if (!chartDispositionInstance) return;

    // Dispositions breakdown
    const dispositionMap = {
        'Connected / Success': 0,
        'No Answer / User Busy': 0,
        'Normal Clearing': 0,
        'Network Congestion': 0
    };

    filteredLogs.forEach(log => {
        const err = log.error_code;
        if (err === 0) {
            dispositionMap['Connected / Success']++;
        } else if (err === 19) {
            dispositionMap['No Answer / User Busy']++;
        } else if (err === 16) {
            dispositionMap['Normal Clearing']++;
        } else if (err === 34) {
            dispositionMap['Network Congestion']++;
        } else {
            const label = `Code ${err}`;
            if (!dispositionMap[label]) {
                dispositionMap[label] = 0;
            }
            dispositionMap[label]++;
        }
    });

    chartDispositionInstance.updateOptions({
        series: Object.values(dispositionMap),
        labels: Object.keys(dispositionMap)
    });
}

/**
 * Utility: Debounce search input triggers
 */
function debounce(func, delay) {
    let timeoutId;
    return function (...args) {
        if (timeoutId) clearTimeout(timeoutId);
        timeoutId = setTimeout(() => {
            func.apply(this, args);
        }, delay);
    };
}

/**
 * Utility: format large integers
 */
function formatNumber(num) {
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * Utility: format ISO dates into readable timestamps
 */
function formatDateTime(isoString) {
    if (!isoString) return '-';
    const d = new Date(isoString);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    const seconds = String(d.getSeconds()).padStart(2, '0');
    return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

/**
 * Initialize calendar filters based on min/max dates in dataset
 */
function initializeDateFilters() {
    const startInput = document.getElementById('date-start-filter');
    const endInput = document.getElementById('date-end-filter');
    if (!startInput || !endInput) return;

    if (allLogs.length === 0) return;

    // Extract YYYY-MM-DD from created_on strings
    const dates = allLogs
        .map(log => log.created_on ? log.created_on.substring(0, 10) : null)
        .filter(Boolean);

    if (dates.length === 0) return;

    const minDate = dates.reduce((a, b) => a < b ? a : b);
    const maxDate = dates.reduce((a, b) => a > b ? a : b);

    // Set values
    startInput.value = minDate;
    endInput.value = maxDate;

    // Set limits
    startInput.min = minDate;
    startInput.max = maxDate;
    endInput.min = minDate;
    endInput.max = maxDate;
    
    updateDashboardDateRangeText(minDate, maxDate);
}

/**
 * Update dashboard banner text to reflect current date ranges
 */
function updateDashboardDateRangeText(minDate, maxDate) {
    const subTitleEl = document.querySelector('.info-banner-left p');
    if (subTitleEl) {
        if (!minDate || !maxDate) {
            subTitleEl.textContent = 'Monitor automated call responses, dialing status, and client promise to pay (PTP) performance.';
        } else if (minDate === maxDate) {
            subTitleEl.innerHTML = `Showing data for <strong>${formatDateStringReadable(minDate)}</strong>. Monitor call status and PTP performance.`;
        } else {
            subTitleEl.innerHTML = `Showing data from <strong>${formatDateStringReadable(minDate)}</strong> to <strong>${formatDateStringReadable(maxDate)}</strong>. Monitor call status and PTP performance.`;
        }
    }
}

/**
 * Format string date into human-readable Month Day, Year format
 */
function formatDateStringReadable(dateStr) {
    // Split the date string components to create a date in the local timezone
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const year = parseInt(parts[0], 10);
    const monthIndex = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    
    const d = new Date(year, monthIndex, day);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}
