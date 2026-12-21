output "s3_bucket_name" {
  description = "Nome do bucket S3 Site Estatico."
  value       = aws_s3_bucket.site_estatico.bucket
}

output "cloudfront_distribution_id" {
  description = "ID da distribuição CloudFront."
  value       = aws_cloudfront_distribution.this.id
}

output "cloudfront_domain_name" {
  description = "Domínio padrão da distribuição CloudFront (para apontar DNS CNAME/Alias)."
  value       = aws_cloudfront_distribution.this.domain_name
}

output "waf_web_acl_arn" {
  description = "ARN da Web ACL do AWS WAF."
  value       = aws_wafv2_web_acl.this.arn
}
