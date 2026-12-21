variable "project_name" {
  description = "Nome do projeto."
  type        = string
}

variable "environment" {
  description = "Ambiente de deploy."
  type        = string
}

variable "api_gateway_domain_name" {
  description = "Domínio do API Gateway."
  type        = string
}

variable "api_gateway_stage_name" {
  description = "Nome do stage do API Gateway."
  type        = string
}

variable "origin_verify_secret" {
  description = "Segredo compartilhado enviado pelo CloudFront no header X-Origin-Verify."
  type        = string
  sensitive   = true
}

variable "aws_region" {
  description = "Região AWS do Cognito User Pool para compor o CSP."
  type        = string
  default     = "us-east-1"
}

variable "api_path_pattern" {
  description = "Padrão de rota encaminhado do CloudFront para o API Gateway."
  type        = string
  default     = "/api/*"
}

variable "dast_bypass_header_value" {
  description = "Segredo opcional enviado no header X-Dast-Bypass para liberar o scanner DAST na regra geográfica do WAFv2."
  type        = string
  default     = ""
  sensitive   = true
}
