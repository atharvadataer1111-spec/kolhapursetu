"""Loading fund data: the official KMC budget files, and a separate, clearly labelled demo set.

    python -m app.cli import-kmc-budgets     # official budget estimates 2025-26 and 2026-27
    python -m app.cli load-demo-funds        # DEMO DATA ward allocations and projects (replaces earlier demo rows)
"""

import hashlib
import random
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.modules.funds import documents
from app.modules.funds.kmc_budget import read_budget_file, sha256_of
from app.modules.funds.models import (
    BudgetLine,
    DataSource,
    DevelopmentProject,
    DocumentKind,
    FinancialYear,
    FundAllocation,
    FundsAuditLog,
    Measure,
    ProjectCategory,
    ProjectDocument,
    ProjectStatus,
    ProjectStatusHistory,
    ProjectTransaction,
    Verification,
)
from app.modules.wards.models import Ward

VERIFIED_ON = date(2026, 12, 26)  # date the official files were downloaded and checked


@dataclass(frozen=True)
class OfficialBudget:
    code: str
    financial_year: str
    file_name: str
    sha256: str
    url: str
    title_mr: str


OFFICIAL_BUDGETS = (
    OfficialBudget(
        "kmc-budget-2025-26", "2025-26", "kmc/KMC_Budget_2025-26.xlsx",
        "543472fed73e7a21665142db14b5f66bf26b094f6b5e09fb4e46a4f05d768cd5",
        "https://web.kolhapurcorporation.gov.in/download/excel?fileName=KMC_Budget_2025-26.xlsx",
        "वार्षिक अंदाज पत्रक - सन २०२५-२६ (एक्सेल फॉरमॅट)",
    ),
    OfficialBudget(
        "kmc-budget-2026-27", "2026-27", "kmc/KMC_Budget_2026-27.xlsx",
        "474db9dfbd22ea2763a6faf8da01464854fe5c9ed2fe8a6afa3e4fef8c31fe0d",
        "https://web.kolhapurcorporation.gov.in/download/excel?fileName=KMC_Budget_2026-27.xlsx",
        "वार्षिक अंदाज पत्रक - सन २०२६-२७ (एक्सेल फॉरमॅट)",
    ),
)
BUDGET_PAGE = "https://web.kolhapurcorporation.gov.in/budgetFile"
DEMO_SOURCE_CODE = "ks-demo-dataset"


def fy_dates(code: str) -> tuple[date, date]:
    start = int(code[:4])
    if code != f"{start}-{(start + 1) % 100:02d}":
        raise ValueError(f"Invalid financial year {code!r}")
    return date(start, 4, 1), date(start + 1, 3, 31)


def ensure_financial_year(db: Session, code: str) -> FinancialYear:
    fy = db.scalar(select(FinancialYear).where(FinancialYear.code == code))
    if fy is None:
        start, end = fy_dates(code)
        fy = FinancialYear(code=code, start_date=start, end_date=end)
        db.add(fy)
        db.flush()
    return fy


