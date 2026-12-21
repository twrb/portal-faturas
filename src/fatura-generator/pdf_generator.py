"""Gerador de PDF (PDF 1.4) sem dependências externas para faturas de cartão de crédito."""

from decimal import Decimal


def _escape_pdf_text(text: str) -> str:
    """Escapa caracteres especiais e converte para Latin-1 compatível com fontes Type1."""
    sanitized = text.encode("latin-1", errors="replace").decode("latin-1")
    return sanitized.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _format_brl(value: Decimal) -> str:
    formatted = f"{value:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"R$ {formatted}"


def generate_invoice_pdf(invoice: dict) -> bytes:
    """Gera um documento PDF válido com os dados da fatura de cartão de crédito."""
    lines: list[tuple[str, int, str]] = [
        ("F2", 16, "FATURA DE CARTAO DE CREDITO"),
        ("F1", 10, f"Fatura ID: {invoice['fatura_id']}"),
        ("F1", 10, f"Cliente ID: {invoice['cliente_id']}"),
        ("F1", 10, f"Titular: {invoice['titular']}"),
        ("F1", 10, f"Cartao: **** **** **** {invoice['cartao_final']}"),
        ("F1", 10, f"Referencia: {invoice['referencia']}   |   Vencimento: {invoice['vencimento']}"),
        ("F2", 12, f"Valor Total: {_format_brl(invoice['valor_total'])}"),
        ("F1", 10, "-" * 78),
        ("F2", 10, "DATA        DESCRICAO                                        VALOR"),
        ("F1", 10, "-" * 78),
    ]

    for item in invoice["itens"]:
        data = str(item["data"])[:10].ljust(10)
        desc = str(item["descricao"])[:44].ljust(44)
        val = _format_brl(Decimal(str(item["valor"]))).rjust(14)
        lines.append(("F1", 10, f"{data}  {desc}  {val}"))

    lines.append(("F1", 10, "-" * 78))
    lines.append(("F2", 11, f"TOTAL DA FATURA: {_format_brl(invoice['valor_total'])}"))

    stream_cmds = ["BT"]
    y = 770
    for font, size, text in lines:
        if y < 50:
            break
        escaped = _escape_pdf_text(text)
        stream_cmds.append(f"/{font} {size} Tf")
        stream_cmds.append(f"1 0 0 1 45 {y} Tm")
        stream_cmds.append(f"({escaped}) Tj")
        y -= 18 if size >= 12 else 14
    stream_cmds.append("ET")

    content_stream = "\n".join(stream_cmds).encode("latin-1")

    objects = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        (
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
            b"/Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n"
        ),
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>\nendobj\n",
        b"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>\nendobj\n",
        (
            f"6 0 obj\n<< /Length {len(content_stream)} >>\nstream\n".encode("latin-1")
            + content_stream
            + b"\nendstream\nendobj\n"
        ),
    ]

    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(pdf))
        pdf.extend(obj)

    xref_offset = len(pdf)
    pdf.extend(f"xref\n0 {len(offsets)}\n".encode("latin-1"))
    pdf.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        pdf.extend(f"{offset:010d} 00000 n \n".encode("latin-1"))

    pdf.extend(
        (
            f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\n"
            f"startxref\n{xref_offset}\n%%EOF\n"
        ).encode("latin-1")
    )
    return bytes(pdf)
