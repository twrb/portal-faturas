output "user_pool_id" {
  description = "ID do Cognito User Pool."
  value       = aws_cognito_user_pool.this.id
}

output "user_pool_arn" {
  description = "ARN do Cognito User Pool (usado pelo Authorizer do API Gateway)."
  value       = aws_cognito_user_pool.this.arn
}

output "user_pool_endpoint" {
  description = "Endpoint do Cognito User Pool."
  value       = aws_cognito_user_pool.this.endpoint
}

output "user_pool_client_id" {
  description = "ID do App Client web do Cognito."
  value       = aws_cognito_user_pool_client.web.id
}
