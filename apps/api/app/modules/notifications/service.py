import html
import uuid
from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.modules.notifications import channels
from app.modules.notifications.models import DevicePushToken, Notification
from app.modules.notifications.email import queue_email
from app.modules.identity.models import User


def notify(
    session: Session,
    *,
    tenant_id: uuid.UUID,
    user_ids: Iterable[uuid.UUID | None],
    kind: str,
    title: str,
    body: str | None = None,
    link: str | None = None,
    entity_type: str | None = None,
    entity_id: str | None = None,
    dedupe_key: str | None = None,
    push: bool = False,
    email: bool = False,
) -> list[Notification]:
    created: list[Notification] = []
    for uid in {u for u in user_ids if u}:
        if dedupe_key and session.scalar(
            select(Notification.id).where(Notification.user_id == uid, Notification.dedupe_key == dedupe_key)
        ):
            continue
        n = Notification(
            tenant_id=tenant_id, user_id=uid, kind=kind, title=title, body=body, link=link,
            entity_type=entity_type, entity_id=entity_id, dedupe_key=dedupe_key,
        )
        session.add(n)
        created.append(n)
    session.flush()
    if push and created:
        tokens = list(
            session.scalars(
                select(DevicePushToken.token).where(
                    DevicePushToken.user_id.in_([n.user_id for n in created]), DevicePushToken.revoked_at.is_(None)
                )
            )
        )
        channels.push_channel.send(tokens, title=title, body=body, data={"link": link, "kind": kind})
    if email and created:
        recipients = session.scalars(
            select(User).where(User.id.in_([n.user_id for n in created]), User.is_active.is_(True))
        ).all()
        for recipient in recipients:
            address = recipient.email
            if not address:
                continue
            email_body = body or title
            safe_title = html.escape(title)
            safe_body = html.escape(email_body)
            web_url = get_settings().web_app_url.rstrip("/")
            href = f"{web_url}{link}" if link and link.startswith("/") else web_url
            queue_email(
                session, tenant_id=tenant_id, to=address, subject=title,
                text=f"{email_body}\n\nOpen LandForge: {href}",
                html_body=f'<p><strong>{safe_title}</strong></p><p>{safe_body}</p><p><a href="{html.escape(href, quote=True)}">Open LandForge</a></p>',
            )
    return created
