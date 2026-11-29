const DISTINCT_KEY = "ripple_distinct_id";

function getDistinctId() {
  let id = localStorage.getItem(DISTINCT_KEY);
  if (!id) {
    id = `user_${crypto.randomUUID()}`;
    localStorage.setItem(DISTINCT_KEY, id);
  }
  return id;
}

async function loadConfig() {
  const res = await fetch("/api/config");
  return res.json();
}

function initPostHog(config) {
  if (!config.posthogKey || !window.posthog) return;
  window.posthog.init(config.posthogKey, {
    api_host: config.posthogHost || "https://us.i.posthog.com",
    capture_pageview: true,
    persistence: "localStorage",
  });
  window.posthog.identify(getDistinctId());
}

function capture(event, props = {}) {
  if (window.posthog?.capture) {
    window.posthog.capture(event, { ...props, demo: true });
  }
}

async function onReady() {
  const config = await loadConfig();
  initPostHog(config);
  capture("landing_view", { path: location.pathname });

  const downloadBtn = document.getElementById("download-btn");
  const downloadStatus = document.getElementById("download-status");
  if (downloadBtn) {
    downloadBtn.addEventListener("click", async () => {
      const distinctId = getDistinctId();
      capture("download", { source: "cta" });
      const res = await fetch("/api/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ distinctId }),
      });
      const data = await res.json();
      if (downloadStatus) {
        downloadStatus.textContent = data.ok
          ? "Download event fired — check PostHog."
          : "Could not record download.";
      }
    });
  }

  const checkoutBtn = document.getElementById("checkout-btn");
  if (checkoutBtn) {
    checkoutBtn.addEventListener("click", async () => {
      const distinctId = getDistinctId();
      capture("checkout_started", { plan: "pro" });
      checkoutBtn.disabled = true;
      checkoutBtn.textContent = "Opening Stripe…";
      try {
        const res = await fetch("/api/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ distinctId }),
        });
        const data = await res.json();
        if (data.url) {
          location.href = data.url;
          return;
        }
        alert(data.error || "Checkout unavailable (set Stripe test keys).");
      } finally {
        checkoutBtn.disabled = false;
        checkoutBtn.textContent = "Subscribe — test mode";
      }
    });
  }

  if (location.pathname.endsWith("dashboard.html")) {
    await setupDashboard();
  }
}

async function setupDashboard() {
  const params = new URLSearchParams(location.search);
  if (params.get("checkout") === "success") {
    capture("checkout_completed", { session_id: params.get("session_id") });
    await fetch("/api/checkout-complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ distinctId: getDistinctId() }),
    });
  }
  capture("dashboard_view");

  const loadBtn = document.getElementById("load-stats");
  const loadBtnSecondary = document.getElementById("load-stats-secondary");
  const crashBtn = document.getElementById("crash-btn");
  const errorBox = document.getElementById("error-box");
  const statsEl = document.getElementById("stats");
  const todayLabel = document.getElementById("today-label");
  if (todayLabel) {
    todayLabel.textContent = new Date().toLocaleDateString(undefined, {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
  }

  async function loadStats({ crash = false } = {}) {
    try {
      const url = crash ? "/api/dashboard-stats?force=crash" : "/api/dashboard-stats";
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      if (statsEl) {
        statsEl.innerHTML = `
          <div class="metric-pill"><strong>$${Number(data.mrr).toFixed(0)}</strong><span>MRR</span></div>
          <div class="metric-pill"><strong>${data.active}</strong><span>Active subscribers</span></div>
          <div class="metric-pill"><strong>${data.downloads ?? "—"}</strong><span>Downloads</span></div>
        `;
      }
      if (errorBox) errorBox.classList.remove("visible");
    } catch (err) {
      if (errorBox) {
        errorBox.textContent = String(err.message || err);
        errorBox.classList.add("visible");
      }
      capture("$exception", {
        $exception_message: String(err.message || err),
        $exception_type: "DashboardCrash",
        planted_bug: true,
      });
      capture("rage_click", { target: "dashboard_stats", planted: true });
    }
  }

  loadBtn?.addEventListener("click", () => loadStats({ crash: false }));
  loadBtnSecondary?.addEventListener("click", () => loadStats({ crash: false }));
  crashBtn?.addEventListener("click", () => loadStats({ crash: true }));
  loadStats({ crash: false });
}

onReady().catch(console.error);
