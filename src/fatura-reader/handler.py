import json
import os
from decimal import Decimal

import boto3
from boto3.dynamodb.conditions import Key
from botocore.config import Config

try:
    from datadog_lambda.metric import lambda_metric
except ImportError:  # pragma: no cover
    lambda_metric = None


def _get_table_name() -> str:
    table_name = os.environ.get("FATURA_TABLE_NAME", "").strip()
    if not table_name:
        raise RuntimeError("Variável de ambiente obrigatória 'FATURA_TABLE_NAME' não definida.")
    return table_name


def _get_cors_origin() -> str:
    origin = os.environ.get("CORS_ALLOWED_ORIGIN", "").strip()
    if not origin:
        raise RuntimeError("Variável de ambiente obrigatória 'CORS_ALLOWED_ORIGIN' não definida.")
    return origin


def _decimal_default(obj):
    if isinstance(obj, Decimal):
        return float(obj)
    raise TypeError(f"Tipo não serializável em JSON: {type(obj).__name__}")


def _response(status_code: int, body: dict, cors_origin: str) -> dict:
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": cors_origin,
        },
        "body": json.dumps(body, default=_decimal_default, ensure_ascii=False),
    }


def _get_dynamodb_table(table_name: str):
    cfg = Config(connect_timeout=5, read_timeout=10, retries={"max_attempts": 2})
    return boto3.resource("dynamodb", config=cfg).Table(table_name)


def _emit_metric(name: str, value: float, tags: list[str] | None = None) -> None:
    if lambda_metric is None:
        return
    metric_tags = [f"env:{os.environ.get('DD_ENV', 'prod')}"]
    if tags:
        metric_tags.extend(tags)
    lambda_metric(name, value, tags=metric_tags)


def lambda_handler(event: dict, context) -> dict:
    """Lista as faturas de um cliente no DynamoDB via GSI cliente_id-index."""
    table_name = _get_table_name()
    cors_origin = _get_cors_origin()

    claims = ((event.get("requestContext") or {}).get("authorizer") or {}).get("claims") or {}
    sub = str(claims.get("sub") or "").strip()
    if not sub:
        _emit_metric("portal_faturas.seguranca.acesso_negado", 1, tags=["status:401"])
        return _response(
            401,
            {"error": "Usuário não autenticado: claim 'sub' ausente."},
            cors_origin,
        )

    query_params = event.get("queryStringParameters") or {}
    requested_cliente_id = str(query_params.get("cliente_id") or "").strip()
    if requested_cliente_id and requested_cliente_id != sub:
        _emit_metric("portal_faturas.seguranca.acesso_negado", 1, tags=["status:403"])
        return _response(
            403,
            {"error": "Acesso negado: 'cliente_id' não corresponde ao usuário autenticado."},
            cors_origin,
        )

    cliente_id = sub
    titular_filter = str(query_params.get("titular") or "").strip().lower()
    cartao_filter = str(query_params.get("cartao_final") or "").strip()[-4:]

    table = _get_dynamodb_table(table_name)
    result = table.query(
        IndexName="cliente_id-index",
        KeyConditionExpression=Key("cliente_id").eq(cliente_id),
        ScanIndexForward=False,
    )
    items = result.get("Items", [])

    if titular_filter:
        items = [
            item for item in items
            if titular_filter in str(item.get("titular") or "").lower()
        ]
    if cartao_filter:
        items = [
            item for item in items
            if str(item.get("cartao_final") or "").strip() == cartao_filter
        ]

    _emit_metric(
        "portal_faturas.consulta.executada",
        1,
        tags=[
            f"com_titular:{str(bool(titular_filter)).lower()}",
            f"com_cartao:{str(bool(cartao_filter)).lower()}",
        ],
    )
    _emit_metric("portal_faturas.consulta.resultados", len(items))

    return _response(
        200,
        {
            "cliente_id": cliente_id,
            "count": len(items),
            "faturas": items,
        },
        cors_origin,
    )
