from functools import lru_cache
import os

from pydantic import BaseModel


class Settings(BaseModel):
    database_url: str = "sqlite:///./maru.db"
    cookie_secure: bool = False
    cookie_name: str = "maru_session"
    session_ttl_seconds: int = 60 * 60 * 24 * 7
    s3_bucket: str | None = None
    aws_region: str = "ap-northeast-2"
    upload_max_bytes: int = 25 * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    return Settings(
        database_url=os.getenv("MARU_DATABASE_URL", "sqlite:///./maru.db"),
        cookie_secure=os.getenv("MARU_COOKIE_SECURE", "false").lower() == "true",
        s3_bucket=os.getenv("MARU_S3_BUCKET") or None,
        aws_region=os.getenv("AWS_REGION", "ap-northeast-2"),
    )
