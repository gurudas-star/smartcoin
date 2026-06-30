// db.js - Smartcoin BOT Dashboard IndexedDB Service

const DB_NAME = 'SmartcoinBotDB';
const DB_VERSION = 1;
const STORE_NAME = 'call_logs';

/**
 * Open connection to IndexedDB
 * @returns {Promise<IDBDatabase>}
 */
function openDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onerror = (event) => {
            console.error('Database error:', event.target.error);
            reject(event.target.error);
        };

        request.onsuccess = (event) => {
            resolve(event.target.result);
        };

        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                // We use an auto-incrementing key since MDN or CRN is not guaranteed unique across all log entries (multiple calls/payments can happen)
                db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
                console.log(`Object store '${STORE_NAME}' created.`);
            }
        };
    });
}

/**
 * Save an array of call logs to IndexedDB
 * @param {Array<Object>} logs 
 * @returns {Promise<void>}
 */
async function saveLogs(logs) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_NAME);

        // Clear existing records first
        const clearRequest = store.clear();

        clearRequest.onsuccess = () => {
            // Write records in batch
            console.log(`Writing ${logs.length} records to IndexedDB...`);
            let count = 0;
            
            // To ensure safety and performance, we write in chunks if database limits apply,
            // but standard browsers can handle 35k puts in a single transaction easily.
            for (const log of logs) {
                store.put(log);
            }
        };

        transaction.oncomplete = () => {
            console.log('Successfully saved all logs to database.');
            resolve();
        };

        transaction.onerror = (event) => {
            console.error('Transaction failed:', event.target.error);
            reject(event.target.error);
        };
    });
}

/**
 * Fetch all call logs from IndexedDB
 * @returns {Promise<Array<Object>>}
 */
async function getLogs() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readonly');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.getAll();

        request.onsuccess = () => {
            resolve(request.result || []);
        };

        request.onerror = (event) => {
            reject(event.target.error);
        };
    });
}

/**
 * Clear all records from IndexedDB
 * @returns {Promise<void>}
 */
async function clearDB() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.clear();

        request.onsuccess = () => {
            console.log('Database cleared.');
            resolve();
        };

        request.onerror = (event) => {
            reject(event.target.error);
        };
    });
}

/**
 * Normalizes Excel row data into structured database fields
 * @param {Object} row 
 * @returns {Object}
 */
function normalizeLogData(row) {
    // Standardize key names in case of case mismatches
    const getVal = (keys) => {
        for (const k of keys) {
            if (row[k] !== undefined) return row[k];
        }
        return null;
    };

    const mdn = getVal(['mdn', 'MDN', 'Mdn']);
    const crn = getVal(['CRN', 'crn', 'Crn']);
    const callStatus = getVal(['Call status', 'call_status', 'Call Status', 'Status']);
    const whenDateRaw = getVal(['when_date', 'when_date', 'When Date']);
    const paymentMode = getVal(['payment_mode', 'payment_mode', 'Payment Mode']);
    const createdOnRaw = getVal(['created_on', 'created_on', 'Created On']);
    const duration = getVal(['Duration', 'duration', 'DURATION']);
    const errorCode = getVal(['error_code', 'error_code', 'Error Code']);
    const bkt = getVal(['bkt', 'Bkt', 'BKT', 'bucket']);
    const attemptRaw = getVal(['attempt', 'Attempt', 'attempts', 'Attempts', 'attempt_no', 'Attempt No']);

    // Helper to check if a date is valid
    const isValidDate = (d) => d instanceof Date && !isNaN(d.getTime());

    // Helper to format Date to local ISO string without timezone shifts
    const toLocalISOString = (d) => {
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    };

    // Helper to format Date to local Date string (YYYY-MM-DD)
    const toLocalDateString = (d) => {
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    };

    // Parse Dates properly
    let created_on = null;
    if (createdOnRaw) {
        let d = null;
        if (createdOnRaw instanceof Date) {
            d = createdOnRaw;
        } else if (typeof createdOnRaw === 'number') {
            d = new Date((createdOnRaw - 25569) * 86400 * 1000);
        } else {
            d = new Date(createdOnRaw);
        }
        if (isValidDate(d)) {
            created_on = toLocalISOString(d);
        }
    }

    let payment_mode = paymentMode && String(paymentMode).trim() !== '' && String(paymentMode).toLowerCase() !== 'nan' ? String(paymentMode).trim().toUpperCase() : null;
    let when_date = null;
    const whenDateStr = whenDateRaw ? String(whenDateRaw).trim().toUpperCase() : '';

    if (whenDateStr === 'ALREADYPAID') {
        if (!payment_mode || payment_mode === 'NA') {
            payment_mode = 'PAID';
        }
    } else if (whenDateStr === 'RTP') {
        when_date = null;
    } else if (whenDateRaw) {
        let d = null;
        if (whenDateRaw instanceof Date) {
            d = whenDateRaw;
        } else if (typeof whenDateRaw === 'number') {
            d = new Date((whenDateRaw - 25569) * 86400 * 1000);
        } else if (whenDateStr !== '' && whenDateStr !== 'NA' && whenDateStr !== 'NAT') {
            d = new Date(whenDateRaw);
        }
        if (isValidDate(d)) {
            when_date = toLocalDateString(d);
        }
    }

    const attempt = (attemptRaw !== null && attemptRaw !== undefined && attemptRaw !== '') ? Number(attemptRaw) : null;

    return {
        mdn: mdn ? Number(mdn) : null,
        CRN: crn ? String(crn).trim() : '',
        call_status: callStatus ? String(callStatus).trim().toLowerCase() : 'fail',
        when_date: when_date,
        payment_mode: payment_mode && payment_mode !== 'NA' ? payment_mode : null,
        created_on: created_on,
        duration: duration ? Number(duration) : 0,
        error_code: errorCode !== null && errorCode !== undefined ? Number(errorCode) : 19,
        bkt: bkt ? Number(bkt) : 0,
        attempt: attempt
    };
}