def import_official_budgets(db: Session, settings: Settings) -> dict[str, int]:
    """Idempotent: replaces the lines of each official budget source with a fresh parse."""
    counts: dict[str, int] = {}
    for spec in OFFICIAL_BUDGETS:
        path: Path = settings.funds_sources_path / spec.file_name
        digest = sha256_of(path)
        if digest != spec.sha256:
            raise ValueError(f"{path.name}: checksum {digest} differs from the file downloaded from KMC; refusing to import.")
        parsed = read_budget_file(path, spec.financial_year)
        fy = ensure_financial_year(db, spec.financial_year)
        src = db.scalar(select(DataSource).where(DataSource.code == spec.code))
        if src is None:
            src = DataSource(code=spec.code, is_demo=False)
            db.add(src)
        src.title_en = f"Kolhapur Municipal Corporation — Annual Budget (वार्षिक अंदाज पत्रक) {spec.financial_year}, Excel file"
        src.title_mr = spec.title_mr
        src.publisher = "Kolhapur Municipal Corporation (official website)"
        src.url = spec.url
        src.file_name = path.name
        src.file_sha256 = digest
        src.retrieved_on = VERIFIED_ON
        src.last_verified_on = VERIFIED_ON
        src.notes = (
            f"Listed on {BUDGET_PAGE}. Sheet title: “{parsed.title}”. Amount column: “{parsed.amount_column}” (rupees). "
            "No publication date is printed in the file. Group titles are not printed; receipt/expenditure sides are "
            "Kolhapur Setu's reading of the group codes."
        )
        db.flush()
        db.execute(delete(BudgetLine).where(BudgetLine.source_id == src.id))
        for r in parsed.rows:
            db.add(BudgetLine(
                financial_year_id=fy.id, row_number=r.row_number, group_code=r.group_code, account_code=r.account_code,
                head_name_mr=r.head_name_mr, side=r.side, amount=r.amount, is_demo=False, source_id=src.id,
                verification_status=Verification.VERIFIED, last_verified_on=VERIFIED_ON,
            ))
        db.add(FundsAuditLog(entity="data_source", entity_id=str(src.id), action="import",
                             changes={"lines": len(parsed.rows), "sha256": digest, "financial_year": spec.financial_year}))
        counts[spec.financial_year] = len(parsed.rows)
    db.commit()
    return counts


# ---------------------------------------------------------------------------------------------
# DEMO DATA. Generated deterministically. Names are generic ("sample …"), locations are not real
# addresses, amounts are invented, nothing is verified, and the source is the demo source.
# ---------------------------------------------------------------------------------------------

_DEMO_WORKS: dict[ProjectCategory, tuple[tuple[str, str], ...]] = {
    ProjectCategory.ROADS: (("Sample road resurfacing work", "नमुना रस्ता पुनर्डांबरीकरण काम"),
                            ("Sample footpath repair work", "नमुना पदपथ दुरुस्ती काम")),
    ProjectCategory.DRAINAGE: (("Sample gutter construction work", "नमुना गटार बांधकाम काम"),
                               ("Sample storm-water drain cleaning", "नमुना पावसाळी नाला सफाई")),
    ProjectCategory.WATER_SUPPLY: (("Sample water pipeline replacement", "नमुना जलवाहिनी बदल काम"),),
    ProjectCategory.SANITATION: (("Sample public toilet repair", "नमुना सार्वजनिक शौचालय दुरुस्ती"),),
    ProjectCategory.STREETLIGHTS: (("Sample LED streetlight installation", "नमुना एलईडी पथदिवे बसवणे"),),
    ProjectCategory.PUBLIC_INFRASTRUCTURE: (("Sample bus shelter construction", "नमुना बस थांबा निवारा बांधकाम"),),
    ProjectCategory.GARDENS_PUBLIC_SPACES: (("Sample neighbourhood garden upgrade", "नमुना परिसर बाग सुधारणा"),),
    ProjectCategory.OTHER: (("Sample community hall repair", "नमुना समाज मंदिर दुरुस्ती"),),
}
_STATUS_PATHS: dict[ProjectStatus, tuple[ProjectStatus, ...]] = {
    ProjectStatus.PROPOSED: (ProjectStatus.PROPOSED,),
    ProjectStatus.APPROVED: (ProjectStatus.PROPOSED, ProjectStatus.APPROVED),
    ProjectStatus.TENDERED: (ProjectStatus.PROPOSED, ProjectStatus.APPROVED, ProjectStatus.TENDERED),
    ProjectStatus.IN_PROGRESS: (ProjectStatus.PROPOSED, ProjectStatus.APPROVED, ProjectStatus.TENDERED, ProjectStatus.IN_PROGRESS),
    ProjectStatus.ON_HOLD: (ProjectStatus.PROPOSED, ProjectStatus.APPROVED, ProjectStatus.IN_PROGRESS, ProjectStatus.ON_HOLD),
    ProjectStatus.COMPLETED: (ProjectStatus.PROPOSED, ProjectStatus.APPROVED, ProjectStatus.TENDERED, ProjectStatus.IN_PROGRESS, ProjectStatus.COMPLETED),
}


