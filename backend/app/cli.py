"""Administrative commands (local use only; there is no web UI for assigning roles).

  python -m app.cli sync-reference-data
  python -m app.cli create-user --mobile 9876500001 --name "Demo Admin" --role admin [--ward 10]
  python -m app.cli set-role --mobile 9876500001 --role citizen|official|admin [--ward N]
  python -m app.cli import-kmc-budgets
  python -m app.cli authorize-profile --mobile 98... --profile mayor|deputy_mayor|commissioner|nagarsevak|department [--representative w10-d] [--department water_supply] --note "who approved it and why"
  python -m app.cli list-profiles
  python -m app.cli revoke-profile --id 3 --note "why"
  python -m app.cli load-demo-funds
"""

import argparse
import sys

from sqlalchemy import select

from app.core.config import get_settings
from app.core.permissions import ROLES
from app.database.session import get_sessionmaker
from app.modules.users.models import User
from app.modules.users.schemas import MOBILE_PATTERN
from app.modules.wards.models import Ward
from app.modules.wards.service import sync_reference_data


def _authorize(db, args) -> int:
    from app.modules.mayor import profiles
    from app.modules.mayor.models import ProfileType

    user = db.scalar(select(User).where(User.mobile == args.mobile))
    if user is None or not user.is_active:
        print("No active account with this mobile number (create-user first).", file=sys.stderr)
        return 1
    if get_settings().environment == "production" and not args.official_reference:
        print("Refusing to create demonstration access in production.", file=sys.stderr)
        return 1
    try:
        a = profiles.grant(db, user, ProfileType(args.profile), args.representative, args.note, args.official_reference, args.department)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(f"Authorisation {a.id}: {a.profile_type} ({'DEMONSTRATION access' if a.is_demo else 'official'}).")
    return 0


def _profiles(db, args) -> int:
    from app.modules.mayor import profiles
    from app.modules.mayor.models import ProfileAuthorization

    if args.cmd == "list-profiles":
        for a in db.scalars(select(ProfileAuthorization).order_by(ProfileAuthorization.id)):
            state = "revoked" if a.revoked_at else "valid" if profiles.is_valid(a, get_settings()) else "not valid now"
            print(f"{a.id}: {a.profile_type} {profiles.sort_code(a)} -> account ******{a.user.mobile[-4:]} "
                  f"[{'demonstration' if a.is_demo else 'official'}, {state}]")
        return 0
    try:
        profiles.revoke(db, args.id, args.note)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print("Revoked.")
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m app.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("sync-reference-data", help="Load shared/representatives.json into wards/representatives/offices")
    cu = sub.add_parser("create-user", help="Create a user with a given role")
    cu.add_argument("--mobile", required=True)
    cu.add_argument("--name", required=True)
    cu.add_argument("--role", choices=ROLES, default="citizen")
    cu.add_argument("--ward", type=int)
    sr = sub.add_parser("set-role", help="Change an existing user's role")
    sr.add_argument("--mobile", required=True)
    sr.add_argument("--role", choices=ROLES, required=True)
    sr.add_argument("--ward", type=int)
    sub.add_parser("import-kmc-budgets", help="Import the official KMC budget estimate files in data/sources/kmc (checksums verified)")
    sub.add_parser("load-demo-funds", help="(Re)load the clearly labelled DEMO fund dataset (never mixed with official records)")
    ap = sub.add_parser("authorize-profile", help="Authorise an existing account for ONE official profile (demonstration access unless --official-reference)")
    ap.add_argument("--mobile", required=True)
    ap.add_argument("--profile", choices=("mayor", "deputy_mayor", "commissioner", "nagarsevak", "department"), required=True)
    ap.add_argument("--representative", help="corporator code such as w10-d (nagarsevak profile only)")
    ap.add_argument("--department", help="department code such as water_supply (department desk profile only; names no person)")
    ap.add_argument("--note", required=True, help="who approved this access and why (kept with the authorisation)")
    ap.add_argument("--official-reference", help="the official document that authorises REAL access; without it the access is labelled demonstration")
    rp = sub.add_parser("revoke-profile", help="Withdraw an authorisation (takes effect on the next request)")
    rp.add_argument("--id", type=int, required=True)
    rp.add_argument("--note", required=True)
    sub.add_parser("list-profiles", help="List profile authorisations (mobile numbers are masked)")
    args = p.parse_args(argv)

    import re

    settings = get_settings()
    with get_sessionmaker()() as db:
        if args.cmd == "sync-reference-data":
            r = sync_reference_data(db, settings.reference_data_path)
            print(f"Synced {r.wards} wards, {r.corporators} corporators, {r.officials} official(s), {r.offices} offices; retired {r.retired}.")
            return 0
        if args.cmd in ("import-kmc-budgets", "load-demo-funds"):
            from app.modules.funds import seed

            if args.cmd == "import-kmc-budgets":
                counts = seed.import_official_budgets(db, settings)
                print("Imported official budget lines: " + ", ".join(f"{k}: {v}" for k, v in counts.items()))
            else:
                if settings.environment == "production":
                    print("Refusing to load demo data in production.", file=sys.stderr)
                    return 1
                counts = seed.load_demo_dataset(db, settings)
                print(f"Loaded DEMO data: {counts['allocations']} allocations, {counts['projects']} projects.")
            return 0
        if args.cmd in ("revoke-profile", "list-profiles"):
            return _profiles(db, args)
        if not re.fullmatch(MOBILE_PATTERN, args.mobile):
            print("Invalid mobile number (10 digits starting 6-9).", file=sys.stderr)
            return 2
        if getattr(args, "ward", None) is not None and db.get(Ward, args.ward) is None:
            print(f"Prabhag {args.ward} not found (run sync-reference-data first).", file=sys.stderr)
            return 2
        if args.cmd == "authorize-profile":
            return _authorize(db, args)
        user = db.scalar(select(User).where(User.mobile == args.mobile))
        if args.cmd == "create-user":
            if user is not None:
                print("A user with this mobile already exists.", file=sys.stderr)
                return 1
            db.add(User(mobile=args.mobile, name=args.name, role=args.role, home_ward_number=args.ward))
        else:
            if user is None:
                print("User not found.", file=sys.stderr)
                return 1
            user.role = args.role
            if args.ward is not None:
                user.home_ward_number = args.ward
        db.commit()
        print("Done.")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
