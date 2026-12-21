variable "project_name" {
  description = "Nome do projeto."
  type        = string
}

variable "environment" {
  description = "Ambiente de deploy (também usado como nome do stage)."
  type        = string
}

variable "aws_region" {
  description = "Região AWS onde a fila SQS está provisionada."
  type        = string
}

variable "cognito_user_pool_arn" {
  description = "ARN do Cognito User Pool para o Authorizer."
  type        = string
}

variable "sqs_queue_arn" {
  description = "ARN da fila SQS destino."
  type        = string
}

variable "sqs_queue_name" {
  description = "Nome da fila SQS destino."
  type        = string
}

variable "lambda_function_name" {
  description = "Nome da função Lambda integrada ao API Gateway."
  type        = string
}

variable "lambda_invoke_arn" {
  description = "Invoke ARN da função Lambda integrada ao API Gateway."
  type        = string
}

variable "api_description" {
  description = "Descrição da REST API no API Gateway."
  type        = string
  default     = "API Gateway REST API"
}

variable "openapi_path" {
  description = "Caminho para o arquivo OpenAPI 3.0 do API Gateway."
  type        = string
}

variable "cors_allowed_origin" {
  description = "Origem permitida no CORS da API (chamadas via CloudFront são same-origin)."
  type        = string
  default     = "https://localhost"
}

variable "origin_verify_secret" {
  description = "Segredo compartilhado esperado no header X-Origin-Verify vindo do CloudFront."
  type        = string
  sensitive   = true
}
