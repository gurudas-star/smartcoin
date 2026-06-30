// upload.js - Smartcoin BOT Dashboard Import Logic

// Guard access check: Redirect unauthenticated clients to login.html
if (sessionStorage.getItem('isAdmin') !== 'true') {
    alert('Access Denied: Team authorization is required to view this portal.');
    window.location.href = 'login.html';
}

// Global references
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');

const progressContainer = document.getElementById('progress-container');
const progressStatus = document.getElementById('progress-status');
const progressPercent = document.getElementById('progress-percent');
const progressFill = document.getElementById('progress-fill');

const successPanel = document.getElementById('upload-success-panel');
const uploadAnotherBtn = document.getElementById('btn-upload-another');
const restoreDefaultBtn = document.getElementById('btn-restore-default');

// Initialize Upload Page
window.addEventListener('DOMContentLoaded', () => {
    // Prevent execution if redirected
    if (sessionStorage.getItem('isAdmin') !== 'true') return;

    // Initialize Lucide Icons
    if (window.lucide) {
        lucide.createIcons();
    }

    // Configure Log Out Button
    const logoutBtn = document.getElementById('nav-logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
            sessionStorage.removeItem('isAdmin');
            window.location.href = 'index.html';
        });
    }

    // File Upload Bindings
    setupFileHandlers();

    // Navigation and Action Buttons
    uploadAnotherBtn.addEventListener('click', resetUploader);
    restoreDefaultBtn.addEventListener('click', handleRestoreDefault);
});

/**
 * Configure drag-and-drop and manual file picker events
 */
function setupFileHandlers() {
    if (!dropzone) return;

    // Clicking the dropzone opens the file selector
    dropzone.addEventListener('click', () => fileInput.click());

    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            handleFileSelection(e.target.files[0]);
        }
    });

    // Drag-over styling cues
    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
    });

    dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('dragover');
    });

    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        if (e.dataTransfer.files.length > 0) {
            handleFileSelection(e.dataTransfer.files[0]);
        }
    });
}

/**
 * Validation and routing for selected spreadsheet files
 * @param {File} file 
 */
function handleFileSelection(file) {
    const validExtensions = ['.xlsx', '.xls'];
    const fileName = file.name.toLowerCase();
    const isValid = validExtensions.some(ext => fileName.endsWith(ext));

    if (!isValid) {
        alert('Invalid file format. Please upload an Excel spreadsheet (.xlsx or .xls file).');
        return;
    }

    // Limit maximum size to 15MB
    if (file.size > 15 * 1024 * 1024) {
        alert('File size exceeds the 15MB limit. Please upload a smaller log file.');
        return;
    }

    // Start parser workflow
    processExcelFile(file);
}

/**
 * Asynchronous Reader and SheetJS compiler
 * @param {File} file 
 */
function processExcelFile(file) {
    // Toggle views
    dropzone.style.display = 'none';
    progressContainer.style.display = 'block';
    updateProgress(10, 'Reading spreadsheet binary...');

    const reader = new FileReader();

    reader.onload = function(e) {
        updateProgress(35, 'Compiling sheet bytes...');
        
        // Timeout to let DOM progress bar render before blocking Excel parser starts
        setTimeout(async () => {
            try {
                const arrayBuffer = e.target.result;
                const data = new Uint8Array(arrayBuffer);
                
                updateProgress(50, 'Analyzing sheet structure...');
                const workbook = XLSX.read(data, { type: 'array', cellDates: true });
                
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                
                updateProgress(70, 'Loading and normalizing columns...');
                const rawRows = XLSX.utils.sheet_to_json(worksheet);
                
                if (rawRows.length === 0) {
                    throw new Error('Spreadsheet appears to contain no data rows.');
                }

                // Call db.js normalizer
                const normalizedLogs = rawRows.map(row => normalizeLogData(row));

                updateProgress(85, `Updating browser database with ${normalizedLogs.length} logs...`);
                
                // Write into IndexedDB
                await saveLogs(normalizedLogs);

                updateProgress(100, 'Import completed successfully!');
                
                // Render stats
                setTimeout(() => {
                    displayImportStats(normalizedLogs);
                }, 300);

            } catch (err) {
                console.error('File import error:', err);
                alert('Parsing failed: ' + err.message + '\nPlease check that the file is not corrupted and matches the log format.');
                resetUploader();
            }
        }, 150);
    };

    reader.onerror = () => {
        alert('Error reading log file. Please check permissions and try again.');
        resetUploader();
    };

    reader.readAsArrayBuffer(file);
}

