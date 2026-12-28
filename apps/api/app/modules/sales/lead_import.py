"""CSV and Excel (.xlsx) parser and bulk lead importer."""

import csv
import io
import re
import uuid
import xml.etree.ElementTree as ET
from datetime import timedelta
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.db import utcnow
from app.core.errors import ValidationFailed
from app.modules.audit import service as audit
from app.modules.identity.models import Tenant
from app.modules.sales.models import Broker, Lead, Project

MAX_IMPORT_ROWS = 10_000
MAX_REPORTED_ERRORS = 50

_HEADER_ALIASES: dict[str, str] = {
    "name": "name",
    "full_name": "name",
    "lead_name": "name",
    "buyer_name": "name",
    "email": "email",
    "email_address": "email",
    "e_mail": "email",
    "phone": "phone",
    "phone_number": "phone",
    "mobile": "phone",
    "mobile_number": "phone",
    "contact": "phone",
    "source": "source",
    "lead_source": "source",
    "project": "project_code",
    "project_code": "project_code",
    "project_id": "project_id",
    "broker_referral_code": "broker_referral_code",
    "referral_code": "broker_referral_code",
    "broker_code": "broker_referral_code",
    "notes": "notes",
    "note": "notes",
    "remarks": "notes",
    "comments": "notes",
    "platform": "platform",
    "city": "city",
    "job_title": "job_title",
    "work_phone_number": "work_phone_number",
    "campaign_name": "campaign_name",
    "adset_name": "adset_name",
    "ad_name": "ad_name",
    "form_name": "form_name",
}


def _normalize_header(raw: Any) -> str:
    if raw is None:
        return ""
    key = re.sub(r"[^a-z0-9]+", "_", str(raw).strip().lower()).strip("_")
    return _HEADER_ALIASES.get(key, key)