/**
 * Automatically loads the default Excel log if the database is empty
 * @returns {Promise<Array<Object>>}
 */
async function checkAndInitializeDB() {
    try {
        let logs = await getLogs();
        if (logs.length > 0) {
            // Check if dates are stored in old UTC format (containing 'Z') or if database needs to import attempts
            const firstLog = logs[0];
            const needsUpgrade = firstLog && (firstLog.attempt === undefined || firstLog.attempt === null);
            if ((firstLog.created_on && firstLog.created_on.endsWith('Z')) || needsUpgrade) {
                console.log('Detected old format or missing attempt field in database. Upgrading database...');
                await clearDB();
                logs = []; // Trigger re-initialization
            } else {
                console.log('Database already initialized with', logs.length, 'records.');
                return logs;
            }
        }

        // Database is empty, trigger initialization event
        console.log('Database is empty. Initializing with default log file...');
        window.dispatchEvent(new CustomEvent('db-init-status', { 
            detail: { status: 'loading', message: 'Downloading default log file (Smartcoin_BOT_6thMay2026_LOG.xlsx)...' } 
        }));

        // Fetch Excel file
        let response;
        try {
            response = await fetch('Smartcoin_BOT_6thMay2026_LOG.xlsx');
            if (!response.ok) {
                console.warn(`Failed to fetch Smartcoin_BOT_6thMay2026_LOG.xlsx (status: ${response.status}). Trying fallback 'd.xlsx'...`);
                response = await fetch('d.xlsx');
            }
        } catch (e) {
            console.warn("Failed to fetch Smartcoin_BOT_6thMay2026_LOG.xlsx with network error. Trying fallback 'd.xlsx'...", e);
            response = await fetch('d.xlsx');
        }

        if (!response.ok) {
            throw new Error(`Failed to fetch default log file (Status: ${response.statusText || response.status})`);
        }

        window.dispatchEvent(new CustomEvent('db-init-status', { 
            detail: { status: 'parsing', message: 'Parsing log file... This might take a few seconds.' } 
        }));

        const arrayBuffer = await response.arrayBuffer();
        const data = new Uint8Array(arrayBuffer);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });
        
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        
        window.dispatchEvent(new CustomEvent('db-init-status', { 
            detail: { status: 'normalizing', message: 'Normalizing and validating records...' } 
        }));

        const rawRows = XLSX.utils.sheet_to_json(worksheet);
        const normalizedLogs = rawRows.map(normalizeLogData);

        window.dispatchEvent(new CustomEvent('db-init-status', { 
            detail: { status: 'saving', message: `Saving ${normalizedLogs.length} records to local database...` } 
        }));

        await saveLogs(normalizedLogs);

        window.dispatchEvent(new CustomEvent('db-init-status', { 
            detail: { status: 'success', message: 'Initialization complete!' } 
        }));

        return normalizedLogs;
    } catch (error) {
        console.error('Initialization failed:', error);
        window.dispatchEvent(new CustomEvent('db-init-status', { 
            detail: { status: 'error', message: `Initialization failed: ${error.message}` } 
        }));
        throw error;
    }
}
