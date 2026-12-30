/* ============================================================================
   ApexBank Frontend Application
   Communicates directly with the built-in Java HTTP server (/api/*)
   ============================================================================ */

(function () {
  "use strict";

  const state = {
    role: null,        // "CUSTOMER" | "ADMIN" | null
    user: null,
    activeTab: null,
    accounts: [],
    transactions: [],
    adminOverview: null,
    adminCustomers: [],
    adminAccounts: [],
    adminTransactions: [],
    txFilterType: "ALL",
    txFilterAccount: "all",
    txSearch: "",
    adminAccTypeFilter: "ALL",
    adminAccSearch: "",
    adminCustSearch: "",
    adminTxFilterType: "ALL",
    adminTxSearch: "",
    selectedAccountForAction: null,
    lastReceipt: null,
    lastBalanceLookup: null,
    lastAdminLookup: null,
  };

  // =========================================================================
  // ICONS
  // =========================================================================
  const ICONS = {
    overview: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/></svg>`,
    accounts: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>`,
    deposit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>`,
    withdraw: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="M7 8l5-5 5 5"/><path d="M5 21h14"/></svg>`,
    transfer: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3l4 4-4 4"/><path d="M3 7h18"/><path d="M7 21l-4-4 4-4"/><path d="M21 17H3"/></svg>`,
    history: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>`,
    users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
    search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
    wallet: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>`,
    arrowDown: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/></svg>`,
    download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  };

  // =========================================================================
  // UTILITIES
  // =========================================================================
  function esc(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatINR(value) {
    const num = Number(value || 0);
    return "₹" + num.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function formatDate(isoStr) {
    if (!isoStr) return "—";
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return esc(isoStr);
    return d.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function formatTxLabel(type) {
    switch (type) {
      case "DEPOSIT": return "Deposit";
      case "WITHDRAWAL": return "Withdrawal";
      case "TRANSFER_IN": return "Transfer In";
      case "TRANSFER_OUT": return "Transfer Out";
      default: return type || "Transaction";
    }
  }

  function isCredit(type) {
    return type === "DEPOSIT" || type === "TRANSFER_IN";
  }

  function initials(name) {
    if (!name) return "U";
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function $(id) {
    return document.getElementById(id);
  }

  function showToast(message, type = "success") {
    const container = $("toast-container");
    const el = document.createElement("div");
    el.className = "toast " + (type === "error" ? "error" : type === "info" ? "info" : "");
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(8px)";
      el.style.transition = "all 0.2s ease";
      setTimeout(() => el.remove(), 220);
    }, 3600);
  }

  function setAuthAlert(message, type = "error") {
    const el = $("auth-alert");
    if (!message) {
      el.classList.add("hidden");
      el.textContent = "";
      return;
    }
    el.className = "alert " + (type === "success" ? "alert-success" : "alert-error");
    el.textContent = message;
  }

  async function api(path, options = {}) {
    const opts = {
      method: options.method || "GET",
      credentials: "same-origin",
      headers: { ...(options.headers || {}) },
    };
    if (options.body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(options.body);
    }
    const res = await fetch(path, opts);
    let data = {};
    try {
      data = await res.json();
    } catch (_) {
      data = {};
    }
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(String(text))
        .then(() => showToast(`Copied A/C ${text}`, "info"))
        .catch(() => fallbackCopy(String(text)));
    } else {
      fallbackCopy(String(text));
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      showToast(`Copied A/C ${text}`, "info");
    } catch (_) {
      showToast("Could not copy to clipboard.", "error");
    }
    ta.remove();
  }

  function exportTransactionsCsv(rows, filename) {
    if (!rows.length) {
      showToast("No transactions to export.", "info");
      return;
    }
    const header = ["Transaction ID", "Account Number", "Type", "Amount (INR)", "Date"];
    const lines = [header.join(",")];
    rows.forEach((tx) => {
      lines.push([
        tx.transactionId,
        tx.accountNumber || "",
        tx.transactionType,
        Number(tx.amount).toFixed(2),
        `"${tx.transactionDate || ""}"`,
      ].join(","));
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Exported ${rows.length} transactions to CSV.`, "info");
  }

  // =========================================================================
  // INITIALIZATION & AUTH FLOW
  // =========================================================================
  async function init() {
    bindStaticEvents();
    try {
      const me = await api("/api/auth/me");
      state.role = me.role;
      state.user = me.user;
      await enterApp();
    } catch (_) {
      showAuthView();
    } finally {
      $("boot-loader").classList.add("hidden");
    }
  }

  function showAuthView() {
    state.role = null;
    state.user = null;
    $("app-shell").classList.add("hidden");
    $("auth-view").classList.remove("hidden");
    setAuthAlert("");
  }

  async function enterApp() {
    $("auth-view").classList.add("hidden");
    $("app-shell").classList.remove("hidden");

    if (state.role === "CUSTOMER") {
      $("sidebar-role-badge").textContent = "Personal Banking";
      $("user-avatar").textContent = initials(state.user.name);
      $("user-display-name").textContent = state.user.name;
      $("user-display-sub").textContent = state.user.email;
      $("topbar-primary-btn").classList.remove("hidden");
      state.activeTab = "overview";
      await loadCustomerData();
    } else {
      $("sidebar-role-badge").textContent = "Admin Console";
      $("user-avatar").textContent = "AD";
      $("user-display-name").textContent = state.user.username;
      $("user-display-sub").textContent = "System Administrator";
      $("topbar-primary-btn").classList.add("hidden");
      state.activeTab = "admin-overview";
      await loadAdminData();
    }

    renderSidebar();
    renderCurrentView();
  }

  async function loadCustomerData() {
    const [accRes, txRes] = await Promise.all([
      api("/api/customer/accounts"),
      api("/api/customer/transactions"),
    ]);
    state.accounts = accRes.accounts || [];
    state.transactions = txRes.transactions || [];
    if (
      state.accounts.length > 0 &&
      !state.accounts.some((a) => String(a.accountNumber) === String(state.selectedAccountForAction))
    ) {
      state.selectedAccountForAction = state.accounts[0].accountNumber;
    }
  }

  async function loadAdminData() {
    const [ov, cust, acc, tx] = await Promise.all([
      api("/api/admin/overview"),
      api("/api/admin/customers"),
      api("/api/admin/accounts"),
      api("/api/admin/transactions"),
    ]);
    state.adminOverview = ov;
    state.adminCustomers = cust.customers || [];
    state.adminAccounts = acc.accounts || [];
    state.adminTransactions = tx.transactions || [];
  }

  function bindStaticEvents() {
    // Auth tabs
    document.querySelectorAll(".auth-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.authTab;
        document.querySelectorAll(".auth-tab").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        $("form-customer-login").classList.toggle("hidden", target !== "customer-login");
        $("form-register").classList.toggle("hidden", target !== "register");
        $("form-admin-login").classList.toggle("hidden", target !== "admin-login");
        setAuthAlert("");
      });
    });

    // Password toggles
    document.querySelectorAll(".toggle-pw").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = $(btn.dataset.target);
        if (!input) return;
        const isPw = input.type === "password";
        input.type = isPw ? "text" : "password";
        btn.textContent = isPw ? "Hide" : "Show";
      });
    });

    // Demo credential quick-fill
    $("fill-demo-customer").addEventListener("click", () => {
      $("cust-email").value = "rahul@example.com";
      $("cust-password").value = "pass123";
      showToast("Filled Rahul's demo credentials.", "info");
    });

    $("fill-demo-admin").addEventListener("click", () => {
      $("admin-username").value = "admin";
      $("admin-password").value = "admin123";
      showToast("Filled Admin demo credentials.", "info");
    });

    // Customer Login
    $("form-customer-login").addEventListener("submit", async (e) => {
      e.preventDefault();
      setAuthAlert("");
      const btn = e.target.querySelector("button[type='submit']");
      btn.disabled = true;
      try {
        const data = await api("/api/auth/customer/login", {
          method: "POST",
          body: {
            email: $("cust-email").value.trim(),
            password: $("cust-password").value,
          },
        });
        state.role = data.role;
        state.user = data.user;
        showToast(`Welcome back, ${data.user.name}!`);
        await enterApp();
      } catch (err) {
        setAuthAlert(err.message);
      } finally {
        btn.disabled = false;
      }
    });

    // Customer Registration
    $("form-register").addEventListener("submit", async (e) => {
      e.preventDefault();
      setAuthAlert("");
      const btn = e.target.querySelector("button[type='submit']");
      btn.disabled = true;
      try {
        const email = $("reg-email").value.trim();
        const data = await api("/api/auth/register", {
          method: "POST",
          body: {
            name: $("reg-name").value.trim(),
            email,
            phone: $("reg-phone").value.trim(),
            password: $("reg-password").value,
          },
        });
        e.target.reset();
        document.querySelector('[data-auth-tab="customer-login"]').click();
        $("cust-email").value = email;
        setAuthAlert(data.message || "Registration successful! Please sign in.", "success");
        showToast("Account registered! You can sign in now.");
      } catch (err) {
        setAuthAlert(err.message);
      } finally {
        btn.disabled = false;
      }
    });

    // Admin Login
    $("form-admin-login").addEventListener("submit", async (e) => {
      e.preventDefault();
      setAuthAlert("");
      const btn = e.target.querySelector("button[type='submit']");
      btn.disabled = true;
      try {
        const data = await api("/api/auth/admin/login", {
          method: "POST",
          body: {
            username: $("admin-username").value.trim(),
            password: $("admin-password").value,
          },
        });
        state.role = data.role;
        state.user = data.user;
        showToast(`Signed in as admin (${data.user.username}).`);
        await enterApp();
      } catch (err) {
        setAuthAlert(err.message);
      } finally {
        btn.disabled = false;
      }
    });

    // Logout
    $("logout-btn").addEventListener("click", async () => {
      try {
        await api("/api/auth/logout", { method: "POST" });
      } catch (_) {}
      state.lastReceipt = null;
      state.lastBalanceLookup = null;
      state.lastAdminLookup = null;
      showAuthView();
      showToast("You have been signed out.", "info");
    });

    // Topbar actions
    $("topbar-primary-btn").addEventListener("click", openNewAccountModal);
    $("refresh-btn").addEventListener("click", async () => {
      try {
        if (state.role === "CUSTOMER") await loadCustomerData();
        else await loadAdminData();
        renderCurrentView();
        showToast("Data refreshed.", "info");
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // Mobile sidebar drawer
    $("menu-toggle").addEventListener("click", () => {
      $("sidebar").classList.add("open");
      $("sidebar-backdrop").classList.remove("hidden");
    });
    const closeSidebar = () => {
      $("sidebar").classList.remove("open");
      $("sidebar-backdrop").classList.add("hidden");
    };
    $("sidebar-close").addEventListener("click", closeSidebar);
    $("sidebar-backdrop").addEventListener("click", closeSidebar);

    // Modals
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll(".modal-overlay").forEach((overlay) => {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) overlay.classList.add("hidden");
      });
    });

    // Quick-fill chips inside modal
    document.querySelectorAll("[data-fill-input]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const input = $(chip.dataset.fillInput);
        if (input) {
          input.value = chip.dataset.amount;
          input.dispatchEvent(new Event("input"));
        }
      });
    });

    // Open new account form submission
    $("form-open-account").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector("button[type='submit']");
      btn.disabled = true;
      try {
        const typeEl = e.target.querySelector('input[name="accountType"]:checked');
        const accountType = typeEl ? typeEl.value : "SAVINGS";
        const initialDeposit = parseFloat($("open-initial-deposit").value || "0");
        const res = await api("/api/customer/accounts", {
          method: "POST",
          body: { accountType, initialDeposit },
        });
        closeModal("open-account-modal");
        e.target.reset();
        $("open-initial-deposit").value = "0";
        state.selectedAccountForAction = res.account.accountNumber;
        await loadCustomerData();
        renderCurrentView();
        showToast(`Opened ${accountType} A/C ${res.account.accountNumber}!`);
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        btn.disabled = false;
      }
    });
  }

  function openNewAccountModal() {
    $("open-account-modal").classList.remove("hidden");
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
  }

  function navigateTo(tab, accountNumber) {
    if (accountNumber !== undefined) {
      state.selectedAccountForAction = accountNumber;
    }
    state.lastReceipt = null;
    state.activeTab = tab;
    $("sidebar").classList.remove("open");
    $("sidebar-backdrop").classList.add("hidden");
    renderSidebar();
    renderCurrentView();
  }

  // =========================================================================
  // SIDEBAR NAVIGATION
  // =========================================================================
  function renderSidebar() {
    const nav = $("sidebar-nav");
    if (state.role === "CUSTOMER") {
      nav.innerHTML = `
        <div class="nav-section-label">Banking</div>
        ${navBtn("overview", "Overview", ICONS.overview)}
        ${navBtn("accounts", "My Accounts", ICONS.accounts)}
        <div class="nav-section-label">Move Money</div>
        ${navBtn("deposit", "Deposit Funds", ICONS.deposit)}
        ${navBtn("withdraw", "Withdraw Funds", ICONS.withdraw)}
        ${navBtn("transfer", "Transfer Funds", ICONS.transfer)}
        <div class="nav-section-label">Records</div>
        ${navBtn("transactions", "Transactions", ICONS.history)}
      `;
    } else {
      nav.innerHTML = `
        <div class="nav-section-label">Administration</div>
        ${navBtn("admin-overview", "Overview", ICONS.overview)}
        ${navBtn("admin-customers", "Customers", ICONS.users)}
        ${navBtn("admin-accounts", "All Accounts", ICONS.accounts)}
        ${navBtn("admin-search", "Search Account", ICONS.search)}
        ${navBtn("admin-transactions", "Global Ledger", ICONS.history)}
      `;
    }

    nav.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => navigateTo(btn.dataset.tab));
    });
  }

  function navBtn(tab, label, icon) {
    const active = state.activeTab === tab ? "active" : "";
    return `<button class="nav-item ${active}" data-tab="${tab}">${icon}<span>${label}</span></button>`;
  }

  function setPageHeader(title, subtitle) {
    $("page-title").textContent = title;
    $("page-subtitle").textContent = subtitle;
  }

  function renderCurrentView() {
    const container = $("view-container");
    container.style.animation = "none";
    void container.offsetHeight;
    container.style.animation = "";

    if (state.role === "CUSTOMER") {
      switch (state.activeTab) {
        case "accounts": renderCustomerAccounts(container); break;
        case "deposit": renderMoneyForm(container, "deposit"); break;
        case "withdraw": renderMoneyForm(container, "withdraw"); break;
        case "transfer": renderTransferForm(container); break;
        case "transactions": renderCustomerTransactions(container); break;
        default: renderCustomerOverview(container); break;
      }
    } else {
      switch (state.activeTab) {
        case "admin-customers": renderAdminCustomers(container); break;
        case "admin-accounts": renderAdminAccounts(container); break;
        case "admin-search": renderAdminSearch(container); break;
        case "admin-transactions": renderAdminTransactions(container); break;
        default: renderAdminOverview(container); break;
      }
    }
  }

  // =========================================================================
  // CUSTOMER VIEWS
  // =========================================================================
  function renderCustomerOverview(container) {
    const firstName = (state.user.name || "there").split(/\s+/)[0];
    setPageHeader(`Welcome back, ${firstName}`, "Overview of your accounts, balances, and recent activity");

    const totalBalance = state.accounts.reduce((s, a) => s + Number(a.balance || 0), 0);
    const totalCredits = state.transactions
      .filter((t) => isCredit(t.transactionType))
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const totalDebits = state.transactions
      .filter((t) => !isCredit(t.transactionType))
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const recent = state.transactions.slice(0, 6);

    container.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card kpi-featured">
          <div class="kpi-head">
            <span class="kpi-label">Total Balance</span>
            <div class="kpi-icon">${ICONS.wallet}</div>
          </div>
          <div class="kpi-value">${formatINR(totalBalance)}</div>
          <div class="kpi-foot">Across ${state.accounts.length} active account${state.accounts.length === 1 ? "" : "s"}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-label">Active Accounts</span>
            <div class="kpi-icon indigo">${ICONS.accounts}</div>
          </div>
          <div class="kpi-value">${state.accounts.length}</div>
          <div class="kpi-foot">Savings, Current &amp; Salary</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-label">Total Credits</span>
            <div class="kpi-icon in">${ICONS.deposit}</div>
          </div>
          <div class="kpi-value">${formatINR(totalCredits)}</div>
          <div class="kpi-foot">Deposits &amp; incoming transfers</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-label">Total Debits</span>
            <div class="kpi-icon out">${ICONS.withdraw}</div>
          </div>
          <div class="kpi-value">${formatINR(totalDebits)}</div>
          <div class="kpi-foot">Withdrawals &amp; outgoing transfers</div>
        </div>
      </div>

      <div class="quick-actions">
        <button class="quick-action-btn" data-qa="open">
          <div class="qa-icon amber">${ICONS.accounts}</div>
          <div class="qa-text"><strong>Open Account</strong><span>Instant A/C number</span></div>
        </button>
        <button class="quick-action-btn" data-qa="deposit">
          <div class="qa-icon">${ICONS.deposit}</div>
          <div class="qa-text"><strong>Deposit Money</strong><span>Add funds securely</span></div>
        </button>
        <button class="quick-action-btn" data-qa="withdraw">
          <div class="qa-icon out">${ICONS.withdraw}</div>
          <div class="qa-text"><strong>Withdraw Money</strong><span>Instant payout</span></div>
        </button>
        <button class="quick-action-btn" data-qa="transfer">
          <div class="qa-icon indigo">${ICONS.transfer}</div>
          <div class="qa-text"><strong>Transfer Funds</strong><span>ACID bank transfer</span></div>
        </button>
      </div>

      <section class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">My Bank Accounts</h2>
            <p class="panel-subtitle">Manage balances or launch quick actions directly from a card.</p>
          </div>
          <button class="btn btn-ghost btn-sm" id="btn-view-all-acc">Manage all</button>
        </div>
        <div class="panel-body">
          ${state.accounts.length === 0 ? emptyAccountsHtml() : `<div class="accounts-grid">${state.accounts.map(bankCardHtml).join("")}</div>`}
        </div>
      </section>

      <section class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Recent Transactions</h2>
            <p class="panel-subtitle">Latest activity across all your accounts</p>
          </div>
          <button class="btn btn-ghost btn-sm" id="btn-view-all-tx">View full history</button>
        </div>
        ${renderTxTableHtml(recent, false)}
      </section>
    `;

    container.querySelectorAll("[data-qa]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const qa = btn.dataset.qa;
        if (qa === "open") openNewAccountModal();
        else navigateTo(qa);
      });
    });
    const va = $("btn-view-all-acc");
    if (va) va.addEventListener("click", () => navigateTo("accounts"));
    const vt = $("btn-view-all-tx");
    if (vt) vt.addEventListener("click", () => navigateTo("transactions"));
    bindAccountCardEvents(container);
  }

  function renderCustomerAccounts(container) {
    setPageHeader("My Accounts", "Open new accounts, inspect balances, and copy account numbers");

    container.innerHTML = `
      <section class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Active Accounts (${state.accounts.length})</h2>
            <p class="panel-subtitle">All accounts belonging to ${esc(state.user.name)}</p>
          </div>
          <button class="btn btn-primary btn-sm" id="btn-open-new-inline">+ Open New Account</button>
        </div>
        <div class="panel-body">
          ${state.accounts.length === 0 ? emptyAccountsHtml() : `<div class="accounts-grid">${state.accounts.map(bankCardHtml).join("")}</div>`}
        </div>
      </section>

      <section class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Check Account Balance</h2>
            <p class="panel-subtitle">Quick live balance lookup by account number</p>
          </div>
        </div>
        <div class="panel-body">
          <form id="form-check-balance" class="lookup-bar">
            <input type="text" inputmode="numeric" id="balance-acc-input" placeholder="Enter your account number (e.g. ${state.accounts[0] ? state.accounts[0].accountNumber : "100001"})" value="${esc(state.selectedAccountForAction || "")}" required />
            <button type="submit" class="btn btn-dark">Check Balance</button>
          </form>
          <div id="balance-lookup-result"></div>
        </div>
      </section>
    `;

    $("btn-open-new-inline").addEventListener("click", openNewAccountModal);
    bindAccountCardEvents(container);

    const renderBalanceResult = (res, errMsg) => {
      const box = $("balance-lookup-result");
      if (errMsg) {
        box.innerHTML = `<div class="alert alert-error" style="margin-top:16px;margin-bottom:0;">${esc(errMsg)}</div>`;
      } else if (res) {
        box.innerHTML = `
          <div class="detail-grid">
            <div class="detail-item"><span>Account Number</span><strong>${esc(res.accountNumber)}</strong></div>
            <div class="detail-item"><span>Account Type</span><strong><span class="acc-type-badge acc-${esc(res.accountType)}">${esc(res.accountType)}</span></strong></div>
            <div class="detail-item"><span>Current Balance</span><strong style="color:var(--primary);font-size:19px;">${formatINR(res.balance)}</strong></div>
          </div>
        `;
      } else {
        box.innerHTML = "";
      }
    };

    if (state.lastBalanceLookup) renderBalanceResult(state.lastBalanceLookup, null);

    $("form-check-balance").addEventListener("submit", async (e) => {
      e.preventDefault();
      const accNo = $("balance-acc-input").value.trim();
      try {
        const res = await api(`/api/customer/balance?accountNumber=${encodeURIComponent(accNo)}`);
        state.lastBalanceLookup = res;
        renderBalanceResult(res, null);
      } catch (err) {
        state.lastBalanceLookup = null;
        renderBalanceResult(null, err.message);
      }
    });
  }

  function bankCardHtml(acc) {
    return `
      <div class="bank-card type-${esc(acc.accountType)}">
        <div class="bank-card-top">
          <span class="card-type-pill">${esc(acc.accountType)}</span>
          <button type="button" class="copy-btn" data-copy-acc="${esc(acc.accountNumber)}">Copy A/C</button>
        </div>
        <div class="bank-card-mid">
          <div class="bank-card-label">Available Balance</div>
          <div class="bank-card-balance">${formatINR(acc.balance)}</div>
        </div>
        <div class="bank-card-foot">
          <span class="bank-card-number">A/C ${esc(acc.accountNumber)}</span>
          <div class="bank-card-actions">
            <button type="button" class="card-action-pill" data-card-act="deposit" data-acc="${esc(acc.accountNumber)}">Deposit</button>
            <button type="button" class="card-action-pill" data-card-act="transfer" data-acc="${esc(acc.accountNumber)}">Send</button>
          </div>
        </div>
      </div>
    `;
  }

  function emptyAccountsHtml() {
    return `
      <div class="empty-state">
        <strong>No bank accounts yet</strong>
        <p>Open your first Savings, Current, or Salary account in seconds.</p>
        <button type="button" class="btn btn-primary" id="btn-empty-open">+ Open First Account</button>
      </div>
    `;
  }

  function bindAccountCardEvents(container) {
    container.querySelectorAll("[data-copy-acc]").forEach((btn) => {
      btn.addEventListener("click", () => copyText(btn.dataset.copyAcc));
    });
    container.querySelectorAll("[data-card-act]").forEach((btn) => {
      btn.addEventListener("click", () => navigateTo(btn.dataset.cardAct, btn.dataset.acc));
    });
    const emptyOpen = $("btn-empty-open");
    if (emptyOpen) emptyOpen.addEventListener("click", openNewAccountModal);
  }

  // DEPOSIT & WITHDRAW FORMS
  function renderMoneyForm(container, mode) {
    const isDeposit = mode === "deposit";
    setPageHeader(
      isDeposit ? "Deposit Funds" : "Withdraw Funds",
      isDeposit ? "Add money to one of your active accounts" : "Withdraw funds with real-time balance protection"
    );

    if (state.accounts.length === 0) {
      container.innerHTML = `<section class="panel"><div class="panel-body">${emptyAccountsHtml()}</div></section>`;
      bindAccountCardEvents(container);
      return;
    }

    const defaultAcc = state.accounts.find((a) => String(a.accountNumber) === String(state.selectedAccountForAction)) || state.accounts[0];

    container.innerHTML = `
      <div class="split-grid">
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">${isDeposit ? "Make a Deposit" : "Make a Withdrawal"}</h2>
              <p class="panel-subtitle">Processed atomically inside the embedded H2 database.</p>
            </div>
          </div>
          <div class="panel-body">
            <div id="money-alert" class="alert hidden"></div>
            <form id="form-money-op">
              <div class="field">
                <label for="op-account">Select Account</label>
                <select id="op-account">
                  ${state.accounts.map((a) => `
                    <option value="${esc(a.accountNumber)}" ${String(a.accountNumber) === String(defaultAcc.accountNumber) ? "selected" : ""}>
                      A/C ${esc(a.accountNumber)} · ${esc(a.accountType)} (${formatINR(a.balance)})
                    </option>
                  `).join("")}
                </select>
              </div>
              <div class="field">
                <label for="op-amount">Amount (₹)</label>
                <input type="number" id="op-amount" step="0.01" min="0.01" placeholder="Enter amount" required />
                <div class="chip-row">
                  <button type="button" class="amount-chip" data-chip="500">₹500</button>
                  <button type="button" class="amount-chip" data-chip="1000">₹1,000</button>
                  <button type="button" class="amount-chip" data-chip="2500">₹2,500</button>
                  <button type="button" class="amount-chip" data-chip="5000">₹5,000</button>
                  <button type="button" class="amount-chip" data-chip="10000">₹10,000</button>
                </div>
              </div>
              <button type="submit" class="btn ${isDeposit ? "btn-primary" : "btn-dark"} btn-block">
                ${isDeposit ? "Confirm Deposit" : "Confirm Withdrawal"}
              </button>
            </form>
            <div id="op-receipt"></div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Live Summary</h2>
          </div>
          <div class="panel-body">
            <div class="summary-box" id="op-summary"></div>
          </div>
        </section>
      </div>
    `;

    const accSelect = $("op-account");
    const amtInput = $("op-amount");
    const summaryEl = $("op-summary");
    const alertEl = $("money-alert");
    const receiptEl = $("op-receipt");

    const updateSummary = () => {
      const acc = state.accounts.find((a) => String(a.accountNumber) === accSelect.value) || defaultAcc;
      const amt = parseFloat(amtInput.value || "0") || 0;
      const projected = isDeposit ? acc.balance + amt : acc.balance - amt;
      const overdrawn = !isDeposit && projected < 0;

      summaryEl.innerHTML = `
        <h4>${isDeposit ? "Deposit Preview" : "Withdrawal Preview"}</h4>
        <div class="summary-row"><span>Account</span><strong>A/C ${esc(acc.accountNumber)}</strong></div>
        <div class="summary-row"><span>Type</span><strong>${esc(acc.accountType)}</strong></div>
        <div class="summary-row"><span>Current Balance</span><strong>${formatINR(acc.balance)}</strong></div>
        <div class="summary-row"><span>${isDeposit ? "Deposit Amount" : "Withdrawal Amount"}</span><strong>${isDeposit ? "+" : "-"}${formatINR(amt)}</strong></div>
        <div class="summary-row ${overdrawn ? "danger" : "highlight"}">
          <span>Projected Balance</span>
          <strong>${formatINR(projected)}</strong>
        </div>
        ${overdrawn ? `<div class="alert alert-error" style="margin-top:14px;margin-bottom:0;">Insufficient balance for this withdrawal.</div>` : ""}
      `;
    };

    if (state.lastReceipt) {
      receiptEl.innerHTML = `<div class="receipt-banner"><h4>${esc(state.lastReceipt.title)}</h4><p>${esc(state.lastReceipt.text)}</p></div>`;
    }

    accSelect.addEventListener("change", updateSummary);
    amtInput.addEventListener("input", updateSummary);
    container.querySelectorAll("[data-chip]").forEach((chip) => {
      chip.addEventListener("click", () => {
        amtInput.value = chip.dataset.chip;
        updateSummary();
      });
    });
    updateSummary();

    $("form-money-op").addEventListener("submit", async (e) => {
      e.preventDefault();
      alertEl.classList.add("hidden");
      const btn = e.target.querySelector("button[type='submit']");
      const accountNumber = Number(accSelect.value);
      const amount = parseFloat(amtInput.value);
      btn.disabled = true;
      try {
        await api(isDeposit ? "/api/customer/deposit" : "/api/customer/withdraw", {
          method: "POST",
          body: { accountNumber, amount },
        });
        state.selectedAccountForAction = accountNumber;
        await loadCustomerData();
        const updated = state.accounts.find((a) => Number(a.accountNumber) === accountNumber);
        state.lastReceipt = {
          title: isDeposit ? "Deposit Completed" : "Withdrawal Completed",
          text: `${formatINR(amount)} ${isDeposit ? "deposited to" : "withdrawn from"} A/C ${accountNumber}. New balance: ${formatINR(updated ? updated.balance : 0)}.`,
        };
        showToast(state.lastReceipt.title + "!");
        renderMoneyForm(container, mode);
      } catch (err) {
        alertEl.className = "alert alert-error";
        alertEl.textContent = err.message;
        btn.disabled = false;
      }
    });
  }

  // FUND TRANSFER FORM
  function renderTransferForm(container) {
    setPageHeader("Transfer Funds", "Move money safely between accounts with atomic rollback protection");

    if (state.accounts.length === 0) {
      container.innerHTML = `<section class="panel"><div class="panel-body">${emptyAccountsHtml()}</div></section>`;
      bindAccountCardEvents(container);
      return;
    }

    const defaultAcc = state.accounts.find((a) => String(a.accountNumber) === String(state.selectedAccountForAction)) || state.accounts[0];
    const otherOwnAccounts = state.accounts.filter((a) => String(a.accountNumber) !== String(defaultAcc.accountNumber));

    container.innerHTML = `
      <div class="split-grid">
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">Send Money</h2>
              <p class="panel-subtitle">Debit and credit commit together or roll back safely.</p>
            </div>
          </div>
          <div class="panel-body">
            <div id="transfer-alert" class="alert hidden"></div>
            <form id="form-transfer">
              <div class="field">
                <label for="tr-from">From Account (Sender)</label>
                <select id="tr-from">
                  ${state.accounts.map((a) => `
                    <option value="${esc(a.accountNumber)}" ${String(a.accountNumber) === String(defaultAcc.accountNumber) ? "selected" : ""}>
                      A/C ${esc(a.accountNumber)} · ${esc(a.accountType)} (${formatINR(a.balance)})
                    </option>
                  `).join("")}
                </select>
              </div>

              <div class="transfer-arrow-divider">
                <div class="transfer-arrow-circle">${ICONS.arrowDown}</div>
              </div>

              <div class="field">
                <label for="tr-to">Beneficiary Account Number (To)</label>
                <input type="text" inputmode="numeric" id="tr-to" placeholder="Enter destination account number (e.g. 100001)" required />
                ${otherOwnAccounts.length > 0 ? `
                  <div class="chip-row">
                    ${otherOwnAccounts.map((a) => `<button type="button" class="amount-chip" data-pick-to="${esc(a.accountNumber)}">Own: ${esc(a.accountNumber)} (${esc(a.accountType)})</button>`).join("")}
                  </div>
                ` : `<span class="field-hint">Tip: You can transfer to any existing ApexBank account number, including demo A/C 100001.</span>`}
              </div>

              <div class="field">
                <label for="tr-amount">Transfer Amount (₹)</label>
                <input type="number" id="tr-amount" step="0.01" min="0.01" placeholder="Enter amount" required />
                <div class="chip-row">
                  <button type="button" class="amount-chip" data-tr-chip="250">₹250</button>
                  <button type="button" class="amount-chip" data-tr-chip="500">₹500</button>
                  <button type="button" class="amount-chip" data-tr-chip="1000">₹1,000</button>
                  <button type="button" class="amount-chip" data-tr-chip="2500">₹2,500</button>
                </div>
              </div>

              <button type="submit" class="btn btn-primary btn-block">Execute Atomic Transfer</button>
            </form>
            <div id="tr-receipt"></div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Transfer Summary</h2>
          </div>
          <div class="panel-body">
            <div class="summary-box" id="tr-summary"></div>
          </div>
        </section>
      </div>
    `;

    const fromEl = $("tr-from");
    const toEl = $("tr-to");
    const amtEl = $("tr-amount");
    const summaryEl = $("tr-summary");
    const alertEl = $("transfer-alert");
    const receiptEl = $("tr-receipt");

    const updateSummary = () => {
      const fromAcc = state.accounts.find((a) => String(a.accountNumber) === fromEl.value) || defaultAcc;
      const amt = parseFloat(amtEl.value || "0") || 0;
      const remaining = fromAcc.balance - amt;
      const sameAcc = toEl.value.trim() && toEl.value.trim() === fromEl.value;
      const insufficient = remaining < 0;

      summaryEl.innerHTML = `
        <h4>Atomic Transfer Preview</h4>
        <div class="summary-row"><span>Sender</span><strong>A/C ${esc(fromAcc.accountNumber)}</strong></div>
        <div class="summary-row"><span>Beneficiary</span><strong>${toEl.value.trim() ? "A/C " + esc(toEl.value.trim()) : "—"}</strong></div>
        <div class="summary-row"><span>Current Balance</span><strong>${formatINR(fromAcc.balance)}</strong></div>
        <div class="summary-row"><span>Transfer Amount</span><strong>-${formatINR(amt)}</strong></div>
        <div class="summary-row ${insufficient ? "danger" : "highlight"}"><span>Sender Balance After</span><strong>${formatINR(remaining)}</strong></div>
        ${sameAcc ? `<div class="alert alert-error" style="margin-top:14px;margin-bottom:0;">Cannot transfer funds to the same account.</div>` : ""}
        ${insufficient ? `<div class="alert alert-error" style="margin-top:14px;margin-bottom:0;">Insufficient balance in sender account.</div>` : ""}
      `;
    };

    if (state.lastReceipt) {
      receiptEl.innerHTML = `<div class="receipt-banner"><h4>${esc(state.lastReceipt.title)}</h4><p>${esc(state.lastReceipt.text)}</p></div>`;
    }

    fromEl.addEventListener("change", updateSummary);
    toEl.addEventListener("input", updateSummary);
    amtEl.addEventListener("input", updateSummary);
    container.querySelectorAll("[data-tr-chip]").forEach((chip) => {
      chip.addEventListener("click", () => {
        amtEl.value = chip.dataset.trChip;
        updateSummary();
      });
    });
    container.querySelectorAll("[data-pick-to]").forEach((chip) => {
      chip.addEventListener("click", () => {
        toEl.value = chip.dataset.pickTo;
        updateSummary();
      });
    });
    updateSummary();

    $("form-transfer").addEventListener("submit", async (e) => {
      e.preventDefault();
      alertEl.classList.add("hidden");
      const btn = e.target.querySelector("button[type='submit']");
      const fromAccountNumber = Number(fromEl.value);
      const toAccountNumber = Number(toEl.value.trim());
      const amount = parseFloat(amtEl.value);
      btn.disabled = true;
      try {
        const res = await api("/api/customer/transfer", {
          method: "POST",
          body: { fromAccountNumber, toAccountNumber, amount },
        });
        state.selectedAccountForAction = fromAccountNumber;
        await loadCustomerData();
        state.lastReceipt = {
          title: "Transfer Completed Successfully",
          text: `Transferred ${formatINR(amount)} from A/C ${fromAccountNumber} to A/C ${toAccountNumber}. New sender balance: ${formatINR(res.account.balance)}.`,
        };
        showToast("Fund transfer completed!");
        renderTransferForm(container);
      } catch (err) {
        alertEl.className = "alert alert-error";
        alertEl.textContent = err.message;
        btn.disabled = false;
      }
    });
  }

  // TRANSACTION HISTORY VIEW
  function renderCustomerTransactions(container) {
    setPageHeader("Transaction History", "Filter, search, and export your full banking ledger");

    container.innerHTML = `
      <section class="panel">
        <div class="panel-header">
          <div class="toolbar">
            <select id="tx-account-filter" class="filter-select">
              <option value="all" ${state.txFilterAccount === "all" ? "selected" : ""}>All My Accounts</option>
              ${state.accounts.map((a) => `<option value="${esc(a.accountNumber)}" ${String(state.txFilterAccount) === String(a.accountNumber) ? "selected" : ""}>A/C ${esc(a.accountNumber)} (${esc(a.accountType)})</option>`).join("")}
            </select>
            <input type="text" id="tx-search" class="search-input" placeholder="Search Tx ID or amount..." value="${esc(state.txSearch)}" />
          </div>
          <button class="btn btn-ghost btn-sm" id="btn-export-tx">${ICONS.download}<span>Export CSV</span></button>
        </div>
        <div class="panel-body" style="padding:14px 22px;border-bottom:1px solid var(--border);">
          <div class="pill-filters">
            ${["ALL", "DEPOSIT", "WITHDRAWAL", "TRANSFER_IN", "TRANSFER_OUT"].map((t) => `
              <button class="pill-filter ${state.txFilterType === t ? "active" : ""}" data-tx-type="${t}">${t === "ALL" ? "All Types" : formatTxLabel(t)}</button>
            `).join("")}
          </div>
        </div>
        <div id="tx-table-host"></div>
      </section>
    `;

    const getFiltered = () => {
      return state.transactions.filter((tx) => {
        if (state.txFilterAccount !== "all" && String(tx.accountNumber) !== String(state.txFilterAccount)) return false;
        if (state.txFilterType !== "ALL" && tx.transactionType !== state.txFilterType) return false;
        if (state.txSearch.trim()) {
          const q = state.txSearch.trim().toLowerCase();
          const hay = `${tx.transactionId} ${tx.accountNumber || ""} ${tx.transactionType} ${tx.amount} ${tx.transactionDate || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    };

    const paint = () => {
      $("tx-table-host").innerHTML = renderTxTableHtml(getFiltered(), false);
    };

    paint();

    $("tx-account-filter").addEventListener("change", (e) => {
      state.txFilterAccount = e.target.value;
      paint();
    });
    $("tx-search").addEventListener("input", (e) => {
      state.txSearch = e.target.value;
      paint();
    });
    container.querySelectorAll("[data-tx-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.txFilterType = btn.dataset.txType;
        container.querySelectorAll("[data-tx-type]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        paint();
      });
    });
    $("btn-export-tx").addEventListener("click", () => {
      exportTransactionsCsv(getFiltered(), "apexbank-transactions.csv");
    });
  }

  function renderTxTableHtml(rows, showOwner) {
    if (!rows || rows.length === 0) {
      return `<div class="empty-state"><strong>No transactions found</strong><p>Transactions will appear here once activity matches your filters.</p></div>`;
    }
    return `
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Tx ID</th>
              <th>Account</th>
              ${showOwner ? "<th>Customer</th>" : ""}
              <th>Type</th>
              <th>Date &amp; Time</th>
              <th class="align-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((tx) => {
              const credit = isCredit(tx.transactionType);
              return `
                <tr>
                  <td class="tabular" style="color:var(--text-muted);font-weight:600;">#${esc(tx.transactionId)}</td>
                  <td>
                    <strong class="tabular">${tx.accountNumber ? esc(tx.accountNumber) : "A/C #" + esc(tx.accountId)}</strong>
                    ${tx.accountType ? `<span class="acc-type-badge acc-${esc(tx.accountType)}" style="margin-left:6px;">${esc(tx.accountType)}</span>` : ""}
                  </td>
                  ${showOwner ? `<td>${esc(tx.ownerName || "—")}</td>` : ""}
                  <td><span class="tx-type-badge tx-${esc(tx.transactionType)}">${formatTxLabel(tx.transactionType)}</span></td>
                  <td class="tabular" style="color:var(--text-muted);">${formatDate(tx.transactionDate)}</td>
                  <td class="align-right ${credit ? "amount-credit" : "amount-debit"}">${credit ? "+" : "-"}${formatINR(tx.amount)}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  // =========================================================================
  // ADMIN VIEWS
  // =========================================================================
  function renderAdminOverview(container) {
    setPageHeader("Admin Dashboard", "System-wide customers, bank liquidity, and audit logs");
    const ov = state.adminOverview || {
      totalCustomers: 0, totalAccounts: 0, totalTransactions: 0,
      totalLiquidity: 0, totalDeposits: 0, totalWithdrawals: 0,
      breakdown: [], recentTransactions: [],
    };
    const maxTotal = Math.max(1, ...ov.breakdown.map((b) => Number(b.total || 0)));

    container.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card kpi-featured">
          <div class="kpi-head">
            <span class="kpi-label">Total Bank Liquidity</span>
            <div class="kpi-icon">${ICONS.wallet}</div>
          </div>
          <div class="kpi-value">${formatINR(ov.totalLiquidity)}</div>
          <div class="kpi-foot">Combined across all accounts</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-label">Registered Customers</span>
            <div class="kpi-icon indigo">${ICONS.users}</div>
          </div>
          <div class="kpi-value">${ov.totalCustomers}</div>
          <div class="kpi-foot">Active customer profiles</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-label">Total Accounts</span>
            <div class="kpi-icon">${ICONS.accounts}</div>
          </div>
          <div class="kpi-value">${ov.totalAccounts}</div>
          <div class="kpi-foot">Deposits logged: ${formatINR(ov.totalDeposits)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-label">Global Transactions</span>
            <div class="kpi-icon out">${ICONS.history}</div>
          </div>
          <div class="kpi-value">${ov.totalTransactions}</div>
          <div class="kpi-foot">Withdrawals: ${formatINR(ov.totalWithdrawals)}</div>
        </div>
      </div>

      <section class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Liquidity Breakdown by Account Type</h2>
            <p class="panel-subtitle">Distribution of balances across Savings, Current, and Salary accounts</p>
          </div>
        </div>
        <div class="panel-body">
          <div class="breakdown-list">
            ${ov.breakdown.map((b) => {
              const pct = Math.round((Number(b.total || 0) / maxTotal) * 100);
              return `
                <div>
                  <div class="breakdown-item-head">
                    <span><strong>${esc(b.type)}</strong> · ${b.count} account${b.count === 1 ? "" : "s"}</span>
                    <strong class="tabular">${formatINR(b.total)}</strong>
                  </div>
                  <div class="breakdown-track">
                    <div class="breakdown-fill ${esc(b.type)}" style="width:${Number(b.total) > 0 ? Math.max(pct, 3) : 0}%"></div>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      </section>

      <section class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Recent Global Activity</h2>
            <p class="panel-subtitle">Latest 10 transactions recorded across ApexBank</p>
          </div>
          <button class="btn btn-ghost btn-sm" id="btn-admin-all-tx">View global ledger</button>
        </div>
        ${renderTxTableHtml(ov.recentTransactions, true)}
      </section>
    `;

    $("btn-admin-all-tx").addEventListener("click", () => navigateTo("admin-transactions"));
  }

  function renderAdminCustomers(container) {
    setPageHeader("Registered Customers", "Directory of all ApexBank customer accounts");

    container.innerHTML = `
      <section class="panel">
        <div class="panel-header">
          <h2 class="panel-title">Customers (${state.adminCustomers.length})</h2>
          <input type="text" id="admin-cust-search" class="search-input" placeholder="Search name, email, phone..." value="${esc(state.adminCustSearch)}" />
        </div>
        <div id="admin-cust-host"></div>
      </section>
    `;

    const paint = () => {
      const q = state.adminCustSearch.trim().toLowerCase();
      const rows = state.adminCustomers.filter((c) => {
        if (!q) return true;
        return `${c.customerId} ${c.name} ${c.email} ${c.phone}`.toLowerCase().includes(q);
      });
      if (!rows.length) {
        $("admin-cust-host").innerHTML = `<div class="empty-state"><strong>No customers found</strong><p>Try clearing your search query.</p></div>`;
        return;
      }
      $("admin-cust-host").innerHTML = `
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Email</th>
                <th>Phone</th>
                <th>Accounts</th>
                <th class="align-right">Total Balance</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map((c) => `
                <tr>
                  <td class="tabular" style="color:var(--text-muted);font-weight:600;">#${esc(c.customerId)}</td>
                  <td><strong>${esc(c.name)}</strong></td>
                  <td>${esc(c.email)}</td>
                  <td class="tabular">${esc(c.phone)}</td>
                  <td class="tabular">${esc(c.accountCount)}</td>
                  <td class="align-right tabular" style="font-weight:700;">${formatINR(c.totalBalance)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `;
    };

    paint();
    $("admin-cust-search").addEventListener("input", (e) => {
      state.adminCustSearch = e.target.value;
      paint();
    });
  }

  function renderAdminAccounts(container) {
    setPageHeader("All Bank Accounts", "Complete registry of active accounts across all customers");

    container.innerHTML = `
      <section class="panel">
        <div class="panel-header">
          <div class="pill-filters">
            ${["ALL", "SAVINGS", "CURRENT", "SALARY"].map((t) => `
              <button class="pill-filter ${state.adminAccTypeFilter === t ? "active" : ""}" data-acc-filter="${t}">${t === "ALL" ? "All Types" : t}</button>
            `).join("")}
          </div>
          <input type="text" id="admin-acc-search" class="search-input" placeholder="Search A/C number or owner..." value="${esc(state.adminAccSearch)}" />
        </div>
        <div id="admin-acc-host"></div>
      </section>
    `;

    const paint = () => {
      const q = state.adminAccSearch.trim().toLowerCase();
      const rows = state.adminAccounts.filter((a) => {
        if (state.adminAccTypeFilter !== "ALL" && a.accountType !== state.adminAccTypeFilter) return false;
        if (!q) return true;
        return `${a.accountNumber} ${a.ownerName} ${a.ownerEmail} ${a.accountType}`.toLowerCase().includes(q);
      });
      if (!rows.length) {
        $("admin-acc-host").innerHTML = `<div class="empty-state"><strong>No matching accounts</strong><p>Adjust your search or type filter.</p></div>`;
        return;
      }
      $("admin-acc-host").innerHTML = `
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Account Number</th>
                <th>Type</th>
                <th>Owner</th>
                <th>Owner Email</th>
                <th class="align-right">Balance</th>
                <th class="align-right">Action</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map((a) => `
                <tr>
                  <td class="tabular"><strong>${esc(a.accountNumber)}</strong></td>
                  <td><span class="acc-type-badge acc-${esc(a.accountType)}">${esc(a.accountType)}</span></td>
                  <td>${esc(a.ownerName)}</td>
                  <td style="color:var(--text-muted);">${esc(a.ownerEmail)}</td>
                  <td class="align-right tabular" style="font-weight:700;">${formatINR(a.balance)}</td>
                  <td class="align-right"><button class="btn btn-ghost btn-sm" data-inspect="${esc(a.accountNumber)}">Inspect</button></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `;
      container.querySelectorAll("[data-inspect]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.lastAdminLookup = { pendingQuery: btn.dataset.inspect };
          navigateTo("admin-search");
        });
      });
    };

    paint();
    container.querySelectorAll("[data-acc-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.adminAccTypeFilter = btn.dataset.accFilter;
        container.querySelectorAll("[data-acc-filter]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        paint();
      });
    });
    $("admin-acc-search").addEventListener("input", (e) => {
      state.adminAccSearch = e.target.value;
      paint();
    });
  }

  function renderAdminSearch(container) {
    setPageHeader("Search Account Details", "Look up any account number, owner profile, and full statement");

    const prefill = (state.lastAdminLookup && state.lastAdminLookup.pendingQuery) || "";

    container.innerHTML = `
      <section class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Account Lookup</h2>
            <p class="panel-subtitle">Enter an exact account number (e.g. 100001)</p>
          </div>
        </div>
        <div class="panel-body">
          <form id="form-admin-search" class="lookup-bar">
            <input type="text" inputmode="numeric" id="admin-search-input" placeholder="Enter account number..." value="${esc(prefill)}" required />
            <button type="submit" class="btn btn-dark">Search Account</button>
          </form>
        </div>
      </section>
      <div id="admin-search-results"></div>
    `;

    const paintResult = (data, errMsg) => {
      const box = $("admin-search-results");
      if (errMsg) {
        box.innerHTML = `<div class="alert alert-error">${esc(errMsg)}</div>`;
        return;
      }
      if (!data || !data.account) {
        box.innerHTML = "";
        return;
      }
      const { account, owner, transactions } = data;
      box.innerHTML = `
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">Account ${esc(account.accountNumber)}</h2>
              <p class="panel-subtitle">Owner: ${esc(owner ? owner.name : "Unknown")}</p>
            </div>
            <span class="acc-type-badge acc-${esc(account.accountType)}">${esc(account.accountType)}</span>
          </div>
          <div class="panel-body">
            <div class="detail-grid" style="margin-top:0;">
              <div class="detail-item"><span>Current Balance</span><strong style="color:var(--primary);font-size:20px;">${formatINR(account.balance)}</strong></div>
              <div class="detail-item"><span>Account Number</span><strong>${esc(account.accountNumber)}</strong></div>
              <div class="detail-item"><span>Customer Email</span><strong>${esc(owner ? owner.email : "—")}</strong></div>
              <div class="detail-item"><span>Customer Phone</span><strong>${esc(owner ? owner.phone : "—")}</strong></div>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Account Statement (${transactions.length})</h2>
          </div>
          ${renderTxTableHtml(transactions, false)}
        </section>
      `;
    };

    const runSearch = async (accNo) => {
      try {
        const res = await api(`/api/admin/accounts/search?accountNumber=${encodeURIComponent(accNo)}`);
        state.lastAdminLookup = res;
        paintResult(res, null);
      } catch (err) {
        state.lastAdminLookup = null;
        paintResult(null, err.message);
      }
    };

    if (prefill) {
      runSearch(prefill);
    } else if (state.lastAdminLookup && state.lastAdminLookup.account) {
      paintResult(state.lastAdminLookup, null);
    }

    $("form-admin-search").addEventListener("submit", (e) => {
      e.preventDefault();
      const val = $("admin-search-input").value.trim();
      if (val) runSearch(val);
    });
  }

  function renderAdminTransactions(container) {
    setPageHeader("Global Transaction Logs", "Complete audit trail of all banking operations");

    container.innerHTML = `
      <section class="panel">
        <div class="panel-header">
          <div class="toolbar">
            <input type="text" id="admin-tx-search" class="search-input" placeholder="Search Tx ID, A/C, owner..." value="${esc(state.adminTxSearch)}" />
          </div>
          <button class="btn btn-ghost btn-sm" id="btn-export-admin-tx">${ICONS.download}<span>Export CSV</span></button>
        </div>
        <div class="panel-body" style="padding:14px 22px;border-bottom:1px solid var(--border);">
          <div class="pill-filters">
            ${["ALL", "DEPOSIT", "WITHDRAWAL", "TRANSFER_IN", "TRANSFER_OUT"].map((t) => `
              <button class="pill-filter ${state.adminTxFilterType === t ? "active" : ""}" data-admin-tx-type="${t}">${t === "ALL" ? "All Types" : formatTxLabel(t)}</button>
            `).join("")}
          </div>
        </div>
        <div id="admin-tx-host"></div>
      </section>
    `;

    const getFiltered = () => {
      const q = state.adminTxSearch.trim().toLowerCase();
      return state.adminTransactions.filter((tx) => {
        if (state.adminTxFilterType !== "ALL" && tx.transactionType !== state.adminTxFilterType) return false;
        if (!q) return true;
        return `${tx.transactionId} ${tx.accountNumber || ""} ${tx.ownerName || ""} ${tx.transactionType} ${tx.amount}`.toLowerCase().includes(q);
      });
    };

    const paint = () => {
      $("admin-tx-host").innerHTML = renderTxTableHtml(getFiltered(), true);
    };

    paint();
    $("admin-tx-search").addEventListener("input", (e) => {
      state.adminTxSearch = e.target.value;
      paint();
    });
    container.querySelectorAll("[data-admin-tx-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.adminTxFilterType = btn.dataset.adminTxType;
        container.querySelectorAll("[data-admin-tx-type]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        paint();
      });
    });
    $("btn-export-admin-tx").addEventListener("click", () => {
      exportTransactionsCsv(getFiltered(), "apexbank-global-ledger.csv");
    });
  }

  // Boot app
  init();
})();
