output "sqs_queue_id" {
  description = "ID/URL da fila SQS principal."
  value       = aws_sqs_queue.main.id
}

output "sqs_queue_name" {
  description = "Nome da fila SQS principal."
  value       = aws_sqs_queue.main.name
}

output "sqs_queue_arn" {
  description = "ARN da fila SQS principal."
  value       = aws_sqs_queue.main.arn
}

output "sqs_dlq_arn" {
  description = "ARN da Dead-Letter Queue (DLQ)."
  value       = aws_sqs_queue.dlq.arn
}

output "lambda_function_name" {
  description = "Nome da função Lambda Fatura Generator."
  value       = aws_lambda_function.this["fatura-generator"].function_name
}

output "lambda_function_arn" {
  description = "ARN da função Lambda Fatura Generator."
  value       = aws_lambda_function.this["fatura-generator"].arn
}

output "fatura_reader_function_name" {
  description = "Nome da função Lambda Fatura Reader."
  value       = aws_lambda_function.this["fatura-reader"].function_name
}

output "fatura_reader_invoke_arn" {
  description = "Invoke ARN da função Lambda Fatura Reader para integração com API Gateway."
  value       = aws_lambda_function.this["fatura-reader"].invoke_arn
}
