# Portal Faturas — Emissão e Consulta de Faturas (AWS Serverless)

Implementação em **Terraform** e **GitHub Actions** da arquitetura serverless documentada em [Architecture.svg](Architecture.svg), cobrindo hospedagem de site estático no S3 + CloudFront, autenticação admin-only com MFA TOTP no Amazon Cognito, proteção de borda com AWS WAFv2 (Edge com bloqueio geográfico `BR` + Regional Origin Lock), API REST definida via **OpenAPI 3.0**, processamento assíncrono com SQS + DLQ, Lambdas Python 3.12 instrumentadas com **Datadog** (API Key protegida via **AWS Secrets Manager**) e persistência no DynamoDB.

---

## 1. Arquitetura

```text
Usuário (BR) ─────────────────► Cognito User Pool (Admin-only + MFA TOTP) ◄──────┐
   │                                                                             │
   │ (SPA: emissão / consulta com Access Token)                                  │
   ▼                                                                             │
CloudFront [WAFv2 Edge (OWASP + Geo: BR + Rate Limit) + Security Headers + X-Origin-Verify]                 │
   ├──► S3 Site Estático (OAC SigV4, SSE-AES256, HTTPS-only, Access Logs 30d)    │
   └──► WAFv2 Regional (X-Origin-Verify) ──► API Gateway (OpenAPI 3.0) ──────────┘
              ├── POST /api/faturas ──► SQS (+ DLQ, TLS-only) ──► fatura-generator (Lambda) ──┐
              └── GET  /api/faturas ────────────────────────────► fatura-reader    (Lambda) ──┴──► DynamoDB (Fatura db)
```

### Componentes Provisionados

| Componente | Serviço AWS | Módulo / Origem |
| --- | --- | --- |
| **Cognito User Pool** | Amazon Cognito (`allow_admin_create_user_only`, MFA TOTP obrigatório, SRP, senha ≥ 12 chars, `prevent_user_existence_errors`, `deletion_protection` em `prod`) | `infra/modules/cognito/` |
| **Fatura db** | Amazon DynamoDB (`PAY_PER_REQUEST`, PITR, SSE, `deletion_protection` em `prod`, GSI `cliente_id-index`, idempotência por `cliente_id#fatura_id` com `get_item` prévio + `ConditionExpression`) | `infra/modules/dynamodb/` |
| **SQS + Lambdas** | Amazon SQS + DLQ (14d, `maxReceiveCount = 3`, `DenyInsecureTransport`) + Lambdas `fatura-generator` e `fatura-reader` unificadas via `for_each`, com Datadog APM/Logs/Métricas (`DD_CAPTURE_LAMBDA_PAYLOAD = "false"` e `DD_API_KEY_SECRET_ARN` via **AWS Secrets Manager**) | `src/fatura-generator/`, `src/fatura-reader/` + `infra/modules/lambda/` |
| **API Gateway** | Amazon API Gateway REST definido via **OpenAPI 3.0** (`POST` e `GET /api/faturas` exigindo **Access Token** com scope `aws.cognito.signin.user.admin`, validação de schema `FaturaRequest`, X-Ray, Access Logs 14d + WAFv2 Regional `X-Origin-Verify`) | `infra/openapi.yaml` + `infra/modules/api_gateway/` |
| **Frontend Edge** | S3 privado (OAC SigV4, SSE-AES256, Versioning, `DenyInsecureTransport`, `force_destroy` protegido em `prod`, Access Logs 30d) + CloudFront (`Security Headers` + CSP `'self'` + `form-action 'self'` + `Permissions-Policy` + `COOP/COEP/CORP` + remoção do header `Server`, aplicados no SPA e em `/api/*`) + WAFv2 Edge (`CLOUDFRONT` em `us-east-1`, Managed Rules, `GeoBlockNonBR` com exceção controlada `X-Dast-Bypass` e Rate Limit 1000/5m) | `src/frontend/` + `infra/modules/frontend_edge/` |

---

## 2. Estrutura do Repositório

