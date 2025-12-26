const app = {
    state: {
        wallets: [],
        transactions: [],
        tasks: [],
        displayCurrency: 'USD',
        rates: { 'USD': 1, 'EUR': 0.85, 'TRY': 27.0 }, // Fallback rates
        lastRateUpdate: 0
    },

    init() {
        this.load();
        this.setupEventListeners();
        this.fetchRates().then(() => this.render());

        // Register SW
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('sw.js')
                .then(() => console.log('SW Registered'))
                .catch(err => console.error('SW Error', err));
        }
    },

    load() {
        const s = localStorage.getItem('lifecontrol_state');
        if (s) {
            const parsed = JSON.parse(s);
            this.state = { ...this.state, ...parsed };
        }
    },

    save() {
        localStorage.setItem('lifecontrol_state', JSON.stringify(this.state));
        this.render();
    },

    async fetchRates() {
        // Only fetch if older than 1 hour to save API calls
        const now = Date.now();
        if (now - this.state.lastRateUpdate < 3600000 && this.state.rates['EUR']) return;

        try {
            // Using a free API (open.er-api.com) which has no key requirement
            const res = await fetch('https://open.er-api.com/v6/latest/USD');
            const data = await res.json();
            if (data && data.rates) {
                this.state.rates = data.rates;
                this.state.lastRateUpdate = now;
                this.save();
            }
        } catch (e) {
            console.error('Failed to fetch rates', e);
        }
    },

    // --- Actions ---

    changeCurrency(c) {
        this.state.displayCurrency = c;
        this.save();
    },

    createWallet() {
        const name = document.getElementById('newWalletName').value.trim();
        const bal = parseFloat(document.getElementById('newWalletBalance').value) || 0;

        if (!name) return alert('Please name your wallet');

        this.state.wallets.push({
            id: Date.now().toString(),
            name,
            currency: this.state.displayCurrency, // Simplified: wallets assume current display currency at creation
            initialBalance: bal
        });

        this.closeModals();
        this.save();
        document.getElementById('newWalletName').value = '';
        document.getElementById('newWalletBalance').value = '';
    },

    addTransaction() {
        const walletId = document.getElementById('txWalletSelect').value;
        const amount = parseFloat(document.getElementById('txAmount').value);
        const desc = document.getElementById('txDesc').value.trim();

        if (!walletId || isNaN(amount) || !desc) return alert('Please fill all fields');

        this.state.transactions.unshift({
            id: Date.now().toString(),
            walletId,
            amount,
            desc,
            date: new Date().toISOString()
        });

        // Keep only last 50 transactions
        if (this.state.transactions.length > 50) this.state.transactions.pop();

        this.closeModals();
        this.save();
        document.getElementById('txAmount').value = '';
        document.getElementById('txDesc').value = '';
    },

    addTask() {
        const n = document.getElementById('taskName').value.trim();
        const h = parseFloat(document.getElementById('taskHours').value) || 0;

        if (!n) return;

        this.state.tasks.push({
            id: Date.now().toString(),
            name: n,
            hours: h,
            date: new Date().toISOString()
        });

        document.getElementById('taskName').value = '';
        document.getElementById('taskHours').value = '';
        this.save();
    },

    deleteItem(type, id) {
        if (!confirm('Are you sure?')) return;
        if (type === 'wallet') {
            this.state.wallets = this.state.wallets.filter(w => w.id !== id);
            this.state.transactions = this.state.transactions.filter(t => t.walletId !== id);
        } else if (type === 'task') {
            this.state.tasks = this.state.tasks.filter(t => t.id !== id);
        }
        this.save();
    },

    // --- Navigation & UI ---

    nav(targetId) {
        document.querySelectorAll('section').forEach(s => s.classList.remove('active'));
        document.getElementById(targetId).classList.add('active');

        document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
        // Find button that triggers this
        const btn = document.querySelector(`button[onclick="app.nav('${targetId}')"]`);
        if (btn) btn.classList.add('active');

        // Re-render charts if stats page
        if (targetId === 'stats') this.renderCharts();
    },

    openActionModal() {
        document.getElementById('actionModal').classList.add('visible');
    },

    openWalletModal() {
        this.closeModals();
        document.getElementById('walletModal').classList.add('visible');
    },

    openTxModal() {
        this.closeModals();
        // Populate wallet select
        const sel = document.getElementById('txWalletSelect');
        sel.innerHTML = this.state.wallets.map(w => `<option value="${w.id}">${w.name}</option>`).join('');
        if (this.state.wallets.length === 0) return alert('Create a wallet first!');

        document.getElementById('txModal').classList.add('visible');
    },

    closeModals() {
        document.querySelectorAll('.modal').forEach(m => m.classList.remove('visible'));
    },

    setupEventListeners() {
        // Close modal on outside click
        document.querySelectorAll('.modal').forEach(m => {
            m.addEventListener('click', (e) => {
                if (e.target === m) this.closeModals();
            });
        });
    },

    // --- Rendering ---

    getWalletBalance(wallet) {
        const txSum = this.state.transactions
            .filter(t => t.walletId === wallet.id)
            .reduce((sum, t) => sum + t.amount, 0);
        return wallet.initialBalance + txSum;
    },

    convert(amount, fromCurr, toCurr) {
        const fromRate = this.state.rates[fromCurr] || 1;
        const toRate = this.state.rates[toCurr] || 1;
        // Convert to USD first (base), then to target
        const inUSD = amount / fromRate;
        return inUSD * toRate;
    },

    formatMoney(amount, currency) {
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: currency
        }).format(amount);
    },

    render() {
        const { wallets, transactions, tasks, displayCurrency, rates } = this.state;

        // 1. Total Balance
        // For simplicity, we assume wallets were created in USD-relative value or we just treat them as "units" 
        // if we didn't store currency per wallet. 
        // To make it robust: We treat wallet.currency as the currency it was created in.

        let totalNetWorth = 0;

        const walletListHTML = wallets.map(w => {
            const bal = this.getWalletBalance(w);
            // Convert wallet balance to display currency
            const walletCurr = w.currency || 'USD'; // legacy fallback
            const valInDisplay = this.convert(bal, walletCurr, displayCurrency);
            totalNetWorth += valInDisplay;

            return `
            <div class="list-item">
                <div class="item-left">
                    <div class="icon-box">👛</div>
                    <div class="item-info">
                        <h4>${w.name}</h4>
                        <span>${this.formatMoney(bal, walletCurr)}</span>
                    </div>
                </div>
                <div>
                    <button class="btn btn-icon" onclick="app.deleteItem('wallet', '${w.id}')" style="color:var(--danger)">✕</button>
                </div>
            </div>`;
        }).join('');

        document.getElementById('walletList').innerHTML = walletListHTML || '<div style="text-align:center; padding:20px; color:var(--text-muted)">No wallets yet.</div>';

        document.getElementById('totalBalance').textContent = this.formatMoney(totalNetWorth, displayCurrency);
        document.getElementById('fxLastUpdate').textContent = `Currency: ${displayCurrency}`;

        // 2. Transactions
        const txListHTML = transactions.map(t => {
            const w = wallets.find(w => w.id === t.walletId);
            const wName = w ? w.name : 'Unknown';
            const wCurr = w ? (w.currency || 'USD') : 'USD';

            return `
            <div class="list-item">
                <div class="item-left">
                    <div class="icon-box" style="font-size:14px; background: ${t.amount >= 0 ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)'}; color: ${t.amount >= 0 ? 'var(--success)' : 'var(--danger)'}">
                        ${t.amount >= 0 ? '↓' : '↑'}
                    </div>
                    <div class="item-info">
                        <h4>${t.desc}</h4>
                        <span>${wName} • ${new Date(t.date).toLocaleDateString()}</span>
                    </div>
                </div>
                <div class="amount ${t.amount >= 0 ? 'positive' : 'negative'}">
                    ${t.amount >= 0 ? '+' : ''}${this.formatMoney(t.amount, wCurr)}
                </div>
            </div>`;
        }).join('');

        document.getElementById('txList').innerHTML = txListHTML || '<div style="text-align:center; padding:20px; color:var(--text-muted)">No recent transactions.</div>';

        // 3. Tasks
        const taskListHTML = tasks.map(t => {
            return `
            <div class="list-item">
                <div class="item-left">
                    <div class="icon-box">⏱</div>
                    <div class="item-info">
                        <h4>${t.name}</h4>
                        <span>${t.hours} hours</span>
                    </div>
                </div>
                <button class="btn btn-icon" onclick="app.deleteItem('task', '${t.id}')">✕</button>
            </div>`;
        }).join('');
        document.getElementById('taskList').innerHTML = taskListHTML || '<div style="text-align:center; padding:20px; color:var(--text-muted)">No tasks added today.</div>';

        // Update currency selector value
        document.querySelector('#currencySelector select').value = displayCurrency;
    },

    chartInstances: {},

    renderCharts() {
        const ctxM = document.getElementById('moneyChart');
        const ctxT = document.getElementById('timeChart');

        if (this.chartInstances.money) this.chartInstances.money.destroy();
        if (this.chartInstances.time) this.chartInstances.time.destroy();

        // Money Chart
        const walletNames = this.state.wallets.map(w => w.name);
        // Balance in display currency
        const walletBals = this.state.wallets.map(w => {
            const b = this.getWalletBalance(w);
            return this.convert(b, w.currency || 'USD', this.state.displayCurrency);
        });

        this.chartInstances.money = new Chart(ctxM, {
            type: 'doughnut',
            data: {
                labels: walletNames,
                datasets: [{
                    data: walletBals,
                    backgroundColor: ['#4f46e5', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'],
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    legend: { position: 'right', labels: { color: '#a1a1aa' } }
                }
            }
        });

        // Time Chart
        const taskNames = this.state.tasks.map(t => t.name);
        const taskHours = this.state.tasks.map(t => t.hours);

        this.chartInstances.time = new Chart(ctxT, {
            type: 'bar',
            data: {
                labels: taskNames,
                datasets: [{
                    label: 'Hours',
                    data: taskHours,
                    backgroundColor: '#4f46e5',
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true,
                scales: {
                    y: { beginAtZero: true, grid: { color: '#333' }, ticks: { color: '#a1a1aa' } },
                    x: { grid: { display: false }, ticks: { color: '#a1a1aa' } }
                },
                plugins: { legend: { display: false } }
            }
        });
    },

    // --- Swipe Support ---

    setupSwipe() {
        let touchstartX = 0;
        let touchendX = 0;
        const sections = ['dashboard', 'transactions', 'time', 'stats'];

        document.addEventListener('touchstart', e => {
            touchstartX = e.changedTouches[0].screenX;
        });

        document.addEventListener('touchend', e => {
            touchendX = e.changedTouches[0].screenX;
            this.handleGesture(touchstartX, touchendX, sections);
        });
    },

    handleGesture(startX, endX, sections) {
        if (Math.abs(startX - endX) < 50) return; // Threshold

        // Find current active index
        const currentId = sections.find(id => document.getElementById(id).classList.contains('active')) || 'dashboard';
        let idx = sections.indexOf(currentId);

        if (endX < startX) {
            // Swipe Left -> Next
            if (idx < sections.length - 1) this.nav(sections[idx + 1]);
        } else {
            // Swipe Right -> Prev
            if (idx > 0) this.nav(sections[idx - 1]);
        }
    }
};

window.onload = () => {
    app.init();
    app.setupSwipe();
};
