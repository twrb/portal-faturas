function initApp() {
  "use strict";

  const globalAlert = document.getElementById("global-alert");
  const authSection = document.getElementById("auth-section");
  const dashboardSection = document.getElementById("dashboard-section");
  const topbarUser = document.getElementById("topbar-user");
  const userEmailLabel = document.getElementById("user-email-label");
  const authFeedback = document.getElementById("auth-feedback");

  function showGlobalError(message) {
    globalAlert.textContent = message;
    globalAlert.classList.remove("hidden");
  }

  function validateRuntimeDependencies() {
    const cfg = window.APP_CONFIG;
    if (!cfg || typeof cfg !== "object") {
      throw new Error("Configuração ausente: 'config.js' não definiu window.APP_CONFIG.");
    }
    const missing = ["region", "userPoolId", "userPoolClientId"].filter(
      (key) => !cfg[key] || String(cfg[key]).trim() === ""
    );
    if (missing.length > 0) {
      throw new Error(
        `Configuração do Cognito incompleta em config.js (${missing.join(", ")}). Execute o deploy ou preencha com os outputs do Terraform.`
      );
    }
    if (!window.AmazonCognitoIdentity || !window.AmazonCognitoIdentity.CognitoUserPool) {
      throw new Error(
        "Dependência 'amazon-cognito-identity-js' não foi carregada. Verifique a conectividade ou bloqueio de CDN."
      );
    }
    return cfg;
  }

  let appConfig = null;
  let userPool = null;
  let pendingChallengeUser = null;
  let pendingForgotUser = null;
  const sessionHistory = [];

  function initDatadogRum(cfg) {
    if (!window.DD_RUM || typeof window.DD_RUM.init !== "function") return;
    const appId = String(cfg.rumApplicationId || "").trim();
    const clientToken = String(cfg.rumClientToken || "").trim();
    if (!appId || !clientToken) return;

    window.DD_RUM.init({
      applicationId: appId,
      clientToken,
      site: String(cfg.rumSite || "datadoghq.com").trim(),
      service: "portal-faturas-frontend",
      env: String(cfg.env || "prod").trim(),
      sessionSampleRate: 100,
      sessionReplaySampleRate: 0,
      trackUserInteractions: true,
      trackResources: true,
      trackLongTasks: true,
      defaultPrivacyLevel: "mask-user-input",
      allowedTracingUrls: [window.location.origin, /\/api\//],
    });
  }

  try {
    appConfig = validateRuntimeDependencies();
    userPool = new window.AmazonCognitoIdentity.CognitoUserPool({
      UserPoolId: appConfig.userPoolId.trim(),
      ClientId: appConfig.userPoolClientId.trim(),
    });
    initDatadogRum(appConfig);
  } catch (err) {
    showGlobalError(err.message);
    authSection.classList.add("hidden");
    return;
  }

  // Helpers de UI
  const FEEDBACK_CLASSES = {
    error: "mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-900",
    success: "mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-900",
    warn: "mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-900",
  };

  function clearAuthFeedback() {
    authFeedback.className = "hidden";
    authFeedback.replaceChildren();
  }

  function renderAuthFeedback({ message, hint = "", trail = null, actions = [], type = "error" }) {
    if (!message) {
      clearAuthFeedback();
      return;
    }

    authFeedback.className = FEEDBACK_CLASSES[type] || FEEDBACK_CLASSES.error;
    authFeedback.replaceChildren();

    const titleEl = document.createElement("div");
    titleEl.className = "font-semibold";
    titleEl.textContent = message;
    authFeedback.appendChild(titleEl);

    if (hint) {
      const hintEl = document.createElement("p");
      hintEl.className = "mt-1 text-xs opacity-90";
      hintEl.textContent = hint;
      authFeedback.appendChild(hintEl);
    }

    if (actions.length > 0) {
      const actionsRow = document.createElement("div");
      actionsRow.className = "mt-2.5 flex flex-wrap gap-2";
      actions.forEach(({ label, onClick }) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className =
          "rounded-lg border border-current/25 bg-white/80 px-2.5 py-1 text-xs font-semibold transition hover:bg-white";
        btn.textContent = label;
        btn.addEventListener("click", onClick);
        actionsRow.appendChild(btn);
      });
      authFeedback.appendChild(actionsRow);
    }

    if (trail) {
      const details = document.createElement("details");
      details.className = "mt-2.5 rounded-lg border border-black/10 bg-white/60 px-2.5 py-1.5 text-xs";

      const summary = document.createElement("summary");
      summary.className = "cursor-pointer select-none font-semibold opacity-80 hover:opacity-100";
      summary.textContent = "Ver detalhes técnicos do erro (trail)";
      details.appendChild(summary);

      const pre = document.createElement("pre");
      pre.className = "mt-2 overflow-x-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed opacity-90";
      pre.textContent = JSON.stringify(trail, null, 2);
      details.appendChild(pre);

      authFeedback.appendChild(details);
    }
  }

  function setButtonLoading(btn, isLoading, loadingText, defaultText) {
    if (!btn) return;
    btn.disabled = isLoading;
    btn.textContent = isLoading ? loadingText : defaultText;
  }

  function showAuthPanel(panelName) {
    clearAuthFeedback();
    document.querySelectorAll("[data-auth-panel]").forEach((el) => {
      el.classList.toggle("hidden", el.dataset.authPanel !== panelName);
    });
    document.querySelectorAll("[data-auth-tab]").forEach((btn) => {
      const active = btn.dataset.authTab === panelName;
      btn.className = active
        ? "rounded-lg bg-white px-3 py-2 text-xs font-bold text-itau-blue shadow-sm transition sm:text-sm"
        : "rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 transition hover:text-slate-900 sm:text-sm";
    });
  }

  function formatBRL(value) {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(Number.isFinite(value) ? value : 0);
  }

  function buildCognitoTrail(operation, err, extra = {}) {
    return {
      operacao: operation,
      codigo: (err && (err.code || err.name)) || "UnknownError",
      mensagemAws: (err && err.message) || String(err || ""),
      httpStatus: err && (err.statusCode || (err.$metadata && err.$metadata.httpStatusCode)) || null,
      regiao: appConfig.region,
      userPoolId: appConfig.userPoolId,
      clientId: appConfig.userPoolClientId,
      horario: new Date().toISOString(),
      ...extra,
    };
  }

  function describeCognitoError(operation, err, email = "") {
    const code = (err && (err.code || err.name)) || "UnknownError";
    const trail = buildCognitoTrail(operation, err, email ? { email } : {});

    const catalog = {
      UserNotFoundException: {
        message: "Usuário não encontrado no Cognito.",
        hint: "Verifique o e-mail digitado ou crie uma nova conta na aba 'Criar conta'.",
      },
      NotAuthorizedException: {
        message: "E-mail ou senha inválidos (ou conta inexistente).",
        hint: "Como o User Pool está com proteção contra enumeração de usuários, o Cognito retorna este erro tanto para senha incorreta quanto para conta não cadastrada.",
      },
      UserNotConfirmedException: {
        message: "Conta ainda não confirmada.",
        hint: "Informe o código de verificação enviado para o seu e-mail na aba 'Confirmar'.",
      },
      UsernameExistsException: {
        message: "Já existe uma conta cadastrada com este e-mail.",
        hint: "Você pode fazer login na aba 'Entrar' ou, se o cadastro ainda não foi confirmado, ir para 'Confirmar' e reenviar o código.",
      },
      CodeMismatchException: {
        message: "Código de verificação inválido.",
        hint: "Confira os 6 dígitos do último e-mail recebido ou solicite um novo código.",
      },
      ExpiredCodeException: {
        message: "Código de verificação expirado.",
        hint: "Clique em 'Reenviar código' para receber um novo código válido.",
      },
      InvalidPasswordException: {
        message: "A senha não atende à política de segurança do Cognito.",
        hint: "Use no mínimo 12 caracteres, incluindo letra maiúscula, minúscula, número e caractere especial.",
      },
      InvalidParameterException: {
        message: "Parâmetro inválido enviado ao Cognito.",
        hint: "Verifique se o e-mail está em formato válido e se todos os campos obrigatórios foram preenchidos.",
      },
      ResourceNotFoundException: {
        message: "User Pool ou App Client não encontrado na AWS.",
        hint: "Verifique se config.js possui o userPoolId, userPoolClientId e region corretos do ambiente.",
      },
      LimitExceededException: {
        message: "Limite de tentativas excedido no Cognito.",
        hint: "Aguarde alguns minutos antes de tentar novamente.",
      },
      TooManyRequestsException: {
        message: "Muitas requisições em sequência para o Cognito.",
        hint: "Aguarde alguns segundos e tente novamente.",
      },
      NetworkError: {
        message: "Falha de rede ao conectar ao Amazon Cognito.",
        hint: "Verifique sua conexão com a internet ou bloqueios de firewall/extensões para cognito-idp.",
      },
    };

    const entry = catalog[code] || {
      message: `Falha na operação '${operation}' (${code}).`,
      hint: (err && err.message) || "Consulte os detalhes técnicos abaixo para diagnóstico.",
    };

    return {
      ...entry,
      code,
      trail,
    };
  }

  function getCognitoUser(email) {
    return new window.AmazonCognitoIdentity.CognitoUser({
      Username: email.trim().toLowerCase(),
      Pool: userPool,
    });
  }

  function getValidSession() {
    return new Promise((resolve, reject) => {
      const currentUser = userPool.getCurrentUser();
      if (!currentUser) {
        reject(new Error("Sessão não encontrada. Faça login novamente."));
        return;
      }
      currentUser.getSession((err, session) => {
        if (err || !session || !session.isValid()) {
          reject(err || new Error("Sessão expirada. Faça login novamente."));
          return;
        }
        resolve({ user: currentUser, session });
      });
    });
  }

  function enterDashboard(session) {
    const payload = session.getIdToken().decodePayload();
    userEmailLabel.textContent = payload.email || payload["cognito:username"] || "Usuário autenticado";
    const sub = payload.sub || "";
    ["cliente-id", "consulta-cliente-id"].forEach((id) => {
      const input = document.getElementById(id);
      if (input && sub) {
        input.value = sub;
        input.readOnly = true;
        input.classList.add("bg-slate-100", "text-slate-600", "cursor-not-allowed");
      }
    });
    authSection.classList.add("hidden");
    dashboardSection.classList.remove("hidden");
    topbarUser.classList.remove("hidden");
    if (window.DD_RUM && typeof window.DD_RUM.setUser === "function" && sub) {
      window.DD_RUM.setUser({ id: sub });
    }
  }

  function exitDashboard() {
    if (window.DD_RUM && typeof window.DD_RUM.clearUser === "function") {
      window.DD_RUM.clearUser();
    }
    dashboardSection.classList.add("hidden");
    topbarUser.classList.add("hidden");
    authSection.classList.remove("hidden");
    showAuthPanel("login");
  }

  // Tabs de autenticação
  document.querySelectorAll("[data-auth-tab]").forEach((btn) => {
    btn.addEventListener("click", () => showAuthPanel(btn.dataset.authTab));
  });

  document.getElementById("go-forgot-btn").addEventListener("click", () => showAuthPanel("forgot"));
  document.getElementById("back-login-btn").addEventListener("click", () => showAuthPanel("login"));
  document.getElementById("back-login-reset-btn").addEventListener("click", () => showAuthPanel("login"));
  document.getElementById("back-login-totp-btn").addEventListener("click", () => {
    pendingChallengeUser = null;
    showAuthPanel("login");
  });

  function startMfaSetupFlow(cognitoUser, email) {
    pendingChallengeUser = cognitoUser;
    cognitoUser.associateSoftwareToken({
      associateSecretCode(secretCode) {
        const secretEl = document.getElementById("mfa-secret-code");
        const qrContainer = document.getElementById("mfa-qr-container");
        secretEl.textContent = secretCode;
        const label = encodeURIComponent(`Portal Faturas:${email || "usuario"}`);
        const otpauth = `otpauth://totp/${label}?secret=${secretCode}&issuer=${encodeURIComponent("Portal Faturas")}`;
        if (window.qrcode && qrContainer) {
          const qr = window.qrcode(0, "M");
          qr.addData(otpauth);
          qr.make();
          qrContainer.innerHTML = qr.createSvgTag({ scalable: true });
          const svgEl = qrContainer.querySelector("svg");
          if (svgEl) {
            svgEl.setAttribute("width", "180");
            svgEl.setAttribute("height", "180");
          }
        }
        document.getElementById("mfa-setup-code").value = "";
        showAuthPanel("mfa-setup");
      },
      onFailure(err) {
        const info = describeCognitoError("Cognito:AssociateSoftwareToken", err, email);
        renderAuthFeedback({ ...info, type: "error" });
      },
    });
  }

  function buildAuthCallbacks(cognitoUser, submitBtn, loadingText, idleText, email) {
    return {
      onSuccess(session) {
        setButtonLoading(submitBtn, false, loadingText, idleText);
        pendingChallengeUser = null;
        enterDashboard(session);
      },
      onFailure(err) {
        setButtonLoading(submitBtn, false, loadingText, idleText);
        const info = describeCognitoError("Cognito:InitiateAuth (SRP)", err, email);
        renderAuthFeedback({ ...info, type: "error" });
      },
      newPasswordRequired() {
        setButtonLoading(submitBtn, false, loadingText, idleText);
        pendingChallengeUser = cognitoUser;
        showAuthPanel("new-password");
      },
      mfaSetup() {
        setButtonLoading(submitBtn, false, loadingText, idleText);
        startMfaSetupFlow(cognitoUser, email);
      },
      totpRequired() {
        setButtonLoading(submitBtn, false, loadingText, idleText);
        pendingChallengeUser = cognitoUser;
        document.getElementById("totp-code-input").value = "";
        showAuthPanel("totp");
      },
    };
  }

  // Login SRP
  document.getElementById("login-form").addEventListener("submit", (e) => {
    e.preventDefault();
    clearAuthFeedback();
    const email = document.getElementById("login-email").value.trim().toLowerCase();
    const password = document.getElementById("login-password").value;
    const submitBtn = document.getElementById("login-submit");

    setButtonLoading(submitBtn, true, "Autenticando...", "Entrar no portal");

    const authDetails = new window.AmazonCognitoIdentity.AuthenticationDetails({
      Username: email,
      Password: password,
    });
    const cognitoUser = getCognitoUser(email);
    cognitoUser.authenticateUser(
      authDetails,
      buildAuthCallbacks(cognitoUser, submitBtn, "Autenticando...", "Entrar no portal", email)
    );
  });

  // Nova senha obrigatória (primeiro acesso com senha temporária)
  document.getElementById("new-password-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!pendingChallengeUser) {
      showAuthPanel("login");
      return;
    }
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const newPassword = document.getElementById("new-password-input").value;
    setButtonLoading(submitBtn, true, "Salvando...", "Salvar nova senha e entrar");

    const user = pendingChallengeUser;
    const email = document.getElementById("login-email").value.trim().toLowerCase();
    user.completeNewPasswordChallenge(
      newPassword,
      {},
      buildAuthCallbacks(user, submitBtn, "Salvando...", "Salvar nova senha e entrar", email)
    );
  });

  // Confirmar configuração de MFA (TOTP)
  document.getElementById("mfa-setup-form").addEventListener("submit", (e) => {
    e.preventDefault();
    clearAuthFeedback();
    if (!pendingChallengeUser) {
      showAuthPanel("login");
      return;
    }
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const code = document.getElementById("mfa-setup-code").value.trim();
    setButtonLoading(submitBtn, true, "Validando MFA...", "Confirmar MFA e entrar");

    pendingChallengeUser.verifySoftwareToken(code, "Portal Faturas", {
      onSuccess(session) {
        setButtonLoading(submitBtn, false, "Validando MFA...", "Confirmar MFA e entrar");
        pendingChallengeUser = null;
        if (session && typeof session.getIdToken === "function") {
          enterDashboard(session);
        } else {
          showAuthPanel("login");
          renderAuthFeedback({
            message: "MFA configurado com sucesso!",
            hint: "Faça login novamente e informe o código do seu aplicativo autenticador.",
            type: "success",
          });
        }
      },
      onFailure(err) {
        setButtonLoading(submitBtn, false, "Validando MFA...", "Confirmar MFA e entrar");
        const info = describeCognitoError("Cognito:VerifySoftwareToken", err);
        renderAuthFeedback({ ...info, type: "error" });
      },
    });
  });

  // Validar código TOTP no login
  document.getElementById("totp-form").addEventListener("submit", (e) => {
    e.preventDefault();
    clearAuthFeedback();
    if (!pendingChallengeUser) {
      showAuthPanel("login");
      return;
    }
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const code = document.getElementById("totp-code-input").value.trim();
    setButtonLoading(submitBtn, true, "Validando...", "Validar código e entrar");

    pendingChallengeUser.sendMFACode(
      code,
      {
        onSuccess(session) {
          setButtonLoading(submitBtn, false, "Validando...", "Validar código e entrar");
          pendingChallengeUser = null;
          enterDashboard(session);
        },
        onFailure(err) {
          setButtonLoading(submitBtn, false, "Validando...", "Validar código e entrar");
          const info = describeCognitoError("Cognito:RespondToAuthChallenge (SOFTWARE_TOKEN_MFA)", err);
          renderAuthFeedback({ ...info, type: "error" });
        },
      },
      "SOFTWARE_TOKEN_MFA"
    );
  });

  // Esqueci a senha
  document.getElementById("forgot-form").addEventListener("submit", (e) => {
    e.preventDefault();
    clearAuthFeedback();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const email = document.getElementById("forgot-email").value.trim().toLowerCase();
    const cognitoUser = getCognitoUser(email);

    setButtonLoading(submitBtn, true, "Enviando...", "Enviar código de recuperação");

    cognitoUser.forgotPassword({
      onSuccess() {
        setButtonLoading(submitBtn, false, "Enviando...", "Enviar código de recuperação");
        pendingForgotUser = cognitoUser;
        showAuthPanel("reset");
        renderAuthFeedback({
          message: "Solicitação de recuperação enviada.",
          hint: `Se o e-mail ${email} estiver cadastrado e verificado, o código chegará em instantes.`,
          type: "success",
        });
      },
      onFailure(err) {
        setButtonLoading(submitBtn, false, "Enviando...", "Enviar código de recuperação");
        const info = describeCognitoError("Cognito:ForgotPassword", err, email);
        renderAuthFeedback({ ...info, type: "error" });
      },
    });
  });

  // Confirmar redefinição de senha
  document.getElementById("reset-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!pendingForgotUser) {
      showAuthPanel("forgot");
      return;
    }
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const code = document.getElementById("reset-code").value.trim();
    const newPassword = document.getElementById("reset-password").value;

    setButtonLoading(submitBtn, true, "Redefinindo...", "Redefinir senha");

    pendingForgotUser.confirmPassword(code, newPassword, {
      onSuccess() {
        setButtonLoading(submitBtn, false, "Redefinindo...", "Redefinir senha");
        pendingForgotUser = null;
        showAuthPanel("login");
        renderAuthFeedback({
          message: "Senha redefinida com sucesso!",
          hint: "Faça login com sua nova senha.",
          type: "success",
        });
      },
      onFailure(err) {
        setButtonLoading(submitBtn, false, "Redefinindo...", "Redefinir senha");
        const info = describeCognitoError("Cognito:ConfirmForgotPassword", err);
        renderAuthFeedback({ ...info, type: "error" });
      },
    });
  });

  // Logout
  document.getElementById("logout-btn").addEventListener("click", () => {
    const currentUser = userPool.getCurrentUser();
    if (currentUser) {
      currentUser.signOut();
    }
    exitDashboard();
  });

  // Gerenciamento de lançamentos da fatura
  const itemsList = document.getElementById("items-list");
  const summaryTotal = document.getElementById("summary-total");
  const summaryCount = document.getElementById("summary-count");
  const summaryCardDue = document.getElementById("summary-card-due");

  function updateSummary() {
    const rows = Array.from(itemsList.querySelectorAll(".item-row"));
    let total = 0;
    rows.forEach((row) => {
      const val = Number.parseFloat(row.querySelector('[data-field="valor"]').value);
      if (Number.isFinite(val)) total += val;
    });
    summaryTotal.textContent = formatBRL(total);
    summaryCount.textContent = `${rows.length} ${rows.length === 1 ? "item" : "itens"}`;

    const card = document.getElementById("cartao-final").value.trim();
    const due = document.getElementById("vencimento").value;
    summaryCardDue.textContent = card || due ? `•••• ${card || "----"} | ${due || "----"}` : "—";
  }

  function addItemRow(item = null) {
    const entry = item || { data: "", descricao: "", valor: "" };
    const row = document.createElement("div");
    row.className = "item-row grid grid-cols-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-[140px_1fr_115px_auto]";
    row.innerHTML = `
      <input type="date" data-field="data" value="${entry.data || ""}" required aria-label="Data do lançamento" class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm focus:border-itau-orange focus:outline-none" />
      <input type="text" data-field="descricao" value="${entry.descricao || ""}" placeholder="Descrição do estabelecimento" required aria-label="Descrição" class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm focus:border-itau-orange focus:outline-none" />
      <input type="number" step="0.01" min="0.01" data-field="valor" value="${entry.valor !== "" ? entry.valor : ""}" placeholder="0,00" required aria-label="Valor" class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm focus:border-itau-orange focus:outline-none" />
      <button type="button" class="remove-item-btn rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700" title="Remover lançamento">✕</button>
    `;

    row.querySelector(".remove-item-btn").addEventListener("click", () => {
      if (itemsList.querySelectorAll(".item-row").length <= 1) return;
      row.remove();
      updateSummary();
    });

    row.querySelectorAll("input").forEach((inp) => inp.addEventListener("input", updateSummary));
    itemsList.appendChild(row);
    updateSummary();
  }

  function generateFaturaId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `fat-${hex}`;
  }

  const faturaIdInput = document.getElementById("fatura-id");
  if (faturaIdInput && !faturaIdInput.value.trim()) {
    faturaIdInput.value = generateFaturaId();
  }

  document.getElementById("add-item-btn").addEventListener("click", () => addItemRow());
  document.getElementById("cartao-final").addEventListener("input", updateSummary);
  document.getElementById("vencimento").addEventListener("input", updateSummary);

  // Preencher dados de exemplo alinhados com sample_payload.json
  document.getElementById("fill-sample-btn").addEventListener("click", () => {
    const clienteIdInput = document.getElementById("cliente-id");
    if (!clienteIdInput.readOnly) {
      clienteIdInput.value = "cli-98451";
    }
    document.getElementById("titular").value = "MARIA CLARA OLIVEIRA";
    document.getElementById("cartao-final").value = "4829";
    document.getElementById("referencia").value = "12/2026";
    document.getElementById("vencimento").value = "2026-12-20";
    document.getElementById("fatura-id").value = generateFaturaId();

    itemsList.innerHTML = "";
    const sampleItems = [
      { data: "2026-12-01", descricao: "SUPERMERCADO CENTRAL SAO PAULO", valor: 428.75 },
      { data: "2026-12-03", descricao: "ASSINATURA STREAMING PLUS", valor: 49.9 },
      { data: "2026-12-05", descricao: "POSTO COMBUSTIVEL AV BRASIL", valor: 215.0 },
    ];
    sampleItems.forEach(addItemRow);
  });

  function renderHistory() {
    const list = document.getElementById("history-list");
    if (sessionHistory.length === 0) {
      list.innerHTML = `<li class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-500">Nenhuma fatura enviada ainda.</li>`;
      return;
    }
    list.innerHTML = sessionHistory
      .slice(0, 5)
      .map(
        (entry) => `
        <li class="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
          <div>
            <strong class="font-semibold text-slate-800">${entry.clienteId}</strong> · •••• ${entry.cartaoFinal}
            <div class="text-[11px] text-slate-500">${entry.timestamp}</div>
          </div>
          <div class="text-right">
            <strong class="font-semibold text-slate-900">${formatBRL(entry.total)}</strong>
            <div class="mt-1 inline-block rounded-full border px-2 py-0.5 text-[11px] font-bold ${
              entry.ok
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-red-200 bg-red-50 text-red-700"
            }">HTTP ${entry.status}</div>
          </div>
        </li>`
      )
      .join("");
  }

  // Envio da fatura usando sessão Cognito (sem Bearer token manual)
  document.getElementById("fatura-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById("submit-fatura-btn");
    const resultado = document.getElementById("resultado");
    const badge = document.getElementById("response-status-badge");

    setButtonLoading(submitBtn, true, "Enviando...", "Solicitar Emissão de Fatura");

    try {
      const { session } = await getValidSession();
      const accessToken = session.getAccessToken().getJwtToken();

      const itens = Array.from(itemsList.querySelectorAll(".item-row")).map((row) => ({
        data: row.querySelector('[data-field="data"]').value,
        descricao: row.querySelector('[data-field="descricao"]').value.trim(),
        valor: Number(row.querySelector('[data-field="valor"]').value),
      }));

      let faturaId = document.getElementById("fatura-id").value.trim();
      if (!faturaId) {
        faturaId = generateFaturaId();
        document.getElementById("fatura-id").value = faturaId;
      }

      const payload = {
        fatura_id: faturaId,
        cliente_id: document.getElementById("cliente-id").value.trim(),
        titular: document.getElementById("titular").value.trim(),
        cartao_final: document.getElementById("cartao-final").value.trim(),
        referencia: document.getElementById("referencia").value.trim(),
        vencimento: document.getElementById("vencimento").value,
        itens,
      };

      const resp = await fetch("/api/faturas", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: accessToken,
        },
        body: JSON.stringify(payload),
      });

      const rawText = await resp.text();
      let parsedBody = rawText;
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        // Mantém texto bruto quando a resposta não for JSON
      }

      badge.textContent = `HTTP ${resp.status}`;
      badge.className = resp.ok
        ? "rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700"
        : "rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-bold text-red-700";

      const trailOutput = {
        operacao: "API:POST /api/faturas",
        httpStatus: resp.status,
        statusText: resp.statusText,
        requestId: resp.headers.get("x-amzn-requestid") || resp.headers.get("x-amz-apigw-id") || null,
        horario: new Date().toISOString(),
        resposta: parsedBody || "(sem corpo)",
      };
      resultado.textContent = JSON.stringify(trailOutput, null, 2);

      const total = itens.reduce((acc, item) => acc + item.valor, 0);
      sessionHistory.unshift({
        clienteId: payload.cliente_id,
        cartaoFinal: payload.cartao_final,
        total,
        status: resp.status,
        ok: resp.ok,
        timestamp: new Date().toLocaleTimeString("pt-BR"),
      });
      renderHistory();
      if (resp.ok) {
        document.getElementById("fatura-id").value = generateFaturaId();
      }
    } catch (err) {
      badge.textContent = "Erro";
      badge.className = "rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-bold text-red-700";
      resultado.textContent = JSON.stringify(
        buildCognitoTrail("API:POST /api/faturas", err),
        null,
        2
      );
      if (err.message && err.message.includes("Faça login")) {
        exitDashboard();
        renderAuthFeedback({
          message: err.message,
          hint: "Sua sessão local não está mais ativa. Entre novamente.",
          type: "warn",
        });
      }
    } finally {
      setButtonLoading(submitBtn, false, "Enviando...", "Solicitar Emissão de Fatura");
    }
  });

  // Abas do painel autenticado
  function showDashboardTab(tabName) {
    document.querySelectorAll("[data-dash-panel]").forEach((el) => {
      el.classList.toggle("hidden", el.dataset.dashPanel !== tabName);
    });
    document.querySelectorAll("[data-dash-tab]").forEach((btn) => {
      const active = btn.dataset.dashTab === tabName;
      btn.className = active
        ? "rounded-lg bg-itau-navyDeep px-4 py-2 text-sm font-bold text-white shadow-sm transition"
        : "rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 transition hover:text-slate-900";
    });
  }

  document.querySelectorAll("[data-dash-tab]").forEach((btn) => {
    btn.addEventListener("click", () => showDashboardTab(btn.dataset.dashTab));
  });

  // Consulta de faturas por cliente (GET /api/faturas?cliente_id=...)
  const consultaFeedback = document.getElementById("consulta-feedback");
  const consultaResultsWrapper = document.getElementById("consulta-results-wrapper");
  const consultaList = document.getElementById("consulta-list");

  function renderConsultaFeedback({ message, hint = "", trail = null, type = "error" }) {
    if (!message) {
      consultaFeedback.className = "hidden";
      consultaFeedback.replaceChildren();
      return;
    }
    const styles = {
      error: "mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900",
      warn: "mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900",
      info: "mt-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900",
    };
    consultaFeedback.className = styles[type] || styles.error;
    consultaFeedback.replaceChildren();

    const titleEl = document.createElement("div");
    titleEl.className = "font-semibold";
    titleEl.textContent = message;
    consultaFeedback.appendChild(titleEl);

    if (hint) {
      const hintEl = document.createElement("p");
      hintEl.className = "mt-1 text-xs opacity-90";
      hintEl.textContent = hint;
      consultaFeedback.appendChild(hintEl);
    }

    if (trail) {
      const details = document.createElement("details");
      details.className = "mt-2.5 rounded-lg border border-black/10 bg-white/60 px-2.5 py-1.5 text-xs";
      const summary = document.createElement("summary");
      summary.className = "cursor-pointer select-none font-semibold opacity-80 hover:opacity-100";
      summary.textContent = "Ver detalhes técnicos do erro (trail)";
      details.appendChild(summary);
      const pre = document.createElement("pre");
      pre.className = "mt-2 overflow-x-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed";
      pre.textContent = JSON.stringify(trail, null, 2);
      details.appendChild(pre);
      consultaFeedback.appendChild(details);
    }
  }

  function downloadPdfBase64(base64Data, filename) {
    const byteChars = atob(base64Data);
    const byteNumbers = new Array(byteChars.length);
    for (let i = 0; i < byteChars.length; i += 1) {
      byteNumbers[i] = byteChars.charCodeAt(i);
    }
    const blob = new Blob([new Uint8Array(byteNumbers)], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename || "fatura.pdf";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function renderFaturasList(clienteId, faturas) {
    consultaList.replaceChildren();
    document.getElementById("consulta-summary-cliente").textContent = clienteId;
    document.getElementById("consulta-summary-count").textContent = `${faturas.length} ${faturas.length === 1 ? "fatura" : "faturas"}`;

    const totalSum = faturas.reduce((acc, f) => acc + Number(f.valor_total || 0), 0);
    document.getElementById("consulta-summary-total").textContent = formatBRL(totalSum);
    consultaResultsWrapper.classList.remove("hidden");

    if (faturas.length === 0) {
      renderConsultaFeedback({
        message: `Nenhuma fatura encontrada para o cliente '${clienteId}'.`,
        hint: "Verifique o cliente_id ou emita uma nova fatura na aba 'Nova Fatura'.",
        type: "info",
      });
      return;
    }

    faturas.forEach((fatura) => {
      const card = document.createElement("article");
      card.className = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300";

      const topRow = document.createElement("div");
      topRow.className = "flex flex-wrap items-start justify-between gap-4";

      const leftInfo = document.createElement("div");
      const titleLine = document.createElement("div");
      titleLine.className = "flex flex-wrap items-center gap-2";

      const idSpan = document.createElement("span");
      idSpan.className = "font-mono text-sm font-bold text-itau-navyDeep";
      idSpan.textContent = fatura.fatura_id || "—";
      titleLine.appendChild(idSpan);

      const statusBadge = document.createElement("span");
      statusBadge.className = "rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700";
      statusBadge.textContent = fatura.status || "EMITIDA";
      titleLine.appendChild(statusBadge);

      const metaLine = document.createElement("p");
      metaLine.className = "mt-1 text-xs text-slate-600";
      metaLine.textContent = `Titular: ${fatura.titular || "—"} · Cartão •••• ${fatura.cartao_final || "----"} · Ref: ${fatura.referencia || "—"} · Vencimento: ${fatura.vencimento || "—"}`;

      leftInfo.appendChild(titleLine);
      leftInfo.appendChild(metaLine);

      const rightInfo = document.createElement("div");
      rightInfo.className = "flex items-center gap-3";

      const valorEl = document.createElement("div");
      valorEl.className = "text-right";
      const valorStrong = document.createElement("div");
      valorStrong.className = "text-lg font-extrabold text-itau-navyDeep";
      valorStrong.textContent = formatBRL(Number(fatura.valor_total || 0));
      const createdEl = document.createElement("div");
      createdEl.className = "text-[11px] text-slate-400";
      createdEl.textContent = fatura.created_at ? new Date(fatura.created_at).toLocaleString("pt-BR") : "";
      valorEl.appendChild(valorStrong);
      valorEl.appendChild(createdEl);
      rightInfo.appendChild(valorEl);

      if (fatura.pdf_base64) {
        const pdfBtn = document.createElement("button");
        pdfBtn.type = "button";
        pdfBtn.className = "rounded-lg border border-itau-orange/30 bg-itau-orangeSoft px-3 py-2 text-xs font-bold text-itau-orange transition hover:bg-itau-orange hover:text-white";
        pdfBtn.textContent = "Baixar PDF";
        pdfBtn.addEventListener("click", () => {
          downloadPdfBase64(fatura.pdf_base64, fatura.pdf_filename || `fatura-${fatura.fatura_id}.pdf`);
        });
        rightInfo.appendChild(pdfBtn);
      }

      topRow.appendChild(leftInfo);
      topRow.appendChild(rightInfo);
      card.appendChild(topRow);

      const itens = Array.isArray(fatura.itens) ? fatura.itens : [];
      if (itens.length > 0) {
        const details = document.createElement("details");
        details.className = "mt-3 border-t border-slate-100 pt-2.5 text-xs";
        const summary = document.createElement("summary");
        summary.className = "cursor-pointer select-none font-semibold text-itau-blue hover:underline";
        summary.textContent = `Ver lançamentos (${itens.length})`;
        details.appendChild(summary);

        const ul = document.createElement("ul");
        ul.className = "mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50";
        itens.forEach((item) => {
          const li = document.createElement("li");
          li.className = "flex items-center justify-between gap-2 px-3 py-2";
          const desc = document.createElement("span");
          desc.className = "text-slate-700";
          desc.textContent = `${item.data || ""} — ${item.descricao || ""}`;
          const val = document.createElement("strong");
          val.className = "font-semibold text-slate-900";
          val.textContent = formatBRL(Number(item.valor || 0));
          li.appendChild(desc);
          li.appendChild(val);
          ul.appendChild(li);
        });
        details.appendChild(ul);
        card.appendChild(details);
      }

      consultaList.appendChild(card);
    });
  }

  document.getElementById("consulta-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById("consulta-submit-btn");
    const titular = document.getElementById("consulta-titular").value.trim();
    const cartaoFinal = document.getElementById("consulta-cartao-final").value.trim();
    renderConsultaFeedback({ message: "" });
    consultaResultsWrapper.classList.add("hidden");

    setButtonLoading(submitBtn, true, "Buscando...", "Buscar faturas");

    try {
      const { session } = await getValidSession();
      const accessToken = session.getAccessToken().getJwtToken();
      const sub = session.getIdToken().decodePayload().sub || "";

      const params = new URLSearchParams();
      if (titular) params.set("titular", titular);
      if (cartaoFinal) params.set("cartao_final", cartaoFinal);
      const qs = params.toString();

      const resp = await fetch(`/api/faturas${qs ? `?${qs}` : ""}`, {
        method: "GET",
        headers: {
          Authorization: accessToken,
        },
      });

      const rawText = await resp.text();
      let parsedBody = rawText;
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        // Mantém texto bruto
      }

      if (!resp.ok) {
        renderConsultaFeedback({
          message: `Falha ao consultar faturas (HTTP ${resp.status}).`,
          hint: resp.status === 403 || resp.status === 404
            ? "Verifique se a rota GET /api/faturas já foi aplicada via Terraform no API Gateway."
            : "Consulte os detalhes técnicos abaixo.",
          trail: {
            operacao: "API:GET /api/faturas",
            titular: titular || null,
            cartao_final: cartaoFinal || null,
            httpStatus: resp.status,
            statusText: resp.statusText,
            requestId: resp.headers.get("x-amzn-requestid") || resp.headers.get("x-amz-apigw-id") || null,
            horario: new Date().toISOString(),
            resposta: parsedBody,
          },
          type: "error",
        });
        return;
      }

      const faturas = Array.isArray(parsedBody && parsedBody.faturas) ? parsedBody.faturas : [];
      const labelFiltro = [titular, cartaoFinal ? `•••• ${cartaoFinal}` : ""].filter(Boolean).join(" • ") || sub;
      renderFaturasList(labelFiltro, faturas);
    } catch (err) {
      renderConsultaFeedback({
        message: err.message || "Erro ao consultar faturas.",
        trail: buildCognitoTrail("API:GET /api/faturas", err, { cliente_id: clienteId }),
        type: "error",
      });
      if (err.message && err.message.includes("Faça login")) {
        exitDashboard();
        renderAuthFeedback({
          message: err.message,
          hint: "Sua sessão local não está mais ativa. Entre novamente.",
          type: "warn",
        });
      }
    } finally {
      setButtonLoading(submitBtn, false, "Buscando...", "Buscar faturas");
    }
  });

  // Inicialização
  addItemRow();
  getValidSession()
    .then(({ session }) => enterDashboard(session))
    .catch(() => exitDashboard());
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { initApp };
} else {
  initApp();
}
