"""Script local para testar o fatura-generator com dados fictícios e salvar o PDF gerado."""

import base64
import json
import os
from pathlib import Path
from unittest.mock import MagicMock, patch

import handler


def main() -> None:
    base_dir = Path(__file__).resolve().parent
    sample_path = base_dir / "sample_payload.json"
    output_pdf = base_dir / "fatura-exemplo.pdf"

    payload_text = sample_path.read_text(encoding="utf-8")
    os.environ["FATURA_TABLE_NAME"] = "local-fatura-db"

    saved_items = []
    mock_table = MagicMock()
    mock_table.put_item.side_effect = lambda **kwargs: saved_items.append(kwargs["Item"])

    event = {
        "Records": [
            {
                "messageId": "local-msg-001",
                "body": payload_text,
            }
        ]
    }

    with patch("handler._get_dynamodb_table", return_value=mock_table):
        response = handler.lambda_handler(event, None)

    if response["batchItemFailures"]:
        raise RuntimeError(f"Falha no processamento local: {response}")

    item = saved_items[0]
    pdf_bytes = base64.b64decode(item["pdf_base64"])
    output_pdf.write_bytes(pdf_bytes)

    print(f"Status: {item['status']}")
    print(f"Fatura ID: {item['fatura_id']}")
    print(f"Titular: {item['titular']} (Cartão **** {item['cartao_final']})")
    print(f"Valor Total: R$ {item['valor_total']}")
    print(f"PDF gerado em: {output_pdf} ({len(pdf_bytes)} bytes)")


if __name__ == "__main__":
    main()
