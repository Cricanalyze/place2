import asyncio
import logging
import os
import sys
from contextlib import suppress
from pathlib import Path

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")
sys.path.insert(0, str(ROOT_DIR))

from fastapi import FastAPI  # noqa: E402
from starlette.middleware.cors import CORSMiddleware  # noqa: E402

from clerk_auth import clerk_router  # noqa: E402
from core import client  # noqa: E402
import routes_common, routes_student, routes_company, routes_college, routes_admin  # noqa: E402
import routes_career, routes_resume, routes_interview, routes_career_admin  # noqa: E402
from career_core import ensure_career_defaults  # noqa: E402
from seed import ensure_indexes, seed  # noqa: E402
from storage import init_storage  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

app = FastAPI(title="PlaceMate API")


@app.get("/api/health")
async def health():
    return {"ok": True}


for r in (routes_common.router, routes_student.router, routes_company.router, routes_college.router, routes_admin.router,
          routes_career.router, routes_resume.router, routes_interview.router, routes_career_admin.router):
    app.include_router(r)
app.include_router(clerk_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup():
    app.state.index_task = asyncio.create_task(ensure_indexes(logger))
    await seed()
    await ensure_career_defaults()
    try:
        init_storage()
    except Exception as e:
        logger.error(f"Storage init failed: {e}")


@app.on_event("shutdown")
async def shutdown():
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()
