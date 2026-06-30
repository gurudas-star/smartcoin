// login.js - Smartcoin BOT Administrative Login Handler

const AUTH_USER_ADMIN = 'admin';
const AUTH_PASS_ADMIN = 'ikontel@2026';

const AUTH_USER_CLIENT = 'client';
const AUTH_USER_CLIENT_ALT = 'smartcoin';
const AUTH_PASS_CLIENT = 'smartcoin@2026';

window.addEventListener('DOMContentLoaded', () => {
    // Check if already authenticated, if so, redirect immediately
    if (sessionStorage.getItem('isAdmin') === 'true' || sessionStorage.getItem('isClient') === 'true') {
        window.location.href = 'index.html';
        return;
    }

    // Initialize icons
    if (window.lucide) {
        lucide.createIcons();
    }

    const usernameInput = document.getElementById('login-username');
    const passwordInput = document.getElementById('login-password');
    const submitBtn = document.getElementById('btn-submit-login');
    const errorMsg = document.getElementById('login-error-msg');

    // Focus username on load
    usernameInput.focus();

    submitBtn.addEventListener('click', attemptLogin);

    // Enter key bindings
    usernameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') passwordInput.focus();
    });
    
    passwordInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') attemptLogin();
    });

    function attemptLogin() {
        const username = usernameInput.value.trim();
        const password = passwordInput.value;

        // Clear previous error states
        errorMsg.textContent = '';
        usernameInput.classList.remove('error');
        passwordInput.classList.remove('error');

        if (username === AUTH_USER_ADMIN && password === AUTH_PASS_ADMIN) {
            // Success Admin
            sessionStorage.setItem('isAdmin', 'true');
            sessionStorage.setItem('isClient', 'false');
            window.location.href = 'index.html';
        } else if ((username === AUTH_USER_CLIENT || username === AUTH_USER_CLIENT_ALT) && password === AUTH_PASS_CLIENT) {
            // Success Client
            sessionStorage.setItem('isAdmin', 'false');
            sessionStorage.setItem('isClient', 'true');
            window.location.href = 'index.html';
        } else {
            // Failure
            errorMsg.textContent = 'Incorrect credentials. Please verify and try again.';
            
            // Add shake class and error highlight
            usernameInput.classList.add('error');
            passwordInput.classList.add('error');
            
            const card = document.querySelector('.lock-card');
            if (card) {
                card.style.animation = 'shake 0.3s ease';
                setTimeout(() => {
                    card.style.animation = '';
                }, 300);
            }

            passwordInput.value = '';
            passwordInput.focus();
        }
    }
});

// Add shake animation styles inside JS
const style = document.createElement('style');
style.innerHTML = `
    @keyframes shake {
        0%, 100% { transform: translateX(0); }
        25% { transform: translateX(-6px); }
        75% { transform: translateX(6px); }
    }
    .input-field.error {
        border-color: var(--color-danger) !important;
        box-shadow: 0 0 10px rgba(239, 68, 68, 0.2) !important;
        background: rgba(239, 68, 68, 0.02) !important;
    }
`;
document.head.appendChild(style);
