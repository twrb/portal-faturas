const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { describe, it, beforeEach } = require("node:test");
const { JSDOM } = require("jsdom");

const htmlContent = fs.readFileSync(
  path.resolve(process.cwd(), "src/frontend/index.html"),
  "utf8"
);

const { initApp } = require("../../src/frontend/app.js");

function flushPromises() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createMockSession({
  sub = "sub-user-123",
  email = "cliente@itau.com.br",
  idToken = "mock-id-token",
  accessToken = "mock-access-token",
} = {}) {
  return {
    isValid: () => true,
    getIdToken: () => ({
      getJwtToken: () => idToken,
      decodePayload: () => ({ sub, email }),
    }),
    getAccessToken: () => ({
      getJwtToken: () => accessToken,
      decodePayload: () => ({ sub, scope: "aws.cognito.signin.user.admin" }),
    }),
  };
}

function setupCognitoMock({ session = null, userBehavior = null } = {}) {
  class MockCognitoUserPool {
    getCurrentUser() {
      if (!session) return null;
      return {
        getSession(cb) {
          cb(null, session);
        },
        signOut() {},
      };
    }
  }

  class MockCognitoUser {
    constructor(opts) {
      this.username = opts.Username;
    }
    authenticateUser(authDetails, callbacks) {
      if (userBehavior && userBehavior.authenticateUser) {
        userBehavior.authenticateUser(this, authDetails, callbacks);
      }
    }
    completeNewPasswordChallenge(newPassword, attrs, callbacks) {
      if (userBehavior && userBehavior.completeNewPasswordChallenge) {
        userBehavior.completeNewPasswordChallenge(this, newPassword, attrs, callbacks);
      }
    }
    associateSoftwareToken(callbacks) {
      if (userBehavior && userBehavior.associateSoftwareToken) {
        userBehavior.associateSoftwareToken(this, callbacks);
      }
    }
    verifySoftwareToken(code, deviceName, callbacks) {
      if (userBehavior && userBehavior.verifySoftwareToken) {
        userBehavior.verifySoftwareToken(this, code, deviceName, callbacks);
      }
    }
    sendMFACode(code, callbacks, mfaType) {
      if (userBehavior && userBehavior.sendMFACode) {
        userBehavior.sendMFACode(this, code, callbacks, mfaType);
      }
    }
    forgotPassword(callbacks) {
      if (userBehavior && userBehavior.forgotPassword) {
        userBehavior.forgotPassword(this, callbacks);
      }
    }
    confirmPassword(code, newPassword, callbacks) {
      if (userBehavior && userBehavior.confirmPassword) {
        userBehavior.confirmPassword(this, code, newPassword, callbacks);
      }
    }
  }

  global.window.AmazonCognitoIdentity = {
    CognitoUserPool: MockCognitoUserPool,
    CognitoUser: MockCognitoUser,
    AuthenticationDetails: function MockAuthDetails(opts) {
      this.opts = opts;
    },
  };
}

