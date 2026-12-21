resource "aws_iam_role" "apigw_sqs" {
  name = "${var.project_name}-${var.environment}-apigw-sqs-role"

  assume_role_policy = data.aws_iam_policy_document.apigw_assume_role.json
}

resource "aws_iam_role_policy" "apigw_sqs_send" {
  name = "${var.project_name}-${var.environment}-apigw-sqs-send"
  role = aws_iam_role.apigw_sqs.id

  policy = data.aws_iam_policy_document.apigw_sqs_send.json
}

resource "aws_api_gateway_rest_api" "api_gateway" {
  name               = "${var.project_name}-${var.environment}-api-gateway"
  description        = var.api_description
  put_rest_api_mode  = "overwrite"

  body = templatefile(var.openapi_path, {
    project_name          = var.project_name
    environment           = var.environment
    cognito_user_pool_arn = var.cognito_user_pool_arn
    apigw_sqs_role_arn    = aws_iam_role.apigw_sqs.arn
    sqs_uri               = "arn:aws:apigateway:${var.aws_region}:sqs:path/${data.aws_caller_identity.current.account_id}/${var.sqs_queue_name}"
    lambda_invoke_arn     = var.lambda_invoke_arn
    cors_allowed_origin   = var.cors_allowed_origin
  })

  endpoint_configuration {
    types = ["REGIONAL"]
  }
}

resource "aws_lambda_permission" "apigw_lambda" {
  statement_id  = "AllowAPIGatewayInvokeLambda"
  action        = "lambda:InvokeFunction"
  function_name = var.lambda_function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.api_gateway.execution_arn}/*/*"
}
resource "aws_api_gateway_deployment" "this" {
  rest_api_id = aws_api_gateway_rest_api.api_gateway.id

  triggers = {
    redeployment = sha1(aws_api_gateway_rest_api.api_gateway.body)
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_cloudwatch_log_group" "apigw_access" {
  name              = "/aws/apigateway/${var.project_name}-${var.environment}-api-gateway"
  retention_in_days = 14
}

resource "aws_iam_role" "apigw_cloudwatch" {
  name = "${var.project_name}-${var.environment}-apigw-cw-role"

  assume_role_policy = data.aws_iam_policy_document.apigw_assume_role.json
}

resource "aws_iam_role_policy_attachment" "apigw_cloudwatch" {
  role       = aws_iam_role.apigw_cloudwatch.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonAPIGatewayPushToCloudWatchLogs"
}

resource "aws_api_gateway_account" "this" {
  cloudwatch_role_arn = aws_iam_role.apigw_cloudwatch.arn
}

resource "aws_api_gateway_stage" "this" {
  deployment_id        = aws_api_gateway_deployment.this.id
  rest_api_id          = aws_api_gateway_rest_api.api_gateway.id
  stage_name           = var.environment
  xray_tracing_enabled = true

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.apigw_access.arn
    format = jsonencode({
      requestId      = "$context.requestId"
      ip             = "$context.identity.sourceIp"
      caller         = "$context.identity.caller"
      user           = "$context.authorizer.claims.sub"
      requestTime    = "$context.requestTime"
      httpMethod     = "$context.httpMethod"
      resourcePath   = "$context.resourcePath"
      status         = "$context.status"
      protocol       = "$context.protocol"
      responseLength = "$context.responseLength"
    })
  }

  depends_on = [aws_api_gateway_account.this]
}

resource "aws_api_gateway_method_settings" "all" {
  rest_api_id = aws_api_gateway_rest_api.api_gateway.id
  stage_name  = aws_api_gateway_stage.this.stage_name
  method_path = "*/*"

  settings {
    throttling_burst_limit = 50
    throttling_rate_limit  = 25
  }
}
