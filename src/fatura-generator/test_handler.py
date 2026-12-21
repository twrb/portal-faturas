import base64
import json
import os
import unittest
from decimal import Decimal
from pathlib import Path
from unittest.mock import MagicMock, patch

import handler


class TestFaturaGenerator(unittest.TestCase):
    def setUp(self):
        os.environ["FATURA_TABLE_NAME"] = "portal-faturas-prod-fatura-db"

    def tearDown(self):
        os.environ.pop("FATURA_TABLE_NAME", None)

    def test_fail_fast_missing_table_env(self):
        os.environ.pop("FATURA_TABLE_NAME", None)
        with self.assertRaises(RuntimeError):
            handler.lambda_handler({"Records": []}, None)

    @patch("handler._get_dynamodb_table")
    def test_process_sample_credit_card_invoice_generates_pdf(self, mock_get_table):
        mock_table = MagicMock()
        mock_table.get_item.return_value = {}
        mock_get_table.return_value = mock_table

        sample_path = Path(__file__).resolve().parent / "sample_payload.json"
        payload_raw = sample_path.read_text(encoding="utf-8")

        event = {
            "Records": [
                {
                    "messageId": "msg-1",
                    "body": payload_raw,
                }
            ]
        }

        result = handler.lambda_handler(event, None)

        self.assertEqual(result, {"batchItemFailures": []})
        mock_table.put_item.assert_called_once()
        saved_item = mock_table.put_item.call_args.kwargs["Item"]

        self.assertEqual(saved_item["fatura_id"], "cli-98451#fat-202612-0001")
        self.assertEqual(saved_item["cliente_id"], "cli-98451")
        self.assertEqual(saved_item["cartao_final"], "4829")
        self.assertEqual(saved_item["valor_total"], Decimal("1017.55"))
        self.assertEqual(saved_item["status"], "EMITIDA")

        pdf_bytes = base64.b64decode(saved_item["pdf_base64"])
        self.assertTrue(pdf_bytes.startswith(b"%PDF-1.4\n"))
        self.assertTrue(pdf_bytes.rstrip().endswith(b"%%EOF"))
        self.assertIn(b"MARIA CLARA OLIVEIRA", pdf_bytes)
        self.assertIn(b"SUPERMERCADO CENTRAL SAO PAULO", pdf_bytes)
        self.assertEqual(saved_item["pdf_size_bytes"], len(pdf_bytes))

    @patch("handler._get_dynamodb_table")
    def test_invalid_payload_returns_batch_failure(self, mock_get_table):
        mock_get_table.return_value = MagicMock()

        event = {
            "Records": [
                {
                    "messageId": "msg-bad",
                    "body": json.dumps({"cliente_id": "cli-1"}),
                }
            ]
        }

        result = handler.lambda_handler(event, None)
        self.assertEqual(
            result, {"batchItemFailures": [{"itemIdentifier": "msg-bad"}]}
        )

    @patch("handler._get_dynamodb_table")
    def test_empty_itens_returns_batch_failure(self, mock_get_table):
        mock_get_table.return_value = MagicMock()

        event = {
            "Records": [
                {
                    "messageId": "msg-empty-itens",
                    "body": json.dumps(
                        {
                            "cliente_id": "cli-1",
                            "titular": "JOAO SILVA",
                            "cartao_final": "1234",
                            "referencia": "12/2026",
                            "vencimento": "2026-12-20",
                            "itens": [],
                        }
                    ),
                }
            ]
        }

        result = handler.lambda_handler(event, None)
        self.assertEqual(
            result, {"batchItemFailures": [{"itemIdentifier": "msg-empty-itens"}]}
        )

    @patch("handler._get_dynamodb_table")
    def test_cognito_sub_attribute_overrides_payload_cliente_id(self, mock_get_table):
        mock_table = MagicMock()
        mock_table.get_item.return_value = {}
        mock_get_table.return_value = mock_table

        sample_path = Path(__file__).resolve().parent / "sample_payload.json"
        payload_raw = sample_path.read_text(encoding="utf-8")

        event = {
            "Records": [
                {
                    "messageId": "msg-auth",
                    "body": payload_raw,
                    "messageAttributes": {
                        "cognito_sub": {
                            "stringValue": "user-sub-123",
                            "dataType": "String",
                        }
                    },
                }
            ]
        }

        result = handler.lambda_handler(event, None)
        self.assertEqual(result, {"batchItemFailures": []})
        saved_item = mock_table.put_item.call_args.kwargs["Item"]
        self.assertEqual(saved_item["cliente_id"], "user-sub-123")
        self.assertEqual(saved_item["fatura_id"], "user-sub-123#fat-202612-0001")

    @patch("handler._get_dynamodb_table")
    def test_negative_item_value_returns_batch_failure(self, mock_get_table):
        mock_get_table.return_value = MagicMock()
        event = {
            "Records": [
                {
                    "messageId": "msg-neg",
                    "body": json.dumps(
                        {
                            "cliente_id": "cli-1",
                            "titular": "JOAO SILVA",
                            "cartao_final": "1234",
                            "referencia": "12/2026",
                            "vencimento": "2026-12-20",
                            "itens": [
                                {"data": "2026-12-01", "descricao": "TESTE", "valor": -10}
                            ],
                        }
                    ),
                }
            ]
        }
        result = handler.lambda_handler(event, None)
        self.assertEqual(result, {"batchItemFailures": [{"itemIdentifier": "msg-neg"}]})

    @patch("handler._get_dynamodb_table")
    def test_too_many_itens_returns_batch_failure(self, mock_get_table):
        mock_get_table.return_value = MagicMock()
        event = {
            "Records": [
                {
                    "messageId": "msg-many",
                    "body": json.dumps(
                        {
                            "cliente_id": "cli-1",
                            "titular": "JOAO SILVA",
                            "cartao_final": "1234",
                            "referencia": "12/2026",
                            "vencimento": "2026-12-20",
                            "itens": [
                                {"data": "2026-12-01", "descricao": f"ITEM {i}", "valor": 10}
                                for i in range(101)
                            ],
                        }
                    ),
                }
            ]
        }
        result = handler.lambda_handler(event, None)
        self.assertEqual(result, {"batchItemFailures": [{"itemIdentifier": "msg-many"}]})

    @patch("handler.lambda_metric")
    @patch("handler._get_dynamodb_table")
    def test_emits_business_metrics_on_success(self, mock_get_table, mock_lambda_metric):
        mock_table = MagicMock()
        mock_table.get_item.return_value = {}
        mock_get_table.return_value = mock_table
        sample_path = Path(__file__).resolve().parent / "sample_payload.json"
        event = {"Records": [{"messageId": "msg-m", "body": sample_path.read_text(encoding="utf-8")}]}

        result = handler.lambda_handler(event, None)
        self.assertEqual(result, {"batchItemFailures": []})

        metric_names = [call.args[0] for call in mock_lambda_metric.call_args_list]
        self.assertIn("portal_faturas.fatura.emitida", metric_names)
        self.assertIn("portal_faturas.fatura.valor_total", metric_names)
        self.assertIn("portal_faturas.fatura.itens_count", metric_names)
        self.assertIn("portal_faturas.fatura.pdf_size_bytes", metric_names)

    @patch("handler.generate_invoice_pdf")
    @patch("handler.lambda_metric")
    @patch("handler._get_dynamodb_table")
    def test_idempotency_skips_pdf_generation_when_item_exists(self, mock_get_table, mock_lambda_metric, mock_gen_pdf):
        mock_table = MagicMock()
        mock_table.get_item.return_value = {"Item": {"fatura_id": "cli-98451#fat-202612-0001"}}
        mock_get_table.return_value = mock_table

        sample_path = Path(__file__).resolve().parent / "sample_payload.json"
        event = {"Records": [{"messageId": "msg-dup", "body": sample_path.read_text(encoding="utf-8")}]}

        result = handler.lambda_handler(event, None)
        self.assertEqual(result, {"batchItemFailures": []})
        mock_gen_pdf.assert_not_called()
        mock_table.put_item.assert_not_called()
        metric_names = [call.args[0] for call in mock_lambda_metric.call_args_list]
        self.assertIn("portal_faturas.fatura.idempotencia_hit", metric_names)


if __name__ == "__main__":
    unittest.main()
