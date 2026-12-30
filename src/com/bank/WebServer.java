package com.bank;

import com.bank.exception.AccountNotFoundException;
import com.bank.exception.InsufficientBalanceException;
import com.bank.model.Account;
import com.bank.model.Admin;
import com.bank.model.Customer;
import com.bank.model.Transaction;
import com.bank.service.BankService;
import com.bank.util.DBConnection;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.SecureRandom;
import java.sql.Connection;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;

/**
 * Lightweight built-in HTTP server powering the Banking Management System web frontend.
 * Zero external dependencies: uses JDK 21's com.sun.net.httpserver.HttpServer.
 * Directly reuses BankService and the embedded H2 database so console and web share live data.
 */
public class WebServer {

    private static final int DEFAULT_PORT = 8080;
    private static final Path WEB_ROOT = Paths.get("web").toAbsolutePath().normalize();
    private static final String SESSION_COOKIE = "BANK_SESSION";
    private static final long SESSION_TTL_MS = 24L * 60 * 60 * 1000;

    private static final BankService bankService = new BankService();
    private static final Object DB_LOCK = new Object();
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Map<String, Session> SESSIONS = new ConcurrentHashMap<>();

    private static class Session {
        final String role; // "CUSTOMER" or "ADMIN"
        final Customer customer;
        final Admin admin;
        final long expiresAt;

        Session(Customer customer) {
            this.role = "CUSTOMER";
            this.customer = customer;
            this.admin = null;
            this.expiresAt = System.currentTimeMillis() + SESSION_TTL_MS;
        }

        Session(Admin admin) {
            this.role = "ADMIN";
            this.customer = null;
            this.admin = admin;
            this.expiresAt = System.currentTimeMillis() + SESSION_TTL_MS;
        }

        boolean isExpired() {
            return System.currentTimeMillis() > expiresAt;
        }
    }

