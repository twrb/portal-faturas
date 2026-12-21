resource "aws_wafv2_web_acl" "apigw_origin_lock" {
  name  = "${var.project_name}-${var.environment}-apigw-origin-lock"
  scope = "REGIONAL"

  default_action {
    block {}
  }

  rule {
    name     = "AllowOnlyCloudFrontOrigin"
    priority = 1

    action {
      allow {}
    }

    statement {
      byte_match_statement {
        search_string         = var.origin_verify_secret
        positional_constraint = "EXACTLY"

        field_to_match {
          single_header {
            name = "x-origin-verify"
          }
        }

        text_transformation {
          priority = 0
          type     = "NONE"
        }
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${var.project_name}-${var.environment}-apigw-origin-allow"
      sampled_requests_enabled   = false
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "${var.project_name}-${var.environment}-apigw-origin-lock"
    sampled_requests_enabled   = false
  }
}

resource "aws_wafv2_web_acl_association" "apigw_origin_lock" {
  resource_arn = aws_api_gateway_stage.this.arn
  web_acl_arn  = aws_wafv2_web_acl.apigw_origin_lock.arn
}
