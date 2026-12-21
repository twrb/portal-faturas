locals {
  lambdas = {
    "fatura-generator" = {
      source_dir = fileexists("${path.root}/.build/fatura-generator/handler.py") ? "${path.root}/.build/fatura-generator" : "${path.root}/../src/fatura-generator"
      excludes = [
        "__pycache__",
        "test_handler.py",
        "run_local.py",
        "sample_payload.json",
        "fatura-exemplo.pdf",
      ]
      timeout     = 30
      policy_json = data.aws_iam_policy_document.lambda_sqs_dynamodb.json
      extra_env   = {}
    }
    "fatura-reader" = {
      source_dir = fileexists("${path.root}/.build/fatura-reader/handler.py") ? "${path.root}/.build/fatura-reader" : "${path.root}/../src/fatura-reader"
      excludes = [
        "__pycache__",
        "test_handler.py",
      ]
      timeout     = 15
      policy_json = data.aws_iam_policy_document.fatura_reader_dynamodb.json
      extra_env = {
        CORS_ALLOWED_ORIGIN = var.cors_allowed_origin
      }
    }
  }
}