describe("Portal Faturas Frontend (app.js)", () => {
  beforeEach(() => {
    const dom = new JSDOM(htmlContent, { url: "https://localhost" });
    global.window = dom.window;
    global.document = dom.window.document;
    global.Event = dom.window.Event;
    delete global.fetch;

    let counter = 0;
    Object.defineProperty(global.window, "crypto", {
      value: {
        randomUUID: () => `11111111-1111-4111-8111-00000000000${++counter}`,
      },
      configurable: true,
    });
  });

  it("exibe alerta global quando window.APP_CONFIG está ausente", () => {
    initApp();

    const alertEl = document.getElementById("global-alert");
    const authSection = document.getElementById("auth-section");
    assert.equal(alertEl.classList.contains("hidden"), false);
    assert.match(alertEl.textContent, /window\.APP_CONFIG/);
    assert.equal(authSection.classList.contains("hidden"), true);
  });

  it("entra no dashboard com sessão válida e pré-preenche cliente_id e fatura_id", async () => {
    global.window.APP_CONFIG = {
      region: "us-east-1",
      userPoolId: "us-east-1_TestPool",
      userPoolClientId: "test-client-id",
    };
    setupCognitoMock({ session: createMockSession() });

    initApp();
    await flushPromises();

    assert.equal(document.getElementById("dashboard-section").classList.contains("hidden"), false);
    assert.equal(document.getElementById("auth-section").classList.contains("hidden"), true);
    assert.equal(document.getElementById("user-email-label").textContent, "cliente@itau.com.br");

    const clienteIdInput = document.getElementById("cliente-id");
    assert.equal(clienteIdInput.value, "sub-user-123");
    assert.equal(clienteIdInput.readOnly, true);

    const faturaIdInput = document.getElementById("fatura-id");
    assert.equal(faturaIdInput.value, "11111111-1111-4111-8111-000000000001");
  });

  it("preenche dados de exemplo, calcula resumo e mantém fatura_id gerado", async () => {
    global.window.APP_CONFIG = {
      region: "us-east-1",
      userPoolId: "us-east-1_TestPool",
      userPoolClientId: "test-client-id",
    };
    setupCognitoMock({ session: createMockSession() });

    initApp();
    await flushPromises();

    document.getElementById("fill-sample-btn").click();

    assert.equal(document.getElementById("titular").value, "MARIA CLARA OLIVEIRA");
    assert.equal(document.getElementById("cartao-final").value, "4829");
    assert.equal(document.getElementById("summary-count").textContent, "3 itens");
    assert.equal(document.getElementById("fatura-id").value, "11111111-1111-4111-8111-000000000002");
  });

  it("envia POST /api/faturas com Access Token, fatura_id obrigatório e renova fatura_id após sucesso", async () => {
    global.window.APP_CONFIG = {
      region: "us-east-1",
      userPoolId: "us-east-1_TestPool",
      userPoolClientId: "test-client-id",
    };
    setupCognitoMock({ session: createMockSession() });

    const calls = [];
    global.fetch = async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 202,
        statusText: "Accepted",
        headers: { get: () => "req-post-1" },
        text: async () => JSON.stringify({ message: "Solicitação de emissão enfileirada com sucesso." }),
      };
    };

    initApp();
    await flushPromises();

    document.getElementById("fill-sample-btn").click();
    const sentFaturaId = document.getElementById("fatura-id").value;

    document.getElementById("fatura-form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/api/faturas");
    assert.equal(calls[0].options.method, "POST");
    assert.equal(calls[0].options.headers.Authorization, "mock-access-token");

    const sentPayload = JSON.parse(calls[0].options.body);
    assert.equal(sentPayload.fatura_id, sentFaturaId);
    assert.equal(sentPayload.cliente_id, "sub-user-123");
    assert.equal(sentPayload.itens.length, 3);

    assert.equal(document.getElementById("response-status-badge").textContent, "HTTP 202");
    assert.notEqual(document.getElementById("fatura-id").value, sentFaturaId);
  });

  it("consulta GET /api/faturas com Access Token e filtros de titular e cartão", async () => {
    global.window.APP_CONFIG = {
      region: "us-east-1",
      userPoolId: "us-east-1_TestPool",
      userPoolClientId: "test-client-id",
    };
    setupCognitoMock({ session: createMockSession() });

    const calls = [];
    global.fetch = async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 200,
        statusText: "OK",
        headers: { get: () => "req-get-1" },
        text: async () =>
          JSON.stringify({
            cliente_id: "sub-user-123",
            count: 1,
            faturas: [
              {
                fatura_id: "sub-user-123#fat-1",
                titular: "MARIA CLARA OLIVEIRA",
                cartao_final: "4829",
                referencia: "12/2026",
                vencimento: "2026-12-20",
                valor_total: 693.65,
                status: "EMITIDA",
              },
            ],
          }),
      };
    };

    initApp();
    await flushPromises();

    document.getElementById("consulta-titular").value = "MARIA";
    document.getElementById("consulta-cartao-final").value = "4829";
    document.getElementById("consulta-form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/api/faturas?titular=MARIA&cartao_final=4829");
    assert.equal(calls[0].options.method, "GET");
    assert.equal(calls[0].options.headers.Authorization, "mock-access-token");

    assert.equal(document.getElementById("consulta-results-wrapper").classList.contains("hidden"), false);
    assert.match(document.getElementById("consulta-list").textContent, /sub-user-123#fat-1/);
  });

  it("inicializa Datadog RUM com privacidade e setUser apenas com sub quando configurado", async () => {
    let initArgs = null;
    let rumUser = null;
    global.window.DD_RUM = {
      init: (opts) => {
        initArgs = opts;
      },
      setUser: (u) => {
        rumUser = u;
      },
      clearUser: () => {
        rumUser = null;
      },
    };
    global.window.APP_CONFIG = {
      region: "us-east-1",
      userPoolId: "us-east-1_TestPool",
      userPoolClientId: "test-client-id",
      rumApplicationId: "rum-app-123",
      rumClientToken: "pub-token-456",
      rumSite: "datadoghq.com",
    };
    setupCognitoMock({ session: createMockSession() });

    initApp();
    await flushPromises();

    assert.ok(initArgs);
    assert.equal(initArgs.applicationId, "rum-app-123");
    assert.equal(initArgs.clientToken, "pub-token-456");
    assert.equal(initArgs.sessionReplaySampleRate, 0);
    assert.equal(initArgs.defaultPrivacyLevel, "mask-user-input");
    assert.deepEqual(rumUser, { id: "sub-user-123" });
  });

  it("percorre fluxo completo de login -> NEW_PASSWORD_REQUIRED -> MFA_SETUP (QRCode) -> dashboard -> logout", async () => {
    const validSession = createMockSession();
    let rumCleared = false;
    global.window.DD_RUM = { init: () => {}, setUser: () => {}, clearUser: () => { rumCleared = true; } };
    global.window.qrcode = () => ({
      addData: () => {},
      make: () => {},
      createSvgTag: () => "<svg></svg>",
    });
    global.window.APP_CONFIG = {
      region: "us-east-1",
      userPoolId: "us-east-1_TestPool",
      userPoolClientId: "test-client-id",
    };

    setupCognitoMock({
      userBehavior: {
        authenticateUser: (_u, _d, cb) => cb.newPasswordRequired(),
        completeNewPasswordChallenge: (_u, _pw, _a, cb) => cb.mfaSetup(),
        associateSoftwareToken: (_u, cb) => cb.associateSecretCode("JBSWY3DPEHPK3PXP"),
        verifySoftwareToken: (_u, _code, _dev, cb) => cb.onSuccess(validSession),
      },
    });

    initApp();
    await flushPromises();

    document.getElementById("login-email").value = "User@Itau.com.br";
    document.getElementById("login-password").value = "TempPass#123";
    document.getElementById("login-form").dispatchEvent(new Event("submit", { cancelable: true }));

    assert.equal(document.getElementById("new-password-form").classList.contains("hidden"), false);

    document.getElementById("new-password-input").value = "StrongPass#1234";
    document.getElementById("new-password-form").dispatchEvent(new Event("submit", { cancelable: true }));

    assert.equal(document.getElementById("mfa-setup-form").classList.contains("hidden"), false);
    assert.equal(document.getElementById("mfa-secret-code").textContent, "JBSWY3DPEHPK3PXP");
    assert.ok(document.getElementById("mfa-qr-container").querySelector("svg"));

    document.getElementById("mfa-setup-code").value = "123456";
    document.getElementById("mfa-setup-form").dispatchEvent(new Event("submit", { cancelable: true }));

    assert.equal(document.getElementById("dashboard-section").classList.contains("hidden"), false);

    document.getElementById("logout-btn").click();
    assert.equal(document.getElementById("auth-section").classList.contains("hidden"), false);
    assert.equal(rumCleared, true);
  });

  it("valida desafio SOFTWARE_TOKEN_MFA (TOTP) e erros de autenticação do Cognito", async () => {
    const validSession = createMockSession();
    let totpAttempts = 0;
    global.window.APP_CONFIG = {
      region: "us-east-1",
      userPoolId: "us-east-1_TestPool",
      userPoolClientId: "test-client-id",
    };

    setupCognitoMock({
      userBehavior: {
        authenticateUser: (_u, _d, cb) => cb.totpRequired(),
        sendMFACode: (_u, _code, cb) => {
          totpAttempts += 1;
          if (totpAttempts === 1) {
            cb.onFailure({ code: "CodeMismatchException", message: "Invalid code" });
          } else {
            cb.onSuccess(validSession);
          }
        },
      },
    });

    initApp();
    await flushPromises();

    document.getElementById("login-email").value = "user@itau.com.br";
    document.getElementById("login-password").value = "StrongPass#1234";
    document.getElementById("login-form").dispatchEvent(new Event("submit", { cancelable: true }));
    assert.equal(document.getElementById("totp-form").classList.contains("hidden"), false);

    document.getElementById("totp-code-input").value = "000000";
    document.getElementById("totp-form").dispatchEvent(new Event("submit", { cancelable: true }));
    assert.match(document.getElementById("auth-feedback").textContent, /Código de verificação inválido/i);

    document.getElementById("totp-code-input").value = "654321";
    document.getElementById("totp-form").dispatchEvent(new Event("submit", { cancelable: true }));
    assert.equal(document.getElementById("dashboard-section").classList.contains("hidden"), false);
  });

  it("executa fluxo de recuperação de senha (forgot-form -> reset-form) e trata erros Cognito", async () => {
    global.window.APP_CONFIG = {
      region: "us-east-1",
      userPoolId: "us-east-1_TestPool",
      userPoolClientId: "test-client-id",
    };

    setupCognitoMock({
      userBehavior: {
        authenticateUser: (_u, _d, cb) => cb.onFailure({ code: "NotAuthorizedException", message: "Incorrect" }),
        forgotPassword: (_u, cb) => cb.onSuccess(),
        confirmPassword: (_u, _c, _pw, cb) => cb.onSuccess(),
      },
    });

    initApp();
    await flushPromises();

    document.getElementById("login-email").value = "user@itau.com.br";
    document.getElementById("login-password").value = "WrongPass";
    document.getElementById("login-form").dispatchEvent(new Event("submit", { cancelable: true }));
    assert.match(document.getElementById("auth-feedback").textContent, /inválidos/i);

    document.getElementById("go-forgot-btn").click();
    assert.equal(document.getElementById("forgot-form").classList.contains("hidden"), false);

    document.getElementById("forgot-email").value = "user@itau.com.br";
    document.getElementById("forgot-form").dispatchEvent(new Event("submit", { cancelable: true }));
    assert.equal(document.getElementById("reset-form").classList.contains("hidden"), false);

    document.getElementById("reset-code").value = "123456";
    document.getElementById("reset-password").value = "NewStrong#1234";
    document.getElementById("reset-form").dispatchEvent(new Event("submit", { cancelable: true }));
    assert.equal(document.getElementById("login-form").classList.contains("hidden"), false);
    assert.match(document.getElementById("auth-feedback").textContent, /Senha redefinida/i);
  });

  it("trata erros HTTP no POST/GET, lista vazia, download de PDF e adicionar/remover lançamentos", async () => {
    global.window.APP_CONFIG = {
      region: "us-east-1",
      userPoolId: "us-east-1_TestPool",
      userPoolClientId: "test-client-id",
    };
    // Testa fallback getRandomValues sem randomUUID
    Object.defineProperty(global.window, "crypto", {
      value: {
        getRandomValues: (arr) => arr.fill(10),
      },
      configurable: true,
    });
    global.URL.createObjectURL = () => "blob:mock-pdf";
    global.URL.revokeObjectURL = () => {};

    setupCognitoMock({ session: createMockSession() });

    let mode = "post-err";
    global.fetch = async () => {
      if (mode === "post-err") {
        return {
          ok: false,
          status: 500,
          statusText: "Internal Server Error",
          headers: { get: () => "req-500" },
          text: async () => "Internal error",
        };
      }
      if (mode === "get-empty") {
        return {
          ok: true,
          status: 200,
          statusText: "OK",
          headers: { get: () => "req-empty" },
          text: async () => JSON.stringify({ cliente_id: "sub-user-123", count: 0, faturas: [] }),
        };
      }
      return {
        ok: true,
        status: 200,
        statusText: "OK",
        headers: { get: () => "req-pdf" },
        text: async () =>
          JSON.stringify({
            cliente_id: "sub-user-123",
            count: 1,
            faturas: [
              {
                fatura_id: "sub-user-123#fat-pdf",
                titular: "MARIA",
                cartao_final: "4829",
                referencia: "12/2026",
                vencimento: "2026-12-20",
                valor_total: 100,
                pdf_base64: Buffer.from("%PDF-1.4").toString("base64"),
                pdf_filename: "fatura.pdf",
                itens: [{ data: "2026-12-01", descricao: "LOJA", valor: 100 }],
              },
            ],
          }),
      };
    };

    initApp();
    await flushPromises();

    assert.match(document.getElementById("fatura-id").value, /^fat-/);

    document.getElementById("add-item-btn").click();
    assert.equal(document.querySelectorAll(".item-row").length, 2);
    document.querySelector(".remove-item-btn").click();
    assert.equal(document.querySelectorAll(".item-row").length, 1);

    document.getElementById("fill-sample-btn").click();
    document.getElementById("fatura-form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();
    assert.equal(document.getElementById("response-status-badge").textContent, "HTTP 500");

    mode = "get-empty";
    document.getElementById("consulta-form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();
    assert.match(document.getElementById("consulta-feedback").textContent, /Nenhuma fatura encontrada/i);

    mode = "get-pdf";
    document.getElementById("consulta-form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();
    const downloadBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Baixar PDF");
    assert.ok(downloadBtn);
    downloadBtn.click();
  });
});
