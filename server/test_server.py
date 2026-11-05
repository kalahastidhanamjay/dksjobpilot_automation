"""Real DKsJobPilot backend with only the OUTSIDE services stubbed, for end-to-end tests.

Real: routes, auth, sessions, OTP logic, database, pipeline, PDF generation.
Stubbed: the LLM, Gmail sending and SMTP, so tests are fast, free, repeatable and never email anyone.
A /api/__test__ router gives tests what a real user would get elsewhere (e.g. the OTP from their inbox).
This file is never used in production: it lives outside the backend project.
"""
import io
import os
import re
import sys
import tempfile
from datetime import timedelta
from pathlib import Path

WEB_PORT = os.environ.get("WEB_PORT", "5199")
for _name in ("E2E_SECRET_KEY", "E2E_ENCRYPTION_KEY"):
    if not os.environ.get(_name):
        sys.exit(f"{_name} is not set. Copy .env.example to .env in the e2e project and fill it in.")
# Everything the backend reads is set here, BEFORE it loads: its own .env (real API keys, SMTP password,
# production session keys) never overrides a variable that already exists, so none of it reaches the tests.
os.environ.update(
    DATABASE_URL=f"sqlite:///{Path(tempfile.mkdtemp()).as_posix()}/e2e.db",
    BASE_URL=f"http://localhost:{WEB_PORT}",  # plain http, so the session cookie isn't Secure-only
    SECRET_KEY=os.environ["E2E_SECRET_KEY"],
    ENCRYPTION_KEY=os.environ["E2E_ENCRYPTION_KEY"],
    LLM_PROVIDER="gemini", LLM_MODEL="stub", GEMINI_API_KEY="", OPENAI_API_KEY="", GROQ_API_KEY="",
    GOOGLE_CLIENT_SECRETS_FILE="config/does-not-exist.json",
    TELEGRAM_BOT_TOKEN="", TELEGRAM_BOT_USERNAME="",
    SMTP_HOST="", SMTP_USER="", SMTP_PASSWORD="", MAIL_FROM="",
)
sys.path.insert(0, os.environ["BACKEND_DIR"])

import uvicorn  # noqa: E402
from docx import Document  # noqa: E402
from fastapi import APIRouter, Response  # noqa: E402
from fpdf import FPDF  # noqa: E402
from pydantic import BaseModel  # noqa: E402

from app.db import session_scope  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Application, Job, User, utcnow  # noqa: E402
from app.services import gmail, llm, mailer, pipeline  # noqa: E402

OUTBOX: list[dict] = []
SENT: list[dict] = []
SCORES: dict[tuple[str, str], int] = {}


# ---------- stubs: behaviour is driven by "Key: value" lines in the job post ----------

def _field(text: str, key: str, default: str = "") -> str:
    m = re.search(rf"^{key}:\s*(.+)$", text, re.M)
    return m.group(1).strip() if m else default


def extract_job(raw: str, url: str = "") -> llm.JobPosting:
    if "LLMFAIL" in raw:
        raise llm.LLMError("All AI models busy, try again later")
    email = _field(raw, "Apply")
    title, company = _field(raw, "Title", "QA Engineer"), _field(raw, "Company", "Acme")
    SCORES[(company, title)] = int(_field(raw, "Score", "85"))
    return llm.JobPosting(
        is_job_posting="NOTAJOB" not in raw, title=title, company=company,
        location=_field(raw, "Location", "Bangalore"), experience_required="3-5 years",
        skills=[s.strip() for s in _field(raw, "Skills", "Selenium, Java").split(",")], summary="A test role.",
        apply_method="email" if email else "portal", apply_email=email, apply_url=_field(raw, "Link"), apply_instructions="",
        recruiter_name=_field(raw, "Recruiter"), recruiter_phone=_field(raw, "Phone") or ("11111 22222" if "INVENT_PHONE" in raw else ""),  # INVENT_PHONE = AI hallucinates a number
    )


def score_match(job: llm.JobPosting, profile, resumes) -> llm.MatchScore:
    return llm.MatchScore(score=SCORES.get((job.company, job.title), 85), reasons=["Strong Selenium experience"],
                          red_flags=["No Cypress experience shown"], best_resume_label=resumes[0].label if resumes else "")


def tailor_resume(job: llm.JobPosting, profile, resume, confirmed: list[str]) -> llm.TailoredResume:
    return llm.TailoredResume(
        full_name=profile.full_name or "Test User", phone="9000000000", email="t@example.com", location="Pune", links=[],
        headline="SDET", summary="Automation engineer.", skills=[llm.SkillGroup(category="Automation", items=["Selenium", *confirmed])],
        experience=[], projects=[], education=[], certifications=[],
        missing_skills=[s for s in ("Cypress", "Python") if s not in confirmed],
    )


def extract_profile(text: str) -> llm.ResumeProfile:
    return llm.ResumeProfile(
        full_name="Resume Person", phone="9876543210", email="r@example.com", location="Hyderabad", experience_years=3.5,
        current_title="SDET", current_company="Samsara Soft", current_ctc="", expected_ctc="", notice_period="",
        skills=["Selenium", "Playwright"], target_roles=["SDET"], links=["https://example.com/me"], summary="Automation engineer.",
    )


