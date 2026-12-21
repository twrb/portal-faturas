variable "project_name" {
  description = "Nome do projeto."
  type        = string
}

variable "environment" {
  description = "Ambiente de deploy."
  type        = string
}

variable "dynamodb_table_name" {
  description = "Nome da tabela DynamoDB Fatura db."
  type        = string
}

variable "dynamodb_table_arn" {
  description = "ARN da tabela DynamoDB Fatura db."
  type        = string
}

variable "aws_region" {
  description = "Região AWS para compor os ARNs das Lambda Layers do Datadog."
  type        = string
}

variable "datadog_api_key" {
  description = "API Key do Datadog (opcional após provisionado no Secrets Manager)."
  type        = string
  default     = ""
  sensitive   = true
}

variable "datadog_site" {
  description = "Site do Datadog."
  type        = string
}

variable "datadog_python_layer_version" {
  description = "Versão da Lambda Layer Datadog-Python312."
  type        = number
}

variable "datadog_extension_layer_version" {
  description = "Versão da Lambda Layer Datadog-Extension."
  type        = number
}

variable "cors_allowed_origin" {
  description = "Origem permitida no CORS das respostas da Lambda Fatura Reader."
  type        = string
  default     = "https://localhost"
}
