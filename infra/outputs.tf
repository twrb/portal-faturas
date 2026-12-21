output "aws_account_id" {
  description = "ID da conta AWS autenticada."
  value       = data.aws_caller_identity.current.account_id
}

output "aws_region" {
  description = "Região AWS configurada."
  value       = data.aws_region.current.name
}

output "cognito_user_pool_id" {
  description = "ID do Cognito User Pool."
  value       = module.cognito.user_pool_id
}

output "cognito_user_pool_arn" {
  description = "ARN do Cognito User Pool."
  value       = module.cognito.user_pool_arn
}

output "cognito_user_pool_client_id" {
  description = "ID do App Client web do Cognito."
  value       = module.cognito.user_pool_client_id
}

output "dynamodb_table_name" {
  description = "Nome da tabela DynamoDB Fatura db."
  value       = module.dynamodb.table_name
}

output "dynamodb_table_arn" {
  description = "ARN da tabela DynamoDB Fatura db."
  value       = module.dynamodb.table_arn
}

output "sqs_queue_url" {
  description = "URL da fila SQS de faturas."
  value       = module.lambda.sqs_queue_id
}

output "sqs_queue_arn" {
  description = "ARN da fila SQS de faturas."
  value       = module.lambda.sqs_queue_arn
}

output "lambda_function_name" {
  description = "Nome da função Lambda Fatura Generator."
  value       = module.lambda.lambda_function_name
}

output "api_invoke_url" {
  description = "URL de invocação do API Gateway."
  value       = module.api_gateway.invoke_url
}

output "site_bucket_name" {
  description = "Nome do bucket S3 Site Estatico."
  value       = module.frontend_edge.s3_bucket_name
}

output "cloudfront_distribution_id" {
  description = "ID da distribuição CloudFront."
  value       = module.frontend_edge.cloudfront_distribution_id
}

output "cloudfront_domain_name" {
  description = "Domínio público da distribuição CloudFront (*.cloudfront.net)."
  value       = module.frontend_edge.cloudfront_domain_name
}

output "waf_web_acl_arn" {
  description = "ARN da Web ACL do AWS WAF."
  value       = module.frontend_edge.waf_web_acl_arn
}

output "dast_bypass_header_value" {
  description = "Segredo do header X-Dast-Bypass usado pelo workflow de DAST no WAFv2."
  value       = random_password.dast_bypass.result
  sensitive   = true
}