    public static void main(String[] args) throws IOException {
        int port = DEFAULT_PORT;
        if (args.length > 0) {
            try {
                port = Integer.parseInt(args[0]);
            } catch (NumberFormatException ignored) {
                port = DEFAULT_PORT;
            }
        }

        System.out.println("===================================================");
        System.out.println("   BANKING MANAGEMENT SYSTEM - WEB SERVER");
        System.out.println("===================================================");
        System.out.println("Initializing embedded database...");

        synchronized (DB_LOCK) {
            Connection conn = DBConnection.getConnection();
            if (conn == null) {
                System.err.println("Fatal: Could not establish database connection. Exiting.");
                System.exit(1);
            }
        }

        if (!Files.exists(WEB_ROOT)) {
            System.err.println("Fatal: Frontend directory not found at " + WEB_ROOT);
            System.exit(1);
        }

        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        server.createContext("/api/", WebServer::handleApi);
        server.createContext("/", WebServer::handleStatic);
        server.setExecutor(Executors.newFixedThreadPool(8));

        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            server.stop(0);
            synchronized (DB_LOCK) {
                DBConnection.closeConnection();
            }
            System.out.println("\nWeb server stopped cleanly.");
        }));

        server.start();
        System.out.println("[WEB READY] Open in browser: http://localhost:" + port);
        System.out.println("[DEMO] Customer: rahul@example.com / pass123");
        System.out.println("[DEMO] Admin   : admin / admin123");
        System.out.println("Press Ctrl+C to stop the server.");
    }

    // =========================================================================
    // API ROUTER
    // =========================================================================

    private static void handleApi(HttpExchange exchange) throws IOException {
        String method = exchange.getRequestMethod().toUpperCase();
        String path = exchange.getRequestURI().getPath();
        Map<String, String> query = parseQuery(exchange.getRequestURI().getRawQuery());

        // Handle CORS preflight cleanly for local development
        exchange.getResponseHeaders().set("Cache-Control", "no-store");
        exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");

        if ("OPTIONS".equals(method)) {
            exchange.sendResponseHeaders(204, -1);
            return;
        }

        try {
            // Health check
            if ("GET".equals(method) && "/api/health".equals(path)) {
                sendJson(exchange, 200, "{\"status\":\"ok\",\"database\":\"h2\"}");
                return;
            }

            // Auth endpoints
            if ("POST".equals(method) && "/api/auth/register".equals(path)) {
                handleRegister(exchange);
                return;
            }
            if ("POST".equals(method) && "/api/auth/customer/login".equals(path)) {
                handleCustomerLogin(exchange);
                return;
            }
            if ("POST".equals(method) && "/api/auth/admin/login".equals(path)) {
                handleAdminLogin(exchange);
                return;
            }
            if ("POST".equals(method) && "/api/auth/logout".equals(path)) {
                handleLogout(exchange);
                return;
            }
            if ("GET".equals(method) && "/api/auth/me".equals(path)) {
                handleMe(exchange);
                return;
            }

            // Customer endpoints
            if ("GET".equals(method) && "/api/customer/accounts".equals(path)) {
                handleCustomerAccounts(exchange);
                return;
            }
            if ("POST".equals(method) && "/api/customer/accounts".equals(path)) {
                handleOpenAccount(exchange);
                return;
            }
            if ("GET".equals(method) && "/api/customer/balance".equals(path)) {
                handleCheckBalance(exchange, query);
                return;
            }
            if ("POST".equals(method) && "/api/customer/deposit".equals(path)) {
                handleDeposit(exchange);
                return;
            }
            if ("POST".equals(method) && "/api/customer/withdraw".equals(path)) {
                handleWithdraw(exchange);
                return;
            }
            if ("POST".equals(method) && "/api/customer/transfer".equals(path)) {
                handleTransfer(exchange);
                return;
            }
            if ("GET".equals(method) && "/api/customer/transactions".equals(path)) {
                handleCustomerTransactions(exchange, query);
                return;
            }

            // Admin endpoints
            if ("GET".equals(method) && "/api/admin/overview".equals(path)) {
                handleAdminOverview(exchange);
                return;
            }
            if ("GET".equals(method) && "/api/admin/customers".equals(path)) {
                handleAdminCustomers(exchange);
                return;
            }
            if ("GET".equals(method) && "/api/admin/accounts".equals(path)) {
                handleAdminAccounts(exchange);
                return;
            }
            if ("GET".equals(method) && "/api/admin/accounts/search".equals(path)) {
                handleAdminSearchAccount(exchange, query);
                return;
            }
            if ("GET".equals(method) && "/api/admin/transactions".equals(path)) {
                handleAdminTransactions(exchange);
                return;
            }

            sendError(exchange, 404, "API endpoint not found: " + method + " " + path);
        } catch (IllegalArgumentException e) {
            sendError(exchange, 400, e.getMessage());
        } catch (Exception e) {
            System.err.println("[API ERROR] " + method + " " + path + " -> " + e.getMessage());
            e.printStackTrace();
            sendError(exchange, 500, "Internal server error. Please try again.");
        }
    }

    // =========================================================================
    // AUTH HANDLERS
    // =========================================================================

    private static void handleRegister(HttpExchange exchange) throws IOException {
        Map<String, String> body = parseJsonObject(readBody(exchange));
        String name = trimOrEmpty(body.get("name"));
        String email = trimOrEmpty(body.get("email")).toLowerCase();
        String phone = trimOrEmpty(body.get("phone"));
        String password = body.get("password") == null ? "" : body.get("password").trim();

        if (name.isEmpty()) {
            sendError(exchange, 400, "Full name is required.");
            return;
        }
        if (email.isEmpty() || !email.contains("@") || !email.contains(".")) {
            sendError(exchange, 400, "Please enter a valid email address.");
            return;
        }
        if (phone.isEmpty() || phone.length() < 7) {
            sendError(exchange, 400, "Please enter a valid phone number.");
            return;
        }
        if (password.length() < 4) {
            sendError(exchange, 400, "Password must be at least 4 characters long.");
            return;
        }

        boolean ok;
        synchronized (DB_LOCK) {
            ok = bankService.registerCustomer(name, email, phone, password);
        }
        if (!ok) {
            sendError(exchange, 409, "Registration failed. This email address may already be registered.");
            return;
        }

        sendJson(exchange, 201, "{\"message\":\"Registration successful! You can now sign in.\"}");
    }

    private static void handleCustomerLogin(HttpExchange exchange) throws IOException {
        Map<String, String> body = parseJsonObject(readBody(exchange));
        String email = trimOrEmpty(body.get("email"));
        String password = body.get("password") == null ? "" : body.get("password").trim();

        if (email.isEmpty() || password.isEmpty()) {
            sendError(exchange, 400, "Email and password are required.");
            return;
        }

        Customer customer;
        synchronized (DB_LOCK) {
            customer = bankService.loginCustomer(email, password);
            if (customer == null) {
                customer = bankService.loginCustomer(email.toLowerCase(), password);
            }
        }
        if (customer == null) {
            sendError(exchange, 401, "Invalid email or password. Please try again.");
            return;
        }

        String token = createSession(new Session(customer));
        setSessionCookie(exchange, token);
        sendJson(exchange, 200,
                "{\"role\":\"CUSTOMER\",\"user\":" + customerToJson(customer) + "}");
    }

    private static void handleAdminLogin(HttpExchange exchange) throws IOException {
        Map<String, String> body = parseJsonObject(readBody(exchange));
        String username = trimOrEmpty(body.get("username"));
        String password = body.get("password") == null ? "" : body.get("password").trim();

        if (username.isEmpty() || password.isEmpty()) {
            sendError(exchange, 400, "Username and password are required.");
            return;
        }

        Admin admin;
        synchronized (DB_LOCK) {
            admin = bankService.loginAdmin(username, password);
        }
        if (admin == null) {
            sendError(exchange, 401, "Invalid admin credentials.");
            return;
        }

        String token = createSession(new Session(admin));
        setSessionCookie(exchange, token);
        sendJson(exchange, 200,
                "{\"role\":\"ADMIN\",\"user\":" + adminToJson(admin) + "}");
    }

    private static void handleLogout(HttpExchange exchange) throws IOException {
        String token = getSessionToken(exchange);
        if (token != null) {
            SESSIONS.remove(token);
        }
        clearSessionCookie(exchange);
        sendJson(exchange, 200, "{\"message\":\"Logged out successfully.\"}");
    }

    private static void handleMe(HttpExchange exchange) throws IOException {
        Session session = getSession(exchange);
        if (session == null) {
            sendError(exchange, 401, "Not authenticated.");
            return;
        }
        if ("CUSTOMER".equals(session.role)) {
            sendJson(exchange, 200,
                    "{\"role\":\"CUSTOMER\",\"user\":" + customerToJson(session.customer) + "}");
        } else {
            sendJson(exchange, 200,
                    "{\"role\":\"ADMIN\",\"user\":" + adminToJson(session.admin) + "}");
        }
    }

    // =========================================================================
    // CUSTOMER HANDLERS
    // =========================================================================

    private static void handleCustomerAccounts(HttpExchange exchange) throws IOException {
        Session session = requireCustomer(exchange);
        if (session == null) return;

        List<Account> accounts;
        synchronized (DB_LOCK) {
            accounts = bankService.getCustomerAccounts(session.customer.getCustomerId());
        }
        sendJson(exchange, 200, "{\"accounts\":" + accountsToJson(accounts) + "}");
    }

    private static void handleOpenAccount(HttpExchange exchange) throws IOException {
        Session session = requireCustomer(exchange);
        if (session == null) return;

        Map<String, String> body = parseJsonObject(readBody(exchange));
        String type = trimOrEmpty(body.get("accountType")).toUpperCase();
        if (!"SAVINGS".equals(type) && !"CURRENT".equals(type) && !"SALARY".equals(type)) {
            sendError(exchange, 400, "Account type must be SAVINGS, CURRENT, or SALARY.");
            return;
        }

        double initialDeposit = parseDoubleOrDefault(body.get("initialDeposit"), 0.0);
        if (Double.isNaN(initialDeposit) || Double.isInfinite(initialDeposit) || initialDeposit < 0) {
            sendError(exchange, 400, "Initial deposit cannot be negative.");
            return;
        }

        Account created;
        synchronized (DB_LOCK) {
            created = bankService.openAccount(session.customer.getCustomerId(), type, initialDeposit);
        }
        if (created == null) {
            sendError(exchange, 500, "Failed to open new bank account. Please try again.");
            return;
        }

        sendJson(exchange, 201,
                "{\"message\":\"Account opened successfully!\",\"account\":" + accountToJson(created) + "}");
    }

    private static void handleCheckBalance(HttpExchange exchange, Map<String, String> query) throws IOException {
        Session session = requireCustomer(exchange);
        if (session == null) return;

        long accountNumber = parseLongRequired(query.get("accountNumber"), "Account number");

        synchronized (DB_LOCK) {
            Account account = bankService.searchAccount(accountNumber);
            if (account == null) {
                sendError(exchange, 404, "Account number " + accountNumber + " does not exist.");
                return;
            }
            if (account.getCustomerId() != session.customer.getCustomerId()) {
                sendError(exchange, 403, "You can only check the balance of your own accounts.");
                return;
            }
            sendJson(exchange, 200,
                    "{\"accountNumber\":" + account.getAccountNumber()
                    + ",\"accountType\":" + quote(account.getAccountType())
                    + ",\"balance\":" + formatAmount(account.getBalance()) + "}");
        }
    }

    private static void handleDeposit(HttpExchange exchange) throws IOException {
        Session session = requireCustomer(exchange);
        if (session == null) return;

        Map<String, String> body = parseJsonObject(readBody(exchange));
        long accountNumber = parseLongRequired(body.get("accountNumber"), "Account number");
        double amount = parseDoubleRequired(body.get("amount"), "Deposit amount");
        if (amount <= 0) {
            sendError(exchange, 400, "Deposit amount must be greater than zero.");
            return;
        }

        synchronized (DB_LOCK) {
            Account account = bankService.searchAccount(accountNumber);
            if (account == null) {
                sendError(exchange, 404, "Account " + accountNumber + " not found.");
                return;
            }
            if (account.getCustomerId() != session.customer.getCustomerId()) {
                sendError(exchange, 403, "You can only deposit into your own accounts.");
                return;
            }
            try {
                boolean ok = bankService.deposit(accountNumber, amount);
                if (!ok) {
                    sendError(exchange, 500, "Deposit failed during database update.");
                    return;
                }
                Account updated = bankService.searchAccount(accountNumber);
                sendJson(exchange, 200,
                        "{\"message\":\"Deposit successful!\",\"account\":" + accountToJson(updated) + "}");
            } catch (AccountNotFoundException e) {
                sendError(exchange, 404, e.getMessage());
            }
        }
    }

    private static void handleWithdraw(HttpExchange exchange) throws IOException {
        Session session = requireCustomer(exchange);
        if (session == null) return;

        Map<String, String> body = parseJsonObject(readBody(exchange));
        long accountNumber = parseLongRequired(body.get("accountNumber"), "Account number");
        double amount = parseDoubleRequired(body.get("amount"), "Withdrawal amount");
        if (amount <= 0) {
            sendError(exchange, 400, "Withdrawal amount must be greater than zero.");
            return;
        }

        synchronized (DB_LOCK) {
            Account account = bankService.searchAccount(accountNumber);
            if (account == null) {
                sendError(exchange, 404, "Account " + accountNumber + " not found.");
                return;
            }
            if (account.getCustomerId() != session.customer.getCustomerId()) {
                sendError(exchange, 403, "You can only withdraw from your own accounts.");
                return;
            }
            try {
                boolean ok = bankService.withdraw(accountNumber, amount);
                if (!ok) {
                    sendError(exchange, 500, "Withdrawal failed. Please try again.");
                    return;
                }
                Account updated = bankService.searchAccount(accountNumber);
                sendJson(exchange, 200,
                        "{\"message\":\"Withdrawal successful!\",\"account\":" + accountToJson(updated) + "}");
            } catch (AccountNotFoundException e) {
                sendError(exchange, 404, e.getMessage());
            } catch (InsufficientBalanceException e) {
                sendError(exchange, 400, e.getMessage());
            }
        }
    }

    private static void handleTransfer(HttpExchange exchange) throws IOException {
        Session session = requireCustomer(exchange);
        if (session == null) return;

        Map<String, String> body = parseJsonObject(readBody(exchange));
        long fromAccountNumber = parseLongRequired(body.get("fromAccountNumber"), "Sender account number");
        long toAccountNumber = parseLongRequired(body.get("toAccountNumber"), "Beneficiary account number");
        double amount = parseDoubleRequired(body.get("amount"), "Transfer amount");

        if (amount <= 0) {
            sendError(exchange, 400, "Transfer amount must be greater than zero.");
            return;
        }
        if (fromAccountNumber == toAccountNumber) {
            sendError(exchange, 400, "Cannot transfer funds to the same account.");
            return;
        }

        synchronized (DB_LOCK) {
            Account sender = bankService.searchAccount(fromAccountNumber);
            if (sender == null) {
                sendError(exchange, 404, "Sender account " + fromAccountNumber + " not found.");
                return;
            }
            if (sender.getCustomerId() != session.customer.getCustomerId()) {
                sendError(exchange, 403, "You can only transfer funds from your own accounts.");
                return;
            }
            Account receiver = bankService.searchAccount(toAccountNumber);
            if (receiver == null) {
                sendError(exchange, 404, "Beneficiary account " + toAccountNumber + " not found.");
                return;
            }
            try {
                boolean ok = bankService.transferMoney(fromAccountNumber, toAccountNumber, amount);
                if (!ok) {
                    sendError(exchange, 500, "Transfer failed during database update. Changes rolled back.");
                    return;
                }
                Account updatedSender = bankService.searchAccount(fromAccountNumber);
                sendJson(exchange, 200,
                        "{\"message\":\"Transfer completed successfully!\""
                        + ",\"fromAccountNumber\":" + fromAccountNumber
                        + ",\"toAccountNumber\":" + toAccountNumber
                        + ",\"amount\":" + formatAmount(amount)
                        + ",\"account\":" + accountToJson(updatedSender) + "}");
            } catch (AccountNotFoundException e) {
                sendError(exchange, 404, e.getMessage());
            } catch (InsufficientBalanceException e) {
                sendError(exchange, 400, e.getMessage());
            }
        }
    }

    private static void handleCustomerTransactions(HttpExchange exchange, Map<String, String> query) throws IOException {
        Session session = requireCustomer(exchange);
        if (session == null) return;

        String accParam = query.get("accountNumber");
        synchronized (DB_LOCK) {
            List<Account> myAccounts = bankService.getCustomerAccounts(session.customer.getCustomerId());
            Map<Integer, Long> idToNumber = new HashMap<>();
            Map<Integer, String> idToType = new HashMap<>();
            for (Account a : myAccounts) {
                idToNumber.put(a.getAccountId(), a.getAccountNumber());
                idToType.put(a.getAccountId(), a.getAccountType());
            }

            List<Transaction> result = new ArrayList<>();
            if (accParam != null && !accParam.trim().isEmpty() && !"all".equalsIgnoreCase(accParam.trim())) {
                long accNo = parseLongRequired(accParam, "Account number");
                Account acc = bankService.searchAccount(accNo);
                if (acc == null) {
                    sendError(exchange, 404, "Account " + accNo + " not found.");
                    return;
                }
                if (acc.getCustomerId() != session.customer.getCustomerId()) {
                    sendError(exchange, 403, "You can only view transactions for your own accounts.");
                    return;
                }
                try {
                    result = bankService.getTransactionHistory(accNo);
                } catch (AccountNotFoundException e) {
                    sendError(exchange, 404, e.getMessage());
                    return;
                }
            } else {
                List<Transaction> all = bankService.getAllTransactions();
                for (Transaction tx : all) {
                    if (idToNumber.containsKey(tx.getAccountId())) {
                        result.add(tx);
                    }
                }
            }

            sendJson(exchange, 200,
                    "{\"transactions\":" + transactionsToJson(result, idToNumber, idToType, null) + "}");
        }
    }

    // =========================================================================
    // ADMIN HANDLERS
    // =========================================================================

    private static void handleAdminOverview(HttpExchange exchange) throws IOException {
        Session session = requireAdmin(exchange);
        if (session == null) return;

        synchronized (DB_LOCK) {
            List<Customer> customers = bankService.getAllCustomers();
            List<Account> accounts = bankService.getAllAccounts();
            List<Transaction> transactions = bankService.getAllTransactions();

            double totalLiquidity = 0.0;
            double savingsTotal = 0.0, currentTotal = 0.0, salaryTotal = 0.0;
            int savingsCount = 0, currentCount = 0, salaryCount = 0;

            Map<Integer, Long> idToNumber = new HashMap<>();
            Map<Integer, String> idToType = new HashMap<>();
            Map<Integer, String> idToOwner = new HashMap<>();
            Map<Integer, String> customerNames = new HashMap<>();

            for (Customer c : customers) {
                customerNames.put(c.getCustomerId(), c.getName());
            }
            for (Account a : accounts) {
                totalLiquidity += a.getBalance();
                idToNumber.put(a.getAccountId(), a.getAccountNumber());
                idToType.put(a.getAccountId(), a.getAccountType());
                idToOwner.put(a.getAccountId(), customerNames.getOrDefault(a.getCustomerId(), "Unknown"));

                switch (a.getAccountType()) {
                    case "SAVINGS":
                        savingsTotal += a.getBalance();
                        savingsCount++;
                        break;
                    case "CURRENT":
                        currentTotal += a.getBalance();
                        currentCount++;
                        break;
                    case "SALARY":
                        salaryTotal += a.getBalance();
                        salaryCount++;
                        break;
                    default:
                        break;
                }
            }

            double totalDeposits = 0.0;
            double totalWithdrawals = 0.0;
            for (Transaction tx : transactions) {
                if ("DEPOSIT".equals(tx.getTransactionType())) totalDeposits += tx.getAmount();
                if ("WITHDRAWAL".equals(tx.getTransactionType())) totalWithdrawals += tx.getAmount();
            }

            List<Transaction> recent = transactions.size() > 10 ? transactions.subList(0, 10) : transactions;

            StringBuilder sb = new StringBuilder();
            sb.append("{");
            sb.append("\"totalCustomers\":").append(customers.size()).append(",");
            sb.append("\"totalAccounts\":").append(accounts.size()).append(",");
            sb.append("\"totalTransactions\":").append(transactions.size()).append(",");
            sb.append("\"totalLiquidity\":").append(formatAmount(totalLiquidity)).append(",");
            sb.append("\"totalDeposits\":").append(formatAmount(totalDeposits)).append(",");
            sb.append("\"totalWithdrawals\":").append(formatAmount(totalWithdrawals)).append(",");
            sb.append("\"breakdown\":[");
            sb.append("{\"type\":\"SAVINGS\",\"count\":").append(savingsCount).append(",\"total\":").append(formatAmount(savingsTotal)).append("},");
            sb.append("{\"type\":\"CURRENT\",\"count\":").append(currentCount).append(",\"total\":").append(formatAmount(currentTotal)).append("},");
            sb.append("{\"type\":\"SALARY\",\"count\":").append(salaryCount).append(",\"total\":").append(formatAmount(salaryTotal)).append("}");
            sb.append("],");
            sb.append("\"recentTransactions\":").append(transactionsToJson(recent, idToNumber, idToType, idToOwner));
            sb.append("}");
            sendJson(exchange, 200, sb.toString());
        }
    }

    private static void handleAdminCustomers(HttpExchange exchange) throws IOException {
        Session session = requireAdmin(exchange);
        if (session == null) return;

        synchronized (DB_LOCK) {
            List<Customer> customers = bankService.getAllCustomers();
            List<Account> accounts = bankService.getAllAccounts();

            Map<Integer, Integer> accountCount = new HashMap<>();
            Map<Integer, Double> totalBalance = new HashMap<>();
            for (Account a : accounts) {
                accountCount.put(a.getCustomerId(), accountCount.getOrDefault(a.getCustomerId(), 0) + 1);
                totalBalance.put(a.getCustomerId(), totalBalance.getOrDefault(a.getCustomerId(), 0.0) + a.getBalance());
            }

            StringBuilder sb = new StringBuilder();
            sb.append("{\"customers\":[");
            for (int i = 0; i < customers.size(); i++) {
                if (i > 0) sb.append(",");
                Customer c = customers.get(i);
                sb.append("{");
                sb.append("\"customerId\":").append(c.getCustomerId()).append(",");
                sb.append("\"name\":").append(quote(c.getName())).append(",");
                sb.append("\"email\":").append(quote(c.getEmail())).append(",");
                sb.append("\"phone\":").append(quote(c.getPhone())).append(",");
                sb.append("\"accountCount\":").append(accountCount.getOrDefault(c.getCustomerId(), 0)).append(",");
                sb.append("\"totalBalance\":").append(formatAmount(totalBalance.getOrDefault(c.getCustomerId(), 0.0)));
                sb.append("}");
            }
            sb.append("]}");
            sendJson(exchange, 200, sb.toString());
        }
    }

    private static void handleAdminAccounts(HttpExchange exchange) throws IOException {
        Session session = requireAdmin(exchange);
        if (session == null) return;

        synchronized (DB_LOCK) {
            List<Customer> customers = bankService.getAllCustomers();
            List<Account> accounts = bankService.getAllAccounts();
            Map<Integer, Customer> customerMap = new HashMap<>();
            for (Customer c : customers) {
                customerMap.put(c.getCustomerId(), c);
            }

            StringBuilder sb = new StringBuilder();
            sb.append("{\"accounts\":[");
            for (int i = 0; i < accounts.size(); i++) {
                if (i > 0) sb.append(",");
                Account a = accounts.get(i);
                Customer owner = customerMap.get(a.getCustomerId());
                sb.append("{");
                sb.append("\"accountId\":").append(a.getAccountId()).append(",");
                sb.append("\"customerId\":").append(a.getCustomerId()).append(",");
                sb.append("\"ownerName\":").append(quote(owner != null ? owner.getName() : "Unknown")).append(",");
                sb.append("\"ownerEmail\":").append(quote(owner != null ? owner.getEmail() : "")).append(",");
                sb.append("\"accountNumber\":").append(a.getAccountNumber()).append(",");
                sb.append("\"accountType\":").append(quote(a.getAccountType())).append(",");
                sb.append("\"balance\":").append(formatAmount(a.getBalance()));
                sb.append("}");
            }
            sb.append("]}");
            sendJson(exchange, 200, sb.toString());
        }
    }

    private static void handleAdminSearchAccount(HttpExchange exchange, Map<String, String> query) throws IOException {
        Session session = requireAdmin(exchange);
        if (session == null) return;

        long accountNumber = parseLongRequired(query.get("accountNumber"), "Account number");

        synchronized (DB_LOCK) {
            Account account = bankService.searchAccount(accountNumber);
            if (account == null) {
                sendError(exchange, 404, "Account " + accountNumber + " does not exist.");
                return;
            }

            Customer owner = null;
            for (Customer c : bankService.getAllCustomers()) {
                if (c.getCustomerId() == account.getCustomerId()) {
                    owner = c;
                    break;
                }
            }

            List<Transaction> txs;
            try {
                txs = bankService.getTransactionHistory(accountNumber);
            } catch (AccountNotFoundException e) {
                txs = new ArrayList<>();
            }

            Map<Integer, Long> idToNumber = new HashMap<>();
            Map<Integer, String> idToType = new HashMap<>();
            Map<Integer, String> idToOwner = new HashMap<>();
            idToNumber.put(account.getAccountId(), account.getAccountNumber());
            idToType.put(account.getAccountId(), account.getAccountType());
            idToOwner.put(account.getAccountId(), owner != null ? owner.getName() : "Unknown");

            StringBuilder sb = new StringBuilder();
            sb.append("{");
            sb.append("\"account\":").append(accountToJson(account)).append(",");
            sb.append("\"owner\":").append(owner != null ? customerToJson(owner) : "null").append(",");
            sb.append("\"transactions\":").append(transactionsToJson(txs, idToNumber, idToType, idToOwner));
            sb.append("}");
            sendJson(exchange, 200, sb.toString());
        }
    }

    private static void handleAdminTransactions(HttpExchange exchange) throws IOException {
        Session session = requireAdmin(exchange);
        if (session == null) return;

        synchronized (DB_LOCK) {
            List<Customer> customers = bankService.getAllCustomers();
            List<Account> accounts = bankService.getAllAccounts();
            List<Transaction> txs = bankService.getAllTransactions();

            Map<Integer, String> customerNames = new HashMap<>();
            for (Customer c : customers) customerNames.put(c.getCustomerId(), c.getName());

            Map<Integer, Long> idToNumber = new HashMap<>();
            Map<Integer, String> idToType = new HashMap<>();
            Map<Integer, String> idToOwner = new HashMap<>();
            for (Account a : accounts) {
                idToNumber.put(a.getAccountId(), a.getAccountNumber());
                idToType.put(a.getAccountId(), a.getAccountType());
                idToOwner.put(a.getAccountId(), customerNames.getOrDefault(a.getCustomerId(), "Unknown"));
            }

            sendJson(exchange, 200,
                    "{\"transactions\":" + transactionsToJson(txs, idToNumber, idToType, idToOwner) + "}");
        }
    }

    // =========================================================================
    // STATIC FILE SERVER
    // =========================================================================

    private static void handleStatic(HttpExchange exchange) throws IOException {
        String method = exchange.getRequestMethod().toUpperCase();
        if (!"GET".equals(method) && !"HEAD".equals(method)) {
            sendError(exchange, 405, "Method not allowed.");
            return;
        }

        String rawPath = exchange.getRequestURI().getPath();
        if (rawPath == null || rawPath.isEmpty() || "/".equals(rawPath)) {
            rawPath = "/index.html";
        }

        String decoded = URLDecoder.decode(rawPath, StandardCharsets.UTF_8);
        String relative = decoded.startsWith("/") ? decoded.substring(1) : decoded;
        Path resolved = WEB_ROOT.resolve(relative).normalize();

        if (!resolved.startsWith(WEB_ROOT)) {
            sendError(exchange, 403, "Forbidden.");
            return;
        }

        if (!Files.exists(resolved) || Files.isDirectory(resolved)) {
            // SPA fallback for client routes without extension
            if (!relative.contains(".")) {
                resolved = WEB_ROOT.resolve("index.html");
            } else {
                sendError(exchange, 404, "File not found.");
                return;
            }
        }

        File file = resolved.toFile();
        byte[] bytes = Files.readAllBytes(file.toPath());
        String contentType = getContentType(file.getName());
        exchange.getResponseHeaders().set("Content-Type", contentType);
        exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        if ("HEAD".equals(method)) {
            exchange.sendResponseHeaders(200, -1);
            return;
        }
        exchange.sendResponseHeaders(200, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
        }
    }

    private static String getContentType(String filename) {
        String lower = filename.toLowerCase();
        if (lower.endsWith(".html")) return "text/html; charset=UTF-8";
        if (lower.endsWith(".css")) return "text/css; charset=UTF-8";
        if (lower.endsWith(".js")) return "application/javascript; charset=UTF-8";
        if (lower.endsWith(".json")) return "application/json; charset=UTF-8";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    // =========================================================================
    // SESSION HELPERS
    // =========================================================================

    private static String createSession(Session session) {
        byte[] raw = new byte[32];
        RANDOM.nextBytes(raw);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        SESSIONS.put(token, session);
        return token;
    }

    private static Session getSession(HttpExchange exchange) {
        String token = getSessionToken(exchange);
        if (token == null) return null;
        Session s = SESSIONS.get(token);
        if (s == null) return null;
        if (s.isExpired()) {
            SESSIONS.remove(token);
            return null;
        }
        return s;
    }

    private static Session requireCustomer(HttpExchange exchange) throws IOException {
        Session s = getSession(exchange);
        if (s == null) {
            sendError(exchange, 401, "Please sign in to continue.");
            return null;
        }
        if (!"CUSTOMER".equals(s.role)) {
            sendError(exchange, 403, "Customer account required for this action.");
            return null;
        }
        return s;
    }

    private static Session requireAdmin(HttpExchange exchange) throws IOException {
        Session s = getSession(exchange);
        if (s == null) {
            sendError(exchange, 401, "Admin sign in required.");
            return null;
        }
        if (!"ADMIN".equals(s.role)) {
            sendError(exchange, 403, "Administrator privileges required.");
            return null;
        }
        return s;
    }

    private static String getSessionToken(HttpExchange exchange) {
        String authHeader = exchange.getRequestHeaders().getFirst("Authorization");
        if (authHeader != null && authHeader.startsWith("Bearer ")) {
            return authHeader.substring(7).trim();
        }
        List<String> cookies = exchange.getRequestHeaders().get("Cookie");
        if (cookies == null) return null;
        for (String header : cookies) {
            for (String part : header.split(";")) {
                String trimmed = part.trim();
                if (trimmed.startsWith(SESSION_COOKIE + "=")) {
                    return trimmed.substring(SESSION_COOKIE.length() + 1).trim();
                }
            }
        }
        return null;
    }

    private static void setSessionCookie(HttpExchange exchange, String token) {
        String cookie = SESSION_COOKIE + "=" + token
                + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + (SESSION_TTL_MS / 1000);
        exchange.getResponseHeaders().add("Set-Cookie", cookie);
    }

    private static void clearSessionCookie(HttpExchange exchange) {
        exchange.getResponseHeaders().add("Set-Cookie",
                SESSION_COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    }

    // =========================================================================
    // JSON & HTTP UTILITIES (ZERO EXTERNAL DEPENDENCIES)
    // =========================================================================

    private static String customerToJson(Customer c) {
        return "{\"customerId\":" + c.getCustomerId()
                + ",\"name\":" + quote(c.getName())
                + ",\"email\":" + quote(c.getEmail())
                + ",\"phone\":" + quote(c.getPhone()) + "}";
    }

    private static String adminToJson(Admin a) {
        return "{\"adminId\":" + a.getAdminId()
                + ",\"username\":" + quote(a.getUsername()) + "}";
    }

    private static String accountToJson(Account a) {
        return "{\"accountId\":" + a.getAccountId()
                + ",\"customerId\":" + a.getCustomerId()
                + ",\"accountNumber\":" + a.getAccountNumber()
                + ",\"accountType\":" + quote(a.getAccountType())
                + ",\"balance\":" + formatAmount(a.getBalance()) + "}";
    }

    private static String accountsToJson(List<Account> accounts) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < accounts.size(); i++) {
            if (i > 0) sb.append(",");
            sb.append(accountToJson(accounts.get(i)));
        }
        return sb.append("]").toString();
    }

    private static String transactionsToJson(List<Transaction> txs,
                                               Map<Integer, Long> idToNumber,
                                               Map<Integer, String> idToType,
                                               Map<Integer, String> idToOwner) {
        SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss");
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < txs.size(); i++) {
            if (i > 0) sb.append(",");
            Transaction tx = txs.get(i);
            String dateStr = tx.getTransactionDate() != null ? iso.format(tx.getTransactionDate()) : "";
            Long accNo = idToNumber != null ? idToNumber.get(tx.getAccountId()) : null;
            String accType = idToType != null ? idToType.get(tx.getAccountId()) : null;
            String owner = idToOwner != null ? idToOwner.get(tx.getAccountId()) : null;

            sb.append("{");
            sb.append("\"transactionId\":").append(tx.getTransactionId()).append(",");
            sb.append("\"accountId\":").append(tx.getAccountId()).append(",");
            sb.append("\"accountNumber\":").append(accNo != null ? accNo : "null").append(",");
            sb.append("\"accountType\":").append(accType != null ? quote(accType) : "null").append(",");
            if (owner != null) {
                sb.append("\"ownerName\":").append(quote(owner)).append(",");
            }
            sb.append("\"transactionType\":").append(quote(tx.getTransactionType())).append(",");
            sb.append("\"amount\":").append(formatAmount(tx.getAmount())).append(",");
            sb.append("\"transactionDate\":").append(quote(dateStr));
            sb.append("}");
        }
        return sb.append("]").toString();
    }

    private static String quote(String s) {
        if (s == null) return "null";
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            switch (ch) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\b': sb.append("\\b"); break;
                case '\f': sb.append("\\f"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (ch < 0x20) {
                        sb.append(String.format("\\u%04x", (int) ch));
                    } else {
                        sb.append(ch);
                    }
            }
        }
        return sb.append("\"").toString();
    }

    private static String formatAmount(double amount) {
        return String.format(java.util.Locale.US, "%.2f", amount);
    }

    private static String readBody(HttpExchange exchange) throws IOException {
        try (InputStream is = exchange.getRequestBody();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            int total = 0;
            while ((n = is.read(buf)) != -1) {
                total += n;
                if (total > 64 * 1024) {
                    throw new IllegalArgumentException("Request payload too large.");
                }
                out.write(buf, 0, n);
            }
            return out.toString(StandardCharsets.UTF_8);
        }
    }

    private static void sendJson(HttpExchange exchange, int status, String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=UTF-8");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
        }
    }

    private static void sendError(HttpExchange exchange, int status, String message) throws IOException {
        sendJson(exchange, status, "{\"error\":" + quote(message) + "}");
    }

    private static Map<String, String> parseQuery(String rawQuery) {
        Map<String, String> map = new HashMap<>();
        if (rawQuery == null || rawQuery.isEmpty()) return map;
        for (String pair : rawQuery.split("&")) {
            int idx = pair.indexOf('=');
            if (idx > 0) {
                String k = URLDecoder.decode(pair.substring(0, idx), StandardCharsets.UTF_8);
                String v = URLDecoder.decode(pair.substring(idx + 1), StandardCharsets.UTF_8);
                map.put(k, v);
            } else if (!pair.isEmpty()) {
                map.put(URLDecoder.decode(pair, StandardCharsets.UTF_8), "");
            }
        }
        return map;
    }

    /**
     * Minimal safe JSON object parser for flat request bodies (strings, numbers, booleans, null).
     */
    private static Map<String, String> parseJsonObject(String json) {
        Map<String, String> result = new HashMap<>();
        if (json == null) return result;
        String s = json.trim();
        if (s.isEmpty()) return result;
        if (!s.startsWith("{") || !s.endsWith("}")) {
            throw new IllegalArgumentException("Invalid JSON request body.");
        }
        int i = 1;
        int len = s.length() - 1;
        while (i < len) {
            i = skipWhitespace(s, i, len);
            if (i >= len) break;
            if (s.charAt(i) != '"') {
                throw new IllegalArgumentException("Invalid JSON key.");
            }
            ParsedString key = parseJsonString(s, i, len);
            i = skipWhitespace(s, key.nextIndex, len);
            if (i >= len || s.charAt(i) != ':') {
                throw new IllegalArgumentException("Expected ':' after JSON key.");
            }
            i = skipWhitespace(s, i + 1, len);
            if (i >= len) {
                throw new IllegalArgumentException("Missing JSON value.");
            }
            char c = s.charAt(i);
            String value;
            if (c == '"') {
                ParsedString ps = parseJsonString(s, i, len);
                value = ps.value;
                i = ps.nextIndex;
            } else {
                int start = i;
                while (i < len && s.charAt(i) != ',') i++;
                value = s.substring(start, i).trim();
                if ("null".equals(value)) value = null;
            }
            result.put(key.value, value);
            i = skipWhitespace(s, i, len);
            if (i < len && s.charAt(i) == ',') {
                i++;
            } else if (i < len) {
                throw new IllegalArgumentException("Expected ',' in JSON object.");
            }
        }
        return result;
    }

    private static class ParsedString {
        final String value;
        final int nextIndex;

        ParsedString(String value, int nextIndex) {
            this.value = value;
            this.nextIndex = nextIndex;
        }
    }

    private static ParsedString parseJsonString(String s, int start, int limit) {
        StringBuilder sb = new StringBuilder();
        int i = start + 1;
        while (i < limit) {
            char ch = s.charAt(i++);
            if (ch == '"') {
                return new ParsedString(sb.toString(), i);
            }
            if (ch == '\\' && i < limit) {
                char esc = s.charAt(i++);
                switch (esc) {
                    case '"': sb.append('"'); break;
                    case '\\': sb.append('\\'); break;
                    case '/': sb.append('/'); break;
                    case 'b': sb.append('\b'); break;
                    case 'f': sb.append('\f'); break;
                    case 'n': sb.append('\n'); break;
                    case 'r': sb.append('\r'); break;
                    case 't': sb.append('\t'); break;
                    case 'u':
                        if (i + 4 <= limit) {
                            String hex = s.substring(i, i + 4);
                            sb.append((char) Integer.parseInt(hex, 16));
                            i += 4;
                        }
                        break;
                    default: sb.append(esc); break;
                }
            } else {
                sb.append(ch);
            }
        }
        throw new IllegalArgumentException("Unterminated JSON string.");
    }

    private static int skipWhitespace(String s, int i, int limit) {
        while (i < limit && Character.isWhitespace(s.charAt(i))) i++;
        return i;
    }

    private static String trimOrEmpty(String s) {
        return s == null ? "" : s.trim();
    }

    private static long parseLongRequired(String raw, String field) {
        if (raw == null || raw.trim().isEmpty()) {
            throw new IllegalArgumentException(field + " is required.");
        }
        try {
            return Long.parseLong(raw.trim());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(field + " must contain digits only.");
        }
    }

    private static double parseDoubleRequired(String raw, String field) {
        if (raw == null || raw.trim().isEmpty()) {
            throw new IllegalArgumentException(field + " is required.");
        }
        try {
            double v = Double.parseDouble(raw.trim());
            if (Double.isNaN(v) || Double.isInfinite(v)) {
                throw new IllegalArgumentException(field + " must be a valid number.");
            }
            return v;
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(field + " must be a valid number.");
        }
    }

    private static double parseDoubleOrDefault(String raw, double def) {
        if (raw == null || raw.trim().isEmpty()) return def;
        try {
            return Double.parseDouble(raw.trim());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Amount must be a valid number.");
        }
    }
}