def _cell_str(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return str(value)
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if value.is_integer():
            return str(int(value))
        return str(value).strip() or None
    text = str(value).strip()
    return text or None


def _parse_csv(raw: bytes) -> list[tuple[int, dict[str, str | None]]]:
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("latin-1")

    reader = csv.reader(io.StringIO(text))
    raw_headers = next(reader, None)
    if not raw_headers:
        raise ValidationFailed("CSV file is empty")

    headers = [_normalize_header(h) for h in raw_headers]
    if "name" not in headers:
        raise ValidationFailed("Missing required 'name' column in CSV header")

    rows: list[tuple[int, dict[str, str | None]]] = []
    for row_num, values in enumerate(reader, start=2):
        if not any(_cell_str(v) is not None for v in values):
            continue
        if len(rows) >= MAX_IMPORT_ROWS:
            raise ValidationFailed(f"Import exceeds maximum of {MAX_IMPORT_ROWS} rows")
        record: dict[str, str | None] = {}
        for idx, header in enumerate(headers):
            if not header:
                continue
            val = _cell_str(values[idx]) if idx < len(values) else None
            if header not in record or record[header] is None:
                record[header] = val
        rows.append((row_num, record))
    return rows


def _parse_xlsx(raw: bytes) -> list[tuple[int, dict[str, str | None]]]:
    try:
        import openpyxl
    except ImportError as exc:
        raise ValidationFailed("Excel (.xlsx) support requires openpyxl to be installed") from exc

    wb = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    try:
        ws = wb.active
        if ws is None:
            raise ValidationFailed("Excel workbook has no active worksheet")

        row_iter = ws.iter_rows(values_only=True)
        raw_headers = next(row_iter, None)
        while raw_headers is not None and not any(_cell_str(v) is not None for v in raw_headers):
            raw_headers = next(row_iter, None)

        if not raw_headers:
            raise ValidationFailed("Excel worksheet is empty")

        headers = [_normalize_header(h) for h in raw_headers]
        if "name" not in headers:
            raise ValidationFailed("Missing required 'name' column in Excel header")

        rows: list[tuple[int, dict[str, str | None]]] = []
        for row_num, values in enumerate(row_iter, start=2):
            if not any(_cell_str(v) is not None for v in values):
                continue
            if len(rows) >= MAX_IMPORT_ROWS:
                raise ValidationFailed(f"Import exceeds maximum of {MAX_IMPORT_ROWS} rows")
            record: dict[str, str | None] = {}
            for idx, header in enumerate(headers):
                if not header:
                    continue
                val = _cell_str(values[idx]) if idx < len(values) else None
                if header not in record or record[header] is None:
                    record[header] = val
            rows.append((row_num, record))
        return rows
    finally:
        wb.close()


def _parse_spreadsheetml_xml(raw: bytes) -> list[tuple[int, dict[str, str | None]]]:
    if b"<!DOCTYPE" in raw[:2048].upper() or b"<!ENTITY" in raw[:2048].upper():
        raise ValidationFailed("XML DOCTYPE/ENTITY declarations are not allowed")

    try:
        root = ET.fromstring(raw)
    except ET.ParseError as exc:
        raise ValidationFailed(f"Invalid Excel XML file: {exc}") from exc

    ss_ns = "urn:schemas-microsoft-com:office:spreadsheet"
    ns_index = f"{{{ss_ns}}}Index"

    def _local(tag: str) -> str:
        return tag.split("}", 1)[-1] if "}" in tag else tag

    table = None
    for elem in root.iter():
        if _local(elem.tag) == "Table":
            table = elem
            break
    if table is None:
        raise ValidationFailed("Excel XML file contains no <Table> element")

    raw_rows: list[list[str | None]] = []
    for row_elem in table:
        if _local(row_elem.tag) != "Row":
            continue
        cells: list[str | None] = []
        col_idx = 0
        for cell_elem in row_elem:
            if _local(cell_elem.tag) != "Cell":
                continue
            explicit_idx = cell_elem.attrib.get(ns_index) or cell_elem.attrib.get("Index")
            if explicit_idx:
                try:
                    target_idx = int(explicit_idx) - 1
                    while col_idx < target_idx:
                        cells.append(None)
                        col_idx += 1
                except ValueError:
                    pass
            data_val: str | None = None
            for child in cell_elem:
                if _local(child.tag) == "Data":
                    data_val = _cell_str("".join(child.itertext()))
                    break
            cells.append(data_val)
            col_idx += 1
        raw_rows.append(cells)

    header_row_idx = None
    for idx, cells in enumerate(raw_rows):
        if any(c is not None for c in cells):
            header_row_idx = idx
            break
    if header_row_idx is None:
        raise ValidationFailed("Excel XML worksheet is empty")

    headers = [_normalize_header(h) for h in raw_rows[header_row_idx]]
    if "name" not in headers:
        raise ValidationFailed("Missing required 'name' or 'full_name' column in Excel XML header")

    rows: list[tuple[int, dict[str, str | None]]] = []
    for offset, values in enumerate(raw_rows[header_row_idx + 1 :], start=header_row_idx + 2):
        if not any(v is not None for v in values):
            continue
        if len(rows) >= MAX_IMPORT_ROWS:
            raise ValidationFailed(f"Import exceeds maximum of {MAX_IMPORT_ROWS} rows")
        record: dict[str, str | None] = {}
        for idx, header in enumerate(headers):
            if not header:
                continue
            val = values[idx] if idx < len(values) else None
            if header not in record or record[header] is None:
                record[header] = val
        rows.append((offset, record))
    return rows


def is_spreadsheetml_xml(raw: bytes) -> bool:
    head = raw.lstrip()[:512]
    return b"<Workbook" in head or b"urn:schemas-microsoft-com:office:spreadsheet" in head


def parse_lead_file(filename: str, raw: bytes) -> list[tuple[int, dict[str, str | None]]]:
    """Parse a CSV, XLSX, or Excel SpreadsheetML XML (.xls/.xml) file."""
    if is_spreadsheetml_xml(raw):
        return _parse_spreadsheetml_xml(raw)
    lower = (filename or "").lower()
    if lower.endswith(".csv"):
        return _parse_csv(raw)
    if lower.endswith(".xlsx") or lower.endswith(".xlsm"):
        return _parse_xlsx(raw)
    if lower.endswith(".xls"):
        raise ValidationFailed("Legacy binary .xls files are not supported; please save as .xlsx, .csv, or Excel XML")
    if lower.endswith(".xml"):
        return _parse_spreadsheetml_xml(raw)
    raise ValidationFailed("Unsupported file format; upload a .csv, .xlsx, or Excel XML (.xls/.xml) file")


def import_leads_from_bytes(
    session: Session,
    *,
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    branch_id: uuid.UUID | None,
    filename: str,
    raw: bytes,
    default_source: str = "direct",
    default_project_id: uuid.UUID | None = None,
    default_assigned_to_id: uuid.UUID | None = None,
    job_id: uuid.UUID | None = None,
) -> dict[str, Any]:
    """Parse a lead spreadsheet and insert valid, non-duplicate leads for a tenant."""
    parsed_rows = parse_lead_file(filename, raw)
    tenant = session.get(Tenant, tenant_id)
    attr_days = int((tenant.settings or {}).get("lead_attribution_days", 60)) if tenant else 60
    attr_days = max(1, min(attr_days, 90))

    projects_by_id: dict[uuid.UUID, Project] = {}
    projects_by_code: dict[str, Project] = {}
    for proj in session.scalars(select(Project).where(Project.tenant_id == tenant_id)):
        projects_by_id[proj.id] = proj
        if proj.code:
            projects_by_code[proj.code.strip().lower()] = proj

    brokers_by_code: dict[str, Broker] = {}
    for broker in session.scalars(
        select(Broker).where(Broker.tenant_id == tenant_id, Broker.is_active.is_(True))
    ):
        if broker.referral_code:
            brokers_by_code[broker.referral_code.strip().lower()] = broker

    default_project = projects_by_id.get(default_project_id) if default_project_id else None

    seen_emails: set[str] = set()
    seen_phones: set[str] = set()
    created = 0
    skipped = 0
    failed = 0
    errors: list[dict[str, Any]] = []

    def _record_error(row_num: int, reason: str, kind: str = "error") -> None:
        if len(errors) < MAX_REPORTED_ERRORS:
            errors.append({"row": row_num, "kind": kind, "reason": reason})

    for row_num, row in parsed_rows:
        name = (row.get("name") or "").strip()
        if len(name) < 2 or len(name) > 200:
            failed += 1
            _record_error(row_num, "Name must be between 2 and 200 characters")
            continue

        email = row.get("email").lower().strip() if row.get("email") else None
        phone = row.get("phone").strip() if row.get("phone") else None
        if not email and not phone:
            failed += 1
            _record_error(row_num, "Lead requires an email address or phone number")
            continue

        if (email and email in seen_emails) or (phone and phone in seen_phones):
            skipped += 1
            _record_error(row_num, "Duplicate email or phone within import file", kind="duplicate")
            continue

        dup_conditions = []
        if email:
            dup_conditions.append(Lead.email == email)
        if phone:
            dup_conditions.append(Lead.phone == phone)
        existing = session.scalar(
            select(Lead.id).where(Lead.tenant_id == tenant_id, or_(*dup_conditions))
        )
        if existing is not None:
            skipped += 1
            if email:
                seen_emails.add(email)
            if phone:
                seen_phones.add(phone)
            _record_error(row_num, "Lead with this email or phone already exists", kind="duplicate")
            continue

        project = default_project
        if row.get("project_id"):
            try:
                pid = uuid.UUID(row["project_id"])
            except ValueError:
                failed += 1
                _record_error(row_num, f"Invalid project_id '{row['project_id']}'")
                continue
            project = projects_by_id.get(pid)
            if project is None:
                failed += 1
                _record_error(row_num, f"Project '{row['project_id']}' not found")
                continue
        elif row.get("project_code"):
            project = projects_by_code.get(row["project_code"].strip().lower())
            if project is None:
                failed += 1
                _record_error(row_num, f"Project code '{row['project_code']}' not found")
                continue

        broker = None
        if row.get("broker_referral_code"):
            broker = brokers_by_code.get(row["broker_referral_code"].strip().lower())
            if broker is None:
                failed += 1
                _record_error(row_num, f"Active broker referral code '{row['broker_referral_code']}' not found")
                continue

        source = (row.get("source") or row.get("platform") or default_source or "direct").strip()[:40] or "direct"
        notes = row.get("notes")
        if not notes:
            extra_parts = []
            if row.get("city"):
                extra_parts.append(f"City: {row['city']}")
            if row.get("job_title"):
                extra_parts.append(f"Job: {row['job_title']}")
            if row.get("work_phone_number") and row["work_phone_number"] != phone:
                extra_parts.append(f"Work phone: {row['work_phone_number']}")
            if row.get("campaign_name"):
                extra_parts.append(f"Campaign: {row['campaign_name']}")
            if row.get("adset_name"):
                extra_parts.append(f"Adset: {row['adset_name']}")
            if row.get("form_name"):
                extra_parts.append(f"Form: {row['form_name']}")
            if extra_parts:
                notes = " | ".join(extra_parts)

        try:
            with session.begin_nested():
                lead = Lead(
                    tenant_id=tenant_id,
                    branch_id=(project.branch_id if project else None) or branch_id,
                    created_by_id=user_id,
                    name=name,
                    email=email,
                    phone=phone,
                    source=source,
                    broker_id=broker.id if broker else None,
                    project_id=project.id if project else None,
                    assigned_to_id=default_assigned_to_id,
                    attribution_expires_at=utcnow() + timedelta(days=attr_days) if broker else None,
                    notes=notes,
                )
                session.add(lead)
                session.flush()
                audit.record(
                    session,
                    None,
                    "lead.created",
                    "lead",
                    lead.id,
                    tenant_id=tenant_id,
                    metadata={
                        "source": lead.source,
                        "import_job_id": str(job_id) if job_id else None,
                        "imported_by": str(user_id),
                    },
                )
        except Exception as exc:  # noqa: BLE001
            failed += 1
            _record_error(row_num, f"Database error: {exc}")
            continue

        if email:
            seen_emails.add(email)
        if phone:
            seen_phones.add(phone)
        created += 1

    audit.record(
        session,
        None,
        "lead.import_completed",
        "background_job",
        job_id or uuid.uuid4(),
        tenant_id=tenant_id,
        metadata={
            "filename": filename,
            "imported_by": str(user_id),
            "total_rows": len(parsed_rows),
            "created": created,
            "skipped": skipped,
            "failed": failed,
        },
    )

    return {
        "filename": filename,
        "total_rows": len(parsed_rows),
        "created": created,
        "skipped": skipped,
        "failed": failed,
        "errors": errors,
        "errors_truncated": (skipped + failed) > len(errors),
    }
