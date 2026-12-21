# WAFv2 para CloudFront deve ser criado obrigatoriamente em us-east-1
resource "aws_wafv2_web_acl" "this" {
  provider = aws.us_east_1

  name  = "${var.project_name}-${var.environment}-waf"
  scope = "CLOUDFRONT"

  default_action {
    allow {}
  }

  rule {
    name     = "GeoBlockNonBR"
    priority = 0

    action {
      block {}
    }

    statement {
      dynamic "not_statement" {
        for_each = var.dast_bypass_header_value == "" ? [1] : []
        content {
          statement {
            geo_match_statement {
              country_codes = ["BR"]
            }
          }
        }
      }

      dynamic "and_statement" {
        for_each = var.dast_bypass_header_value != "" ? [1] : []
        content {
          statement {
            not_statement {
              statement {
                geo_match_statement {
                  country_codes = ["BR"]
                }
              }
            }
          }

          statement {
            not_statement {
              statement {
                byte_match_statement {
                  positional_constraint = "EXACTLY"
                  search_string         = var.dast_bypass_header_value
                  field_to_match {
                    single_header {
                      name = "x-dast-bypass"
                    }
                  }
                  text_transformation {
                    priority = 0
                    type     = "NONE"
                  }
                }
              }
            }
          }
        }
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${var.project_name}-${var.environment}-waf-geo-br"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "AWSManagedRulesCommonRuleSet"
    priority = 1

    override_action {
      none {}
    }

    statement {
      managed_rule_group_statement {
        name        = "AWSManagedRulesCommonRuleSet"
        vendor_name = "AWS"
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${var.project_name}-${var.environment}-waf-common"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "AWSManagedRulesKnownBadInputsRuleSet"
    priority = 2

    override_action {
      none {}
    }

    statement {
      managed_rule_group_statement {
        name        = "AWSManagedRulesKnownBadInputsRuleSet"
        vendor_name = "AWS"
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${var.project_name}-${var.environment}-waf-bad-inputs"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "RateLimitPerIP"
    priority = 3

    action {
      block {}
    }

    statement {
      rate_based_statement {
        limit              = 1000
        aggregate_key_type = "IP"

        dynamic "scope_down_statement" {
          for_each = var.dast_bypass_header_value != "" ? [1] : []
          content {
            not_statement {
              statement {
                byte_match_statement {
                  positional_constraint = "EXACTLY"
                  search_string         = var.dast_bypass_header_value
                  field_to_match {
                    single_header {
                      name = "x-dast-bypass"
                    }
                  }
                  text_transformation {
                    priority = 0
                    type     = "NONE"
                  }
                }
              }
            }
          }
        }
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${var.project_name}-${var.environment}-waf-rate-limit"
      sampled_requests_enabled   = true
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "${var.project_name}-${var.environment}-waf"
    sampled_requests_enabled   = true
  }
}
