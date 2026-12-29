"""Export the fund records for the offline Android app.

    cd backend; .venv\\Scripts\\python.exe -m scripts.export_offline_seed

Reads only (nothing is changed). Writes:
  mobile/src/offline/seed/funds.json        official KMC budget lines + the labelled demo dataset
  mobile/seed-docs/<name>.png               generated demo placeholder images

Money is exported as an integer number of paise, so the app never does decimal arithmetic on floats.
No users, sessions, complaints or ideas are exported: personal data stays in the development database.
"""

import json
import shutil
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

from sqlalchemy import select

from app.core.config import get_settings
from app.database.session import get_sessionmaker
from app.modules.funds.models import (
    BudgetLine,
    DataSource,
    DevelopmentProject,
    FinancialYear,
    FundAllocation,
    ProjectDocument,
    ProjectStatusHistory,
    ProjectTransaction,
)

ROOT = Path(__file__).resolve().parents[2]
OUT_JSON = ROOT / "mobile" / "src" / "offline" / "seed" / "funds.json"
OUT_DOCS = ROOT / "mobile" / "seed-docs"


def paise(v) -> int:
    p = Decimal(v) * 100
    if p != p.to_integral_value():
        raise ValueError(f"not a whole number of paise: {v}")
    return int(p)


def plain(v):
    if isinstance(v, (date, datetime)):
        return v.isoformat()
    return v


def rows(items, *cols):
    return [[plain(getattr(i, c)) for c in cols] for i in items]


def main() -> None:
    settings = get_settings()
    with get_sessionmaker()() as db:
        # Test runs may have added admin records; export only the official imports and the generated demo set.
        sources = db.scalars(select(DataSource).where(DataSource.code.in_(("kmc-budget-2025-26", "kmc-budget-2026-27", "ks-demo-dataset"))).order_by(DataSource.id)).all()
        ids = [s.id for s in sources]
        years = db.scalars(select(FinancialYear).where(FinancialYear.code.in_(("2025-26", "2026-27"))).order_by(FinancialYear.id)).all()
        lines = db.scalars(select(BudgetLine).where(BudgetLine.source_id.in_(ids)).order_by(BudgetLine.id)).all()
        allocs = db.scalars(select(FundAllocation).where(FundAllocation.source_id.in_(ids)).order_by(FundAllocation.id)).all()
        projects = db.scalars(select(DevelopmentProject).where(DevelopmentProject.source_id.in_(ids)).order_by(DevelopmentProject.id)).all()
        pids = [p.id for p in projects]
        txs = db.scalars(select(ProjectTransaction).where(ProjectTransaction.project_id.in_(pids)).order_by(ProjectTransaction.id)).all()
        docs = db.scalars(select(ProjectDocument).where(ProjectDocument.project_id.in_(pids)).order_by(ProjectDocument.created_at)).all()
        hist = db.scalars(select(ProjectStatusHistory).where(ProjectStatusHistory.project_id.in_(pids)).order_by(ProjectStatusHistory.id)).all()

        OUT_DOCS.mkdir(parents=True, exist_ok=True)
        for old in OUT_DOCS.glob("*.png"):
            old.unlink()
        for d in docs:
            if d.stored_name:
                shutil.copyfile(settings.funds_documents_path / d.stored_name, OUT_DOCS / d.stored_name)

        out = {
            "sources": rows(sources, "id", "code", "title_en", "title_mr", "publisher", "is_demo", "url", "file_name", "file_sha256",
                            "published_on", "retrieved_on", "last_verified_on", "notes"),
            "years": rows(years, "id", "code", "start_date", "end_date"),
            "budget_lines": [[x.id, x.financial_year_id, x.row_number, x.group_code, x.account_code, x.head_name_mr, x.side, paise(x.amount),
                              x.source_id, x.verification_status, plain(x.last_verified_on)] for x in lines],
            "allocations": [[x.id, x.financial_year_id, x.ward_number, x.category, x.measure, paise(x.amount), x.is_demo, x.source_id,
                             x.verification_status, plain(x.last_verified_on), x.notes] for x in allocs],
            "projects": rows(projects, "id", "code", "name_en", "name_mr", "description_en", "description_mr", "category", "ward_number", "location",
                             "financial_year_id", "status", "start_date", "completion_date", "progress_percent", "progress_reported_on", "is_demo",
                             "source_id", "verification_status", "last_verified_on", "record_date"),
            "transactions": [[x.id, x.project_id, x.kind, paise(x.amount), plain(x.transaction_date), x.reference_no, x.description,
                              str(x.document_id) if x.document_id else None, x.is_demo, x.source_id, x.verification_status, plain(x.last_verified_on)] for x in txs],
            "documents": [[str(x.id), x.project_id, x.kind, x.title_en, x.title_mr, x.url, x.stored_name, x.original_name, x.content_type, x.size_bytes,
                           x.credit, plain(x.record_date), x.is_demo, x.source_id, x.verification_status, plain(x.created_at)] for x in docs],
            "history": [[x.id, x.project_id, x.from_status, x.to_status, plain(x.reported_on), plain(x.changed_at), x.remarks,
                         str(x.evidence_document_id) if x.evidence_document_id else None, x.source_id] for x in hist],
        }
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print({k: len(v) for k, v in out.items()}, OUT_JSON.stat().st_size)


if __name__ == "__main__":
    main()