```text
.
├── .github/
│   ├── scripts/
│   │   └── dast_api_helper.py    # Prepara openapi-dast.yaml e servidor mock local para DAST
│   └── workflows/                # Actions fixadas por commit SHA em Node 24
│       ├── infra.yml             # Gitleaks (histórico Git), Trivy IaC, empacotamento Lambdas, Plan/Apply/Destroy (OIDC)
│       ├── app.yml               # Testes Python + Node 24, Bandit SAST, Gitleaks, Trivy SCA, SonarCloud (Quality Gate), Deploy S3/CloudFront (OIDC)
│       └── dast.yml              # Workflow manual "Segurança": OWASP ZAP Baseline + OpenAPI no CloudFront (OIDC)
├── infra/
│   ├── bootstrap/
│   │   └── oidc.tf               # Provider OIDC do GitHub Actions e IAM Role na AWS
│   ├── modules/
│   │   ├── api_gateway/          # main.tf, waf.tf, data.tf, variables.tf, outputs.tf
│   │   ├── cognito/              # main.tf, variables.tf, outputs.tf
│   │   ├── dynamodb/             # main.tf (dynamic), variables.tf, outputs.tf
│   │   ├── frontend_edge/        # main.tf, waf.tf, data.tf, variables.tf, outputs.tf, versions.tf
│   │   └── lambda/               # main.tf (for_each + Secrets Manager), locals.tf, sqs.tf, data.tf, variables.tf, outputs.tf
│   ├── data.tf
│   ├── main.tf
│   ├── openapi.yaml              # Contrato OpenAPI 3.0 do API Gateway
│   ├── providers.tf              # Provider principal (us-east-1) + alias us_east_1
│   ├── variables.tf
│   ├── outputs.tf
│   ├── versions.tf               # Terraform >= 1.10.0 + Backend S3 com use_lockfile = true
│   └── README.md
├── src/
│   ├── fatura-generator/         # Handler Python, gerador PDF puro, testes unitários
│   ├── fatura-reader/            # Handler Python (anti-IDOR + filtros), testes unitários
│   └── frontend/                 # SPA estática (HTML/JS/CSS + vendor locais)
├── tests/
│   └── frontend/app.test.js      # Testes unitários do frontend (Node 24 node:test + jsdom)
├── requirements.txt              # Dependências de runtime das Lambdas (empacotadas no CI)
├── requirements-dev.txt          # Dependências de teste e segurança Python (boto3, coverage, bandit)
├── package.json                  # Scripts e devDependency (jsdom) para testes do frontend
├── sonar-project.properties      # Configuração SonarCloud (Python + JS LCOV + Terraform + qualitygate.wait=true)
└── Architecture.svg              # Diagrama atualizado da arquitetura e camadas (Segurança & Monitoramento)
```

---

## 3. Pré-requisitos

1. **Conta AWS** com permissões para IAM, S3, Cognito, DynamoDB, SQS, Lambda, API Gateway, CloudFront, WAFv2 e CloudWatch.
2. **Repositório no GitHub** com o environment `production` criado em **Settings → Environments** (opcionalmente com revisores obrigatórios para aprovação manual).
3. **Ferramentas locais** (opcional, para desenvolvimento/testes):
   * Terraform `>= 1.10.0` (necessário para `use_lockfile = true` no backend S3)
   * AWS CLI v2 autenticado na conta alvo
   * Python `3.12` (`pip install -r requirements-dev.txt`)
   * Node.js `24` LTS (`npm install`)

> **Nota sobre HTTPS/Certificado:** A distribuição CloudFront utiliza o certificado padrão (`cloudfront_default_certificate = true`, domínio `*.cloudfront.net`), dispensando certificado ACM ou DNS customizado.

---

## 4. Requisitos de Configuração (GitHub Actions Secrets e Variables)

Os workflows operam em modo **fail-fast**: caso qualquer secret ou variável obrigatória abaixo esteja ausente, o job falha imediatamente.

Configure em **Settings → Secrets and variables → Actions**:

**Secrets:**
| Secret | Obrigatória | Descrição |
| --- | --- | --- |
| `DD_API_KEY` | Opcional* | API Key do Datadog para popular/recriar o segredo no AWS Secrets Manager |
| `DD_RUM_APPLICATION_ID` | Opcional | Application ID do Datadog RUM no frontend |
| `DD_RUM_CLIENT_TOKEN` | Opcional | Client Token público do Datadog RUM no frontend |
| `SONAR_TOKEN` | Opcional | Token do SonarCloud para SAST, cobertura e Quality Gate bloqueante |

*\* `DD_API_KEY` é usada pelo Terraform apenas para criar/recriar a versão inicial no AWS Secrets Manager (`DD_API_KEY_SECRET_ARN`).*

**Variables:**
| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `AWS_ROLE_ARN` | Sempre | ARN da IAM Role assumida via **AWS OIDC** (provisionada em `infra/bootstrap/oidc.tf`) |
| `TF_STATE_BUCKET` | Sempre | Nome do bucket S3 de state e lockfile do Terraform |
| `AWS_REGION` | Sempre | Região principal da AWS (padrão: `us-east-1`) |
| `DD_SITE` | Opcional | Site do Datadog (padrão: `datadoghq.com`) |

