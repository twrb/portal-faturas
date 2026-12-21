variable "project_name" {
  description = "Nome do projeto."
  type        = string
}

variable "environment" {
  description = "Ambiente de deploy."
  type        = string
}

variable "table_name" {
  description = "Sufixo do nome da tabela DynamoDB."
  type        = string
}

variable "hash_key" {
  description = "Chave de partição (Partition Key) da tabela."
  type        = string
}

variable "range_key" {
  description = "Chave de ordenação (Sort Key) opcional da tabela."
  type        = string
  default     = null
}

variable "attributes" {
  description = "Lista de atributos chave usados pela tabela e GSIs."
  type = list(object({
    name = string
    type = string
  }))
}

variable "global_secondary_indexes" {
  description = "Lista de Global Secondary Indexes (GSIs) da tabela."
  type = list(object({
    name            = string
    hash_key        = string
    range_key       = optional(string)
    projection_type = optional(string, "ALL")
  }))
  default = []
}
