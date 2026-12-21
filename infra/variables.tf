variable "aws_region" {
  description = "Região principal da AWS."
  type        = string
  default     = "us-east-1"

  validation {
    condition     = can(regex("^[a-z]{2}-[a-z]+-[0-9]+$", var.aws_region))
    error_message = "aws_region deve ser uma região AWS válida (ex: us-east-1)."
  }
}

variable "project_name" {
  description = "Nome do projeto usado para prefixar e taguear recursos."
  type        = string
  default     = "portal-faturas"

  validation {
    condition     = length(trimspace(var.project_name)) > 0
    error_message = "project_name não pode ser vazio."
  }
}

variable "environment" {
  description = "Ambiente de deploy (dev, staging, prod)."
  type        = string
  default     = "prod"

  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "environment deve ser um de: dev, staging, prod."
  }
}

variable "datadog_api_key" {
  description = "API Key do Datadog (opcional após criada a versão no AWS Secrets Manager)."
  type        = string
  default     = ""
  sensitive   = true
}

variable "datadog_site" {
  description = "Site do Datadog (ex: datadoghq.com, us5.datadoghq.com, datadoghq.eu)."
  type        = string
  default     = "datadoghq.com"

  validation {
    condition     = length(trimspace(var.datadog_site)) > 0
    error_message = "datadog_site não pode ser vazio."
  }
}

variable "datadog_python_layer_version" {
  description = "Versão da Lambda Layer Datadog-Python312."
  type        = number
  default     = 131
}

variable "datadog_extension_layer_version" {
  description = "Versão da Lambda Layer Datadog-Extension."
  type        = number
  default     = 105
}
