"""Reader for KMC's published "वार्षिक अंदाज पत्रक" (annual budget) Excel files.

Source page: https://web.kolhapurcorporation.gov.in/budgetFile (two .xlsx downloads, read 2026-12-26).
Each sheet lists: budget group code, account code, head name (Marathi) and the amount in rupees
(column titled "Approved Amount" / "Approval for 2025-26"), i.e. the budget estimate as approved.

The files are parsed with the standard library only (no macros, formulas or external links are
evaluated) and every row is checked; anything unexpected aborts the import.
"""

import hashlib
import re
import zipfile
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from pathlib import Path

_NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
_REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
_GROUP_RE = re.compile(r"^[A-L][0-9]{2,3}$")

# Groups come in receipt/expenditure pairs: A/B, C/D, E/F, G/H, I/J, K/L. Every receipt letter
# opens with "वर्षारंभीची शिल्लक" (opening balance) and its heads are taxes, fees, grants and
# interest received; expenditure letters list salaries, works and "खर्च". The pairing is Kolhapur
# Setu's reading of the code structure — the files themselves do not print group titles.
RECEIPT_LETTERS = frozenset("ACEGIK")
OPENING_BALANCE_HEAD = "वर्षारंभीची शिल्लक"


class BudgetFileError(ValueError):
    pass


@dataclass(frozen=True)
class BudgetRow:
    row_number: int
    group_code: str
    account_code: int
    head_name_mr: str
    amount: Decimal

    @property
    def side(self) -> str:
        return "receipt" if self.group_code[0] in RECEIPT_LETTERS else "expenditure"


@dataclass(frozen=True)
class BudgetFile:
    title: str
    financial_year: str
    amount_column: str
    rows: list[BudgetRow]
    printed_grand_total: Decimal | None  # unlabelled final row (2026-27 file), checked against the sum


def sha256_of(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _col(ref: str) -> int:
    n = 0
    for ch in re.match(r"[A-Z]+", ref).group(0):
        n = n * 26 + ord(ch) - 64
    return n - 1


def _sheet_rows(path: Path) -> list[tuple[int, list[str]]]:
    with zipfile.ZipFile(path) as z:
        names = set(z.namelist())
        shared: list[str] = []
        if "xl/sharedStrings.xml" in names:
            for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", _NS):
                shared.append("".join(t.text or "" for t in si.iter("{%s}t" % _NS["m"])))
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
        out: list[tuple[int, list[str]]] = []
        for sheet in wb.find("m:sheets", _NS):
            target = rels[sheet.get(_REL)].lstrip("/")
            target = target if target.startswith("xl/") else "xl/" + target
            for row in ET.fromstring(z.read(target)).iter("{%s}row" % _NS["m"]):
                cells: dict[int, str] = {}
                for c in row.findall("m:c", _NS):
                    v, inline = c.find("m:v", _NS), c.find("m:is", _NS)
                    if c.get("t") == "s" and v is not None:
                        val = shared[int(v.text)]
                    elif inline is not None:
                        val = "".join(x.text or "" for x in inline.iter("{%s}t" % _NS["m"]))
                    else:
                        val = v.text if v is not None else ""
                    cells[_col(c.get("r"))] = " ".join((val or "").split())
                if any(cells.values()):
                    out.append((int(row.get("r")), [cells.get(i, "") for i in range(max(cells) + 1)]))
            if out:
                break  # data is on the first non-empty sheet
        return out


def read_budget_file(path: Path, expected_year: str) -> BudgetFile:
    rows = _sheet_rows(path)
    if len(rows) < 3:
        raise BudgetFileError("Budget sheet is empty.")
    title = rows[0][1][0]
    if expected_year not in title or "Budget" not in title:
        raise BudgetFileError(f"Title {title!r} does not name the year {expected_year}.")
    header = rows[1][1]
    if len(header) < 4 or not header[3]:
        raise BudgetFileError("Unexpected header row.")
    parsed: list[BudgetRow] = []
    grand_total: Decimal | None = None
    for row_number, cells in rows[2:]:
        cells = (cells + ["", "", "", ""])[:4]
        group, account, name, amount = cells
        try:
            value = Decimal(amount)
        except InvalidOperation as exc:
            raise BudgetFileError(f"Row {row_number}: amount {amount!r} is not a number.") from exc
        if value < 0 or value != value.quantize(Decimal("0.01")):
            raise BudgetFileError(f"Row {row_number}: invalid amount {amount!r}.")
        if not group and not account and not name:
            if grand_total is not None:
                raise BudgetFileError(f"Row {row_number}: second unlabelled total row.")
            grand_total = value
            continue
        if not _GROUP_RE.match(group) or not account.isdigit() or not name:
            raise BudgetFileError(f"Row {row_number}: unexpected row {cells!r}.")
        parsed.append(BudgetRow(row_number, group, int(account), name, value))
    if grand_total is not None and grand_total != sum(r.amount for r in parsed):
        raise BudgetFileError("The unlabelled total row does not equal the sum of the lines.")
    return BudgetFile(title, expected_year, header[3], parsed, grand_total)
