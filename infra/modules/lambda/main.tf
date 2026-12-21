resource "aws_secretsmanager_secret" "datadog_api_key" {
  name                    = "${var.project_name}-${var.environment}-datadog-api-key"
  description             = "API Key do Datadog para envio de telemetria das Lambdas via DD_API_KEY_SECRET_ARN."
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "datadog_api_key" {
  count = var.datadog_api_key != "" ? 1 : 0

  secret_id     = aws_secretsmanager_secret.datadog_api_key.id
  secret_string = var.datadog_api_key

  lifecycle {
    ignore_changes = [secret_string]
  }
}

resource "aws_iam_role" "lambda" {
  for_each = local.lambdas

  name               = "${var.project_name}-${var.environment}-${each.key}-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json
}

resource "aws_iam_role_policy_attachment" "lambda_logs" {
  for_each = local.lambdas

  role       = aws_iam_role.lambda[each.key].name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "lambda" {
  for_each = local.lambdas

  name   = "${var.project_name}-${var.environment}-${each.key}-policy"
  role   = aws_iam_role.lambda[each.key].id
  policy = each.value.policy_json
}

resource "aws_iam_role_policy" "datadog_secret" {
  for_each = local.lambdas

  name   = "${var.project_name}-${var.environment}-${each.key}-datadog-secret"
  role   = aws_iam_role.lambda[each.key].id
  policy = data.aws_iam_policy_document.datadog_secret.json
}

resource "aws_cloudwatch_log_group" "lambda" {
  for_each = local.lambdas

  name              = "/aws/lambda/${var.project_name}-${var.environment}-${each.key}"
  retention_in_days = 14
}

resource "aws_lambda_function" "this" {
  for_each = local.lambdas

  function_name    = "${var.project_name}-${var.environment}-${each.key}"
  role             = aws_iam_role.lambda[each.key].arn
  handler          = "datadog_lambda.handler.handler"
  runtime          = "python3.12"
  timeout          = each.value.timeout
  memory_size      = 256
  filename         = data.archive_file.lambda_zip[each.key].output_path
  source_code_hash = data.archive_file.lambda_zip[each.key].output_base64sha256

  layers = [
    "arn:aws:lambda:${var.aws_region}:464622532012:layer:Datadog-Python312:${var.datadog_python_layer_version}",
    "arn:aws:lambda:${var.aws_region}:464622532012:layer:Datadog-Extension:${var.datadog_extension_layer_version}",
  ]

  environment {
    variables = merge(
      {
        FATURA_TABLE_NAME         = var.dynamodb_table_name
        DD_LAMBDA_HANDLER         = "handler.lambda_handler"
        DD_API_KEY_SECRET_ARN     = aws_secretsmanager_secret.datadog_api_key.arn
        DD_SITE                   = var.datadog_site
        DD_SERVICE                = "${var.project_name}-${each.key}"
        DD_ENV                    = var.environment
        DD_CAPTURE_LAMBDA_PAYLOAD = "false"
      },
      each.value.extra_env,
    )
  }

  depends_on = [aws_cloudwatch_log_group.lambda]
}

resource "aws_lambda_event_source_mapping" "sqs_trigger" {
  event_source_arn        = aws_sqs_queue.main.arn
  function_name           = aws_lambda_function.this["fatura-generator"].arn
  batch_size              = 10
  function_response_types = ["ReportBatchItemFailures"]
}
