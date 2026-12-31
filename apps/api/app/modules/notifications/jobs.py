"""Background delivery for optional notification channels."""

from app.core.jobs import BackgroundJob, job_handler
from app.modules.notifications.channels import email_channel


@job_handler("notifications.send_email")
def send_email(_session, job: BackgroundJob) -> dict:
    payload = job.payload
    email_channel.send(
        payload["to"], subject=payload["subject"], body=payload["text"],
        html=payload.get("html"), idempotency_key=str(job.id),
        provider=payload.get("provider"),
    )
    return {"sent": True}
