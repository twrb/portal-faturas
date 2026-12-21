output "api_id" {
  description = "ID do API Gateway."
  value       = aws_api_gateway_rest_api.api_gateway.id
}

output "api_execution_arn" {
  description = "Execution ARN do API Gateway."
  value       = aws_api_gateway_rest_api.api_gateway.execution_arn
}

output "stage_name" {
  description = "Nome do stage publicado."
  value       = aws_api_gateway_stage.this.stage_name
}

output "invoke_url" {
  description = "URL completa de invocação do stage."
  value       = aws_api_gateway_stage.this.invoke_url
}

output "api_domain_name" {
  description = "Domínio do API Gateway para uso como origem no CloudFront."
  value       = "${aws_api_gateway_rest_api.api_gateway.id}.execute-api.${var.aws_region}.amazonaws.com"
}
