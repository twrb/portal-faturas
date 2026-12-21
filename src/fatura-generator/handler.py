import base64
import json
import logging
import os
from datetime import datetime, timezone
from decimal import Decimal
import uuid

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

try:
    from datadog_lambda.metric import lambda_metric
except ImportError:  # pragma: no cover
    lambda_metric = None

from pdf_generator import generate_invoice_pdf

logger = logging.getLogger()
logger.setLevel(logging.INFO)


def _get_table_name() -> str:
    table_name = os.environ.get("FATURA_TABLE_NAME", "").strip()
    if not table_name:
        raise RuntimeError("Variável de ambiente obrigatória 'FATURA_TABLE_NAME' não definida.")
    return table_name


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


def validate_and_build_invoice(payload: dict) -> dict:
    """Valida o payload da fatura de cartão de crédito e normaliza seus campos."""
    required_fields = ["cliente_id", "titular", "cartao_final", "referencia", "vencimento", "itens"]
    missing = [field for field in required_fields if not payload.get(field)]
    if missing:
        raise ValueError(f"Payload inválido: campos obrigatórios ausentes: {', '.join(missing)}.")

    itens = payload["itens"]
    if not isinstance(itens, list) or len(itens) == 0:
        raise ValueError("Payload inválido: 'itens' deve ser uma lista não vazia.")
    if len(itens) > 100:
        raise ValueError("Payload inválido: 'itens' excede o limite máximo de 100 itens.")

    valor_total = Decimal("0.00")
    normalized_itens = []
    for idx, item in enumerate(itens):
        if not isinstance(item, dict) or not item.get("data") or not item.get("descricao") or item.get("valor") is None:
            raise ValueError(f"Item inválido no índice {idx}: 'data', 'descricao' e 'valor' são obrigatórios.")
        item_valor = Decimal(str(item["valor"]))
        if not item_valor.is_finite() or item_valor <= Decimal("0"):
            raise ValueError(f"Item inválido no índice {idx}: 'valor' deve ser maior que zero.")
        valor_total += item_valor
        normalized_itens.append(
            {
                "data": str(item["data"]),
                "descricao": str(item["descricao"]),
                "valor": item_valor,
            }
        )

    cliente_id = str(payload["cliente_id"]).strip()
    raw_fatura_id = str(payload.get("fatura_id") or uuid.uuid4()).strip()
    fatura_id = raw_fatura_id if raw_fatura_id.startswith(f"{cliente_id}#") else f"{cliente_id}#{raw_fatura_id}"

    return {
        "fatura_id": fatura_id,
        "cliente_id": cliente_id,
        "titular": str(payload["titular"]),
        "cartao_final": str(payload["cartao_final"])[-4:],
        "referencia": str(payload["referencia"]),
        "vencimento": str(payload["vencimento"]),
        "valor_total": valor_total,
        "itens": normalized_itens,
    }


def process_record(record: dict, table) -> str:
    """Processa uma mensagem SQS, gera o PDF da fatura e persiste no DynamoDB."""
    body_raw = record.get("body")
    if not body_raw:
        raise ValueError("Mensagem SQS sem campo 'body'.")

    payload = json.loads(body_raw, parse_float=Decimal)
    if not isinstance(payload, dict):
        raise ValueError("Payload da mensagem deve ser um objeto JSON.")

    # Quando originado pelo API Gateway + Cognito Authorizer, trava cliente_id no sub autenticado
    msg_attrs = record.get("messageAttributes") or {}
    cognito_sub = str((msg_attrs.get("cognito_sub") or {}).get("stringValue") or "").strip()
    if cognito_sub:
        payload["cliente_id"] = cognito_sub

    invoice = validate_and_build_invoice(payload)

    existing = table.get_item(
        Key={"fatura_id": invoice["fatura_id"]},
        ProjectionExpression="fatura_id",
    )
    if existing.get("Item"):
        logger.info("Fatura %s já processada anteriormente (idempotência).", invoice["fatura_id"])
        _emit_metric("portal_faturas.fatura.idempotencia_hit", 1)
        return invoice["fatura_id"]

    pdf_bytes = generate_invoice_pdf(invoice)
    pdf_base64 = base64.b64encode(pdf_bytes).decode("ascii")

    item = {
        "fatura_id": invoice["fatura_id"],
        "cliente_id": invoice["cliente_id"],
        "titular": invoice["titular"],
        "cartao_final": invoice["cartao_final"],
        "referencia": invoice["referencia"],
        "vencimento": invoice["vencimento"],
        "valor_total": invoice["valor_total"],
        "itens": invoice["itens"],
        "pdf_filename": f"fatura-{invoice['fatura_id']}.pdf",
        "pdf_size_bytes": len(pdf_bytes),
        "pdf_base64": pdf_base64,
        "status": "EMITIDA",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }

    try:
        table.put_item(
            Item=item,
            ConditionExpression="attribute_not_exists(fatura_id)",
        )
    except ClientError as exc:
        if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
            logger.info("Fatura %s já processada anteriormente (idempotência).", invoice["fatura_id"])
            _emit_metric("portal_faturas.fatura.idempotencia_hit", 1)
            return invoice["fatura_id"]
        raise

    _emit_metric("portal_faturas.fatura.emitida", 1)
    _emit_metric("portal_faturas.fatura.valor_total", float(invoice["valor_total"]))
    _emit_metric("portal_faturas.fatura.itens_count", len(invoice["itens"]))
    _emit_metric("portal_faturas.fatura.pdf_size_bytes", len(pdf_bytes))
    logger.info("Fatura %s emitida (%d bytes PDF) para cliente %s.", invoice["fatura_id"], len(pdf_bytes), invoice["cliente_id"])
    return invoice["fatura_id"]


def lambda_handler(event: dict, context) -> dict:
    """Handler principal acionado pelo Amazon SQS com suporte a ReportBatchItemFailures."""
    table_name = _get_table_name()
    table = _get_dynamodb_table(table_name)

    records = event.get("Records")
    if not isinstance(records, list):
        raise ValueError("Evento inválido: campo 'Records' ausente ou não é lista.")

    batch_item_failures = []
    for record in records:
        message_id = record.get("messageId")
        try:
            process_record(record, table)
        except Exception as exc:  # noqa: BLE001
            motivo = "validacao" if isinstance(exc, (ValueError, json.JSONDecodeError)) else "processamento"
            _emit_metric("portal_faturas.fatura.falha", 1, tags=[f"motivo:{motivo}"])
            logger.exception("Falha ao processar mensagem %s: %s", message_id, exc)
            if message_id:
                batch_item_failures.append({"itemIdentifier": message_id})

    return {"batchItemFailures": batch_item_failures}
