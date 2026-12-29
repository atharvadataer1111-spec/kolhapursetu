from typing import Any

from fastapi import HTTPException


def api_error(status_code: int, code: str, message: str, **extra: Any) -> HTTPException:
    """Error with a stable machine-readable `code` (the frontend translates it) and an English message."""
    return HTTPException(status_code=status_code, detail={"code": code, "message": message, **extra})