def chat_about_job(context: str, history: list, message: str, can_edit: bool) -> llm.ChatReply:
    rewrite = can_edit and "shorter" in message.lower()
    return llm.ChatReply(
        reply=f"Stub answer to: {message}", updated_score=95 if "cypress" in message.lower() else -1,
        score_change_reason="Has Cypress experience" if "cypress" in message.lower() else "", updated_email_subject="",
        updated_email_greeting="Dear Team," if rewrite else "", updated_email_paragraphs=["A shorter email."] if rewrite else [],
    )


def fake_send(user, to, subject, body, **kw) -> dict:
    SENT.append({"user": user.email, "to": to, "subject": subject, "body": body,
                 "attachment": kw.get("attachment_name"), "thread": kw.get("thread_id")})
    return {"id": f"m{len(SENT)}", "threadId": "thread-1", "rfc_message_id": "<id@test>"}


llm.extract_job = extract_job
llm.score_match = score_match
llm.tailor_resume = tailor_resume
llm.extract_profile = extract_profile
llm.chat_about_job = chat_about_job
llm.suggest_interview_answer = lambda question, round_, ctx, profile, resume, mine: llm.InterviewAnswer(
    answer=f"Stub suggested answer for: {question}", tip="Give one real example")
llm.write_application_email = lambda job, p, r: llm.EmailDraft(
    subject=f"Application for {job.title}", body="Dear Hiring Team,\n\nPlease find my resume attached.\n\nBest regards")
llm.write_followup_email = lambda *a: llm.EmailDraft(subject="x", body="Dear Team,\n\nFollowing up on my application.")
gmail.send_email = fake_send
mailer.configured = lambda: True
mailer.send_mail = lambda to, subject, text, html=None: OUTBOX.append({"to": to, "subject": subject}) or True


# ---------- test-only helpers ----------

router = APIRouter(prefix="/api/__test__")


class EmailIn(BaseModel):
    email: str


class AgeIn(BaseModel):
    app_id: int
    days: int


class SeedIn(BaseModel):
    email: str
    count: int


@router.get("/code")
def last_code(email: str):
    """The OTP a real user would read from their inbox."""
    mail = next((m for m in reversed(OUTBOX) if m["to"] == email.lower() and "code" in m["subject"]), None)
    return {"code": re.search(r"\d{6}", mail["subject"]).group() if mail else None}


@router.get("/outbox")
def outbox(email: str):
    return [m for m in OUTBOX if m["to"] == email.lower()]


@router.get("/sent")
def sent(email: str):
    return [m for m in SENT if m["user"] == email.lower()]


@router.post("/connect-gmail")
def connect_gmail(body: EmailIn):
    with session_scope() as db:
        u = db.query(User).filter_by(email=body.email.lower()).one()
        u.gmail_token_enc, u.gmail_address = "stub", u.email
    return {"ok": True}


@router.post("/age")
def age(body: AgeIn):
    """Pretend the last email went out N days ago, then run the scheduled reminder job."""
    with session_scope() as db:
        a = db.get(Application, body.app_id)
        a.last_outbound_at = utcnow() - timedelta(days=body.days)
    pipeline.run_tracker()
    return {"ok": True}


@router.post("/seed")
def seed(body: SeedIn):
    """N varied applications, for search / filter / pagination tests."""
    statuses = ["applied", "interview", "rejected", "skipped", "pending_approval"]
    with session_scope() as db:
        uid = db.query(User).filter_by(email=body.email.lower()).one().id
        for i in range(body.count):
            j = Job(user_id=uid, source="naukri" if i % 2 else "linkedin_post", raw_text=f"seeded post {i}", raw_hash=f"seed-{uid}-{i}",
                    dedupe_key=f"seed-{uid}-{i}", title="SDET" if i % 3 == 0 else "QA Engineer",
                    company="Swiggy" if i % 5 == 0 else f"Company {i:02d}", location="Pune", skills="Selenium, Java")
            db.add(j)
            db.flush()
            db.add(Application(user_id=uid, job_id=j.id, status=statuses[i % 5], score=40 + i * 2,
                               updated_at=utcnow() - timedelta(minutes=i)))
    return {"ok": True}


@router.get("/resume.pdf")
def resume_pdf():
    pdf = FPDF()
    pdf.add_page()
    pdf.set_font("Helvetica", size=11)
    pdf.multi_cell(0, 6, "Resume Person. SDET with Selenium and Playwright experience at Samsara Soft. " * 5)
    return Response(bytes(pdf.output()), media_type="application/pdf")


@router.get("/resume.docx")
def resume_docx():
    d = Document()
    d.sections[0].header.paragraphs[0].text = "Resume Person | 9876543210"
    d.add_paragraph("SDET with Selenium and Playwright experience at Samsara Soft. " * 5)
    buf = io.BytesIO()
    d.save(buf)
    return Response(buf.getvalue(), media_type="application/octet-stream")


app.include_router(router)

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("API_PORT", "8010")), log_level="warning")
