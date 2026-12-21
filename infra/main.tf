resource "random_password" "origin_verify" {
  length  = 32
  special = false
}

resource "random_password" "dast_bypass" {
  length  = 32
  special = false
}

module "cognito" {
  source = "./modules/cognito"

  project_name = var.project_name
  environment  = var.environment
}

module "dynamodb" {
  source = "./modules/dynamodb"

  project_name = var.project_name
  environment  = var.environment
  table_name   = "fatura-db"
  hash_key     = "fatura_id"

  attributes = [
    { name = "fatura_id", type = "S" },
    { name = "cliente_id", type = "S" },
    { name = "created_at", type = "S" },
  ]

  global_secondary_indexes = [
    {
      name      = "cliente_id-index"
      hash_key  = "cliente_id"
      range_key = "created_at"
    }
  ]
}

module "lambda" {
  source = "./modules/lambda"

  project_name                    = var.project_name
  environment                     = var.environment
  aws_region                      = var.aws_region
  dynamodb_table_name             = module.dynamodb.table_name
  dynamodb_table_arn              = module.dynamodb.table_arn
  datadog_api_key                 = var.datadog_api_key
  datadog_site                    = var.datadog_site
  datadog_python_layer_version    = var.datadog_python_layer_version
  datadog_extension_layer_version = var.datadog_extension_layer_version
}

module "api_gateway" {
  source = "./modules/api_gateway"

  project_name                 = var.project_name
  environment                  = var.environment
  aws_region                   = var.aws_region
  cognito_user_pool_arn        = module.cognito.user_pool_arn
  sqs_queue_arn         = module.lambda.sqs_queue_arn
  sqs_queue_name        = module.lambda.sqs_queue_name
  lambda_function_name  = module.lambda.fatura_reader_function_name
  lambda_invoke_arn     = module.lambda.fatura_reader_invoke_arn
  api_description       = "API Gateway - API de solicitação de emissão de faturas"
  openapi_path          = "${path.root}/openapi.yaml"
  origin_verify_secret         = random_password.origin_verify.result
}
module "frontend_edge" {
  source = "./modules/frontend_edge"

  providers = {
    aws           = aws
    aws.us_east_1 = aws.us_east_1
  }

  project_name            = var.project_name
  environment             = var.environment
  aws_region              = var.aws_region
  api_gateway_domain_name  = module.api_gateway.api_domain_name
  api_gateway_stage_name   = module.api_gateway.stage_name
  origin_verify_secret     = random_password.origin_verify.result
  dast_bypass_header_value = random_password.dast_bypass.result
}
