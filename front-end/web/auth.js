const authOriginMeta = document.querySelector('meta[name="auth-api-origin"]');
const configuredOrigin = authOriginMeta?.content.trim().replace(/\/+$/, "") || "";
const localHostname = ["localhost", "127.0.0.1"].includes(window.location.hostname);
const authOrigin = localHostname? `http://${window.location.hostname}:5001`: configuredOrigin;
const authApi = authOrigin ? `${authOrigin}/api/auth` : "";
const authForms = [...document.querySelectorAll("[data-auth-form]")];
const authPanels = [...document.querySelectorAll("[data-authenticated-panel]")];
const authTabs = [...document.querySelectorAll(".account-tabs")];
const configWarnings = [...document.querySelectorAll("[data-auth-config-error]")];

function showAuthMessage(target, message, isError = true) {
  if (!target) return;
  target.textContent = message;
  target.classList.toggle("is-error", isError);
  target.classList.toggle("is-success", !isError);
}


function setAuthenticatedUser(user) {
  authForms.forEach((form) => {
    form.hidden = Boolean(user);
  });

  authTabs.forEach((tabs) => {
    tabs.hidden = Boolean(user);
  });

  authPanels.forEach((panel) => {
    panel.hidden = !user;

    const name = panel.querySelector("[data-auth-user-name]");
    const email = panel.querySelector("[data-auth-user-email]");

    if (name) name.textContent = user?.name || "";
    if (email) email.textContent = user?.email || "";
  });

  // Update both desktop and mobile navigation
  const signInButtons = document.querySelectorAll(
    ".site-header .account-trigger"
  );

  signInButtons.forEach((button) => {
    if (user) {
      button.removeAttribute("data-i18n");
      button.textContent = user.name;
    } else {
      button.setAttribute("data-i18n", "nav.signin");
      button.textContent =
        document.documentElement.lang === "th"
          ? "เข้าสู่ระบบ"
          : "Sign in";
    }
  });
}

function activeFormAfterLogout() {
  authForms.forEach((form) => {
    const modal = form.closest("#account-modal");
    const activeTab = modal?.querySelector("[data-account-tab].active")?.dataset.accountTab;
    const activeForm = activeTab === "signup" ? "signup" : "login";
    form.hidden = modal ? form.dataset.authForm !== activeForm : false;
  });
}

async function requestJson(path, options = {}) {
  if (!authApi) {
    throw new Error("Sign-in is not configured for this website yet. Set AUTH_API_ORIGIN when building the site.");
  }

  let response;
  try {
    response = await fetch(`${authApi}${path}`, {
      ...options,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...options.headers
      }
    });
  } catch {
    throw new Error("Cannot reach the account service. Check that the backend is running and configured.");
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The account service returned an invalid response.");
  }
  if (!response.ok) throw new Error(result.error || "The account request could not be completed.");
  return result;
}

function setBusy(form, busy) {
  const submit = form.querySelector('button[type="submit"]');
  if (!submit) return;
  if (busy) {
    submit.dataset.originalText = submit.textContent;
    submit.textContent = "Please wait…";
  } else {
    submit.textContent = submit.dataset.originalText || submit.textContent;
    delete submit.dataset.originalText;
  }
  submit.disabled = busy;
}

function showServiceWarning(message) {
  configWarnings.forEach((warning) => {
    warning.hidden = !message;
    warning.textContent = message || "";
  });
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const status = form.querySelector("[data-auth-status]");
  const formData = new FormData(form);
  const action = form.dataset.authForm;
  const isSignup = action === "signup";
  const password = String(formData.get("password") || "");

  if (isSignup && password !== String(formData.get("confirmPassword") || "")) {
    showAuthMessage(status, "The passwords do not match.");
    form.querySelector('[name="confirmPassword"]')?.focus();
    return;
  }

  showAuthMessage(status, "");
  setBusy(form, true);
  try {
    const result = await requestJson(isSignup ? "/signup" : "/login", {
      method: "POST",
      body: JSON.stringify({
        name: String(formData.get("name") || "").trim(),
        email: String(formData.get("email") || "").trim(),
        password
      })
    });

    setAuthenticatedUser(result.user);
    form.reset();
    showAuthMessage(status, isSignup ? "Your account is ready." : "You are signed in.", false);

    if (form.closest("#account-modal")) {
      form.closest("#account-modal").querySelector("[data-close-account]")?.click();
      const toast = document.querySelector("#toast");
      if (toast) {
        toast.textContent = isSignup ? "Your account is ready." : "You are signed in.";
        toast.classList.add("show");
        window.setTimeout(() => toast.classList.remove("show"), 3800);
      }
    } else {
      window.location.assign("index.html");
    }
  } catch (error) {
    showAuthMessage(status, error instanceof Error ? error.message : "The account request could not be completed.");
  } finally {
    setBusy(form, false);
  }
}

async function handleLogout(event) {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await requestJson("/logout", { method: "POST", body: "{}" });
    setAuthenticatedUser(null);
    activeFormAfterLogout();
    const status = authForms.find((form) => !form.hidden)?.querySelector("[data-auth-status]");
    showAuthMessage(status, "You have been signed out.", false);
  } catch (error) {
    const status = button.closest("[data-authenticated-panel]")?.querySelector("[data-auth-status]");
    showAuthMessage(status, error instanceof Error ? error.message : "Could not sign out.");
  } finally {
    button.disabled = false;
  }
}

authForms.forEach((form) => form.addEventListener("submit", handleAuthSubmit));
document.querySelectorAll("[data-auth-logout]").forEach((button) => button.addEventListener("click", handleLogout));
document.querySelectorAll("[data-toggle-password]").forEach((button) => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.togglePassword);
    if (!input) return;
    const showPassword = input.type === "password";
    input.type = showPassword ? "text" : "password";
    button.textContent = showPassword ? "Hide" : "Show";
    button.setAttribute("aria-label", `${showPassword ? "Hide" : "Show"} password`);
  });
});

if (!authApi) {
  showServiceWarning("Account access is not configured on this website yet. Configure AUTH_API_ORIGIN and deploy the backend before using sign-in.");
} else {
  requestJson("/me", { method: "GET", headers: {} })
    .then(({ user }) => setAuthenticatedUser(user))
    .catch((error) => {
      if (error.message.includes("Cannot reach the account service")) showServiceWarning(error.message);
    });
}