/* MathKnight Arena — Frontend Application Logic
   Development by Dixit Bhavsar (R.V Creation) */

(() => {
  "use strict";

  // ---------------------------------------------------------------------
  // Global State
  // ---------------------------------------------------------------------
  const state = {
    user: null,
    currentView: "home",
    dashboard: null,
    monthly: null,
    game: {
      operator: null,
      problem: null,
      options: [],
      correctIndex: null,
      timerId: null,
      startTime: null,
      timeLimit: 10,
      sessionScore: 0,
      locked: false,
    },
    chartInstances: { daily: null, monthly: null },
    avatarTapCount: 0,
    avatarTapTimer: null,
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // ---------------------------------------------------------------------
  // Audio Engine
  // ---------------------------------------------------------------------
  function playSound(kind) {
    const el = kind === "win" ? $("#sound-win") : $("#sound-timeout");
    if (!el) return;
    try {
      // Clone so rapid repeated triggers can overlap without cutting off.
      const clone = el.cloneNode(true);
      clone.volume = 0.55;
      clone.play().catch(() => {});
      clone.addEventListener("ended", () => clone.remove());
    } catch (e) {
      // Audio is a non-critical enhancement; never let it break gameplay.
    }
  }

  // ---------------------------------------------------------------------
  // Splash Screen
  // ---------------------------------------------------------------------
  function initSplash() {
    setTimeout(() => {
      const splash = $("#splash-screen");
      splash.style.opacity = "0";
      setTimeout(() => {
        splash.classList.add("hidden-view");
        bootApp();
      }, 600);
    }, 2000);
  }

  function bootApp() {
    const saved = localStorage.getItem("mka_user");
    if (saved) {
      try {
        state.user = JSON.parse(saved);
        showMainApp();
        return;
      } catch (e) {
        localStorage.removeItem("mka_user");
      }
    }
    $("#auth-screen").classList.remove("hidden-view");
  }

  // ---------------------------------------------------------------------
  // Auth Screen
  // ---------------------------------------------------------------------
  function initAuthScreen() {
    const classSelect = $("#reg-class");
    for (let i = 1; i <= 12; i++) {
      const opt = document.createElement("option");
      opt.value = String(i);
      opt.textContent = `Class ${i}`;
      classSelect.appendChild(opt);
    }
    const otherOpt = document.createElement("option");
    otherOpt.value = "Other";
    otherOpt.textContent = "Other (College / Degree)";
    classSelect.appendChild(otherOpt);

    classSelect.addEventListener("change", () => {
      $("#custom-degree-wrap").classList.toggle("hidden-view", classSelect.value !== "Other");
    });

    $("#tab-register").addEventListener("click", () => switchAuthTab("register"));
    $("#tab-login").addEventListener("click", () => switchAuthTab("login"));

    $("#avatar-input").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        $("#avatar-preview").src = ev.target.result;
        $("#avatar-preview").dataset.dataUrl = ev.target.result;
      };
      reader.readAsDataURL(file);
    });

    $("#reg-phone").addEventListener("input", (e) => {
      e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10);
    });
    $$("#reg-pin, #login-pin").forEach((el) => {
      el.addEventListener("input", (e) => {
        e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6);
      });
    });
    $("#reg-username").addEventListener("input", (e) => {
      let v = e.target.value;
      if (!v.startsWith("#")) v = "#" + v.replace(/#/g, "");
      e.target.value = v;
    });

    $$(".toggle-eye").forEach((eye) => {
      eye.addEventListener("click", () => {
        const target = $("#" + eye.dataset.target);
        target.type = target.type === "password" ? "text" : "password";
      });
    });

    $("#register-form").addEventListener("submit", handleRegister);
    $("#login-form").addEventListener("submit", handleLogin);
  }

  function switchAuthTab(which) {
    const isReg = which === "register";
    $("#register-form").classList.toggle("hidden-view", !isReg);
    $("#login-form").classList.toggle("hidden-view", isReg);
    $("#tab-register").style.background = isReg ? "linear-gradient(135deg,#FF7A45,#FF3B5C)" : "transparent";
    $("#tab-register").style.color = isReg ? "#fff" : "var(--text-dim)";
    $("#tab-login").style.background = !isReg ? "linear-gradient(135deg,#FF7A45,#FF3B5C)" : "transparent";
    $("#tab-login").style.color = !isReg ? "#fff" : "var(--text-dim)";
  }

  async function handleRegister(e) {
    e.preventDefault();
    const errBox = $("#register-error");
    errBox.textContent = "";
    const submitBtn = $("#register-submit");
    submitBtn.disabled = true;
    submitBtn.textContent = "Creating profile...";

    const payload = {
      full_name: $("#reg-full-name").value.trim(),
      dob: $("#reg-dob").value,
      email: $("#reg-email").value.trim(),
      phone: $("#reg-phone").value.trim(),
      pin: $("#reg-pin").value.trim(),
      username: $("#reg-username").value.trim(),
      class_level: $("#reg-class").value,
      custom_degree: $("#reg-custom-degree").value.trim(),
      avatar_data_url: $("#avatar-preview").dataset.dataUrl || null,
    };

    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) {
        const firstError = Object.values(data.errors || { e: "Registration failed." })[0];
        errBox.textContent = firstError;
        return;
      }
      state.user = data.user;
      localStorage.setItem("mka_user", JSON.stringify(data.user));
      showMainApp();
    } catch (err) {
      errBox.textContent = "Network error. Please try again.";
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Create My Knight Profile";
    }
  }

  async function handleLogin(e) {
    e.preventDefault();
    const errBox = $("#login-error");
    errBox.textContent = "";
    const payload = {
      identifier: $("#login-identifier").value.trim(),
      pin: $("#login-pin").value.trim(),
    };
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) {
        errBox.textContent = data.error || "Login failed.";
        return;
      }
      state.user = data.user;
      localStorage.setItem("mka_user", JSON.stringify(data.user));
      showMainApp();
    } catch (err) {
      errBox.textContent = "Network error. Please try again.";
    }
  }

  function logout() {
    localStorage.removeItem("mka_user");
    state.user = null;
    $("#main-app").classList.add("hidden-view");
    $("#auth-screen").classList.remove("hidden-view");
    switchAuthTab("register");
  }

  // ---------------------------------------------------------------------
  // Main App Shell + Navbar
  // ---------------------------------------------------------------------
  function showMainApp() {
    $("#auth-screen").classList.add("hidden-view");
    $("#main-app").classList.remove("hidden-view");
    initNavbar();
    switchView("home");
  }

  function initNavbar() {
    $$("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.nav));
    });
  }

  function switchView(view) {
    state.currentView = view;
    $$("[data-nav]").forEach((btn) => btn.classList.toggle("active", btn.dataset.nav === view));
    ["home", "chat", "game-select", "profile"].forEach((v) => {
      $("#view-" + v)?.classList.add("hidden-view");
    });

    if (view === "home") {
      $("#view-home").classList.remove("hidden-view");
      renderHome();
    } else if (view === "chat") {
      $("#view-chat").classList.remove("hidden-view");
      renderChat();
    } else if (view === "game") {
      $("#view-game-select").classList.remove("hidden-view");
      renderGameSelect();
    } else if (view === "profile") {
      $("#view-profile").classList.remove("hidden-view");
      renderProfile();
    }
  }

  // ---------------------------------------------------------------------
  // HOME / DASHBOARD — dual-layer performance graph
  // ---------------------------------------------------------------------
  async function renderHome() {
    const root = $("#view-home");
    root.innerHTML = `
      <div class="max-w-md mx-auto px-4 pt-8">
        <div class="flex items-center justify-between mb-6">
          <div>
            <p class="text-xs" style="color:var(--text-dim)">Welcome back,</p>
            <h1 class="font-display text-lg font-bold">${escapeHtml(state.user.full_name.split(" ")[0])}</h1>
          </div>
          <img src="${state.user.avatar_url}" class="w-11 h-11 rounded-full object-cover avatar-ring" style="--ring-color:#FF7A45" />
        </div>
        <div id="pulse-loading" class="text-sm text-center py-10" style="color:var(--text-dim)">Loading today's pulse...</div>
        <div id="pulse-content" class="hidden-view"></div>
      </div>
    `;

    try {
      const [dashRes, monthlyRes] = await Promise.all([
        fetch(`/api/dashboard/${state.user.id}`),
        fetch(`/api/dashboard/${state.user.id}/monthly`),
      ]);

      if (dashRes.status === 404) {
        // The locally-saved session points at a user that no longer exists
        // in the database (e.g. it was reset during development/testing).
        // Recover gracefully instead of getting stuck on a dead-end screen.
        logout();
        return;
      }

      const data = await dashRes.json();
      const monthlyData = await monthlyRes.json();
      if (!data.ok) throw new Error(data.error || "dashboard failed");
      state.dashboard = data;
      state.monthly = monthlyData.ok ? monthlyData.monthly : null;

      $("#pulse-loading").classList.add("hidden-view");
      const content = $("#pulse-content");
      content.classList.remove("hidden-view");
      content.innerHTML = `
        <p class="text-xs font-semibold tracking-wide mb-2" style="color:var(--text-dim)">TODAY'S PULSE</p>
        <div class="relative rounded-3xl p-6 mb-4 overflow-hidden metric-card">
          <div class="pulse-ring"></div>
          <div class="relative">
            <p class="text-xs mb-1" style="color:#FFB39B">Today's Score</p>
            <p class="font-display text-4xl font-extrabold" style="background:linear-gradient(135deg,#FF7A45,#FF3B5C);-webkit-background-clip:text;background-clip:text;color:transparent">${data.today_score}</p>
            <p class="text-xs mt-2" style="color:var(--text-dim)">Points earned today. Keep the streak alive.</p>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-3 mb-4">
          <div class="metric-card rounded-2xl p-4">
            <p class="text-xs mb-1" style="color:var(--text-dim)">Total Competitors</p>
            <p class="font-display text-2xl font-bold">${data.total_competitors}</p>
          </div>
          <div class="metric-card rounded-2xl p-4">
            <p class="text-xs mb-1" style="color:var(--text-dim)">Total Score</p>
            <p class="font-display text-2xl font-bold" style="color:#FFC94A">${data.total_score}</p>
          </div>
        </div>

        <div class="flex items-center justify-between mb-2">
          <p class="text-xs" style="color:var(--text-dim)">Performance</p>
          <div class="flex gap-1.5">
            <span class="scroll-dot active" data-dot="0"></span>
            <span class="scroll-dot" data-dot="1"></span>
          </div>
        </div>
        <div id="chart-scroll" class="chart-scroll flex overflow-x-auto rounded-2xl" style="scrollbar-width:none">
          <div class="chart-page shrink-0 w-full metric-card chart-glow rounded-2xl p-4">
            <p class="text-xs mb-3" style="color:var(--text-dim)">7-Day Progress</p>
            <canvas id="daily-chart" height="150"></canvas>
          </div>
          <div class="chart-page shrink-0 w-full metric-card rounded-2xl p-4 ml-3">
            <p class="text-xs mb-3" style="color:var(--text-dim)">Monthly Correct vs Wrong</p>
            <canvas id="monthly-chart" height="150"></canvas>
          </div>
        </div>
        <p class="text-[11px] text-center mt-2" style="color:#5D6786">Swipe left for your monthly breakdown →</p>
      `;
      renderDailyChart(data.progression);
      if (state.monthly) renderMonthlyChart(state.monthly);
      wireChartScrollDots();
    } catch (err) {
      $("#pulse-loading").innerHTML = `
        Couldn't load your dashboard.<br/>
        <button id="retry-dashboard-btn" class="mt-3 px-4 py-2 rounded-xl text-xs font-semibold" style="background:#171D2E;border:1px solid #232B40;color:#EAF0FB">Retry</button>
      `;
      $("#retry-dashboard-btn")?.addEventListener("click", renderHome);
    }
  }

  function wireChartScrollDots() {
    const scroller = $("#chart-scroll");
    if (!scroller) return;
    scroller.addEventListener("scroll", () => {
      const idx = Math.round(scroller.scrollLeft / scroller.clientWidth);
      $$(".scroll-dot").forEach((d) => d.classList.toggle("active", Number(d.dataset.dot) === idx));
    });
  }

  function renderDailyChart(series) {
    const canvas = $("#daily-chart");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (state.chartInstances.daily) state.chartInstances.daily.destroy();
    const labels = series.map((s) => s.date.slice(5));
    const points = series.map((s) => s.points);
    const gradient = ctx.createLinearGradient(0, 0, 0, 150);
    gradient.addColorStop(0, "rgba(255,59,92,0.55)");
    gradient.addColorStop(0.6, "rgba(255,122,69,0.18)");
    gradient.addColorStop(1, "rgba(255,122,69,0.02)");

    state.chartInstances.daily = new Chart(ctx, {
      type: "line",
      data: {
        labels,
        datasets: [{
          data: points,
          borderColor: "#FF7A45",
          borderWidth: 3,
          backgroundColor: gradient,
          fill: true,
          tension: 0.45,
          pointRadius: 3,
          pointBackgroundColor: "#FFEDE3",
          pointBorderColor: "#FF3B5C",
          pointBorderWidth: 2,
        }],
      },
      options: {
        responsive: true,
        animation: { duration: 900, easing: "easeOutQuart" },
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#8892A6", font: { size: 10 } } },
          y: { grid: { color: "#161C2C" }, ticks: { color: "#8892A6", font: { size: 10 } }, beginAtZero: true },
        },
      },
    });
  }

  // Custom plugin: floating rounded bubble labels above local peaks.
  const peakBubblePlugin = {
    id: "peakBubbles",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const meta = chart.getDatasetMeta(0);
      const data = chart.data.datasets[0].data;
      if (!meta || !data) return;
      ctx.save();
      ctx.font = "600 11px Inter, sans-serif";
      ctx.textAlign = "center";
      data.forEach((val, i) => {
        if (val <= 0) return;
        const prev = data[i - 1] ?? -Infinity;
        const next = data[i + 1] ?? -Infinity;
        const isPeak = val >= prev && val >= next && val > 0;
        if (!isPeak) return;
        const point = meta.data[i];
        if (!point) return;
        const x = point.x, y = point.y - 22;
        const text = String(val);
        const w = ctx.measureText(text).width + 16;
        ctx.fillStyle = "#171D2E";
        ctx.strokeStyle = "rgba(255,255,255,0.12)";
        ctx.lineWidth = 1;
        roundRect(ctx, x - w / 2, y - 12, w, 22, 11);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#EAF0FB";
        ctx.fillText(text, x, y + 4);
      });
      ctx.restore();
    },
  };

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function renderMonthlyChart(monthly) {
    const canvas = $("#monthly-chart");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (state.chartInstances.monthly) state.chartInstances.monthly.destroy();

    const correctGradient = ctx.createLinearGradient(0, 0, 0, 150);
    correctGradient.addColorStop(0, "rgba(127,119,221,0.55)");
    correctGradient.addColorStop(1, "rgba(127,119,221,0.03)");

    const wrongGradient = ctx.createLinearGradient(0, 0, 0, 150);
    wrongGradient.addColorStop(0, "rgba(255,59,92,0.5)");
    wrongGradient.addColorStop(1, "rgba(255,59,92,0.03)");

    state.chartInstances.monthly = new Chart(ctx, {
      type: "line",
      data: {
        labels: monthly.labels,
        datasets: [
          {
            label: "Correct",
            data: monthly.correct,
            borderColor: "#7F77DD",
            backgroundColor: correctGradient,
            fill: true,
            tension: 0.5,
            pointRadius: 0,
            borderWidth: 2.5,
            order: 1,
          },
          {
            label: "Wrong",
            data: monthly.wrong,
            borderColor: "#FF3B5C",
            backgroundColor: wrongGradient,
            fill: true,
            tension: 0.5,
            pointRadius: 0,
            borderWidth: 2.5,
            order: 2,
          },
        ],
      },
      options: {
        responsive: true,
        animation: { duration: 900, easing: "easeOutQuart" },
        plugins: {
          legend: { position: "bottom", labels: { color: "#8892A6", font: { size: 11 }, boxWidth: 10 } },
        },
        layout: { padding: { top: 26 } },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#8892A6", font: { size: 10 } } },
          y: { grid: { color: "#161C2C" }, ticks: { color: "#8892A6", font: { size: 10 } }, beginAtZero: true },
        },
      },
      plugins: [peakBubblePlugin],
    });
  }

  // ---------------------------------------------------------------------
  // CHAT TAB — Local rule-based Study Buddy
  // ---------------------------------------------------------------------
  const chatHistory = [];

  function renderChat() {
    const root = $("#view-chat");
    root.innerHTML = `
      <div class="max-w-md mx-auto px-4 pt-8 flex flex-col" style="height:calc(100vh - 130px)">
        <h1 class="font-display text-lg font-bold mb-4">Study Buddy</h1>
        <div id="chat-log" class="flex-1 overflow-y-auto space-y-3 pr-1"></div>
        <form id="chat-form" class="flex gap-2 mt-3">
          <input id="chat-input" type="text" placeholder="Ask for a math tip..." class="flex-1 px-3 py-2.5 rounded-xl text-sm" />
          <button type="submit" class="btn-primary px-4 rounded-xl text-sm font-bold text-white">Send</button>
        </form>
      </div>
    `;
    if (chatHistory.length === 0) {
      pushChat("bot", `Hey ${state.user.full_name.split(" ")[0]}! I'm your Study Buddy. Ask me for a quick tip on addition, subtraction, multiplication, division, trigonometry, or statistics.`);
    } else {
      chatHistory.forEach((m) => renderChatBubble(m.role, m.text));
    }
    $("#chat-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("#chat-input");
      const text = input.value.trim();
      if (!text) return;
      pushChat("me", text);
      input.value = "";
      setTimeout(() => pushChat("bot", generateTutorReply(text)), 300);
    });
  }

  function pushChat(role, text) {
    chatHistory.push({ role, text });
    renderChatBubble(role, text);
  }

  function renderChatBubble(role, text) {
    const log = $("#chat-log");
    const wrap = document.createElement("div");
    wrap.className = "flex " + (role === "me" ? "justify-end" : "justify-start");
    const bubbleClass = role === "me" ? "chat-bubble-me text-white" : "chat-bubble-bot";
    wrap.innerHTML = `<div class="${bubbleClass} rounded-2xl px-4 py-2.5 text-sm max-w-[80%]">${escapeHtml(text)}</div>`;
    log.appendChild(wrap);
    log.scrollTop = log.scrollHeight;
  }

  function generateTutorReply(msg) {
    const m = msg.toLowerCase();
    if (m.includes("trig") || m.includes("sin") || m.includes("cos") || m.includes("tan")) {
      return "Trig tip: SOH-CAH-TOA. Sine = Opposite/Hypotenuse, Cosine = Adjacent/Hypotenuse, Tangent = Opposite/Adjacent.";
    }
    if (m.includes("divi")) {
      return "Division tip: estimate first by rounding both numbers, then adjust your guess up or down.";
    }
    if (m.includes("multi")) {
      return "Multiplication tip: break big numbers apart. 23 x 6 = (20 x 6) + (3 x 6) = 120 + 18 = 138.";
    }
    if (m.includes("statis") || m.includes("mean") || m.includes("median")) {
      return "Stats tip: mean is the average, median is the middle value once sorted, mode is the most frequent value.";
    }
    if (m.includes("score") || m.includes("point")) {
      return `You've got ${state.dashboard ? state.dashboard.total_score : state.user.total_score} total points so far. Head to the Game tab to earn more!`;
    }
    if (m.includes("hi") || m.includes("hello") || m.includes("hey")) {
      return "Hey! Ready to sharpen your math skills? Try the Game tab for a quick challenge.";
    }
    return "Good question! Try breaking the problem into smaller steps, and double-check your arithmetic before locking in an answer.";
  }

  // ---------------------------------------------------------------------
  // PROFILE / SETTINGS TAB — includes the hidden 6-tap admin door
  // ---------------------------------------------------------------------
  function renderProfile() {
    const u = state.user;
    const root = $("#view-profile");
    root.innerHTML = `
      <div class="max-w-md mx-auto px-4 pt-8">
        <div class="flex flex-col items-center mb-6">
          <img id="profile-avatar" src="${u.avatar_url}" class="w-24 h-24 rounded-full object-cover avatar-ring mb-3 cursor-pointer select-none" style="--ring-color:#FF7A45" />
          <h1 class="font-display text-lg font-bold">${escapeHtml(u.full_name)}</h1>
          <p class="text-sm" style="color:#FF7A45">${escapeHtml(u.username)}</p>
        </div>

        <p class="text-xs font-semibold tracking-wide mb-2" style="color:var(--text-dim)">SETTINGS</p>
        <div class="metric-card rounded-2xl p-4 space-y-3 mb-4">
          ${profileRow("Class / Program", u.class_level)}
          ${profileRow("Email", u.email)}
          ${profileRow("Phone", "+91 " + u.phone)}
          ${profileRow("Date of Birth", u.dob)}
          ${profileRow("Total Score", String(u.total_score))}
        </div>
        <button id="logout-btn" class="w-full py-3 rounded-xl text-sm font-bold" style="background:rgba(239,68,68,.12);color:#FCA5A5;border:1px solid rgba(239,68,68,.3)">Log Out</button>
      </div>
    `;
    $("#logout-btn").addEventListener("click", logout);
    wireHiddenAdminDoor();
  }

  function profileRow(label, value) {
    return `<div class="flex justify-between items-center text-sm border-b pb-2" style="border-color:#1A2033">
      <span style="color:var(--text-dim)">${label}</span><span class="font-medium">${escapeHtml(value)}</span>
    </div>`;
  }

  // 6 rapid taps on the profile avatar reveals the hidden admin login overlay.
  function wireHiddenAdminDoor() {
    const avatar = $("#profile-avatar");
    if (!avatar) return;
    avatar.addEventListener("click", () => {
      state.avatarTapCount += 1;
      clearTimeout(state.avatarTapTimer);
      state.avatarTapTimer = setTimeout(() => { state.avatarTapCount = 0; }, 1500);
      if (state.avatarTapCount >= 6) {
        state.avatarTapCount = 0;
        openAdminOverlay();
      }
    });
  }

  function openAdminOverlay() {
    $("#admin-overlay").classList.remove("hidden-view");
    $("#admin-username").value = "";
    $("#admin-pin").value = "";
    $("#admin-login-error").textContent = "";
  }

  function closeAdminOverlay() {
    $("#admin-overlay").classList.add("hidden-view");
  }

  function initAdminOverlay() {
    $("#admin-cancel-btn").addEventListener("click", closeAdminOverlay);
    $("#admin-login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = $("#admin-login-error");
      errBox.textContent = "";
      const payload = {
        username: $("#admin-username").value.trim(),
        pin: $("#admin-pin").value.trim(),
      };
      try {
        const res = await fetch("/api/admin/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!data.ok) {
          errBox.textContent = data.error || "Invalid admin credentials.";
          const card = $("#admin-overlay .glass") || $("#admin-overlay").firstElementChild;
          card.classList.remove("shake");
          void card.offsetWidth;
          card.classList.add("shake");
          return;
        }
        window.location.href = data.redirect || "/login-data";
      } catch (err) {
        errBox.textContent = "Network error. Please try again.";
      }
    });
  }

  // ---------------------------------------------------------------------
  // GAME — MODE SELECT
  // ---------------------------------------------------------------------
  function renderGameSelect() {
    const root = $("#view-game-select");
    const modes = [
      { key: "+", label: "Addition", symbol: "+" },
      { key: "-", label: "Subtraction", symbol: "-" },
      { key: "*", label: "Multiplication", symbol: "x" },
      { key: "/", label: "Division", symbol: "/" },
      { key: "class", label: "Your Class", symbol: "*" },
    ];
    root.innerHTML = `
      <div class="max-w-md mx-auto px-4 pt-8">
        <h1 class="font-display text-lg font-bold mb-1">Mathematics Arena</h1>
        <p class="text-sm mb-6" style="color:var(--text-dim)">Pick a category to begin your challenge.</p>
        <div class="grid grid-cols-2 gap-3">
          ${modes.map((m) => `
            <button data-mode="${m.key}" class="mode-btn metric-card rounded-2xl p-5 flex flex-col items-center gap-2 ${m.key === "class" ? "col-span-2" : ""}">
              <span class="font-display text-2xl font-bold" style="color:#FF7A45">${m.symbol}</span>
              <span class="text-sm font-medium">${m.label}</span>
            </button>
          `).join("")}
        </div>
      </div>
    `;
    $$(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => launchGameArena(btn.dataset.mode));
    });
  }

  // ---------------------------------------------------------------------
  // GAME — MATH PROBLEM GENERATOR
  // ---------------------------------------------------------------------
  function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function classTier(classLevel) {
    const n = parseInt(classLevel, 10);
    if (!isNaN(n) && n >= 1 && n <= 5) return "primary";
    if (!isNaN(n) && n >= 6 && n <= 10) return "middle";
    return "advanced";
  }

  function generateProblem(operatorKey, classLevel) {
    if (operatorKey !== "class") {
      return generateBasicProblem(operatorKey);
    }
    const tier = classTier(classLevel);
    if (tier === "primary") {
      return generateBasicProblem(["+", "-", "*", "/"][randInt(0, 3)]);
    }
    if (tier === "middle") {
      const pool = ["+", "-", "*", "/", "square", "percent"];
      return generateMidProblem(pool[randInt(0, pool.length - 1)]);
    }
    const pool = ["trig", "inverse_trig", "stats", "ledger"];
    return generateAdvancedProblem(pool[randInt(0, pool.length - 1)]);
  }

  function generateBasicProblem(op) {
    let a, b, answer, text;
    switch (op) {
      case "+":
        a = randInt(1, 50); b = randInt(1, 50);
        answer = a + b; text = `${a} + ${b} = ?`;
        break;
      case "-":
        a = randInt(10, 60); b = randInt(1, a);
        answer = a - b; text = `${a} - ${b} = ?`;
        break;
      case "*":
        a = randInt(2, 12); b = randInt(2, 12);
        answer = a * b; text = `${a} x ${b} = ?`;
        break;
      case "/":
        b = randInt(2, 12); answer = randInt(2, 12); a = b * answer;
        text = `${a} / ${b} = ?`;
        break;
      default:
        a = 1; b = 1; answer = 2; text = "1 + 1 = ?";
    }
    return { text, answer };
  }

  function generateMidProblem(kind) {
    if (kind === "square") {
      const a = randInt(4, 20);
      return { text: `${a}^2 = ?`, answer: a * a };
    }
    if (kind === "percent") {
      const base = randInt(50, 400);
      const pct = [5, 10, 20, 25, 50][randInt(0, 4)];
      return { text: `${pct}% of ${base} = ?`, answer: Math.round((pct / 100) * base) };
    }
    return generateBasicProblem(kind);
  }

  function generateAdvancedProblem(kind) {
    if (kind === "trig") {
      const table = [
        { deg: 0, sin: 0, cos: 1 },
        { deg: 30, sin: 0.5, cos: 0.87 },
        { deg: 45, sin: 0.71, cos: 0.71 },
        { deg: 60, sin: 0.87, cos: 0.5 },
        { deg: 90, sin: 1, cos: 0 },
      ];
      const row = table[randInt(0, table.length - 1)];
      const useSin = Math.random() < 0.5;
      return { text: `${useSin ? "sin" : "cos"}(${row.deg}°) = ?`, answer: useSin ? row.sin : row.cos };
    }
    if (kind === "inverse_trig") {
      const table = [
        { val: 0, deg: 0 }, { val: 0.5, deg: 30 }, { val: 0.71, deg: 45 },
        { val: 0.87, deg: 60 }, { val: 1, deg: 90 },
      ];
      const row = table[randInt(0, table.length - 1)];
      return { text: `cos⁻¹(${row.val}) = ? (degrees)`, answer: row.deg };
    }
    if (kind === "stats") {
      const nums = Array.from({ length: 5 }, () => randInt(1, 20));
      const mean = round2(nums.reduce((a, b) => a + b, 0) / nums.length);
      return { text: `Mean of [${nums.join(", ")}] = ?`, answer: mean };
    }
    const debit = randInt(500, 5000);
    const credit = randInt(200, debit);
    return { text: `Debit ₹${debit}, Credit ₹${credit}. Balance = ?`, answer: debit - credit };
  }

  function buildOptions(correctAnswer) {
    const options = new Set([correctAnswer]);
    const isFloat = !Number.isInteger(correctAnswer);
    while (options.size < 4) {
      let delta = isFloat ? round2((Math.random() - 0.5) * 2) : randInt(-8, 8);
      if (delta === 0) delta = isFloat ? 0.15 : 1;
      let candidate = isFloat ? round2(correctAnswer + delta) : correctAnswer + delta;
      if (candidate < 0 && correctAnswer >= 0) candidate = Math.abs(candidate) + 1;
      options.add(candidate);
    }
    const arr = Array.from(options);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = randInt(0, i);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // ---------------------------------------------------------------------
  // GAME ARENA (fullscreen)
  // ---------------------------------------------------------------------
  function launchGameArena(operatorKey) {
    state.game.operator = operatorKey;
    state.game.sessionScore = 0;
    $("#main-app").classList.add("hidden-view");
    $("#game-arena").classList.remove("hidden-view");
    renderGameArenaShell();
    nextProblem();
  }

  function exitGameArena() {
    if (state.game.timerId) clearInterval(state.game.timerId);
    $("#game-arena").classList.add("hidden-view");
    $("#main-app").classList.remove("hidden-view");
    switchView("game");
  }

  function renderGameArenaShell() {
    const root = $("#game-arena");
    root.innerHTML = `
      <div class="h-full flex flex-col max-w-md mx-auto px-4 py-6">
        <div class="flex items-center justify-between mb-6">
          <button id="game-back-btn" class="w-10 h-10 rounded-full flex items-center justify-center metric-card text-lg">&#8592;</button>
          <button id="game-score-btn" class="metric-card rounded-full px-4 py-2 text-sm font-semibold flex items-center gap-2">
            Your Score <span id="session-score-val" style="color:#FFC94A">0</span>
          </button>
          <div class="coin w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold" style="color:#5B3A00">₹</div>
        </div>

        <div class="flex justify-center mb-6">
          <div class="relative w-20 h-20">
            <svg viewBox="0 0 80 80" class="w-20 h-20 -rotate-90">
              <circle cx="40" cy="40" r="34" fill="none" stroke="#1A2033" stroke-width="8"/>
              <circle id="timer-circle" class="timer-ring" cx="40" cy="40" r="34" fill="none" stroke="#FF7A45" stroke-width="8" stroke-linecap="round" stroke-dasharray="213.6" stroke-dashoffset="0"/>
            </svg>
            <div class="absolute inset-0 flex items-center justify-center font-display text-xl font-bold" id="timer-label">10</div>
          </div>
        </div>

        <div class="flex-1 flex flex-col items-center justify-center">
          <p id="problem-text" class="font-display text-3xl md:text-4xl font-extrabold text-center mb-10"></p>
          <div id="options-grid" class="grid grid-cols-2 gap-3 w-full"></div>
        </div>

        <button id="game-skip-btn" class="mt-6 py-3 rounded-xl text-sm font-bold" style="background:rgba(255,255,255,.04);color:var(--text-dim);border:1px solid #232B40">Skip Question</button>
      </div>

      <div id="toast-layer" class="fixed inset-0 pointer-events-none"></div>
    `;
    $("#game-back-btn").addEventListener("click", exitGameArena);
    $("#game-score-btn").addEventListener("click", openLeaderboard);
    $("#game-skip-btn").addEventListener("click", () => resolveAnswer(null, true));
  }

  function nextProblem() {
    state.game.locked = false;
    const classLevel = state.user.class_level;
    const problem = generateProblem(state.game.operator, classLevel);
    const options = buildOptions(problem.answer);
    state.game.problem = problem;
    state.game.options = options;
    state.game.correctIndex = options.indexOf(problem.answer);

    $("#problem-text").textContent = problem.text;
    const grid = $("#options-grid");
    grid.innerHTML = options.map((opt, i) => `
      <button data-idx="${i}" class="option-btn rounded-xl py-4 text-lg font-semibold">${opt}</button>
    `).join("");
    $$(".option-btn", grid).forEach((btn) => {
      btn.addEventListener("click", () => resolveAnswer(parseInt(btn.dataset.idx, 10), false));
    });

    startTimer();
  }

  function startTimer() {
    state.game.timeLimit = 10;
    state.game.startTime = Date.now();
    updateTimerDisplay(10);
    if (state.game.timerId) clearInterval(state.game.timerId);
    state.game.timerId = setInterval(() => {
      const elapsed = (Date.now() - state.game.startTime) / 1000;
      const remaining = Math.max(0, 10 - elapsed);
      updateTimerDisplay(remaining);
      if (remaining <= 0) {
        clearInterval(state.game.timerId);
        resolveAnswer(null, true);
      }
    }, 100);
  }

  function updateTimerDisplay(remaining) {
    const circle = $("#timer-circle");
    const circumference = 213.6;
    const pct = remaining / 10;
    circle.setAttribute("stroke-dashoffset", String(circumference * (1 - pct)));
    circle.setAttribute("stroke", remaining <= 3 ? "#EF4444" : "#FF7A45");
    $("#timer-label").textContent = Math.ceil(remaining);
  }

  function resolveAnswer(selectedIdx, timedOutOrSkipped) {
    if (state.game.locked) return;
    state.game.locked = true;
    clearInterval(state.game.timerId);

    const elapsed = (Date.now() - state.game.startTime) / 1000;
    const correctIdx = state.game.correctIndex;
    const buttons = $$(".option-btn");

    let pointsEarned = 0;
    let isCorrect = false;

    if (!timedOutOrSkipped && selectedIdx === correctIdx) {
      isCorrect = true;
      if (elapsed <= 4) {
        pointsEarned = 25;
        showToast("VERY GOOD! +25 Points", "#22C55E");
      } else if (elapsed <= 8) {
        pointsEarned = 10;
        showToast("GOOD! +10 Points", "#FFC94A");
      } else {
        pointsEarned = 5;
        showToast("CORRECT! +5 Points", "#FFC94A");
      }
      buttons[selectedIdx]?.classList.add("correct");
      playSound("win");
    } else {
      buttons[correctIdx]?.classList.add("correct");
      if (selectedIdx !== null && selectedIdx !== correctIdx) {
        buttons[selectedIdx]?.classList.add("wrong");
      }
      if (timedOutOrSkipped) showToast("TIME'S UP!", "#EF4444");
      playSound("timeout");
    }

    if (pointsEarned > 0) {
      state.game.sessionScore += pointsEarned;
      $("#session-score-val").textContent = state.game.sessionScore;
    }
    submitScore(pointsEarned, isCorrect);

    buttons.forEach((b) => (b.disabled = true));
    setTimeout(nextProblem, 900);
  }

  function showToast(text, color) {
    const layer = $("#toast-layer");
    const toast = document.createElement("div");
    toast.className = "toast-pop absolute left-1/2 top-1/2 px-6 py-3 rounded-2xl font-display font-bold text-lg text-center";
    toast.style.background = "#0F1422";
    toast.style.border = `1px solid ${color}`;
    toast.style.color = color;
    toast.textContent = text;
    layer.appendChild(toast);
    setTimeout(() => toast.remove(), 1650);
  }

  async function submitScore(points, isCorrect) {
    try {
      const res = await fetch("/api/score/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: state.user.id, points, is_correct: isCorrect }),
      });
      const data = await res.json();
      if (data.ok) {
        state.user.total_score = data.total_score;
        localStorage.setItem("mka_user", JSON.stringify(state.user));
      }
    } catch (err) {
      // silent — score will still show for this session locally
    }
  }

  // ---------------------------------------------------------------------
  // LEADERBOARD
  // ---------------------------------------------------------------------
  async function openLeaderboard() {
    $("#leaderboard-screen").classList.remove("hidden-view");
    const root = $("#leaderboard-screen");
    root.innerHTML = `<div class="max-w-md mx-auto px-4 pt-8 text-center text-sm" style="color:var(--text-dim)">Loading leaderboard...</div>`;

    try {
      const res = await fetch("/api/leaderboard");
      const data = await res.json();
      renderLeaderboard(data.leaderboard || []);
    } catch (err) {
      root.innerHTML = `<div class="max-w-md mx-auto px-4 pt-8 text-center text-sm" style="color:#FF7A7A">Couldn't load leaderboard.</div>`;
    }
  }

  function renderLeaderboard(list) {
    const root = $("#leaderboard-screen");
    const top3 = list.slice(0, 3);
    const rest = list.slice(3);
    const p1 = top3[0], p2 = top3[1], p3 = top3[2];

    root.innerHTML = `
      <div class="max-w-md mx-auto px-4 pt-6 pb-10">
        <div class="flex items-center justify-between mb-6">
          <button id="lb-back-btn" class="w-10 h-10 rounded-full flex items-center justify-center metric-card text-lg">&#8592;</button>
          <h1 class="font-display text-lg font-bold">Leaderboard</h1>
          <div class="w-10"></div>
        </div>

        <div class="flex items-end justify-center gap-3 mb-8">
          ${podiumSlot(p2, "podium-2", "#B4B2A9", 2)}
          ${podiumSlot(p1, "podium-1", "#FFC94A", 1)}
          ${podiumSlot(p3, "podium-3", "#D97757", 3)}
        </div>

        <div class="space-y-2">
          ${rest.map((r) => `
            <div class="metric-card rounded-xl px-4 py-3 flex items-center gap-3">
              <span class="text-sm font-semibold w-6" style="color:var(--text-dim)">${r.rank}</span>
              <img src="${r.avatar_url}" class="w-9 h-9 rounded-full object-cover" />
              <span class="flex-1 text-sm font-medium">${escapeHtml(r.username)}</span>
              <span class="text-sm font-bold" style="color:#FFC94A">${r.score}</span>
            </div>
          `).join("") || `<p class="text-center text-sm py-6" style="color:var(--text-dim)">No more competitors yet.</p>`}
        </div>
      </div>
    `;
    $("#lb-back-btn").addEventListener("click", () => {
      $("#leaderboard-screen").classList.add("hidden-view");
    });
  }

  function podiumSlot(player, heightClass, ringColor, rank) {
    if (!player) {
      return `<div class="flex flex-col items-center flex-1"><div class="${heightClass} w-full rounded-t-2xl" style="background:#131826"></div></div>`;
    }
    return `
      <div class="flex flex-col items-center flex-1">
        <img src="${player.avatar_url}" class="w-12 h-12 rounded-full object-cover avatar-ring mb-2" style="--ring-color:${ringColor}" />
        <p class="text-xs font-semibold mb-0.5 truncate max-w-[80px]">${escapeHtml(player.username)}</p>
        <p class="text-xs font-bold mb-2" style="color:${ringColor}">${player.score}</p>
        <div class="${heightClass} w-full rounded-t-2xl flex items-start justify-center pt-2 font-display font-extrabold text-lg" style="background:linear-gradient(180deg, ${ringColor}33, #131826)">${rank}</div>
      </div>
    `;
  }

  // ---------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------
  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ---------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------
  document.addEventListener("DOMContentLoaded", () => {
    initAuthScreen();
    initAdminOverlay();
    initSplash();
  });
})();
