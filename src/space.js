import {
  auth,
  db,
  doc,
  getDoc,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from "./firebase.js";
import {
  WORKCOSMO_MODULES,
  buildModuleUrl,
  isModuleEnabled,
  normalizeClientId,
} from "./modules.js";
import {
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const els = {
  loginView: document.getElementById("login-view"),
  dashboardView: document.getElementById("dashboard-view"),
  loginForm: document.getElementById("login-form"),
  clientId: document.getElementById("client-id"),
  email: document.getElementById("email"),
  password: document.getElementById("password"),
  error: document.getElementById("login-error"),
  resetBtn: document.getElementById("reset-password"),
  signOutBtn: document.getElementById("sign-out"),
  companyNameCard: document.getElementById("company-name-card"),
  userEmail: document.getElementById("user-email"),
  greeting: document.getElementById("greeting"),
  welcomeTitle: document.getElementById("welcome-title"),
  status: document.getElementById("status"),
  statusStat: document.getElementById("status-stat"),
  modulesCount: document.getElementById("modules-count"),
  modulesDock: document.getElementById("modules-dock"),
  modulesGrid: document.getElementById("modules-grid"),
};

function setError(message = "") {
  els.error.textContent = message;
  els.error.classList.toggle("hidden", !message);
}

function displayName(user, profile) {
  return (
    profile?.name ||
    profile?.displayName ||
    user?.displayName ||
    user?.email?.split("@")[0] ||
    "User"
  );
}

function greetingForHour(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function formatLabel(value = "") {
  return value
    .toString()
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function countEnabledModules(company) {
  return WORKCOSMO_MODULES.filter(
    (mod) => isModuleEnabled(company, mod.key) && mod.status === "live",
  ).length;
}

async function launchModule(button, moduleKey, cid) {
  try {
    button.style.pointerEvents = "none";
    button.style.opacity = "0.7";

    const user = auth.currentUser;
    if (!user) {
      throw new Error("No active session in Space");
    }

    const idToken = await user.getIdToken(true);
    const url = buildModuleUrl(moduleKey, cid, idToken);
    window.open(url, "_blank");
    setTimeout(() => {
      button.style.pointerEvents = "";
      button.style.opacity = "";
    }, 1000);
  } catch (err) {
    console.error("SSO launch failed:", err);
    button.style.pointerEvents = "";
    button.style.opacity = "";
    window.open(buildModuleUrl(moduleKey, cid), "_blank");
  }
}

function bindModuleLaunchers(root, cid) {
  root.querySelectorAll("[aria-disabled='true']").forEach((button) => {
    button.addEventListener("click", (event) => event.preventDefault());
  });

  root
    .querySelectorAll("[data-launch-module]:not([aria-disabled='true'])")
    .forEach((button) => {
      button.addEventListener("click", async (event) => {
        event.preventDefault();
        const moduleKey = button.getAttribute("data-launch-module");
        if (!moduleKey) return;
        await launchModule(button, moduleKey, cid);
      });
    });
}

async function loadUserProfile(user) {
  try {
    const userRef = doc(db, "users", user.uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      return { id: snap.id, ...snap.data() };
    }

    // Fallback: Handle misaligned UIDs by querying by email
    const {
      collection,
      query,
      where,
      limit,
      getDocs,
      setDoc,
      serverTimestamp,
    } = await import("./firebase.js");
    const q = query(
      collection(db, "users"),
      where("email", "==", user.email),
      limit(1),
    );
    const querySnapshot = await getDocs(q);

    if (!querySnapshot.empty) {
      const docSnap = querySnapshot.docs[0];
      const data = docSnap.data();

      // Auto-fix misaligned document by cloning it to the correct UID path
      try {
        await setDoc(userRef, {
          ...data,
          userId: user.uid,
          updatedAt: serverTimestamp(),
        });
      } catch (fixErr) {
        console.warn("Auto-fix misaligned UID failed:", fixErr);
      }

      return { id: user.uid, ...data };
    }
  } catch (err) {
    console.warn("Could not load user profile:", err);
  }
  return null;
}

async function loadCompany(companyId) {
  const cid = normalizeClientId(companyId);
  if (!cid) return null;
  const snap = await getDoc(doc(db, "companies", cid));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

function renderModules(company) {
  const cid = normalizeClientId(
    company?.companyId ||
      company?.clientId ||
      company?.subdomain ||
      company?.id ||
      "",
  );

  els.modulesDock.innerHTML = WORKCOSMO_MODULES.map((mod) => {
    const enabled = isModuleEnabled(company, mod.key);
    const live = enabled && mod.status === "live";
    const disabledClass = live ? "" : " disabled";
    const disabledAttr = live ? "" : ' aria-disabled="true"';
    const href = live ? buildModuleUrl(mod.key, cid) : "#";

    return `
      <a class="dock-module${disabledClass}" href="${href}"${disabledAttr} data-launch-module="${mod.key}" data-module="${mod.key}" title="${mod.label}">
        <i class="fas ${mod.icon}"></i>
        <span class="dock-module-label">${mod.label}</span>
      </a>
    `;
  }).join("");

  bindModuleLaunchers(els.modulesDock, cid);

  if (els.modulesGrid) {
    els.modulesGrid.innerHTML = WORKCOSMO_MODULES.map((mod) => {
      const enabled = isModuleEnabled(company, mod.key);
      const live = enabled && mod.status === "live";
      const disabledClass = live ? "" : " app-launch-card--disabled";
      const disabledAttr = live ? "" : ' aria-disabled="true"';
      const href = live ? buildModuleUrl(mod.key, cid) : "#";

      return `
        <a class="app-launch-card${disabledClass}" href="${href}"${disabledAttr} data-launch-module="${mod.key}" data-module="${mod.key}">
          <div class="app-launch-top">
            <div class="app-launch-icon"><i class="fas ${mod.icon}"></i></div>
            <span class="app-launch-badge">${live ? "Launch App" : "Disabled"}</span>
          </div>
          <h4>${mod.productName}</h4>
          <p>${mod.description}</p>
        </a>
      `;
    }).join("");
    bindModuleLaunchers(els.modulesGrid, cid);
  }
}

function renderDashboard(user, profile, company) {
  const companyDisplayName =
    company?.companyName || company?.name || "Workcosmo Workspace";
  const name = displayName(user, profile);
  const status = formatLabel(company?.status || "active");
  const enabledCount = countEnabledModules(company);

  els.greeting.textContent = greetingForHour();
  els.welcomeTitle.textContent = `Welcome back, ${name.split(" ")[0]}`;
  els.companyNameCard.textContent = companyDisplayName;
  els.userEmail.textContent = user.email || profile?.email || "";
  els.status.textContent = status;
  els.statusStat.textContent = status;
  els.modulesCount.textContent = String(enabledCount);

  renderModules(company);

  els.loginView.classList.add("hidden");
  els.dashboardView.classList.remove("hidden");
  document.querySelector(".dashboard-dock")?.classList.remove("hidden");
}

async function handleSignedIn(user) {
  setError("");
  const profile = await loadUserProfile(user);
  if (!profile || profile.status !== "active") {
    setError(
      "Your account is inactive or not provisioned. Contact your administrator.",
    );
    await signOut(auth);
    return;
  }

  const profileCompanyId = normalizeClientId(
    profile.companyId || profile.clientId || profile.subdomain,
  );
  const requested = normalizeClientId(
    sessionStorage.getItem("tenant_client_id") ||
      els.clientId.value ||
      profileCompanyId,
  );
  if (!profileCompanyId || (requested && requested !== profileCompanyId)) {
    sessionStorage.removeItem("tenant_client_id");
    setError("Client ID does not match this login.");
    await signOut(auth);
    return;
  }

  const company = await loadCompany(profileCompanyId);
  if (!company || company.status !== "active") {
    setError("Workspace is inactive or unavailable.");
    await signOut(auth);
    return;
  }

  sessionStorage.setItem("tenant_client_id", profileCompanyId);
  renderDashboard(user, profile, company);

  // Enforce single active session for Space
  const spaceSessionId = crypto.randomUUID();
  sessionStorage.setItem("space_session_id", spaceSessionId);
  try {
    const { setDoc, doc } = await import("./firebase.js");
    await setDoc(doc(db, "users", user.uid), { activeSpaceSessionId: spaceSessionId }, { merge: true });
  } catch (e) {
    console.error("Failed to register Space session ID", e);
  }

  onSnapshot(doc(db, "users", user.uid), (docSnap) => {
    if (
      docSnap.exists() &&
      docSnap.data().activeSpaceSessionId &&
      docSnap.data().activeSpaceSessionId !== spaceSessionId
    ) {
      alert("You have logged into Space from another tab or device. This Space session will now close.");
      signOut(auth);
    }
  });
}

els.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setError("");
  const clientId = normalizeClientId(els.clientId.value);
  const email = els.email.value.trim();
  const password = els.password.value;
  if (!clientId || !email || !password) {
    setError("Enter Client ID, email, and password.");
    return;
  }

  const submit = els.loginForm.querySelector("button[type='submit']");
  const original = submit.textContent;
  submit.disabled = true;
  submit.textContent = "Entering Space...";
  try {
    sessionStorage.setItem("tenant_client_id", clientId);
    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    sessionStorage.removeItem("tenant_client_id");
    setError(error.message || "Sign in failed.");
  } finally {
    submit.disabled = false;
    submit.textContent = original;
  }
});

els.resetBtn.addEventListener("click", async () => {
  const email = els.email.value.trim();
  if (!email) {
    setError("Enter your email first, then request a reset link.");
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    setError("Password reset email sent. Check your inbox.");
  } catch (error) {
    setError(error.message || "Could not send reset email.");
  }
});

els.signOutBtn.addEventListener("click", async () => {
  await signOut(auth);
});

// Pre-fill Client ID from URL query parameters or sessionStorage on load
function prefillClientId() {
  const params = new URLSearchParams(window.location.search);
  const keys = ["companyId", "company", "cid", "clientId", "subdomain"];
  let cid = "";
  for (const key of keys) {
    cid = params.get(key);
    if (cid) break;
  }
  if (!cid) {
    cid = sessionStorage.getItem("tenant_client_id") || "";
  }
  if (cid) {
    const normalized = normalizeClientId(cid);
    if (normalized) {
      els.clientId.value = normalized;
      sessionStorage.setItem("tenant_client_id", normalized);
    }
  }
}

// Call on load
prefillClientId();

onAuthStateChanged(auth, async (user) => {
  if (user && !user.isAnonymous) {
    try {
      await handleSignedIn(user);
    } catch (error) {
      console.error(error);
      setError("Could not load your Space. Try again.");
      await signOut(auth);
    }
  } else {
    els.dashboardView.classList.add("hidden");
    document.querySelector(".dashboard-dock")?.classList.add("hidden");
    els.loginView.classList.remove("hidden");
  }
});

/* ─────────────────────────────────────────────
   Manager / HOD Interview Portal (Email + Passkey)
───────────────────────────────────────────── */

(function initSpaceHodInterviewPortal() {
  const workspaceBtn = document.getElementById("mode-workspace-btn");
  const interviewBtn = document.getElementById("mode-interview-btn");
  const loginForm = document.getElementById("login-form");
  const hodForm = document.getElementById("hod-interview-form");
  const hodError = document.getElementById("hod-error");
  const interviewView = document.getElementById("space-interview-view");
  const dailyContainer = document.getElementById("space-daily-container");
  const feedbackPanel = document.getElementById("space-feedback-panel");
  const feedbackForm = document.getElementById("space-feedback-form");
  const endScoreBtn = document.getElementById("space-end-score-btn");

  if (!workspaceBtn || !interviewBtn || !hodForm) return;

  let spaceDailyFrame = null;
  let activeHodSession = null;
  let feedbackLocked = false;

  function hireApiBase() {
    const host = window.location.hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1"
      ? "http://localhost:8091"
      : "https://hire.workcosmo.in";
  }

  function setMode(mode) {
    const isInterview = mode === "interview";
    loginForm?.classList.toggle("hidden", isInterview);
    hodForm.classList.toggle("hidden", !isInterview);

    workspaceBtn.style.background = isInterview ? "transparent" : "#ffffff";
    workspaceBtn.style.color = isInterview ? "#64748b" : "#0f172a";
    workspaceBtn.style.boxShadow = isInterview ? "none" : "0 1px 3px rgba(0,0,0,0.08)";

    interviewBtn.style.background = isInterview ? "#ffffff" : "transparent";
    interviewBtn.style.color = isInterview ? "#7c3aed" : "#64748b";
    interviewBtn.style.boxShadow = isInterview ? "0 1px 3px rgba(0,0,0,0.08)" : "none";
  }

  workspaceBtn.addEventListener("click", () => setMode("workspace"));
  interviewBtn.addEventListener("click", () => setMode("interview"));

  if (new URLSearchParams(window.location.search).get("mode") === "interview") {
    setMode("interview");
  }

  function updateSpaceOverall() {
    const t = Math.min(10, Math.max(1, Number(document.getElementById("space-score-tech")?.value || 1)));
    const c = Math.min(10, Math.max(1, Number(document.getElementById("space-score-comm")?.value || 1)));
    const p = Math.min(10, Math.max(1, Number(document.getElementById("space-score-prob")?.value || 1)));
    const el = document.getElementById("space-fb-overall");
    if (el) el.textContent = `${Math.round(((t + c + p) / 30) * 100)}%`;
  }

  ["space-score-tech", "space-score-comm", "space-score-prob"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", updateSpaceOverall);
  });

  window.addEventListener("beforeunload", (e) => {
    if (feedbackLocked) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  function openSpaceMandatoryFeedback() {
    if (spaceDailyFrame) {
      try { spaceDailyFrame.destroy(); } catch (_) {}
      spaceDailyFrame = null;
    }
    dailyContainer?.classList.add("hidden");
    endScoreBtn?.classList.add("hidden");
    feedbackLocked = true;
    updateSpaceOverall();
    feedbackPanel?.classList.remove("hidden");
  }

  endScoreBtn?.addEventListener("click", openSpaceMandatoryFeedback);

  hodForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (hodError) hodError.classList.add("hidden");
    const email = document.getElementById("hod-email")?.value.trim();
    const passkey = document.getElementById("hod-passkey")?.value.trim();
    const submitBtn = hodForm.querySelector("button[type='submit']");
    const orig = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = "Unlocking Interview...";

    try {
      const res = await fetch(`${hireApiBase()}/api/interviews/hod-unlock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, passkey }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Invalid email or passkey.");

      activeHodSession = data;
      els.loginView.classList.add("hidden");
      interviewView?.classList.remove("hidden");
      document.getElementById("space-meet-title").textContent = `${data.candidateName} — ${data.round}`;
      document.getElementById("space-meet-meta").textContent = `${data.companyName} • ${data.jobTitle}`;
      document.getElementById("space-fb-meta").textContent = `${data.candidateName} • ${data.jobTitle} (${data.round})`;

      if (data.feedbackSubmitted) {
        feedbackLocked = false;
        dailyContainer?.classList.add("hidden");
        endScoreBtn?.classList.add("hidden");
        feedbackPanel.innerHTML = `
          <div style="text-align:center;padding:24px;">
            <h2 style="color:#059669;">Evaluation Already Submitted</h2>
            <p style="color:#64748b;">Recorded ${data.feedback?.overallScore ?? ""}% (${data.feedback?.decision || "Scored"}). HR can now proceed.</p>
          </div>`;
        feedbackPanel?.classList.remove("hidden");
        return;
      }

      if (!data.meetingLink || !window.DailyIframe) {
        openSpaceMandatoryFeedback();
        return;
      }

      dailyContainer.innerHTML = "";
      dailyContainer.classList.remove("hidden");
      feedbackPanel?.classList.add("hidden");
      endScoreBtn?.classList.remove("hidden");

      spaceDailyFrame = window.DailyIframe.createFrame(dailyContainer, {
        showLeaveButton: true,
        showFullscreenButton: true,
        iframeStyle: { width: "100%", height: "100%", minHeight: "75vh", border: "0" },
      });

      spaceDailyFrame.on("left-meeting", openSpaceMandatoryFeedback);
      await spaceDailyFrame.join({
        url: data.meetingLink,
        userName: data.interviewer || email,
      });
    } catch (err) {
      if (hodError) {
        hodError.textContent = err.message;
        hodError.classList.remove("hidden");
      }
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = orig;
    }
  });

  feedbackForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeHodSession) return;
    const fbError = document.getElementById("space-fb-error");
    const btn = document.getElementById("space-fb-submit");
    if (fbError) fbError.classList.add("hidden");
    btn.disabled = true;
    btn.textContent = "Submitting Scorecard...";

    try {
      const fd = new FormData(feedbackForm);
      const res = await fetch(`${hireApiBase()}/api/interviews/submit-feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          interviewId: activeHodSession.interviewId,
          token: activeHodSession.feedbackToken,
          technical: Number(fd.get("technical")),
          communication: Number(fd.get("communication")),
          problemSolving: Number(fd.get("problemSolving")),
          decision: String(fd.get("decision") || ""),
          notes: String(fd.get("notes") || "").trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to submit scorecard.");

      feedbackLocked = false;
      feedbackPanel.innerHTML = `
        <div style="text-align:center;padding:24px;">
          <h2 style="color:#059669;">Scorecard Submitted</h2>
          <p style="color:#64748b;">Recorded ${data.feedback?.overallScore ?? ""}% (${data.feedback?.decision || ""}). HR can now proceed with this candidate.</p>
        </div>`;
    } catch (err) {
      if (fbError) {
        fbError.textContent = err.message;
        fbError.classList.remove("hidden");
      }
      btn.disabled = false;
      btn.textContent = "Submit Scorecard & Unlock HR";
    }
  });
})();
