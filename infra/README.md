# Infraestrutura — CI/CD

## 1. Bucket de Remote State e State Locking

Antes do primeiro workflow rodar no GitHub Actions, crie manualmente um bucket S3 na conta AWS alvo (com acesso público bloqueado e versionamento habilitado) para armazenar o `portal-faturas/terraform.tfstate` e informe o nome dele na variável `TF_STATE_BUCKET`.

O projeto utiliza **Terraform `>= 1.10.0`** com **State Locking nativo no S3 (`use_lockfile = true`)** configurado em [versions.tf](versions.tf), dispensando tabela DynamoDB separada para lock.

## 2. Autenticação OIDC, Secrets e Variáveis no GitHub Actions

A esteira autentica na AWS via **OIDC** (`role-to-assume`, sem chaves estáticas `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`), usando a IAM Role provisionada em [bootstrap/oidc.tf](bootstrap/oidc.tf).

Configure em **Settings → Secrets and variables → Actions**:

**Secrets:**
| Secret | Obrigatória | Descrição |
| --- | --- | --- |
| `DD_API_KEY` | Opcional* | API Key do Datadog para popular/recriar o segredo no AWS Secrets Manager (`DD_API_KEY_SECRET_ARN`) |

**Variables:**
| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `AWS_ROLE_ARN` | Sempre | ARN da IAM Role assumida via GitHub Actions OIDC |
| `TF_STATE_BUCKET` | Sempre | Bucket S3 do Terraform state e `.tflock` |
| `AWS_REGION` | Sempre | Região principal da AWS (ex.: `us-east-1`) |
| `DD_SITE` | Opcional | Site do Datadog (padrão: `datadoghq.com`) |

## 3. Pipeline ([infra.yml](../.github/workflows/infra.yml))

- **Security Gate:** roda **Gitleaks** (secret scanning no código atual e histórico completo do Git com `fetch-depth: 0`) e **Trivy IaC** (`trivy config` no diretório `infra`, bloqueando severidade `CRITICAL`).
- **Actions em Node 24 com Pinning por SHA:** todas as actions estão fixadas pelo commit SHA.
- **Empacotamento:** instala `requirements.txt` (`--platform manylinux2014_x86_64`, Python 3.12) em `infra/.build/` antes do `plan` e do `apply`.
- **Destroy seguro (`workflow_dispatch` → `action: destroy`):** remove temporariamente o `deletion_protection` do Cognito/DynamoDB e esvazia as versões dos buckets S3 (`force_destroy = false` em `prod`) antes de rodar `terraform destroy`.
