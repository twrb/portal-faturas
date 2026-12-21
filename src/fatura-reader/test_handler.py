import json
import os
import unittest
from decimal import Decimal
from unittest.mock import MagicMock, patch

import handler


class TestFaturaReaderHandler(unittest.TestCase):
    def setUp(self):
        self.env_patcher = patch.dict(
            os.environ,
            {
                "FATURA_TABLE_NAME": "portal-faturas-prod-fatura-db",
                "CORS_ALLOWED_ORIGIN": "https://portal-faturas.com",
            },
        )
        self.env_patcher.start()

    def tearDown(self):
        self.env_patcher.stop()

    def test_missing_auth_sub_returns_401(self):
        resp = handler.lambda_handler({"queryStringParameters": {}}, None)
        self.assertEqual(resp["statusCode"], 401)
        body = json.loads(resp["body"])
        self.assertIn("sub", body["error"])

    def test_mismatched_cliente_id_returns_403(self):
        event = {
            "requestContext": {"authorizer": {"claims": {"sub": "user-sub-123"}}},
            "queryStringParameters": {"cliente_id": "outro-cliente"},
        }
        resp = handler.lambda_handler(event, None)
        self.assertEqual(resp["statusCode"], 403)

    def test_query_returns_faturas_sorted_and_serialized(self):
        mock_table = MagicMock()
        mock_table.query.return_value = {
            "Items": [
                {
                    "fatura_id": "fat-1",
                    "cliente_id": "user-sub-123",
                    "valor_total": Decimal("199.90"),
                    "status": "EMITIDA",
                }
            ]
        }

        event = {
            "requestContext": {"authorizer": {"claims": {"sub": "user-sub-123"}}},
            "queryStringParameters": {"cliente_id": "user-sub-123"},
        }
        with patch.object(handler, "_get_dynamodb_table", return_value=mock_table):
            resp = handler.lambda_handler(event, None)

        self.assertEqual(resp["statusCode"], 200)
        body = json.loads(resp["body"])
        self.assertEqual(body["cliente_id"], "user-sub-123")
        self.assertEqual(body["count"], 1)
        self.assertEqual(body["faturas"][0]["valor_total"], 199.9)
        mock_table.query.assert_called_once()

    def test_filter_by_titular_and_cartao_final_scoped_to_sub(self):
        mock_table = MagicMock()
        mock_table.query.return_value = {
            "Items": [
                {
                    "fatura_id": "fat-1",
                    "cliente_id": "user-sub-123",
                    "titular": "MARIA CLARA OLIVEIRA",
                    "cartao_final": "4829",
                    "valor_total": Decimal("199.90"),
                },
                {
                    "fatura_id": "fat-2",
                    "cliente_id": "user-sub-123",
                    "titular": "JOAO SILVA",
                    "cartao_final": "9999",
                    "valor_total": Decimal("50.00"),
                },
            ]
        }

        event = {
            "requestContext": {"authorizer": {"claims": {"sub": "user-sub-123"}}},
            "queryStringParameters": {"titular": "maria clara", "cartao_final": "4829"},
        }
        with patch.object(handler, "_get_dynamodb_table", return_value=mock_table):
            resp = handler.lambda_handler(event, None)

        self.assertEqual(resp["statusCode"], 200)
        body = json.loads(resp["body"])
        self.assertEqual(body["count"], 1)
        self.assertEqual(body["faturas"][0]["fatura_id"], "fat-1")

    @patch("handler.lambda_metric")
    def test_emits_security_metric_on_403(self, mock_lambda_metric):
        event = {
            "requestContext": {"authorizer": {"claims": {"sub": "user-sub-123"}}},
            "queryStringParameters": {"cliente_id": "outro"},
        }
        resp = handler.lambda_handler(event, None)
        self.assertEqual(resp["statusCode"], 403)
        mock_lambda_metric.assert_called_once_with(
            "portal_faturas.seguranca.acesso_negado",
            1,
            tags=["env:prod", "status:403"],
        )


if __name__ == "__main__":
    unittest.main()