---

## 5. Guia de Uso

### Passo 1 — Criar o bucket S3 de Remote State
Crie um bucket S3 na conta AWS alvo (com acesso público bloqueado e versionamento habilitado) para armazenar o `portal-faturas/terraform.tfstate` e o lockfile nativo (`.tflock`).

### Passo 2 — Provisionar a infraestrutura via GitHub Actions ([infra.yml](.github/workflows/infra.yml))
1. **Bootstrap único de OIDC (`infra/bootstrap/oidc.tf`):** cria o OIDC Provider do GitHub na AWS e a IAM Role configurada em `AWS_ROLE_ARN` (sem chaves estáticas `AK/SK` no GitHub).
2. **Pull Request para `main`:** executa **Gitleaks** (histórico Git), **Trivy IaC** (`trivy config`), `terraform fmt -check`, `init`, `validate`, empacotamento das Lambdas (`requirements.txt`) e `terraform plan`, publicando o resumo no PR.
3. **Push na `main`:** autentica via OIDC e aplica a infraestrutura na AWS (`terraform apply`).
4. **Destroy manual (`workflow_dispatch` → `action: destroy`):** desativa automaticamente as proteções de exclusão do Cognito/DynamoDB e esvazia as versões dos buckets S3 antes de executar o `terraform destroy`.

### Passo 3 — Deploy e Qualidade da Aplicação ([app.yml](.github/workflows/app.yml))
* Executa testes unitários e cobertura das Lambdas (`coverage.xml`), **Bandit SAST**, **Gitleaks** (histórico Git), **Trivy SCA** (`--scanners vuln`, bloqueando `CRITICAL`), testes unitários do frontend em **Node.js 24 LTS** (`coverage/lcov.info`) e **SonarCloud Scan** com Quality Gate bloqueante (`sonar.qualitygate.wait=true`).
* Em push na `main` (ou `workflow_dispatch`), autentica via OIDC, lê os outputs do `tfstate`, gera `src/frontend/config.js` (Cognito + Datadog RUM), sincroniza `src/frontend` para o S3 e invalida o cache do CloudFront (`/*`).

### Passo 4 — DAST Pós-Deploy ([dast.yml](.github/workflows/dast.yml))
* Workflow manual **Segurança** (`workflow_dispatch`, com `target_mode`: `cloudfront` ou `local`).
* No modo `cloudfront`, autentica via OIDC, lê dinamicamente `cloudfront_domain_name` e `dast_bypass_header_value` do `tfstate` e executa **OWASP ZAP Baseline** (Frontend) e **OWASP ZAP API Scan** (OpenAPI), publicando os relatórios HTML nos artefatos.

---

## 6. Testes e Validações Locais

### Testes unitários das Lambdas (Python 3.12)
```bash
pip install -r requirements-dev.txt
python3 -m unittest discover -s src/fatura-generator -t src/fatura-generator -v
python3 -m unittest discover -s src/fatura-reader -t src/fatura-reader -v
```

### Testes unitários do Frontend (Node.js 24)
```bash
npm install
npm run test:coverage
```

### Formatação do Terraform
```bash
terraform fmt -check -recursive infra
```

### Teste manual da API (via CloudFront, usando Access Token)
1. Autentique um usuário criado pelo admin no Cognito (com MFA TOTP configurado) via portal (`https://<cloudfront_domain_name>`) para obter o **Access Token** (`token_use: "access"`).
2. Envie uma solicitação com `fatura_id` obrigatório (para garantir idempotência):

```bash
curl -X POST https://<cloudfront_domain_name>/api/faturas \
  -H "Content-Type: application/json" \
  -H "Authorization: <COGNITO_ACCESS_TOKEN>" \
  -d '{
    "fatura_id": "11111111-1111-4111-8111-000000000001",
    "cliente_id": "<COGNITO_SUB>",
    "titular": "MARIA CLARA OLIVEIRA",
    "cartao_final": "4829",
    "referencia": "12/2026",
    "vencimento": "2026-12-20",
    "itens": [
      { "data": "2026-12-01", "descricao": "SUPERMERCADO CENTRAL", "valor": 199.90 }
    ]
  }'
```

3. Retorno esperado: HTTP `202` do API Gateway, enfileiramento no SQS, processamento idempotente pela Lambda `fatura-generator` (`cliente_id#fatura_id`) e gravação no DynamoDB.