/**
 * Update visual progress bars
 * @param {Number} pct 
 * @param {String} statusMsg 
 */
function updateProgress(pct, statusMsg) {
    progressPercent.textContent = `${pct}%`;
    progressStatus.textContent = statusMsg;
    progressFill.style.width = `${pct}%`;
}

/**
 * Computes and renders stats summary card values
 * @param {Array<Object>} logs 
 */
function displayImportStats(logs) {
    progressContainer.style.display = 'none';
    successPanel.style.display = 'block';

    const totalRecords = logs.length;
    const successes = logs.filter(l => l.call_status === 'succ').length;
    const failures = logs.filter(l => l.call_status === 'fail').length;
    // Count PTP if either when_date OR payment_mode is a valid non-NA value
    const payments = logs.filter(l => {
        const hasWhenDate = l.when_date && l.when_date !== 'NA';
        const hasPaymentMode = l.payment_mode && l.payment_mode !== 'NA';
        return hasWhenDate || hasPaymentMode;
    }).length;

    // Populate elements
    document.getElementById('stat-total-records').textContent = formatNumber(totalRecords);
    document.getElementById('stat-success-fail').textContent = `${formatNumber(successes)} / ${formatNumber(failures)}`;
    document.getElementById('stat-payments').textContent = formatNumber(payments);
    
    lucide.createIcons();
}

/**
 * Return file uploader panel back to initial state
 */
function resetUploader() {
    successPanel.style.display = 'none';
    progressContainer.style.display = 'none';
    dropzone.style.display = 'flex';
    fileInput.value = '';
    updateProgress(0, '');
}

/**
 * Calls db.js auto-initializer to clear DB and download the default log file
 */
async function handleRestoreDefault() {
    const confirmation = confirm('This will erase all current records and restore the default 34,288 dialer logs from "Smartcoin_BOT_6thMay2026_LOG.xlsx". \n\nAre you sure you want to continue?');
    if (!confirmation) return;

    // Toggle loader views
    dropzone.style.display = 'none';
    successPanel.style.display = 'none';
    progressContainer.style.display = 'block';
    
    updateProgress(10, 'Initializing default data restore...');

    // We listen to the DB load event to map progress percentages on screen
    const handleDbInitEvent = (e) => {
        const detail = e.detail;
        if (detail.status === 'loading') {
            updateProgress(30, 'Downloading default Excel file...');
        } else if (detail.status === 'parsing') {
            updateProgress(50, 'Parsing default Excel file (34k rows)...');
        } else if (detail.status === 'normalizing') {
            updateProgress(75, 'Normalizing records...');
        } else if (detail.status === 'saving') {
            updateProgress(90, 'Storing default logs into IndexedDB...');
        }
    };

    window.addEventListener('db-init-status', handleDbInitEvent);

    try {
        await clearDB();
        const logs = await checkAndInitializeDB();
        
        updateProgress(100, 'Original data restored successfully!');
        
        setTimeout(() => {
            displayImportStats(logs);
        }, 300);

    } catch (err) {
        alert('Restore failed: ' + err.message);
        resetUploader();
    } finally {
        window.removeEventListener('db-init-status', handleDbInitEvent);
    }
}

/**
 * Formatting helpers
 */
function formatNumber(num) {
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