def _lakh(rng: random.Random, low: int, high: int) -> Decimal:
    """Random amount between low and high lakh rupees, rounded to ₹50,000."""
    return Decimal(rng.randrange(low * 2, high * 2 + 1) * 50_000)


def _share(amount: Decimal, rng: random.Random, low: float, high: float) -> Decimal:
    value = amount * Decimal(str(round(rng.uniform(low, high), 2)))
    return (value / 10_000).quantize(Decimal("1"), ROUND_HALF_UP) * 10_000


def load_demo_dataset(db: Session, settings: Settings) -> dict[str, int]:
    rng = random.Random(20261226)
    src = db.scalar(select(DataSource).where(DataSource.code == DEMO_SOURCE_CODE))
    if src is None:
        src = DataSource(code=DEMO_SOURCE_CODE, is_demo=True)
        db.add(src)
    src.title_en = "Kolhapur Setu demonstration dataset (DEMO DATA — not KMC figures)"
    src.title_mr = "कोल्हापूर सेतू प्रात्यक्षिक माहिती (डेमो डेटा — को.म.पा.ची आकडेवारी नाही)"
    src.publisher = "Kolhapur Setu prototype (generated)"
    src.notes = ("Invented figures for demonstrating the interface. No ward-wise allocations, project amounts or project "
                 "records were found in KMC's published sources, so none of these numbers are real.")
    db.flush()

    # Replace earlier demo records (only those from the demo source).
    demo_projects = select(DevelopmentProject.id).where(DevelopmentProject.source_id == src.id)
    db.execute(delete(ProjectStatusHistory).where(ProjectStatusHistory.project_id.in_(demo_projects)))
    db.execute(delete(ProjectTransaction).where(ProjectTransaction.project_id.in_(demo_projects)))
    old_docs = db.scalars(select(ProjectDocument).where(ProjectDocument.project_id.in_(demo_projects))).all()
    for d in old_docs:
        if d.stored_name:
            (settings.funds_documents_path / d.stored_name).unlink(missing_ok=True)
    db.execute(delete(ProjectDocument).where(ProjectDocument.project_id.in_(demo_projects)))
    db.execute(delete(DevelopmentProject).where(DevelopmentProject.source_id == src.id))
    db.execute(delete(FundAllocation).where(FundAllocation.source_id == src.id))
    db.flush()

    years = {c: ensure_financial_year(db, c) for c in ("2025-26", "2026-27")}
    wards = db.scalars(select(Ward.number).order_by(Ward.number)).all()
    categories = list(ProjectCategory)
    n_alloc = 0
    for w in wards:
        cats = rng.sample(categories, 4)
        for code, fy in years.items():
            for cat in cats:
                budgeted = _lakh(rng, 10, 150)
                approved = _share(budgeted, rng, 0.55, 1.0)
                values = {Measure.BUDGETED: budgeted, Measure.APPROVED: approved}
                if code == "2025-26":  # the later year has no releases/expenditure yet
                    released = _share(approved, rng, 0.3, 0.95)
                    values[Measure.RELEASED] = released
                    values[Measure.EXPENDITURE] = _share(released, rng, 0.4, 1.0)
                for measure, amount in values.items():
                    db.add(FundAllocation(financial_year_id=fy.id, ward_number=w, category=cat, measure=measure, amount=amount,
                                          is_demo=True, source_id=src.id, verification_status=Verification.UNVERIFIED,
                                          notes="DEMO DATA"))
                    n_alloc += 1

    statuses = [ProjectStatus.PROPOSED, ProjectStatus.APPROVED, ProjectStatus.TENDERED, ProjectStatus.IN_PROGRESS,
                ProjectStatus.IN_PROGRESS, ProjectStatus.ON_HOLD, ProjectStatus.COMPLETED, ProjectStatus.COMPLETED]
    n_proj = 0
    for w in wards:
        for i in range(2):
            cat = rng.choice(categories)
            name_en, name_mr = rng.choice(_DEMO_WORKS[cat])
            fy = years["2025-26"] if i == 0 or rng.random() < 0.5 else years["2026-27"]
            status = rng.choice(statuses) if fy.code == "2025-26" else rng.choice(statuses[:3])
            p = DevelopmentProject(
                code=f"DEMO-P{w:02d}-{i + 1}", name_en=f"{name_en} — Prabhag {w}", name_mr=f"{name_mr} — प्रभाग {w}",
                description_en=("DEMO DATA. A sample project record used to demonstrate how project information, "
                                "amounts and progress would be shown. It does not describe a real KMC work."),
                description_mr=("डेमो डेटा. प्रकल्पाची माहिती, रक्कम व प्रगती कशी दाखवली जाईल हे दाखवण्यासाठीची नमुना नोंद. "
                                "ती को.म.पा.च्या कोणत्याही खऱ्या कामाचे वर्णन करत नाही."),
                category=cat, ward_number=w, location=f"Sample location, Prabhag {w} (demo)", financial_year_id=fy.id,
                status=ProjectStatus.PROPOSED, is_demo=True, source_id=src.id, verification_status=Verification.UNVERIFIED,
            )
            db.add(p)
            db.flush()
            n_proj += 1
            budgeted = _lakh(rng, 8, 120)
            day = fy.start_date + timedelta(days=rng.randrange(0, 40))
            txs = [(Measure.BUDGETED, budgeted, fy.start_date)]
            path = _STATUS_PATHS[status]
            if ProjectStatus.APPROVED in path:
                approved = _share(budgeted, rng, 0.7, 1.0)
                txs.append((Measure.APPROVED, approved, day + timedelta(days=30)))
                if ProjectStatus.IN_PROGRESS in path:
                    released = _share(approved, rng, 0.4, 0.9 if status != ProjectStatus.COMPLETED else 1.0)
                    txs.append((Measure.RELEASED, released, day + timedelta(days=90)))
                    txs.append((Measure.EXPENDITURE, _share(released, rng, 0.5, 1.0), day + timedelta(days=150)))
            for kind, amount, when in txs:
                db.add(ProjectTransaction(project_id=p.id, kind=kind, amount=amount, transaction_date=when,
                                          reference_no=f"DEMO-{kind[:3].upper()}-{p.id:04d}", description="DEMO DATA",
                                          is_demo=True, source_id=src.id))
            evidence = None
            if status == ProjectStatus.COMPLETED:
                data = documents.demo_placeholder_png(p.name_en)
                stored = documents._write(settings.funds_documents_path, data, ".png")
                evidence = ProjectDocument(
                    project_id=p.id, kind=DocumentKind.COMPLETION_EVIDENCE, title_en="Completion evidence placeholder (DEMO DATA)",
                    title_mr="पूर्णत्वाच्या पुराव्याची नमुना प्रतिमा (डेमो डेटा)", stored_name=stored, original_name="demo-placeholder.png",
                    content_type="image/png", size_bytes=len(data), sha256=hashlib.sha256(data).hexdigest(),
                    credit="Generated placeholder — not a photograph", is_demo=True, source_id=src.id,
                )
                db.add(evidence)
                db.flush()
            prev = None
            for step, st in enumerate(path):
                db.add(ProjectStatusHistory(
                    project_id=p.id, from_status=prev, to_status=st, reported_on=fy.start_date + timedelta(days=45 * step),
                    remarks="DEMO DATA", evidence_document_id=evidence.id if st == ProjectStatus.COMPLETED else None,
                    source_id=src.id,
                ))
                prev = st
            p.status = status
            if status in (ProjectStatus.IN_PROGRESS, ProjectStatus.ON_HOLD, ProjectStatus.COMPLETED):
                p.start_date = day + timedelta(days=100)
                p.progress_percent = 100 if status == ProjectStatus.COMPLETED else rng.randrange(10, 90, 5)
                p.progress_reported_on = date(2026, 12, 1)
            if status == ProjectStatus.COMPLETED:
                p.completion_date = p.start_date + timedelta(days=rng.randrange(60, 200))
    db.add(FundsAuditLog(entity="data_source", entity_id=str(src.id), action="import",
                         changes={"demo": True, "allocations": n_alloc, "projects": n_proj}))
    db.commit()
    return {"allocations": n_alloc, "projects": n_proj}
